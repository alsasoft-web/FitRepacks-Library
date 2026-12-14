import { isMediaOrBadDownloadUrl } from "./urlFilters";
import { RepackPost, RepackMirrorGroup, SteamAchievement } from "./repackTypes";
import { saveSteamRipPosts, getSteamRipExistingMap } from "./db";
import { invoke } from "@tauri-apps/api/core";

const STEAMRIP_BASE_URL = "https://steamrip.com";
const STEAMRIP_LIST_URL = `${STEAMRIP_BASE_URL}/games-list-page/`;
const WP_API_URL = `${STEAMRIP_BASE_URL}/wp-json/wp/v2/posts`;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const IGDB_CLIENT_ID = process.env.NEXT_PUBLIC_IGDB_CLIENT_ID || "";
const IGDB_CLIENT_SECRET = process.env.NEXT_PUBLIC_IGDB_CLIENT_SECRET || "";
const STEAM_API_KEY = process.env.NEXT_PUBLIC_STEAM_API_KEY || "";

export interface SteamRipScrapeProgress {
  isRunning: boolean;
  currentPage: number;
  totalPages: number;
  totalScraped: number;
  newOrUpdatedCount: number;
  statusMessage: string;
  error?: string | null;
}

let scrapeState: SteamRipScrapeProgress = {
  isRunning: false,
  currentPage: 0,
  totalPages: 0,
  totalScraped: 0,
  newOrUpdatedCount: 0,
  statusMessage: "Idle",
  error: null,
};

let isScrapeCancellationRequested = false;
const listeners = new Set<(state: SteamRipScrapeProgress) => void>();

export function getSteamRipScrapeState(): SteamRipScrapeProgress {
  return { ...scrapeState };
}

export function subscribeSteamRipScrape(
  cb: (state: SteamRipScrapeProgress) => void,
): () => void {
  listeners.add(cb);
  cb({ ...scrapeState });
  return () => {
    listeners.delete(cb);
  };
}

function updateScrapeState(patch: Partial<SteamRipScrapeProgress>) {
  scrapeState = { ...scrapeState, ...patch };
  for (const listener of listeners) {
    try {
      listener({ ...scrapeState });
    } catch (_) {}
  }
  if (typeof window !== "undefined") {
    try {
      window.dispatchEvent(
        new CustomEvent("steamrip-scrape-progress", {
          detail: { ...scrapeState },
        }),
      );
    } catch (_) {}
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function decodeEntities(str: string): string {
  if (!str) return "";
  return str
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16)),
    )
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&apos;/g, "'")
    .replace(/&#8211;/g, "\u2013")
    .replace(/&#8212;/g, "\u2014")
    .replace(/&#8217;/g, "'")
    .replace(/&#8216;/g, "'")
    .replace(/&#8220;/g, '"')
    .replace(/&#8221;/g, '"');
}

function cleanText(html: string): string {
  if (!html) return "";
  const stripped = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|li|div|h[1-6])>/gi, "\n")
    .replace(/<\/?[^>]+(>|$)/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return decodeEntities(stripped);
}

function normalizeUrl(u: string): string {
  if (!u) return "";
  let clean = u.toLowerCase().trim();
  clean = clean.replace(/^https?:\/\//, "https://");
  if (!clean.endsWith("/")) clean += "/";
  return clean;
}

function extractWpSlugFromUrl(url: string): string {
  if (!url) return "";
  try {
    const u = new URL(url, STEAMRIP_BASE_URL);
    return u.pathname.replace(/^\/+|\/+$/g, "").toLowerCase();
  } catch {
    return url
      .replace(/^https?:\/\/[^/]+/i, "")
      .replace(/[?#].*$/, "")
      .replace(/^\/+|\/+$/g, "")
      .toLowerCase();
  }
}

function cleanSteamRipSlug(wpSlug: string): string {
  return String(wpSlug || "")
    .replace(/-free-download(?:-[a-z0-9]+)?$/i, "")
    .replace(/-free-download/gi, "")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

function cleanSteamRipTitle(rawTitle: string): string {
  return String(rawTitle || "")
    .replace(/\s*\bfree\s+download\b\s*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractVersionFromTitle(title: string, fallback = ""): string {
  if (fallback) return fallback;
  if (!title) return "";
  const m =
    title.match(/\((v\d+(?:\.\d+)+[^)]*)\)/i) ||
    title.match(/\b(v\d+(?:\.\d+)+(?:[a-z0-9._-]*)?)\b/i) ||
    title.match(/\b(Build\s*#?\s*\d+(?:\.\d+)?)\b/i);
  return m ? m[1].trim() : "";
}

async function httpFetch(url: string, init?: RequestInit): Promise<Response> {
  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
    try {
      const { fetch: tauriFetch } = await import("@tauri-apps/plugin-http");
      return await tauriFetch(url, init);
    } catch (_) {}
  }
  return await fetch(url, init);
}

async function fetchText(url: string): Promise<string> {
  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
    try {
      const payload = await invoke<{ status: number; body: string }>(
        "fetch_http_url",
        {
          url,
          headers: {
            "User-Agent": USER_AGENT,
            Accept: "application/json, text/html, */*",
            "Accept-Language": "en-US,en;q=0.9",
          },
        },
      );
      if (payload && payload.status >= 200 && payload.status < 300 && payload.body) {
        return payload.body;
      }
    } catch (_) {}
  }

  const res = await httpFetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/json, text/html, */*",
      "Accept-Language": "en-US,en;q=0.9",
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return await res.text();
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;
  const worker = async () => {
    while (!isScrapeCancellationRequested) {
      const idx = nextIdx++;
      if (idx >= items.length) break;
      results[idx] = await fn(items[idx], idx);
    }
  };
  const count = Math.min(concurrency, Math.max(items.length, 1));
  await Promise.all(Array.from({ length: count }, worker));
  return results;
}

function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

interface AzListEntry {
  slug: string;
  wpSlug: string;
  title: string;
  url: string;
}

async function fetchAllSteamRipGames(): Promise<AzListEntry[]> {
  const html = await fetchText(STEAMRIP_LIST_URL);
  const games: AzListEntry[] = [];
  const seen = new Set<string>();

  const itemRegex =
    /<li[^>]*class=["'][^"']*az-list-item[^"']*["'][^>]*>\s*<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>\s*<\/li>/gi;

  for (const m of html.matchAll(itemRegex)) {
    const rawHref = decodeEntities(m[1]).trim();
    const rawTitle = cleanText(m[2]).replace(/\s+/g, " ").trim();
    const wpSlug = extractWpSlugFromUrl(rawHref);
    if (!wpSlug || wpSlug.includes("/")) continue;

    const slug = cleanSteamRipSlug(wpSlug);
    const title = cleanSteamRipTitle(rawTitle);
    if (!slug || !title || seen.has(slug)) continue;

    seen.add(slug);
    games.push({
      slug,
      wpSlug,
      title,
      url: `${STEAMRIP_BASE_URL}/${wpSlug}/`,
    });
  }

  return games;
}

export function parseSteamRipGamePost(post: any): RepackPost | null {
  try {
    if (!post || !post.link) return null;

    const gameUrl = post.link;
    const contentHtml = post.content?.rendered || "";
    const title = cleanSteamRipTitle(cleanText(post.title?.rendered || ""));
    if (!title) return null;

    const wpSlug =
      post.slug || extractWpSlugFromUrl(gameUrl);
    const slug = cleanSteamRipSlug(wpSlug);

    if (
      !slug ||
      slug === "games-list" ||
      slug === "games-list-page" ||
      slug === "steps-for-games" ||
      slug === "top-games" ||
      slug === "updated-games" ||
      slug === "about" ||
      slug === "faq" ||
      slug === "privacy" ||
      slug === "contact" ||
      slug === "dmca"
    ) {
      return null;
    }

    let date = new Date().toISOString();
    if (post.date_gmt) {
      const parsed = new Date(`${post.date_gmt}Z`);
      if (!isNaN(parsed.getTime())) date = parsed.toISOString();
    } else if (post.date) {
      const parsed = new Date(post.date);
      if (!isNaN(parsed.getTime())) date = parsed.toISOString();
    }

    let coverUrl = "";
    if (
      post.yoast_head_json?.og_image &&
      Array.isArray(post.yoast_head_json.og_image) &&
      post.yoast_head_json.og_image[0]?.url
    ) {
      coverUrl = post.yoast_head_json.og_image[0].url;
    }
    if (!coverUrl) {
      const featMatch =
        contentHtml.match(
          /<figure[^>]*class="[^"]*single-featured-image[^"]*"[^>]*>[\s\S]*?<img[^>]+(?:src|data-src)=["']([^"']+)["']/i,
        ) ||
        contentHtml.match(/<img[^>]+(?:src|data-src)=["']([^"']+)["']/i);
      if (featMatch) coverUrl = featMatch[1];
    }
    if (coverUrl.startsWith("//")) coverUrl = `https:${coverUrl}`;
    else if (coverUrl.startsWith("/")) coverUrl = `${STEAMRIP_BASE_URL}${coverUrl}`;

    const screenshots: string[] = [];
    const ssMatch = contentHtml.match(
      /<h[234][^>]*>[\s\S]*?SCREENSHOTS[\s\S]*?<\/h[234]>([\s\S]*?)(?:<h[234]|\bSYSTEM REQUIREMENTS\b|\bGAME INFO\b|$)/i,
    );
    const ssHtml = ssMatch ? ssMatch[1] : contentHtml;
    for (const im of ssHtml.matchAll(
      /(?:src|data-src|href)=["']([^"']+\.(?:jpg|png|jpeg|webp))(?:\?[^"']*)?["']/gi,
    )) {
      let src = im[1];
      if (src.startsWith("//")) src = `https:${src}`;
      else if (src.startsWith("/")) src = `${STEAMRIP_BASE_URL}${src}`;
      if (
        src &&
        src !== coverUrl &&
        !screenshots.includes(src) &&
        !src.includes("site-logo") &&
        !src.includes("avatar") &&
        !src.includes("tie-")
      ) {
        screenshots.push(src);
      }
    }

    const steamAppMatch =
      contentHtml.match(/steam\/apps\/(\d+)\//i) ||
      contentHtml.match(/store\.steampowered\.com\/app\/(\d+)/i);
    const embeddedSteamId = steamAppMatch ? steamAppMatch[1] : undefined;

    const genres: string[] = [];
    if (Array.isArray(post.yoast_head_json?.articleSection)) {
      for (const sec of post.yoast_head_json.articleSection) {
        const c = cleanText(sec);
        if (c && c.toLowerCase() !== "uncategorized" && !genres.includes(c)) {
          genres.push(c);
        }
      }
    }

    let developer = "";
    let releasedBy = "";
    let gameSize = "N/A";
    let version = "";

    for (const li of contentHtml.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
      const text = cleanText(li[1]);
      if (!text) continue;
      if (/^Genre:/i.test(text)) {
        text
          .replace(/^Genre:/i, "")
          .split(",")
          .forEach((g) => {
            const t = g.trim();
            if (t && t.toLowerCase() !== "uncategorized" && !genres.includes(t)) {
              genres.push(t);
            }
          });
      } else if (/^Developer:/i.test(text)) {
        developer = text.replace(/^Developer:/i, "").trim();
      } else if (/^Released By:/i.test(text)) {
        releasedBy = text.replace(/^Released By:/i, "").trim();
      } else if (/^Game Size:/i.test(text)) {
        gameSize = text.replace(/^Game Size:/i, "").trim();
      } else if (/^Version:/i.test(text)) {
        version = text.replace(/^Version:/i, "").trim();
      }
    }

    const companies = [developer, releasedBy].filter(Boolean).join(" / ") || "SteamRIP";

    const gameFeatures: string[] = [];
    const featBlockMatch = contentHtml.match(
      /<div[^>]*>[\s\S]*?<ul>([\s\S]*?)<\/ul>[\s\S]*?<\/div>/i,
    );
    if (featBlockMatch) {
      for (const li of featBlockMatch[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
        const feat = cleanText(li[1]).replace(/\s+/g, " ").trim();
        if (feat) gameFeatures.push(feat);
      }
    }

    let systemRequirements: { minimum: string; recommended: string } | null = null;
    const sysReqMatch = contentHtml.match(
      /SYSTEM REQUIREMENTS[\s\S]*?<ul[^>]*>([\s\S]*?)<\/ul>/i,
    );
    if (sysReqMatch) {
      const reqText = cleanText(sysReqMatch[1]);
      if (reqText) systemRequirements = { minimum: reqText, recommended: "" };
    }

    const linksByHoster = new Map<string, RepackMirrorGroup["links"]>();
    for (const am of contentHtml.matchAll(
      /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    )) {
      let href = decodeEntities(am[1]).trim();
      if (href.startsWith("//")) href = `https:${href}`;
      if (!href.startsWith("http") || isMediaOrBadDownloadUrl(href)) continue;

      let providerName = "Mirror";
      try {
        const u = new URL(href);
        const host = u.hostname.toLowerCase();
        if (host.includes("bzzhr") || host.includes("buzzheavier")) providerName = "BuzzHeavier";
        else if (host.includes("gofile")) providerName = "GoFile";
        else if (host.includes("megadb") || host.includes("mega.")) providerName = "MegaDB";
        else if (host.includes("1fichier")) providerName = "1Fichier";
        else if (host.includes("qiwi")) providerName = "Qiwi";
        else if (host.includes("fileditch")) providerName = "FileDitch";
        else if (host.includes("datanodes")) providerName = "DataNodes";
        else if (host.includes("pixeldrain")) providerName = "PixelDrain";
        else if (host.includes("vikingfile")) providerName = "VikingFile";
        else if (host.includes("krakenfiles")) providerName = "KrakenFiles";
        else if (host.includes("rapidgator")) providerName = "Rapidgator";
        else if (host.includes("mediafire")) providerName = "MediaFire";
        else if (host.includes("filecrypt")) providerName = "FileCrypt";
        else {
          const parts = host.split(".");
          const raw = parts.length > 1 ? parts[parts.length - 2] : host;
          providerName = raw.charAt(0).toUpperCase() + raw.slice(1);
        }
      } catch (_) {}

      const list = linksByHoster.get(providerName) || [];
      if (!list.some((l) => l.url === href)) {
        list.push({ name: providerName, url: href, sourceUrl: normalizeUrl(gameUrl) });
        linksByHoster.set(providerName, list);
      }
    }

    const mirrorGroups: RepackMirrorGroup[] = Array.from(linksByHoster.entries()).map(
      ([category, links]) => ({ category, links }),
    );

    return {
      id: slug,
      title,
      url: normalizeUrl(gameUrl),
      coverUrl,
      repackSize: gameSize || "N/A",
      originalSize: gameSize || "N/A",
      genres,
      companies,
      languages: "English",
      description: title,
      screenshots: screenshots.slice(0, 20),
      videos: [],
      mirrorGroups,
      gameUpdates: [],
      date,
      isRead: false,
      scrapedAt: new Date().toISOString(),
      source: "steamrip",
      currentVersion: extractVersionFromTitle(title, version),
      gameFeatures,
      systemRequirements,
      steamId: embeddedSteamId,
    };
  } catch {
    return null;
  }
}

// ============================================================================
// IGDB & Steam Enrichment
// ============================================================================
let igdbToken: string | null = null;
let igdbTokenExpiry = 0;

async function getIgdbToken(): Promise<string | null> {
  if (igdbToken && Date.now() < igdbTokenExpiry) return igdbToken;
  if (!IGDB_CLIENT_ID || !IGDB_CLIENT_SECRET) return null;
  try {
    const res = await httpFetch(
      `https://id.twitch.tv/oauth2/token?client_id=${IGDB_CLIENT_ID}&client_secret=${IGDB_CLIENT_SECRET}&grant_type=client_credentials`,
      { method: "POST" },
    );
    if (!res.ok) return null;
    const data = await res.json();
    igdbToken = data.access_token;
    igdbTokenExpiry = Date.now() + (data.expires_in - 300) * 1000;
    return igdbToken;
  } catch {
    return null;
  }
}

function slugToSearchQuery(slug: string): string {
  return slug
    .replace(/-/g, " ")
    .replace(/\b(v\d+|build\s*\d+)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

const IGDB_FIELDS =
  "id,name,slug,summary,storyline,rating,total_rating,aggregated_rating,first_release_date,genres.name,themes.name,keywords.name,videos.video_id,videos.name,cover.image_id,artworks.image_id,screenshots.image_id,external_games.category,external_games.external_game_source,external_games.uid,external_games.url";

let igdbQueueTail: Promise<any> = Promise.resolve();
let lastIgdbCallAt = 0;

function runIgdbQuery(token: string, body: string): Promise<any[]> {
  const exec = async () => {
    const now = Date.now();
    const waitMs = Math.max(0, 260 - (now - lastIgdbCallAt));
    if (waitMs > 0) await sleep(waitMs);
    lastIgdbCallAt = Date.now();

    const res = await httpFetch("https://api.igdb.com/v4/games", {
      method: "POST",
      headers: {
        "Client-ID": IGDB_CLIENT_ID,
        Authorization: `Bearer ${token}`,
        "Content-Type": "text/plain",
      },
      body,
    });
    if (res.status === 429) {
      await sleep(1200);
      return runIgdbQuery(token, body);
    }
    if (!res.ok) return [];
    return (await res.json()) || [];
  };
  igdbQueueTail = igdbQueueTail.then(exec, exec);
  return igdbQueueTail;
}

interface IgdbEnrichData {
  igdbId: number;
  releaseDate: string | null;
  description: string;
  igdbRating: number | null;
  videos: string[];
  coverUrl: string | null;
  screenshots: string[];
  genres: string[];
  tags: string[];
  steamId?: string;
}

function parseIgdbRecord(g: any): IgdbEnrichData {
  const ratingRaw = g.rating ?? g.total_rating ?? g.aggregated_rating ?? null;
  const igdbRating = ratingRaw !== null ? Math.round(ratingRaw) : null;
  const releaseDate = g.first_release_date
    ? new Date(g.first_release_date * 1000).toISOString()
    : null;
  const genres = (g.genres || []).map((x: any) => x.name).filter(Boolean);
  const tags = [
    ...(g.themes || []).map((x: any) => x.name),
    ...(g.keywords || []).map((x: any) => x.name),
  ].filter((v: string, i: number, arr: string[]) => Boolean(v) && arr.indexOf(v) === i);
  const videos = (g.videos || [])
    .map((v: any) => `https://www.youtube.com/watch?v=${v.video_id}`)
    .filter(Boolean);
  const coverUrl = g.cover?.image_id
    ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${g.cover.image_id}.jpg`
    : null;
  const screenshots = (g.screenshots || []).map(
    (s: any) => `https://images.igdb.com/igdb/image/upload/t_1080p/${s.image_id}.jpg`,
  );

  let steamId: string | undefined;
  for (const ext of g.external_games || []) {
    if (
      ext.external_game_source === 1 ||
      ext.category === 1 ||
      (ext.url && ext.url.includes("store.steampowered.com/app/"))
    ) {
      if (ext.uid && /^\d+$/.test(String(ext.uid))) {
        steamId = String(ext.uid);
        break;
      }
      const m = ext.url?.match(/store\.steampowered\.com\/app\/(\d+)/);
      if (m) {
        steamId = m[1];
        break;
      }
    }
  }

  return {
    igdbId: g.id,
    releaseDate,
    description: g.summary || g.storyline || "",
    igdbRating,
    videos,
    coverUrl,
    screenshots,
    genres,
    tags,
    steamId,
  };
}

async function queryIgdbBatch(slugs: string[]): Promise<Map<string, IgdbEnrichData>> {
  const results = new Map<string, IgdbEnrichData>();
  const token = await getIgdbToken();
  if (!token || slugs.length === 0) return results;

  for (const batch of chunkArray(slugs, 50)) {
    const quoted = batch.map((s) => `"${s.replace(/["\\]/g, "")}"`).join(",");
    const games = await runIgdbQuery(
      token,
      `where slug = (${quoted}); fields ${IGDB_FIELDS}; limit 100;`,
    );
    for (const g of games) {
      if (g.slug) results.set(g.slug.toLowerCase(), parseIgdbRecord(g));
    }
  }

  const missed = slugs.filter((s) => !results.has(s));
  for (const slug of missed) {
    if (isScrapeCancellationRequested) break;
    const q = slugToSearchQuery(slug).replace(/["\\]/g, "");
    if (!q) continue;
    const games = await runIgdbQuery(
      token,
      `search "${q}"; fields ${IGDB_FIELDS}; limit 1;`,
    );
    if (games.length > 0) results.set(slug, parseIgdbRecord(games[0]));
  }

  return results;
}

async function searchSteamIdBySlug(slug: string): Promise<string | undefined> {
  const q = slugToSearchQuery(slug);
  if (!q) return undefined;
  try {
    const res = await httpFetch(
      `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(q)}&l=english&cc=US`,
    );
    if (!res.ok) return undefined;
    const data = await res.json();
    return data?.items?.[0]?.id ? String(data.items[0].id) : undefined;
  } catch {
    return undefined;
  }
}

async function fetchSteamRequirements(
  steamId: string,
): Promise<{ minimum: string; recommended: string } | null> {
  try {
    const res = await httpFetch(
      `https://store.steampowered.com/api/appdetails?appids=${steamId}&l=english`,
    );
    if (res.ok) {
      const data = await res.json();
      const pcReq = data?.[steamId]?.data?.pc_requirements;
      if (pcReq && !Array.isArray(pcReq)) {
        return {
          minimum: pcReq.minimum ? cleanText(pcReq.minimum) : "",
          recommended: pcReq.recommended ? cleanText(pcReq.recommended) : "",
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchSteamAchievements(steamId: string): Promise<SteamAchievement[]> {
  if (!steamId || !STEAM_API_KEY) return [];
  try {
    const res = await httpFetch(
      `https://api.steampowered.com/ISteamUserStats/GetSchemaForGame/v2/?key=${STEAM_API_KEY}&appid=${steamId}`,
    );
    if (!res.ok) return [];
    const data = await res.json();
    const list = data?.game?.availableGameStats?.achievements;
    if (!Array.isArray(list)) return [];
    return list.map((a: any) => ({
      name: a.name || "",
      displayName: a.displayName || a.name || "",
      description: a.description || "",
      icon: a.icon || "",
      icongray: a.icongray || "",
      hidden: Boolean(a.hidden),
    }));
  } catch {
    return [];
  }
}

// ============================================================================
// Main Local In-App Scraper
// ============================================================================
export async function runSteamRipScrape(options?: {
  maxPages?: number;
  force?: boolean;
}): Promise<void> {
  if (scrapeState.isRunning) return;

  isScrapeCancellationRequested = false;
  updateScrapeState({
    isRunning: true,
    currentPage: 0,
    totalPages: 1,
    totalScraped: 0,
    newOrUpdatedCount: 0,
    statusMessage: "Fetching SteamRIP games list...",
    error: null,
  });

  const triggerUiEvent = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("steamrip-data-updated"));
    }
  };

  try {
    const [existingMap, allGames] = await Promise.all([
      getSteamRipExistingMap(),
      fetchAllSteamRipGames(),
    ]);

    if (allGames.length === 0) {
      throw new Error("No games found on SteamRIP games-list-page");
    }

    const toScrape = allGames.filter((entry) => {
      if (options?.force) return true;
      const existingTitle =
        existingMap.get(entry.slug) ?? existingMap.get(entry.wpSlug);
      return existingTitle !== entry.title;
    });

    const limitedList = options?.maxPages
      ? toScrape.slice(0, options.maxPages * 50)
      : toScrape;

    if (limitedList.length === 0) {
      updateScrapeState({
        isRunning: false,
        currentPage: 1,
        totalPages: 1,
        totalScraped: 0,
        newOrUpdatedCount: 0,
        statusMessage: `Up to date! All ${allGames.length} SteamRIP games are already synced.`,
      });
      return;
    }

    const chunks = chunkArray(limitedList, 60);
    updateScrapeState({
      currentPage: 0,
      totalPages: Math.max(chunks.length, 1),
      statusMessage: `Found ${allGames.length} games (${limitedList.length} new/updated to sync)...`,
    });

    let totalProcessed = 0;

    for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
      if (isScrapeCancellationRequested) break;
      const chunk = chunks[cIdx];

      // 1. Batch fetch SteamRIP posts + IGDB metadata simultaneously
      const parsedMap = new Map<string, RepackPost>();
      const [, igdbMap] = await Promise.all([
        mapWithConcurrency(chunkArray(chunk, 20), 6, async (batch) => {
          const wpSlugs = batch.map((e) => encodeURIComponent(e.wpSlug)).join(",");
          try {
            const raw = await fetchText(
              `${WP_API_URL}?slug=${wpSlugs}&per_page=20&_fields=id,date,date_gmt,slug,link,title,content,yoast_head_json`,
            );
            const posts = JSON.parse(raw);
            if (Array.isArray(posts)) {
              for (const p of posts) {
                const parsed = parseSteamRipGamePost(p);
                if (parsed) parsedMap.set(parsed.id, parsed);
              }
            }
          } catch (_) {}
        }),
        queryIgdbBatch(chunk.map((e) => e.slug)),
      ]);

      // 2. Enrich with Steam (only fetch requirements if SteamRIP post didn't include them)
      const enrichedBatch: RepackPost[] = [];

      await mapWithConcurrency(chunk, 14, async (entry) => {
        const post = parsedMap.get(entry.slug);
        if (!post) return;

        const igdb = igdbMap.get(entry.slug);
        let steamId = post.steamId || igdb?.steamId;
        if (!steamId) {
          steamId = await searchSteamIdBySlug(entry.slug);
        }

        if (steamId) {
          const needReqs = !post.systemRequirements;
          const [reqs, achs] = await Promise.all([
            needReqs ? fetchSteamRequirements(steamId) : Promise.resolve(null),
            fetchSteamAchievements(steamId),
          ]);
          if (reqs) post.systemRequirements = reqs;
          if (achs.length > 0) post.achievements = achs;
          post.steamId = steamId;
        }

        if (igdb) {
          post.igdbId = igdb.igdbId;
          post.igdbRating = igdb.igdbRating;
          post.releaseDate = igdb.releaseDate;
          if (igdb.description) post.description = igdb.description;
          if (igdb.coverUrl) post.coverUrl = igdb.coverUrl;
          if (igdb.genres.length > 0) post.genres = igdb.genres;
          if (igdb.tags.length > 0) post.tags = igdb.tags;
          if (igdb.videos.length > 0) post.videos = igdb.videos;
          if (igdb.screenshots.length > 0) {
            post.screenshots = Array.from(
              new Set([...igdb.screenshots, ...post.screenshots]),
            );
          }
        }

        enrichedBatch.push(post);
      });

      if (enrichedBatch.length > 0) {
        await saveSteamRipPosts(enrichedBatch);
        totalProcessed += enrichedBatch.length;
        triggerUiEvent();
      }

      updateScrapeState({
        currentPage: cIdx + 1,
        totalPages: chunks.length,
        totalScraped: totalProcessed,
        newOrUpdatedCount: totalProcessed,
        statusMessage: `Synced batch ${cIdx + 1}/${chunks.length} (${totalProcessed}/${limitedList.length} games)`,
      });
    }

    updateScrapeState({
      isRunning: false,
      statusMessage: isScrapeCancellationRequested
        ? `Scraping stopped. ${totalProcessed} games saved.`
        : `Completed! ${totalProcessed} new/updated games synced.`,
    });
  } catch (err: any) {
    console.error("SteamRIP Scrape error:", err);
    updateScrapeState({
      isRunning: false,
      error: err?.message || String(err),
      statusMessage: `Scraping paused: ${err?.message || "Connection failed"}`,
    });
  } finally {
    isScrapeCancellationRequested = false;
    triggerUiEvent();
  }
}

export async function startSteamRipScrape(options?: {
  maxPages?: number;
  force?: boolean;
}): Promise<void> {
  return runSteamRipScrape(options);
}

export function stopSteamRipScrape(): void {
  if (!scrapeState.isRunning) return;
  isScrapeCancellationRequested = true;
  updateScrapeState({ statusMessage: "Stopping scraper..." });
}

export async function checkForNewSteamRipPosts(): Promise<{ newCount: number }> {
  if (scrapeState.isRunning) return { newCount: 0 };

  const existingMap = await getSteamRipExistingMap();
  const allGames = await fetchAllSteamRipGames();
  const newEntries = allGames
    .filter((entry) => {
      const existingTitle =
        existingMap.get(entry.slug) ?? existingMap.get(entry.wpSlug);
      return existingTitle !== entry.title;
    })
    .slice(0, 40);

  if (newEntries.length === 0) return { newCount: 0 };

  const wpSlugs = newEntries.map((e) => encodeURIComponent(e.wpSlug)).join(",");
  let newPosts: RepackPost[] = [];
  try {
    const raw = await fetchText(
      `${WP_API_URL}?slug=${wpSlugs}&per_page=40&_fields=id,date,date_gmt,slug,link,title,content,yoast_head_json`,
    );
    const posts = JSON.parse(raw);
    if (Array.isArray(posts)) {
      newPosts = posts
        .map(parseSteamRipGamePost)
        .filter((p): p is RepackPost => Boolean(p));
    }
  } catch (_) {}

  if (newPosts.length > 0) {
    await saveSteamRipPosts(newPosts);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("steamrip-data-updated"));
    }
  }

  return { newCount: newPosts.length };
}

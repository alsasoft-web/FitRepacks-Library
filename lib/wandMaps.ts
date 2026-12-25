import type {
  MapCategory,
  MapData,
  MapGroup,
  MapItem,
  MapLocation,
} from "../components/maps/types";
import wandIconGlyphs from "./wandIconGlyphs.json";

export interface WandCatalogGame {
  name: string;
  slug: string;
  url: string;
  image?: string;
}

export interface WandSubMap {
  slug: string;
  title: string;
  url: string;
  image?: string;
}

const WAND_CATALOG_STORAGE_KEY = "fitrepacks_wand_catalog_v4";
const WAND_CATALOG_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours

let wandCatalogCache: WandCatalogGame[] | null = null;
let inFlightWandCatalogPromise: Promise<WandCatalogGame[]> | null = null;
const wandSubMapsCache = new Map<string, WandSubMap[]>();
const wandMapDataCache = new Map<string, MapData>();

export function clearWandMapCache(gameSlug?: string, mapSlug?: string): void {
  if (!gameSlug) {
    wandSubMapsCache.clear();
    wandMapDataCache.clear();
    return;
  }
  const cleanGame = gameSlug.toLowerCase().trim();
  wandSubMapsCache.delete(cleanGame);
  if (mapSlug) {
    wandMapDataCache.delete(`${cleanGame}--${mapSlug.toLowerCase().trim()}`);
  } else {
    for (const key of Array.from(wandMapDataCache.keys())) {
      if (key.startsWith(`${cleanGame}--`)) {
        wandMapDataCache.delete(key);
      }
    }
  }
}

function isTauriEnv(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean((window as any).__TAURI_INTERNALS__ || (window as any).__TAURI__)
  );
}

async function fetchWithTimeout(
  fetchFn: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
  url: string,
  init: RequestInit = {},
  timeoutMs = 15000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchWandHtml(path: string): Promise<string> {
  const trimmed = path.trim().replace(/^\/+/, "");
  const safePath =
    !trimmed || trimmed === "maps"
      ? "maps"
      : trimmed.startsWith("maps/")
        ? trimmed
        : `maps/${trimmed}`;

  if (isTauriEnv()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const html = await invoke<string>("fetch_wand_page", { path: safePath });
      if (html && html.length > 50) {
        return html;
      }
    } catch (_) {
      try {
        const { fetch: tauriFetch } = await import("@tauri-apps/plugin-http");
        const res = await fetchWithTimeout(tauriFetch, `https://wand.com/${safePath}`, {
          headers: {
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
            Referer: "https://wand.com/maps",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
          },
        });
        if (res.ok) {
          return await res.text();
        }
      } catch (_) {}
    }
  }

  try {
    const res = await fetchWithTimeout(fetch, `https://wand.com/${safePath}`, {
      headers: {
        Accept: "text/html,*/*",
        Referer: "https://wand.com/maps",
      },
    });
    if (res.ok) {
      return await res.text();
    }
  } catch (_) {}

  return "";
}

function slugToTitle(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function collectVideoGamesFromJsonLd(node: any, out: WandCatalogGame[]): void {
  if (!node || typeof node !== "object") {return;}
  if (Array.isArray(node)) {
    for (const item of node) {
      collectVideoGamesFromJsonLd(item, out);
    }
    return;
  }
  if (node["@type"] === "VideoGame" && typeof node.url === "string" && typeof node.name === "string") {
    const m = node.url.match(/\/maps\/([a-zA-Z0-9_-]+)\/?$/);
    if (m) {
      out.push({
        name: node.name.trim(),
        slug: m[1].toLowerCase(),
        url: node.url,
        image: typeof node.image === "string" ? node.image : undefined,
      });
    }
  }
  for (const key of Object.keys(node)) {
    const val = node[key];
    if (val && typeof val === "object") {
      collectVideoGamesFromJsonLd(val, out);
    }
  }
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .trim();
}

export function parseWandCatalogFromHtml(html: string): WandCatalogGame[] {
  if (!html) {return [];}
  const bySlug = new Map<string, WandCatalogGame>();

  // 1. Parse JSON-LD VideoGame entries (covers top featured games)
  const scriptRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(match[1]);
      const found: WandCatalogGame[] = [];
      collectVideoGamesFromJsonLd(parsed, found);
      for (const g of found) {
        if (!bySlug.has(g.slug)) {
          bySlug.set(g.slug, g);
        }
      }
    } catch (_) {}
  }

  // 2. Parse all <a href="/maps/<slug>">...</a> cards from HTML (covers all 220+ games)
  const cardRegex = /<a\b[^>]*href=["'](?:https:\/\/wand\.com)?\/maps\/([a-zA-Z0-9_-]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  while ((match = cardRegex.exec(html)) !== null) {
    const slug = match[1].toLowerCase();
    if (slug === "_next" || slug === "static" || slug === "wand-assets") {continue;}
    const cardHtml = match[2];

    const h4Match = cardHtml.match(/<h4[^>]*>([\s\S]*?)<\/h4>/i);
    const title = h4Match
      ? decodeHtmlEntities(h4Match[1].replace(/<[^>]+>/g, ""))
      : slugToTitle(slug);

    const imgMatches = Array.from(cardHtml.matchAll(/src=["'](https:\/\/[^"']+)["']/gi)).map((m) => m[1]);
    const gameCoverImg = imgMatches.find((u) => !u.includes("/game_map_thumbnails/"));
    const image = gameCoverImg || imgMatches[0];

    const existing = bySlug.get(slug);
    if (!existing) {
      bySlug.set(slug, {
        name: title || slugToTitle(slug),
        slug,
        url: `https://wand.com/maps/${slug}`,
        image,
      });
    } else if (gameCoverImg && (!existing.image || existing.image.includes("/game_map_thumbnails/"))) {
      existing.image = gameCoverImg;
    } else if (!existing.image && image) {
      existing.image = image;
    }
  }

  return Array.from(bySlug.values());
}

export async function loadWandCatalog(forceRefresh = false): Promise<WandCatalogGame[]> {
  if (!forceRefresh && wandCatalogCache && wandCatalogCache.length > 0) {
    return wandCatalogCache;
  }
  if (!forceRefresh && typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(WAND_CATALOG_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (
          parsed &&
          Array.isArray(parsed.games) &&
          parsed.games.length > 0 &&
          typeof parsed.ts === "number" &&
          Date.now() - parsed.ts < WAND_CATALOG_TTL_MS
        ) {
          wandCatalogCache = parsed.games;
          return parsed.games;
        }
      }
    } catch (_) {}
  }

  if (inFlightWandCatalogPromise) {
    return inFlightWandCatalogPromise;
  }

  inFlightWandCatalogPromise = (async () => {
    try {
      const html = await fetchWandHtml("maps");
      const games = parseWandCatalogFromHtml(html);
      if (games.length > 0) {
        wandCatalogCache = games;
        if (typeof window !== "undefined") {
          try {
            localStorage.setItem(
              WAND_CATALOG_STORAGE_KEY,
              JSON.stringify({ ts: Date.now(), games }),
            );
          } catch (_) {}
        }
        return games;
      }
    } catch (err) {
      console.warn("Wand maps catalog load failed:", err);
    } finally {
      inFlightWandCatalogPromise = null;
    }
    return wandCatalogCache || [];
  })();

  return inFlightWandCatalogPromise;
}

export async function fetchWandGameMaps(gameSlug: string): Promise<WandSubMap[]> {
  const cleanSlug = gameSlug.toLowerCase().trim();
  if (!cleanSlug) {return [];}

  const cached = wandSubMapsCache.get(cleanSlug);
  if (cached && cached.length > 0) {
    return cached;
  }

  const html = await fetchWandHtml(`maps/${cleanSlug}`);
  if (!html) {return [];}

  const subMapsBySlug = new Map<string, WandSubMap>();
  const linkRegex = new RegExp(
    `href=["'](?:https://wand\\.com)?/maps/${cleanSlug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/([a-zA-Z0-9_-]+)["']`,
    "g",
  );
  let m: RegExpExecArray | null;
  while ((m = linkRegex.exec(html)) !== null) {
    const mapSlug = m[1].toLowerCase();
    if (!subMapsBySlug.has(mapSlug)) {
      subMapsBySlug.set(mapSlug, {
        slug: mapSlug,
        title: slugToTitle(mapSlug),
        url: `https://wand.com/maps/${cleanSlug}/${mapSlug}`,
      });
    }
  }

  const result = Array.from(subMapsBySlug.values());
  if (result.length > 0) {
    wandSubMapsCache.set(cleanSlug, result);
  }
  return result;
}

/**
 * Extracts a balanced JSON object starting at `openBraceIdx` from an unescaped RSC string.
 */
function extractBalancedJsonObject(str: string, openBraceIdx: number): string | null {
  if (openBraceIdx < 0 || str[openBraceIdx] !== "{") {return null;}
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = openBraceIdx; i < str.length; i++) {
    const ch = str[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return str.slice(openBraceIdx, i + 1);
      }
    }
  }
  return null;
}

function findWandMapObjectInText(decoded: string): any | null {
  const metaMarker = decoded.indexOf('"metadata":{"minZoom"');
  const featureMarker = decoded.indexOf('"type":"FeatureCollection"');
  const anchor = featureMarker >= 0 ? featureMarker : metaMarker;
  if (anchor < 0) {return null;}

  let searchPos = anchor;
  for (let attempt = 0; attempt < 12; attempt++) {
    const braceIdx = decoded.lastIndexOf("{", searchPos - 1);
    if (braceIdx < 0) {break;}
    const candidate = extractBalancedJsonObject(decoded, braceIdx);
    if (candidate && candidate.includes('"metadata"') && candidate.includes('"features"')) {
      try {
        const parsed = JSON.parse(candidate);
        if (parsed?.metadata && Array.isArray(parsed?.geojson?.features)) {
          return { metadata: parsed.metadata, features: parsed.geojson.features };
        }
        if (parsed?.mapData?.metadata && Array.isArray(parsed?.mapData?.geojson?.features)) {
          return { metadata: parsed.mapData.metadata, features: parsed.mapData.geojson.features };
        }
        if (parsed?.metadata && Array.isArray(parsed?.features)) {
          return parsed;
        }
        if (parsed?.data?.metadata && Array.isArray(parsed?.data?.features)) {
          return parsed.data;
        }
      } catch (_) {}
    }
    searchPos = braceIdx;
  }
  return null;
}

/**
 * Unescapes Next.js `self.__next_f.push([1,"..."])` string chunks and locates the map payload.
 */
function extractWandMapPayloadFromHtml(html: string): any | null {
  const pushRegex = /self\.__next_f\.push\(\[1,"([\s\S]*?)"\]\)/g;
  let match: RegExpExecArray | null;
  const decodedChunks: string[] = [];

  while ((match = pushRegex.exec(html)) !== null) {
    const rawChunk = match[1];
    let decoded = "";
    try {
      decoded = JSON.parse(`"${rawChunk}"`);
    } catch (_) {
      continue;
    }
    decodedChunks.push(decoded);

    if (decoded.includes("tileSource") && decoded.includes("FeatureCollection")) {
      const found = findWandMapObjectInText(decoded);
      if (found) {return found;}
    }
  }

  // Fallback: if Next.js split geojson and metadata across multiple push chunks
  if (decodedChunks.length > 0) {
    const combined = decodedChunks.join("");
    if (combined.includes("tileSource") && combined.includes("FeatureCollection")) {
      return findWandMapObjectInText(combined);
    }
  }

  return null;
}

export async function fetchWandMapData(
  gameSlug: string,
  mapSlug: string,
  gameTitle?: string,
): Promise<MapData | null> {
  const cleanGame = gameSlug.toLowerCase().trim();
  const cleanMap = mapSlug.toLowerCase().trim();
  const cacheKey = `${cleanGame}--${cleanMap}`;
  const cached = wandMapDataCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const html = await fetchWandHtml(`maps/${cleanGame}/${cleanMap}`);
  if (!html) {return null;}

  const payload = extractWandMapPayloadFromHtml(html);
  if (!payload || !payload.metadata) {return null;}

  const meta = payload.metadata;
  const tileSource = meta.tileSource || {};
  const fallbackSource = tileSource.fallback || {};
  const urlTemplate: string =
    tileSource.urlTemplate ||
    fallbackSource.urlTemplate ||
    (meta.baseTilePath
      ? `${meta.baseTilePath}/{z}/{x}/{y}.${tileSource.encoding || fallbackSource.encoding || "webp"}`
      : "");

  const isTms = Boolean(
    meta.tmsEnabled ?? ((tileSource.scheme || fallbackSource.scheme) === "tms"),
  );
  const minZoom = typeof meta.minZoom === "number" ? meta.minZoom : 1;
  const maxZoom = typeof meta.maxZoom === "number" ? meta.maxZoom : 7;
  const initialZoom = typeof meta.initialZoom === "number" ? meta.initialZoom : 2;

  const groupById = new Map<string, MapGroup>();
  const groups: MapGroup[] = Array.isArray(meta.categories)
    ? meta.categories.map((cat: any) => {
        const g: MapGroup = {
          id: cat.externalId,
          title: cat.title || "General",
          color: cat.color || "#38bdf8",
        };
        groupById.set(String(g.id), g);
        return g;
      })
    : [];

  const wandFontGlyphs: Record<string, Set<string>> = {
    "uicons-solid-rounded": new Set<string>(),
    roundies: new Set<string>(),
    "material-symbols-rounded": new Set<string>(),
  };

  const glyphDict = wandIconGlyphs as Record<string, string>;

  const resolveWandIcon = (rawIcon?: string): { wandFont?: string; wandGlyph?: string } => {
    if (!rawIcon || typeof rawIcon !== "string") {return {};}
    const trimmed = rawIcon.trim();
    if (!trimmed) {return {};}

    let fontFamily = "WandFlatIconSolidRounded";
    let apiFont = "uicons-solid-rounded";
    let glyphParam = "";
    let dictKey = trimmed;

    if (trimmed.startsWith("roundies:")) {
      fontFamily = "WandRoundies";
      apiFont = "roundies";
      glyphParam = trimmed.slice("roundies:".length);
    } else if (
      trimmed.startsWith("material:") ||
      trimmed.startsWith("material-symbols-rounded:")
    ) {
      fontFamily = "WandMaterialSymbolsRounded";
      apiFont = "material-symbols-rounded";
      glyphParam = trimmed.replace(/^(?:material:|material-symbols-rounded:)/, "");
      dictKey = `material:${glyphParam}`;
    } else {
      const rawName = trimmed.includes(":") ? trimmed.split(":").slice(1).join(":") : trimmed;
      const cleanName = rawName.replace(/^fi-sr-/, "");
      glyphParam = `fi-sr-${cleanName}`;
      dictKey = cleanName;
    }

    const codeChar = glyphDict[dictKey] || glyphDict[trimmed];
    if (!codeChar) {
      return {};
    }

    if (glyphParam) {
      wandFontGlyphs[apiFont].add(glyphParam);
    }
    return { wandFont: fontFamily, wandGlyph: codeChar };
  };

  const categories: MapCategory[] = Array.isArray(meta.subcategories)
    ? meta.subcategories.map((sub: any) => {
        const parentGroup = groupById.get(String(sub.categoryExternalId));
        const { wandFont, wandGlyph } = resolveWandIcon(sub.icon);
        return {
          id: sub.externalId,
          group_id: sub.categoryExternalId,
          title: sub.title || "Marker",
          icon: typeof sub.icon === "string" ? sub.icon : undefined,
          color: sub.color || parentGroup?.color || "#38bdf8",
          wandFont,
          wandGlyph,
        };
      })
    : [];

  // Prefer the exact pre-validated fonts.wemod.com URLs from the page HTML if present
  const wandFonts: Record<string, string> = {};
  const extractFontUrlFromHtml = (apiFont: string): string | undefined => {
    const re = new RegExp(
      `https://fonts\\.wemod\\.com/\\?font=${apiFont}&(?:amp;)?glyphs=[^"'\\\\<\\s]+`,
      "i",
    );
    const m = html.match(re);
    return m ? m[0].replace(/&amp;/g, "&") : undefined;
  };

  if (wandFontGlyphs["uicons-solid-rounded"].size > 0) {
    wandFonts.WandFlatIconSolidRounded =
      extractFontUrlFromHtml("uicons-solid-rounded") ||
      `https://fonts.wemod.com/?font=uicons-solid-rounded&glyphs=${encodeURIComponent(
        Array.from(wandFontGlyphs["uicons-solid-rounded"]).sort().join(","),
      )}`;
  }
  if (wandFontGlyphs.roundies.size > 0) {
    wandFonts.WandRoundies =
      extractFontUrlFromHtml("roundies") ||
      `https://fonts.wemod.com/?font=roundies&glyphs=${encodeURIComponent(
        Array.from(wandFontGlyphs.roundies).sort().join(","),
      )}`;
  }
  if (wandFontGlyphs["material-symbols-rounded"].size > 0) {
    wandFonts.WandMaterialSymbolsRounded =
      extractFontUrlFromHtml("material-symbols-rounded") ||
      `https://fonts.wemod.com/?font=material-symbols-rounded&glyphs=${encodeURIComponent(
        Array.from(wandFontGlyphs["material-symbols-rounded"]).sort().join(","),
      )}`;
  }

  const locations: MapLocation[] = Array.isArray(payload.features)
    ? payload.features
        .filter(
          (f: any) =>
            f?.geometry?.type === "Point" &&
            Array.isArray(f.geometry.coordinates) &&
            f.geometry.coordinates.length >= 2,
        )
        .map((f: any, idx: number) => {
          const props = f.properties || {};
          const [lng, lat] = f.geometry.coordinates;
          const media: Array<{ url: string; title?: string; type?: string }> = [];
          if (typeof props.videoPath === "string" && props.videoPath.trim()) {
            const rawVideo = props.videoPath.trim();
            const fullVideo = rawVideo.startsWith("http")
              ? rawVideo
              : `https://storage-cdn.wemod.com/${rawVideo.replace(/^\/+/, "")}`;
            media.push({ url: fullVideo, title: props.title || "Video", type: "video" });
          }
          if (typeof props.imagePath === "string" && props.imagePath.trim()) {
            const rawImage = props.imagePath.trim();
            const fullImage = rawImage.startsWith("http")
              ? rawImage
              : `https://storage-cdn.wemod.com/${rawImage.replace(/^\/+/, "")}`;
            media.push({ url: fullImage, title: props.title || "Image", type: "image" });
          }

          return {
            id: props.externalId || `wand_${idx}`,
            category_id: props.subcategoryExternalId || "default",
            title: props.title || "Location",
            description: props.description || "",
            latitude: lat,
            longitude: lng,
            media: media.length > 0 ? media : undefined,
          };
        })
    : [];

  const resolvedTitle = gameTitle || slugToTitle(cleanGame);
  const mapTitle = slugToTitle(cleanMap);

  const mapData: MapData = {
    game: {
      id: cleanGame,
      title: resolvedTitle,
      slug: cleanGame,
    },
    map: {
      id: cacheKey,
      title: mapTitle,
      slug: cleanMap,
      tile_sets: urlTemplate
        ? [
            {
              name: "Default",
              pattern: urlTemplate,
              extension: tileSource.encoding || "webp",
              min_zoom: minZoom,
              max_zoom: maxZoom,
              tiles_max_zoom: maxZoom,
              tms: isTms,
            },
          ]
        : [],
    },
    groups,
    categories,
    locations,
    mapConfig: {
      id: cacheKey,
      title: mapTitle,
      gameTitle: resolvedTitle,
      slug: cleanMap,
      tilePattern: urlTemplate,
      tms: isTms,
      min_zoom: minZoom,
      max_zoom: maxZoom,
      initial_zoom: initialZoom,
      wandFonts: Object.keys(wandFonts).length > 0 ? wandFonts : undefined,
      tile_sets: urlTemplate
        ? [
            {
              name: "Default",
              pattern: urlTemplate,
              extension: tileSource.encoding || "webp",
              min_zoom: minZoom,
              max_zoom: maxZoom,
              tiles_max_zoom: maxZoom,
              tms: isTms,
            },
          ]
        : [],
    },
  };

  wandMapDataCache.set(cacheKey, mapData);
  return mapData;
}

export function stripEditionSuffixes(val: string): string {
  return val
    .replace(/[™®©]/g, "")
    .replace(
      /\b(special|complete|definitive|enhanced|anniversary|ultimate|deluxe|gold|goty|game of the year|collector'?s|digital|standard|legacy)\s*(edition)?\b/gi,
      "",
    )
    .replace(/\b(director'?s\s*cut|remastered|remake|hd|vr)\b/gi, "")
    .replace(/[-:]+$/g, "")
    .trim();
}

function normKey(val: string): string {
  return val.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export async function findWandFallbackForGame(
  gameSlug: string,
  gameTitle?: string,
  aliasCandidates: string[] = [],
): Promise<WandCatalogGame | null> {
  const catalog = await loadWandCatalog();
  if (!catalog || catalog.length === 0) {return null;}

  const candidateKeys = new Set<string>();
  const add = (v?: string) => {
    if (!v) {return;}
    const n = normKey(v);
    const s = normKey(stripEditionSuffixes(v));
    if (n) {candidateKeys.add(n);}
    if (s) {candidateKeys.add(s);}
  };

  add(gameSlug);
  add(gameTitle);
  aliasCandidates.forEach(add);

  for (const wg of catalog) {
    const slugN = normKey(wg.slug);
    const slugS = normKey(stripEditionSuffixes(wg.slug.replace(/-/g, " ")));
    const nameN = normKey(wg.name);
    const nameS = normKey(stripEditionSuffixes(wg.name));
    if (
      candidateKeys.has(slugN) ||
      candidateKeys.has(slugS) ||
      candidateKeys.has(nameN) ||
      candidateKeys.has(nameS)
    ) {
      return wg;
    }
  }
  return null;
}

export async function resolveWandMapForViewer(
  gameSlug: string,
  requestedMapSlug: string,
  gameTitle?: string,
): Promise<{
  availableMaps: MapItem[];
  resolvedMapSlug: string;
  mapData: MapData | null;
}> {
  const subMaps = await fetchWandGameMaps(gameSlug);
  const availableMaps: MapItem[] = subMaps.map((sm) => ({
    id: `wand:${gameSlug}:${sm.slug}`,
    title: sm.title,
    slug: sm.slug,
    url: sm.url,
    web_url: sm.url,
  }));

  let resolvedMapSlug = requestedMapSlug;
  const isValid = availableMaps.some(
    (m) => m.slug.toLowerCase() === resolvedMapSlug.toLowerCase(),
  );
  if ((!isValid || resolvedMapSlug === "default") && availableMaps.length > 0) {
    resolvedMapSlug = availableMaps[0].slug;
  }

  const mapData =
    resolvedMapSlug && resolvedMapSlug !== "default"
      ? await fetchWandMapData(gameSlug, resolvedMapSlug, gameTitle)
      : null;

  return { availableMaps, resolvedMapSlug, mapData };
}

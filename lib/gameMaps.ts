import { useState, useEffect, useCallback } from "react";
import { loadWandCatalog, stripEditionSuffixes } from "./wandMaps";

export interface GameMapInfo {
  ab_id?: string;
  id?: string;
  game_id?: string;
  title: string;
  slug: string;
  game_slug?: string;
  map_slug?: string;
  game_title?: string;
  url?: string;
  web_url?: string;
  game_card?: string;
  game_image?: string;
  thumbnail_url?: string;
  locations_count?: number;
  source?: "mapgenie" | "wand";
}

export interface MapGenieGameData {
  id: number;
  title: string;
  slug: string;
  image?: string;
  logo?: string;
  locations_count?: number;
  assets?: {
    preview?: string;
    gamecard?: string;
    logo_512?: string;
    preview_thumb?: string;
    theme?: string;
  };
  config?: {
    tiles_base_url?: string;
    cdn_url?: string;
    marker_sprite_url?: string;
  };
  maps?: Array<{
    id: number;
    title: string;
    slug: string;
    image?: string;
    initial_latitude?: number;
    initial_longitude?: number;
    initial_zoom?: number;
    locations_count?: number;
  }>;
}

const STORAGE_KEY = "fitrepacks_alsabase_maps_v1";
const GAMES_STORAGE_KEY = "fitrepacks_mapgenie_games_v3";
const ALSABASE_URL =
  (typeof process !== "undefined" && process.env?.NEXT_PUBLIC_ALSABASE_URL) ||
  "https://alsabase.93.127.186.247.sslip.io";

export const STATIC_POPULAR_MAPS: GameMapInfo[] = [];

function isTauri(): boolean {
  return typeof window !== "undefined" && Boolean((window as any).__TAURI_INTERNALS__);
}

function getInitialCache(): GameMapInfo[] {
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch (_) {}
  }
  return STATIC_POPULAR_MAPS;
}

function getInitialGamesCache(): MapGenieGameData[] {
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(GAMES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch (_) {}
  }
  return [];
}

let mapsCache: GameMapInfo[] = getInitialCache();
let gamesCache: MapGenieGameData[] = getInitialGamesCache();
let hasLoadedWandCatalog = false;
let inFlightMapsPromise: Promise<GameMapInfo[]> | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((cb) => {
    try { cb(); } catch {}
  });
}

export function subscribeMapUpdates(callback: () => void): () => void {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

let inFlightVerifyPromise: Promise<boolean> | null = null;
let lastVerifyDismissedAt = 0;

export async function requestMapGenieVerification(url?: string): Promise<boolean> {
  if (!isTauri()) {return false;}
  // Avoid re-opening immediately if the user just closed the prompt
  if (Date.now() - lastVerifyDismissedAt < 8000) {
    return false;
  }
  if (inFlightVerifyPromise) {
    return inFlightVerifyPromise;
  }

  inFlightVerifyPromise = (async () => {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const { listen } = await import("@tauri-apps/api/event");

      return await new Promise<boolean>(async (resolve) => {
        let settled = false;
        let unlistenVerified: (() => void) | null = null;
        let unlistenClosed: (() => void) | null = null;
        let timeoutId: ReturnType<typeof setTimeout> | null = null;

        const finish = (ok: boolean) => {
          if (settled) {return;}
          settled = true;
          if (!ok) {lastVerifyDismissedAt = Date.now();}
          if (timeoutId) {clearTimeout(timeoutId);}
          if (unlistenVerified) {try { unlistenVerified(); } catch (_) {}}
          if (unlistenClosed) {try { unlistenClosed(); } catch (_) {}}
          resolve(ok);
        };

        unlistenVerified = await listen("mapgenie-verified", () => finish(true));
        unlistenClosed = await listen("mapgenie-verify-closed", () => finish(false));
        timeoutId = setTimeout(() => finish(false), 180_000);

        try {
          await invoke("open_mapgenie_verify_window", { url: url || "https://mapgenie.io/" });
        } catch {
          finish(false);
        }
      });
    } finally {
      inFlightVerifyPromise = null;
    }
  })();

  return inFlightVerifyPromise;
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

function extractCaptchaUrl(err: unknown): string | null {
  const msg = typeof err === "string" ? err : err instanceof Error ? err.message : String(err || "");
  const idx = msg.indexOf("MAPGENIE_CAPTCHA_REQUIRED:");
  if (idx < 0) {return null;}
  return msg.slice(idx + "MAPGENIE_CAPTCHA_REQUIRED:".length).trim() || "https://mapgenie.io/";
}

export async function fetchRawMapGenieGames(promptCaptcha = false): Promise<MapGenieGameData[]> {
  if (!isTauri()) {
    return [];
  }

  const attemptInvoke = async (): Promise<MapGenieGameData[]> => {
    const { invoke } = await import("@tauri-apps/api/core");
    const resStr = await invoke<string>("fetch_mapgenie_games");
    const data = JSON.parse(resStr);
    return Array.isArray(data) && data.length > 0 ? data : [];
  };

  try {
    const data = await attemptInvoke();
    if (data.length > 0) {return data;}
  } catch (err) {
    const captchaUrl = extractCaptchaUrl(err);
    if (captchaUrl && promptCaptcha) {
      const verified = await requestMapGenieVerification(captchaUrl);
      if (verified) {
        try {
          const retryData = await attemptInvoke();
          if (retryData.length > 0) {return retryData;}
        } catch (_) {}
      }
      return [];
    }

    try {
      const { fetch: tauriFetch } = await import("@tauri-apps/plugin-http");
      const res = await fetchWithTimeout(tauriFetch, "https://mapgenie.io/api/v1/games", {
        headers: {
          "Accept": "application/json",
          "Referer": "https://mapgenie.io/",
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
        },
      });
      if (res.ok) {
        return await res.json();
      }
    } catch {}
  }

  return [];
}

export async function fetchRawMapGenieMapFull(mapId: number | string): Promise<any> {
  const numericId = Number(mapId);
  let result: any = null;

  if (isTauri() && !isNaN(numericId)) {
    const attemptInvoke = async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      const resStr = await invoke<string>("fetch_mapgenie_map", { mapId: numericId });
      return JSON.parse(resStr);
    };

    try {
      result = await attemptInvoke();
    } catch (tauriErr) {
      const captchaUrl = extractCaptchaUrl(tauriErr);
      if (captchaUrl) {
        const verified = await requestMapGenieVerification(captchaUrl);
        if (verified) {
          try {
            result = await attemptInvoke();
          } catch (_) {}
        }
      }

      if (!result && !captchaUrl) {
        try {
          const { fetch: tauriFetch } = await import("@tauri-apps/plugin-http");
          let res = await fetchWithTimeout(tauriFetch, `https://mapgenie.io/api/v1/maps/${mapId}/data`, {
            headers: {
              "Accept": "application/json",
              "Referer": "https://mapgenie.io/",
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
            },
          });
          if (!res.ok) {
            res = await fetchWithTimeout(tauriFetch, `https://mapgenie.io/api/v1/maps/${mapId}/full`, {
              headers: {
                "Accept": "application/json",
                "Referer": "https://mapgenie.io/",
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
              },
            });
          }
          if (res.ok) {result = await res.json();}
        } catch (_) {}
      }
    }
  }

  if (!result && !isTauri()) {
    let res = await fetchWithTimeout(fetch, `https://mapgenie.io/api/v1/maps/${mapId}/data`, {
      headers: { "Accept": "application/json", "Referer": "https://mapgenie.io/" },
    });
    if (!res.ok) {
      res = await fetchWithTimeout(fetch, `https://mapgenie.io/api/v1/maps/${mapId}/full`, {
        headers: { "Accept": "application/json", "Referer": "https://mapgenie.io/" },
      });
    }
    if (!res.ok) {throw new Error(`HTTP ${res.status}`);}
    result = await res.json();
  }

  return result;
}

export async function fetchRawMapGenieHtml(gameSlug: string, mapSlug: string): Promise<string> {
  let html = "";
  if (isTauri()) {
    const attemptInvoke = async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      const resHtml = await invoke<string>("fetch_mapgenie_page", { gameSlug, mapSlug });
      return resHtml && resHtml.length > 50 ? resHtml : "";
    };

    try {
      html = await attemptInvoke();
    } catch (tauriErr) {
      const captchaUrl = extractCaptchaUrl(tauriErr);
      if (captchaUrl) {
        const verified = await requestMapGenieVerification(captchaUrl);
        if (verified) {
          try {
            html = await attemptInvoke();
          } catch (_) {}
        }
      }

      if (!html && !captchaUrl) {
        try {
          const { fetch: tauriFetch } = await import("@tauri-apps/plugin-http");
          const res = await fetchWithTimeout(tauriFetch, `https://mapgenie.io/${gameSlug}/maps/${mapSlug}`, {
            headers: {
              "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
              "Referer": "https://mapgenie.io/",
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
            },
          });
          if (res.ok) {
            const txt = await res.text();
            if (txt && !txt.includes("/_fs-ch-")) {html = txt;}
          }
        } catch (_) {}
      }
    }
  }

  if (!html && !isTauri()) {
    try {
      const res = await fetchWithTimeout(fetch, `https://mapgenie.io/${gameSlug}/maps/${mapSlug}`, {
        headers: { "Accept": "text/html,*/*", "Referer": "https://mapgenie.io/" },
      });
      if (res.ok) {html = await res.text();}
    } catch (_) {}
  }

  if (html && html.length > 50) {
    return html;
  }

  return "";
}

export async function fetchMapDataFromAlsaBase(recordId: string): Promise<any> {
  if (!recordId) {return null;}
  const url = `${ALSABASE_URL}/api/collections/game_maps/records/${encodeURIComponent(recordId)}`;
  let res: Response;
  if (isTauri()) {
    try {
      const { fetch: tauriFetch } = await import("@tauri-apps/plugin-http");
      res = await tauriFetch(url, { method: "GET", headers: { Accept: "application/json" } });
    } catch {
      res = await fetch(url, { headers: { Accept: "application/json" } });
    }
  } else {
    res = await fetch(url, { headers: { Accept: "application/json" } });
  }
  if (!res.ok) {
    throw new Error(`AlsaBase HTTP ${res.status}`);
  }
  const rec = await res.json();
  const raw = rec?.map_data;
  return typeof raw === "string" ? JSON.parse(raw) : raw;
}

export async function loadMapsFromMapGenie(
  forceRefresh = false,
  _promptCaptcha = false,
): Promise<GameMapInfo[]> {
  if (!forceRefresh && mapsCache.length > 0 && hasLoadedWandCatalog) {
    return mapsCache;
  }
  if (inFlightMapsPromise) {return inFlightMapsPromise;}

  inFlightMapsPromise = (async () => {
    try {
      const url = `${ALSABASE_URL}/api/custom/game-maps/catalog`;
      let res: Response;
      if (isTauri()) {
        try {
          const { fetch: tauriFetch } = await import("@tauri-apps/plugin-http");
          res = await fetchWithTimeout(tauriFetch, url, { method: "GET", headers: { Accept: "application/json" } });
        } catch {
          res = await fetchWithTimeout(fetch, url, { headers: { Accept: "application/json" } });
        }
      } else {
        res = await fetchWithTimeout(fetch, url, { headers: { Accept: "application/json" } });
      }
      if (!res.ok) {
        throw new Error(`AlsaBase catalog HTTP ${res.status}`);
      }
      const data = await res.json();
      const rawItems = Array.isArray(data?.items) ? data.items : [];

      const items: GameMapInfo[] = rawItems.map((r: any) => ({
        ab_id: r.id,
        id: r.map_id || r.id,
        game_id: r.game_id || "",
        title: r.title || r.game_title || r.slug,
        slug: r.slug,
        game_slug: r.game_slug,
        map_slug: r.map_slug || "default",
        game_title: r.game_title || r.title || r.game_slug,
        url: r.url || "",
        web_url: r.url || "",
        game_card: r.game_card || "",
        game_image: r.game_image || "",
        thumbnail_url: r.thumbnail_url || "",
        locations_count: r.locations_count || 0,
        source: r.source === "wand" ? "wand" : "mapgenie",
      }));

      hasLoadedWandCatalog = true;
      if (items.length > 0) {
        items.sort((a, b) => (a.game_title || a.title).localeCompare(b.game_title || b.title));
        mapsCache = items;

        if (typeof window !== "undefined") {
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
          } catch (_) {}
        }

        matchCache.clear();
        notifyListeners();
        return items;
      }
    } catch (err) {
      console.warn("AlsaBase maps catalog load failed:", err);
    } finally {
      inFlightMapsPromise = null;
    }
    return mapsCache;
  })();

  return inFlightMapsPromise;
}

export function getCachedMapGenieGames(): MapGenieGameData[] {
  return gamesCache;
}

export function getMapGenieGameBySlug(slug: string): MapGenieGameData | undefined {
  const games = getCachedMapGenieGames();
  const clean = slug.toLowerCase();
  return games.find((g) => g.slug.toLowerCase() === clean);
}

export const KNOWN_GAME_ALIASES: Record<string, string[]> = {
  "witcher-3": [
    "the witcher 3",
    "witcher 3",
    "the witcher 3 wild hunt",
    "witcher 3 wild hunt",
    "the witcher iii",
    "the witcher 3 - wild hunt",
    "witcher3",
    "the-witcher-3",
    "the-witcher-3-wild-hunt",
    "witcher-3-wild-hunt",
  ],
  "skyrim": [
    "elder scrolls 5",
    "the elder scrolls 5",
    "the elder scrolls v",
    "tes 5",
    "tes v",
    "skyrim",
    "the elder scrolls 5 skyrim",
    "the elder scrolls v skyrim",
    "the-elder-scrolls-v-skyrim",
    "the-elder-scrolls-5-skyrim",
  ],
  "oblivion": [
    "elder scrolls 4",
    "the elder scrolls 4",
    "the elder scrolls iv",
    "tes 4",
    "tes iv",
    "oblivion",
    "the-elder-scrolls-iv-oblivion",
  ],
  "morrowind": [
    "elder scrolls 3",
    "the elder scrolls 3",
    "the elder scrolls iii",
    "tes 3",
    "tes iii",
    "morrowind",
    "the-elder-scrolls-iii-morrowind",
  ],
  "fallout-new-vegas": [
    "fallout new vegas",
    "new vegas",
    "fallout nv",
    "fallout-nv",
    "fallout-new-vegas",
    "fnv",
  ],
  "fallout-4": ["fallout 4", "fallout iv", "fallout4", "fallout-iv"],
  "fallout-3": ["fallout 3", "fallout iii", "fallout3", "fallout-iii"],
  "fallout-76": ["fallout 76", "fallout76"],
  "grand-theft-auto-san-andreas": [
    "grand theft auto san andreas",
    "gta san andreas",
    "san andreas",
    "grand theft auto: san andreas",
    "gtasa",
    "gta-sa",
    "gta-san-andreas",
  ],
  "grand-theft-auto-vice-city": [
    "grand theft auto vice city",
    "gta vice city",
    "vice city",
    "grand theft auto: vice city",
    "gtavc",
    "gta-vc",
    "gta-vice-city",
  ],
  "grand-theft-auto-v": [
    "grand theft auto 5",
    "grand theft auto v",
    "gta 5",
    "gta v",
    "gta5",
    "gtav",
    "gta-5",
    "gta-v",
  ],
  "grand-theft-auto-iv": [
    "grand theft auto 4",
    "grand theft auto iv",
    "gta 4",
    "gta iv",
    "gta4",
    "gtaiv",
    "gta-4",
    "gta-iv",
  ],
  "red-dead-redemption-2": [
    "red dead redemption 2",
    "red dead 2",
    "rdr 2",
    "rdr2",
    "rdr-2",
    "red-dead-2",
  ],
  "cyberpunk-2077": ["cyberpunk", "cyberpunk 2077", "cyberpunk2077", "cyberpunk-2077-phantom-liberty"],
  "elden-ring": ["elden ring", "shadow of the erdtree", "elden-ring-shadow-of-the-erdtree"],
  "mafia-2": ["mafia 2", "mafia ii", "mafia 2 definitive edition", "mafia ii: definitive edition", "mafia ii definitive edition", "mafia-ii"],
  "mafia-3": ["mafia 3", "mafia iii", "mafia 3 definitive edition", "mafia iii definitive edition", "mafia-iii"],
  "mafia": ["mafia 1", "mafia definitive edition", "mafia: definitive edition", "mafia i", "mafia-definitive-edition"],
  "assassins-creed-origins": ["ac origins", "assassins creed origins", "assassin's creed origins", "assassins creed egypt"],
  "assassins-creed-odyssey": ["ac odyssey", "assassins creed odyssey", "assassin's creed odyssey", "assassins creed greece"],
  "assassins-creed-valhalla": ["ac valhalla", "assassins creed valhalla", "assassin's creed valhalla"],
  "assassins-creed-mirage": ["ac mirage", "assassins creed mirage", "assassin's creed mirage"],
  "baldurs-gate-3": ["baldur's gate 3", "baldurs gate 3", "bg3", "baldur's gate iii", "baldurs gate iii"],
  "hogwarts-legacy": ["hogwarts legacy", "hogwarts"],
  "starfield": ["starfield"],
  "ghost-of-tsushima": ["ghost of tsushima", "ghost of tsushima director's cut", "ghost of tsushima directors cut"],
  "doom-the-dark-ages": ["doom the dark ages", "doom dark ages", "doom tda"],
  "dying-light-2": ["dying light 2", "dying light 2 stay human"],
  "dying-light": ["dying light", "dying light the following"],
  "far-cry-6": ["far cry 6", "far cry vi"],
  "far-cry-5": ["far cry 5", "far cry v"],
  "marvels-spider-man": ["marvel's spider-man", "spider-man remastered", "marvels spider man", "spider man"],
  "marvels-spider-man-2": ["marvel's spider-man 2", "marvels spider man 2", "spider man 2"],
  "god-of-war-ragnarok": ["god of war ragnarok", "gow ragnarok"],
  "horizon-zero-dawn": ["horizon zero dawn", "horizon zero dawn complete edition"],
  "horizon-forbidden-west": ["horizon forbidden west", "horizon forbidden west complete edition"],
  "black-myth-wukong": ["black myth wukong", "wukong"],
  "palworld": ["palworld"],
  "007-first-light": ["007 first light", "007", "james bond"],
};

function normalizeString(str: string): string {
  return str
    .toLowerCase()
    .replace(
      /(?:definitive|ultimate|complete|deluxe|anniversary|special|enhanced|standard|collector'?s|game\s+of\s+the\s+year)\s+edition|director'?s\s+cut|goty|remastered|remake/gi,
      ""
    )
    .replace(/[^a-z0-9]/g, "");
}

const matchCache = new Map<string, GameMapInfo | undefined>();

export function findMatchingMap(gameTitle?: string, gameSlug?: string): GameMapInfo | undefined {
  if (!gameTitle && !gameSlug) {return undefined;}
  const list = mapsCache;
  if (list.length === 0) {return undefined;}

  const cacheKey = `${gameTitle || ""}:::${gameSlug || ""}`;
  if (matchCache.has(cacheKey)) {
    return matchCache.get(cacheKey);
  }

  const rawSlug = (gameSlug || "").toLowerCase();
  const cleanTitle = (gameTitle || "").toLowerCase();
  const normalizedTitle = normalizeString(gameTitle || "");
  const normalizedSlug = normalizeString(gameSlug || "");

  for (const [key, aliases] of Object.entries(KNOWN_GAME_ALIASES)) {
    const matchesAlias =
      rawSlug === key.toLowerCase() ||
      aliases.some((alias) => {
        const normAlias = normalizeString(alias);
        return (
          cleanTitle === alias ||
          rawSlug === alias ||
          normalizedTitle === normAlias ||
          normalizedSlug === normAlias
        );
      });

    if (matchesAlias) {
      const match = list.find((m) => m.game_slug?.toLowerCase() === key.toLowerCase() || m.slug?.toLowerCase() === key.toLowerCase());
      if (match) {
        matchCache.set(cacheKey, match);
        return match;
      }
    }
  }

  // Pass 1: exact slug/title/normalized match across all maps
  const exactResult = list.find((m) => {
    const mSlug = (m.game_slug || m.slug || "").toLowerCase();
    const mTitle = (m.game_title || m.title || "").toLowerCase();
    const mNormTitle = normalizeString(mTitle);
    const mNormSlug = normalizeString(mSlug);

    return (
      (rawSlug && mSlug === rawSlug) ||
      (cleanTitle && mTitle === cleanTitle) ||
      (mNormTitle.length > 4 && normalizedTitle === mNormTitle) ||
      (mNormSlug.length > 4 && normalizedSlug === mNormSlug)
    );
  });

  matchCache.set(cacheKey, exactResult);
  return exactResult;
}

export function useGameMap(gameTitle?: string, gameSlug?: string) {
  const [map, setMap] = useState<GameMapInfo | undefined>(() => findMatchingMap(gameTitle, gameSlug));
  const [isLoading, setIsLoading] = useState<boolean>(!findMatchingMap(gameTitle, gameSlug));

  useEffect(() => {
    let isMounted = true;

    const matched = findMatchingMap(gameTitle, gameSlug);
    if (matched) {
      setMap(matched);
      setIsLoading(false);
    } else {
      setIsLoading(true);
      loadMapsFromMapGenie()
        .then(() => {
          if (isMounted) {
            setMap(findMatchingMap(gameTitle, gameSlug));
            setIsLoading(false);
          }
        })
        .catch(() => {
          if (isMounted) {setIsLoading(false);}
        });
    }

    const unsub = subscribeMapUpdates(() => {
      if (isMounted) {
        const updated = findMatchingMap(gameTitle, gameSlug);
        if (updated) {
          setMap(updated);
          setIsLoading(false);
        }
      }
    });

    return () => {
      isMounted = false;
      unsub();
    };
  }, [gameTitle, gameSlug]);

  return { map, isLoading };
}

export function useAllGameMaps() {
  const [maps, setMaps] = useState<GameMapInfo[]>(() => mapsCache);
  const [isLoading, setIsLoading] = useState<boolean>(mapsCache.length === 0);

  const refresh = useCallback(async (forceRefresh?: boolean | unknown) => {
    setIsLoading(true);
    try {
      const force = forceRefresh === true;
      const data = await loadMapsFromMapGenie(force, force);
      setMaps([...data]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (mapsCache.length === 0 || !hasLoadedWandCatalog) {refresh();}
    return subscribeMapUpdates(() => setMaps([...mapsCache]));
  }, [refresh]);

  return { maps, isLoading, refresh };
}

export function getLastOpenedMapSlug(gameSlug: string): string | null {
  if (!gameSlug || typeof window === "undefined") {return null;}
  const clean = gameSlug.includes("--") ? gameSlug.split("--")[0] : gameSlug;
  try {
    const direct = localStorage.getItem(`fitrepacks_last_map_${clean}`);
    if (direct) {return direct;}
    for (const [key, aliases] of Object.entries(KNOWN_GAME_ALIASES)) {
      if (key === clean || aliases.includes(clean)) {
        const aliasVal = localStorage.getItem(`fitrepacks_last_map_${key}`);
        if (aliasVal) {return aliasVal;}
        for (const a of aliases) {
          const v = localStorage.getItem(`fitrepacks_last_map_${a}`);
          if (v) {return v;}
        }
      }
    }
    return null;
  } catch (_) {
    return null;
  }
}

export function saveLastOpenedMapSlug(gameSlug: string, mapSlug: string): void {
  if (!gameSlug || !mapSlug || mapSlug === "default" || typeof window === "undefined") {return;}
  const clean = gameSlug.includes("--") ? gameSlug.split("--")[0] : gameSlug;
  try {
    localStorage.setItem(`fitrepacks_last_map_${clean}`, mapSlug);
    for (const [key, aliases] of Object.entries(KNOWN_GAME_ALIASES)) {
      if (key === clean || aliases.includes(clean)) {
        localStorage.setItem(`fitrepacks_last_map_${key}`, mapSlug);
      }
    }
  } catch (_) {}
}

export function resolveCanonicalMapGenieSlug(gameSlug?: string, gameTitle?: string): string {
  if (!gameSlug && !gameTitle) {return "";}
  const raw = (gameSlug || "").includes("--") ? (gameSlug || "").split("--")[0] : (gameSlug || "");
  const clean = raw.toLowerCase().trim();
  const title = (gameTitle || "").toLowerCase().trim();
  const normClean = normalizeString(clean);
  const normTitle = normalizeString(title);

  // 1. Direct key match in KNOWN_GAME_ALIASES
  if (clean && KNOWN_GAME_ALIASES[clean]) {
    return clean;
  }

  // 2. Check matched maps from static or cache
  const matched = findMatchingMap(gameTitle, gameSlug);
  if (matched) {
    const s = matched.game_slug || (matched.slug.includes("--") ? matched.slug.split("--")[0] : matched.slug);
    if (s) {return s;}
  }

  // 3. Check known aliases
  for (const [canonicalKey, aliases] of Object.entries(KNOWN_GAME_ALIASES)) {
    if (
      clean === canonicalKey.toLowerCase() ||
      aliases.includes(clean) ||
      (title && (title === canonicalKey.toLowerCase() || aliases.includes(title)))
    ) {
      return canonicalKey;
    }
    if (
      aliases.some((a) => {
        const normA = normalizeString(a);
        return (normClean && normClean === normA) || (normTitle && normTitle === normA);
      })
    ) {
      return canonicalKey;
    }
  }

  return clean;
}

if (typeof window !== "undefined") {
  loadMapsFromMapGenie().catch(() => {});
}

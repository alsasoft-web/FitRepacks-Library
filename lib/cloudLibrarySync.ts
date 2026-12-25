import { ab } from "./alsabase";
import { addGameToStorage, updateGameInStorage } from "./db";
import type { Game } from "./types";

function parseJson<T>(raw: any, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === "object") return raw as T;
  if (typeof raw === "string" && raw.trim()) {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function normalizeTitle(t: string): string {
  return t.trim().toLowerCase().replace(/\s+/g, " ");
}

const PENDING_CLOUD_DELETES_KEY = "fitrepacks_pending_cloud_deletes_v1";

interface PendingCloudDelete {
  id: string;
  title: string;
  deletedAt: number;
}

function getPendingCloudDeletes(): PendingCloudDelete[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(PENDING_CLOUD_DELETES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePendingCloudDeletes(items: PendingCloudDelete[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(PENDING_CLOUD_DELETES_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

function matchesPendingDelete(
  pending: PendingCloudDelete,
  id: string,
  title: string,
): boolean {
  if (id && pending.id && pending.id === id) return true;
  const normP = normalizeTitle(pending.title || "");
  const normT = normalizeTitle(title || "");
  return Boolean(normP && normT && normP === normT);
}

/** Clear a pending cloud delete when a user explicitly re-adds the game locally. */
export function clearPendingCloudDelete(id: string, title?: string): void {
  const existing = getPendingCloudDeletes();
  if (existing.length === 0) return;
  const filtered = existing.filter(
    (p) => !matchesPendingDelete(p, id, title || ""),
  );
  if (filtered.length !== existing.length) {
    savePendingCloudDeletes(filtered);
  }
}

/**
 * Record a local deletion tombstone and delete matching cloud `user_library` record(s)
 * so deleted/uninstalled games are not pulled back on the next cloud sync.
 */
export function deleteGameFromCloud(game: { id: string; title?: string }): void {
  const title = game.title || "";
  const existing = getPendingCloudDeletes();
  if (!existing.some((p) => matchesPendingDelete(p, game.id, title))) {
    existing.push({ id: game.id, title, deletedAt: Date.now() });
    savePendingCloudDeletes(existing);
  }

  const userId = ab.authStore.isValid ? ab.authStore.model?.id : null;
  if (!userId) return;

  (async () => {
    try {
      const cloudRecords = await ab.collection("user_library").getFullList({
        filter: ab.filter("user = {:uid}", { uid: userId }),
        requestKey: null,
      });
      const normTitle = normalizeTitle(title);
      const matching = cloudRecords.filter((rec: any) => {
        const cid = String(rec.client_game_id || "");
        const recTitle = normalizeTitle(String(rec.title || ""));
        return (
          (cid && cid === game.id) ||
          (normTitle && recTitle && recTitle === normTitle)
        );
      });

      if (matching.length === 0) {
        clearPendingCloudDelete(game.id, title);
        return;
      }

      let allDeleted = true;
      for (const rec of matching) {
        try {
          await ab.collection("user_library").delete(rec.id);
        } catch {
          allDeleted = false;
        }
      }
      if (allDeleted) {
        clearPendingCloudDelete(game.id, title);
      }
    } catch {
      // Keep pending tombstone so next syncCloudLibrary cleans it up
    }
  })();
}

/**
 * Bidirectional sync between local FitRepacks Library games and AlsaBase `user_library`.
 * - Pulls games added on the website into the local desktop library.
 * - Pushes local desktop games to `user_library` so they appear on the website.
 * Returns the updated local Game[] list if any new games were pulled from cloud.
 */
export async function syncCloudLibrary(
  userId: string,
  localGames: Game[],
): Promise<{ games: Game[]; pulledCount: number; pushedCount: number }> {
  const cloudRecords = await ab.collection("user_library").getFullList({
    filter: ab.filter("user = {:uid}", { uid: userId }),
    sort: "-updated",
    requestKey: null,
  });

  const pendingDeletes = getPendingCloudDeletes();
  const resolvedDeleteIndices = new Set<number>();

  const localByClientId = new Map<string, Game>();
  const localByTitle = new Map<string, Game>();
  for (const g of localGames) {
    localByClientId.set(g.id, g);
    localByTitle.set(normalizeTitle(g.title), g);
  }

  const cloudByClientId = new Map<string, any>();
  const cloudByTitle = new Map<string, any>();
  for (const rec of cloudRecords) {
    if (rec.client_game_id) cloudByClientId.set(String(rec.client_game_id), rec);
    if (rec.title) cloudByTitle.set(normalizeTitle(String(rec.title)), rec);
  }

  let updatedLocal = [...localGames];
  let pulledCount = 0;
  let pushedCount = 0;

  // 1. Pull cloud-only games (e.g. added via FitRepacks-Web) into local library
  for (const rec of cloudRecords) {
    const cid = String(rec.client_game_id || "");
    const recTitle = String(rec.title || "");
    const tKey = normalizeTitle(recTitle);

    const pendingIdx = pendingDeletes.findIndex((p) =>
      matchesPendingDelete(p, cid, recTitle),
    );
    if (pendingIdx !== -1) {
      try {
        await ab.collection("user_library").delete(rec.id);
        resolvedDeleteIndices.add(pendingIdx);
      } catch {
        // Keep tombstone until deletion succeeds
      }
      continue;
    }

    const match = (cid && localByClientId.get(cid)) || localByTitle.get(tKey);

    if (!match) {
      const newGame: Game = {
        id: cid || `cloud_${rec.id}`,
        title: String(rec.title || "Untitled Game"),
        exePath: "",
        coverUrl: String(rec.cover_url || ""),
        bannerUrl: String(rec.banner_url || ""),
        igdbId: typeof rec.igdb_id === "number" ? rec.igdb_id : undefined,
        source: String(rec.source || "manual"),
        repackUrl: String(rec.repack_url || ""),
        linkedFitgirlUrl: String(rec.linked_fitgirl_url || ""),
        linkedSteamripUrl: String(rec.linked_steamrip_url || ""),
        repackSize: String(rec.repack_size || ""),
        genres: parseJson<string[]>(rec.genres, []),
        summary: String(rec.summary || ""),
        releaseYear: typeof rec.release_year === "number" ? rec.release_year : undefined,
        developer: String(rec.developer || ""),
        rating: typeof rec.rating === "number" ? rec.rating : undefined,
        playtimeMinutes: Number(rec.playtime_minutes || 0),
        lastPlayed: rec.last_played || undefined,
        dateAdded: rec.created || new Date().toISOString(),
        isFavorite: Boolean(rec.is_favorite),
        isWishlisted: Boolean(rec.is_wishlisted),
        isInstalled: false,
        isCompleted: Boolean(rec.is_completed),
        notes: String(rec.notes || ""),
        mirrorGroups: parseJson(rec.mirror_groups, []),
        gameUpdates: parseJson(rec.game_updates, []),
      };
      updatedLocal = addGameToStorage(newGame);
      pulledCount++;
    } else {
      // Sync flags like favorite / wishlisted / completed / notes if cloud is newer
      const cloudTime = new Date(rec.updated || 0).getTime();
      const localTime = new Date(match.lastPlayed || match.dateAdded || 0).getTime();
      if (cloudTime > localTime) {
        const merged: Game = {
          ...match,
          isFavorite: Boolean(rec.is_favorite),
          isWishlisted: Boolean(rec.is_wishlisted),
          isCompleted: Boolean(rec.is_completed),
          notes: rec.notes ? String(rec.notes) : match.notes,
        };
        updatedLocal = updateGameInStorage(merged);
      }
    }
  }

  if (pendingDeletes.length > 0) {
    const remainingDeletes = pendingDeletes.filter(
      (p, idx) =>
        !resolvedDeleteIndices.has(idx) &&
        cloudRecords.some((rec: any) =>
          matchesPendingDelete(
            p,
            String(rec.client_game_id || ""),
            String(rec.title || ""),
          ),
        ),
    );
    savePendingCloudDeletes(remainingDeletes);
  }

  // 2. Push local-only games to cloud
  for (const g of localGames) {
    const tKey = normalizeTitle(g.title);
    const existing = cloudByClientId.get(g.id) || cloudByTitle.get(tKey);
    const payload = {
      user: userId,
      client_game_id: g.id,
      title: g.title,
      cover_url: g.coverUrl || "",
      banner_url: g.bannerUrl || "",
      igdb_id: g.igdbId || null,
      source: g.source || "manual",
      repack_url: g.repackUrl || "",
      linked_fitgirl_url: g.linkedFitgirlUrl || "",
      linked_steamrip_url: g.linkedSteamripUrl || "",
      repack_size: g.repackSize || "",
      genres: g.genres || [],
      summary: g.summary || "",
      release_year: g.releaseYear || null,
      developer: g.developer || "",
      rating: g.rating || null,
      playtime_minutes: g.playtimeMinutes || 0,
      last_played: g.lastPlayed || "",
      is_favorite: Boolean(g.isFavorite),
      is_wishlisted: Boolean(g.isWishlisted),
      is_completed: Boolean(g.isCompleted),
      is_installed_pc: Boolean(g.isInstalled),
      notes: g.notes || "",
    };

    if (!existing) {
      await ab.collection("user_library").create(payload).catch(() => {});
      pushedCount++;
    } else if (existing.is_installed_pc !== Boolean(g.isInstalled) || existing.playtime_minutes !== (g.playtimeMinutes || 0)) {
      await ab.collection("user_library").update(existing.id, {
        is_installed_pc: Boolean(g.isInstalled),
        playtime_minutes: g.playtimeMinutes || 0,
        last_played: g.lastPlayed || existing.last_played,
      }).catch(() => {});
    }
  }

  return { games: updatedLocal, pulledCount, pushedCount };
}

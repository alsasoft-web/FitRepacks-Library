import { ab } from "./alsabase";
import {
  getNotificationSettings,
  getRepackNotificationsEnabled,
  getStoredGames,
  updateGameInStorage,
  isIgnoredRepackTitle,
  normalizeGameTitle,
  getAppSetting,
  saveAppSetting,
} from "./db";
import {
  sendDesktopNotification,
  requestNotificationPermission,
} from "./notification";
import { Game } from "./types";
import { evaluateGameUpdateStatus } from "./gameLinker";
import {
  detectGameExeLastModified,
} from "./versionDetector";

let isSubscribed = false;
let subscribePromise: Promise<() => void> | null = null;

// Persistent de-duplication cache to prevent duplicate notifications across events & restarts
const NOTIF_DEDUPE_STORAGE_KEY = "fitrepacks_recent_notifications_v1";
const DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours dedupe window

function loadRecentNotifications(): Map<string, number> {
  const map = new Map<string, number>();
  if (typeof window === "undefined") return map;
  try {
    const raw = localStorage.getItem(NOTIF_DEDUPE_STORAGE_KEY);
    if (!raw) return map;
    const parsed = JSON.parse(raw);
    const now = Date.now();
    if (parsed && typeof parsed === "object") {
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === "number" && now - v < DEDUPE_WINDOW_MS) {
          map.set(k, v);
        }
      }
    }
  } catch (_) {}
  return map;
}

const recentNotifications = loadRecentNotifications();

// Cache to track the latest release content signature of games to detect real game updates vs ranking/metadata changes
const knownReleaseSignatures = new Map<string, string>();

function getReleaseSignature(record: any): string {
  const title = String(record.title || "").trim();
  const size = String(record.repack_size || "").trim();
  const postDate = String(record.post_date || "").trim();
  const mirrorGroups =
    typeof record.mirror_groups === "string"
      ? record.mirror_groups
      : JSON.stringify(record.mirror_groups || []);
  const gameUpdates =
    typeof record.game_updates === "string"
      ? record.game_updates
      : JSON.stringify(record.game_updates || []);

  return `${title}|${size}|${postDate}|${mirrorGroups}|${gameUpdates}`;
}

function isGameReleaseUpdate(
  record: any,
  gameKey: string,
  action: string,
): boolean {
  const currentSignature = getReleaseSignature(record);
  const previousSignature = knownReleaseSignatures.get(gameKey);

  // Store the updated signature
  knownReleaseSignatures.set(gameKey, currentSignature);

  if (knownReleaseSignatures.size > 3000) {
    const keysToDelete = Array.from(knownReleaseSignatures.keys()).slice(
      0,
      500,
    );
    for (const k of keysToDelete) {
      knownReleaseSignatures.delete(k);
    }
  }

  if (action === "create") {
    return true;
  }

  // If we have seen this game before and its release signature didn't change (e.g. only popular ranking changed), do not notify
  if (previousSignature && previousSignature === currentSignature) {
    return false;
  }

  return true;
}

/**
 * Determine the origin/source of a game in library
 */
function getGameSource(
  game: Game,
): "fitgirl" | "steamrip" | "manual" | "unknown" {
  if (game.source) {
    const s = game.source.toLowerCase();
    if (s.includes("steamrip")) {return "steamrip";}
    if (s.includes("fitgirl")) {return "fitgirl";}
    if (s.includes("manual") || s.includes("imported")) {return "manual";}
  }
  if (game.tags && Array.isArray(game.tags)) {
    for (const tag of game.tags) {
      const lower = tag.toLowerCase();
      if (lower === "steamrip" || lower.includes("steamrip")) {return "steamrip";}
      if (lower === "fitgirl" || lower.includes("fitgirl")) {return "fitgirl";}
      if (lower === "manual" || lower === "imported") {return "manual";}
    }
  }
  if (game.id && game.id.startsWith("repack-")) {
    if (game.id.includes("steamrip")) {return "steamrip";}
    return "fitgirl";
  }
  return "unknown";
}

/**
 * Extract version string from post title
 */
function extractVersion(title: string): string | undefined {
  const match = title.match(
    /\b(v\d+(\.\d+)+[a-z0-9_]*|\bv\d+\b|Build\s*\d+|v\d{4}\.\d{2}\.\d{2})\b/i,
  );
  return match ? match[0] : undefined;
}

/**
 * Match an incoming repack/game record with a library game
 * STRICT RULE: Must match source! If added from fitgirl, only fitgirl update matches.
 */
function findMatchingLibraryGame(
  record: any,
  source: string,
  games: Game[],
): Game | null {
  if (!games || games.length === 0) {return null;}

  const recordId = String(record.id || record.repack_id || "").trim();
  const recordTitle = String(record.title || "").trim();
  const normRecordTitle = normalizeGameTitle(recordTitle);

  for (const g of games) {
    const gameSource = getGameSource(g);

    // If game has a known source, it must match incoming source
    if (gameSource === "fitgirl" && source !== "fitgirl") {
      continue; // Strictly ignore steamrip updates for fitgirl games
    }
    if (gameSource === "steamrip" && source !== "steamrip") {
      continue; // Strictly ignore fitgirl updates for steamrip games
    }

    // Direct ID match
    if (recordId) {
      if (
        g.id === `repack-${recordId}` ||
        g.id === recordId ||
        g.id === `steamrip-${recordId}` ||
        g.id === `fitgirl-${recordId}`
      ) {
        return g;
      }
    }

    // Normalized title match (exact)
    const normGameTitle = normalizeGameTitle(g.title);
    if (normGameTitle && normRecordTitle && normGameTitle === normRecordTitle) {
      return g;
    }
  }

  return null;
}

interface PendingRepackNotification {
  action: "create" | "update";
  title: string;
  source: string;
  repackSize?: string;
  originalSize?: string;
  coverUrl?: string;
}

let pendingBatch: PendingRepackNotification[] = [];
let batchTimer: ReturnType<typeof setTimeout> | null = null;
let batchStartTime: number | null = null;

const BATCH_DEBOUNCE_MS = 1500; // Wait 1.5s after the last event to group incoming updates
const BATCH_MAX_WAIT_MS = 4000; // Max wait of 4s before forcing flush during continuous stream

function persistRecentNotifications(): void {
  if (typeof window === "undefined") return;
  try {
    const obj: Record<string, number> = {};
    for (const [k, v] of recentNotifications.entries()) {
      obj[k] = v;
    }
    localStorage.setItem(NOTIF_DEDUPE_STORAGE_KEY, JSON.stringify(obj));
  } catch (_) {}
}

function isDuplicate(key: string): boolean {
  const now = Date.now();
  const lastTime = recentNotifications.get(key);
  if (lastTime && now - lastTime < DEDUPE_WINDOW_MS) {
    return true;
  }

  recentNotifications.set(key, now);

  // Clean old keys if map grows large
  if (recentNotifications.size > 200) {
    for (const [k, v] of recentNotifications.entries()) {
      if (now - v > DEDUPE_WINDOW_MS) {
        recentNotifications.delete(k);
      }
    }
  }
  persistRecentNotifications();
  return false;
}

function cleanNotificationTitle(raw: string): string {
  let cleaned = (raw || "Unknown Game")
    // Strip version / build / DLC suffixes commonly appended by FitGirl & SteamRIP
    .replace(/\s*[–—-]\s*v\d[\s\S]*$/i, "")
    .replace(/\s*\+\s*\d+\s*DLCs?[\s\S]*$/i, "")
    .replace(/\s*\+\s*All\s+DLCs?[\s\S]*$/i, "")
    .replace(/\s*[[(](?:Build|v\d|Repack|Free Download)[^\])]*[\])]/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (cleaned.length > 52) {
    cleaned = `${cleaned.slice(0, 49).trimEnd()}...`;
  }
  return cleaned || raw;
}

/**
 * Flush accumulated notifications. If 1 or 2, sends individually.
 * If more than 2, sends a single aggregated summary notification.
 */
async function flushNotificationBatch(): Promise<void> {
  if (batchTimer) {
    clearTimeout(batchTimer);
    batchTimer = null;
  }
  batchStartTime = null;

  const batch = [...pendingBatch];
  pendingBatch = [];

  if (batch.length === 0) {return;}

  try {
    if (batch.length <= 2) {
      // 1 or 2 notifications: send individually
      for (const item of batch) {
        const isUpdate = item.action === "update";
        const shortTitle = cleanNotificationTitle(item.title);
        const sourceLabel = item.source === "steamrip" ? "SteamRIP" : "FitGirl";

        const notificationTitle = isUpdate
          ? `${sourceLabel} Update: ${shortTitle}`
          : `New on ${sourceLabel}: ${shortTitle}`;

        const details: string[] = [];
        if (item.repackSize) {details.push(item.repackSize);}
        details.push(isUpdate ? "Update available" : "Ready to download");
        const bodyText = details.join(" • ");

        await sendDesktopNotification({
          title: notificationTitle,
          body: bodyText,
          image: item.coverUrl,
        });
      }
    } else {
      // More than 2 notifications: consolidate into a single summary notification
      const newGames = batch.filter((item) => item.action === "create");
      const updatedGames = batch.filter((item) => item.action === "update");

      const newCount = newGames.length;
      const updateCount = updatedGames.length;

      let summaryBody = "";
      if (newCount > 0 && updateCount > 0) {
        summaryBody = `${newCount} new, ${updateCount} updated`;
      } else if (newCount > 0) {
        summaryBody = `${newCount} new games available`;
      } else {
        summaryBody = `${updateCount} games updated`;
      }

      // Add preview of game titles
      const sampleTitles = batch.slice(0, 3).map((item) => cleanNotificationTitle(item.title));
      const remainingCount = batch.length - sampleTitles.length;
      const previewText =
        `\n• ${sampleTitles.join("\n• ")}${remainingCount > 0 ? `\n...and ${remainingCount} more` : ""}`;

      await sendDesktopNotification({
        title: "FitRepacks Library Updates",
        body: `${summaryBody}${previewText}`,
        image: batch.find((item) => item.coverUrl)?.coverUrl,
      });
    }
  } catch (err) {
    console.error("Failed to send notification batch:", err);
  }
}

function isRepackSubscriptionActive(): boolean {
  return isSubscribed;
}

/**
 * Handle new game/repack created or updated event from AlsaBase (FitGirl or SteamRIP)
 */
async function handleRepackEvent(
  e: { action: string; record: any },
  forcedSource?: "fitgirl" | "steamrip",
) {
  if (process.env.NODE_ENV === "development") {
    console.log("[handleRepackEvent] Event received:", e);
  }

  if (!e || (e.action !== "create" && e.action !== "update") || !e.record)
    {return;}

  const record = e.record;
  const title = String(record.title || "").trim();

  if (!title || isIgnoredRepackTitle(title)) {
    return;
  }

  const source =
    forcedSource ||
    record.source ||
    (record.collectionName === "steamrip" ? "steamrip" : "fitgirl");

  const isTestNotification =
    record.is_test === true ||
    title.toLowerCase().startsWith("[test]") ||
    title.toLowerCase().includes("[dev test]");

  const isDev =
    process.env.NODE_ENV === "development" ||
    (typeof window !== "undefined" &&
      (window.location.hostname === "localhost" ||
        window.location.hostname === "127.0.0.1" ||
        window.location.port === "3000" ||
        window.location.port === "1420"));

  console.log("[handleRepackEvent] Context:", {
    title,
    source,
    isTestNotification,
    isDev,
    nodeEnv: process.env.NODE_ENV,
  });

  // In production mode, completely ignore test posts
  if (isTestNotification && !isDev) {
    console.log(
      "[handleRepackEvent] Ignored test notification in production mode",
    );
    return;
  }

  // In development mode, immediately show a test notification
  if (isTestNotification) {
    const sourceName = source === "steamrip" ? "SteamRIP" : "FitGirl Repacks";
    console.log("[handleRepackEvent] Triggering test notification for:", title);
    await sendDesktopNotification({
      title: `[DEV TEST] ${sourceName} Test Insert`,
      body: `${title} (${record.repack_size || "N/A"}) was successfully inserted!`,
      image: record.cover_url,
    });
    return;
  }

  // 1. Notify UI components that a repack/game was published or updated immediately
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("fitrepacks-repack-created", {
        detail: { record, source, action: e.action },
      }),
    );
  }

  // 2. Load current Notification Settings
  const notifSettings = getNotificationSettings();

  // 3. Check if this record matches any game in user's library (with strict source matching)
  const storedGames = getStoredGames();
  const matchedLibraryGame = findMatchingLibraryGame(
    record,
    source,
    storedGames,
  );

  if (matchedLibraryGame) {
    const version = extractVersion(title);
    const cleanUrl = record.url
      ? String(record.url)
          .replace(/-repack-updated\/?$/i, "/")
          .replace(/-updated\/?$/i, "/")
      : undefined;

    // Parse incoming mirror groups and game updates
    let newMirrors: any[] = [];
    if (Array.isArray(record.mirror_groups)) {
      newMirrors = record.mirror_groups;
    } else if (
      typeof record.mirror_groups === "string" &&
      record.mirror_groups
    ) {
      try {
        newMirrors = JSON.parse(record.mirror_groups);
      } catch (_) {}
    }

    let newUpdates: any[] = [];
    if (Array.isArray(record.game_updates)) {
      newUpdates = record.game_updates;
    } else if (typeof record.game_updates === "string" && record.game_updates) {
      try {
        newUpdates = JSON.parse(record.game_updates);
      } catch (_) {}
    }

    // Merge mirror groups into matchedLibraryGame
    const existingMirrors = matchedLibraryGame.mirrorGroups || [];
    const mergedMirrors = [...existingMirrors];
    for (const group of newMirrors) {
      const idx = mergedMirrors.findIndex((m) => m.category === group.category);
      if (idx >= 0) {
        mergedMirrors[idx] = group;
      } else {
        mergedMirrors.push(group);
      }
    }

    // Merge game updates into matchedLibraryGame
    const existingUpdates = matchedLibraryGame.gameUpdates || [];
    const mergedUpdates = [...existingUpdates];
    for (const u of newUpdates) {
      const idx = mergedUpdates.findIndex((x) => x.url === u.url);
      if (idx >= 0) {
        mergedUpdates[idx] = u;
      } else {
        mergedUpdates.push(u);
      }
    }

    matchedLibraryGame.mirrorGroups =
      mergedMirrors.length > 0
        ? mergedMirrors
        : matchedLibraryGame.mirrorGroups;
    matchedLibraryGame.gameUpdates =
      mergedUpdates.length > 0 ? mergedUpdates : matchedLibraryGame.gameUpdates;
    if (cleanUrl) {matchedLibraryGame.repackUrl = cleanUrl;}
    if (record.repack_size) {matchedLibraryGame.repackSize = record.repack_size;}

    const resolvedVersion =
      (typeof record.current_version === "string" && record.current_version.trim()) ||
      version;

    if (source === "fitgirl") {
      if (cleanUrl) {matchedLibraryGame.linkedFitgirlUrl = cleanUrl;}
      if (record.post_date)
        {matchedLibraryGame.fitgirlUploadDate = record.post_date;}
      if (resolvedVersion) {matchedLibraryGame.fitgirlVersion = resolvedVersion;}
    } else if (source === "steamrip") {
      if (cleanUrl) {matchedLibraryGame.linkedSteamripUrl = cleanUrl;}
      if (record.post_date)
        {matchedLibraryGame.steamripUploadDate = record.post_date;}
      if (resolvedVersion) {matchedLibraryGame.steamripVersion = resolvedVersion;}
    }

    if (record.steam_id && !matchedLibraryGame.steamId) {
      matchedLibraryGame.steamId = Number(record.steam_id) || undefined;
    }
    if (record.release_type && !matchedLibraryGame.releaseType) {
      matchedLibraryGame.releaseType = record.release_type;
    }
    if (record.is_hypervisor && !matchedLibraryGame.isHypervisor) {
      matchedLibraryGame.isHypervisor = true;
    }

    // Ensure installedLastModified is populated when exePath exists
    if (matchedLibraryGame.exePath && !matchedLibraryGame.installedLastModified) {
      const lastMod = await detectGameExeLastModified(matchedLibraryGame.exePath);
      if (lastMod) {
        matchedLibraryGame.installedLastModified = lastMod.toISOString();
      }
    }

    const evaluated = evaluateGameUpdateStatus(matchedLibraryGame);
    matchedLibraryGame.hasUpdate = evaluated.hasUpdate;
    matchedLibraryGame.updateInfo = evaluated.updateInfo;
    const isRealUpdate = Boolean(evaluated.hasUpdate);

    updateGameInStorage(matchedLibraryGame);

    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("fitrepacks-games-updated"));
    }

    // Check if notifications are enabled for library game updates
    if (
      isRealUpdate &&
      notifSettings.masterEnabled &&
      notifSettings.libraryGameUpdates
    ) {
      const dedupeKey = `lib_update_${source}_${matchedLibraryGame.id}_${record.id || record.repack_id}`;
      if (!isDuplicate(dedupeKey)) {
        const sourceName =
          source === "steamrip" ? "SteamRIP" : "FitGirl Repacks";
        const verStr = version ? ` (${version})` : "";
        await sendDesktopNotification({
          title: `Library Game Updated: ${matchedLibraryGame.title}`,
          body: `${matchedLibraryGame.title}${verStr} has a new update available on ${sourceName}!`,
          image: matchedLibraryGame.coverUrl || record.cover_url,
        });
      }
    }
    // Library update handled
    return;
  }

  // 4. If not a library game, check general notification settings
  if (!notifSettings.masterEnabled) {
    return;
  }
  if (source === "fitgirl" && !notifSettings.fitgirlNotifications) {
    return;
  }
  if (source === "steamrip" && !notifSettings.steamripNotifications) {
    return;
  }

  // 5. For updates only, skip notifications for historical entries (> 7 days)
  if (e.action === "update" && record.post_date) {
    const postTime = new Date(record.post_date).getTime();
    if (!isNaN(postTime)) {
      const postAgeMs = Date.now() - postTime;
      const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
      if (postAgeMs > SEVEN_DAYS_MS) {
        return;
      }
    }
  }

    // 6. De-duplicate identical releases across create/update events & restarts
  const dedupeKey = `${source}_${record.slug || record.id || record.repack_id}_${getReleaseSignature(record)}`;
  if (isDuplicate(dedupeKey)) {
    return;
  }

  // 7. Skip if release signature is unchanged (for updates)
  const gameKey = `${source}_${record.slug || record.id || record.repack_id}`;
  if (
    e.action === "update" &&
    !isGameReleaseUpdate(record, gameKey, e.action)
  ) {
    return;
  }

  // 8. Add to batch queue and schedule flush
  const coverUrl =
    typeof record.images === "object" && record.images?.cover_url
      ? record.images.cover_url
      : typeof record.images === "string"
        ? (() => {
            try {
              return JSON.parse(record.images)?.cover_url || "";
            } catch {
              return "";
            }
          })()
        : record.cover_url;

  pendingBatch.push({
    action: e.action as "create" | "update",
    title,
    source,
    repackSize: record.repack_size,
    originalSize: record.original_size,
    coverUrl,
  });

  const now = Date.now();
  if (!batchStartTime) {
    batchStartTime = now;
  }

  if (batchTimer) {
    clearTimeout(batchTimer);
  }

  const elapsed = now - batchStartTime;
  const delay = elapsed >= BATCH_MAX_WAIT_MS ? 0 : BATCH_DEBOUNCE_MS;

  batchTimer = setTimeout(() => {
    flushNotificationBatch().catch((err) =>
      console.error("Error flushing notification batch:", err),
    );
  }, delay);
}

let pollingTimer: ReturnType<typeof setInterval> | null = null;
let isCheckingNewReleases = false;

/**
 * Proactively check for new releases that arrived while app was closed or between realtime events
 */
export async function checkAndNotifyNewReleases(): Promise<void> {
  if (typeof window === "undefined" || isCheckingNewReleases) {return;}
  isCheckingNewReleases = true;

  const notifSettings = getNotificationSettings();
  if (!notifSettings.masterEnabled) {
    isCheckingNewReleases = false;
    return;
  }

  try {
    // 1. FitGirl repacks check
    if (notifSettings.fitgirlNotifications) {
      const storedLastChecked =
        (await getAppSetting("last_notified_repack_fitgirl")) ||
        localStorage.getItem("fitrepacks_last_notified_fitgirl");

      if (!storedLastChecked) {
        // Anchor to latest repack date to prevent retroactive notification spam on first run
        const latest = await ab.collection("fitgirl_posts").getList(1, 1, {
          sort: "-post_date",
          requestKey: null,
          autoCancel: false,
        }).catch(() => null);
        if (latest?.items && latest.items[0]?.post_date) {
          const anchor = String(latest.items[0].post_date);
          await saveAppSetting("last_notified_repack_fitgirl", anchor);
          localStorage.setItem("fitrepacks_last_notified_fitgirl", anchor);
        }
      } else {
        const markTime = new Date(storedLastChecked).getTime();
        if (!isNaN(markTime)) {
          const isoDate = new Date(markTime).toISOString().replace("T", " ").slice(0, 19);
          const newer = await ab.collection("fitgirl_posts").getList(1, 25, {
            filter: `post_date > "${isoDate}"`,
            sort: "+post_date",
            requestKey: null,
            autoCancel: false,
          }).catch(() => null);

          if (newer?.items && newer.items.length > 0) {
            let maxDate = storedLastChecked;
            for (const item of newer.items) {
              await handleRepackEvent({ action: "create", record: item }, "fitgirl");
              if (item.post_date && item.post_date > maxDate) {
                maxDate = String(item.post_date);
              }
            }
            await saveAppSetting("last_notified_repack_fitgirl", maxDate);
            localStorage.setItem("fitrepacks_last_notified_fitgirl", maxDate);
          }
        }
      }
    }

    // 2. SteamRIP repacks check
    if (notifSettings.steamripNotifications) {
      const storedLastChecked =
        (await getAppSetting("last_notified_repack_steamrip")) ||
        localStorage.getItem("fitrepacks_last_notified_steamrip");

      if (!storedLastChecked) {
        const latest = await ab.collection("steamrip").getList(1, 1, {
          sort: "-post_date",
          requestKey: null,
          autoCancel: false,
        }).catch(() => null);
        if (latest?.items && latest.items[0]?.post_date) {
          const anchor = String(latest.items[0].post_date);
          await saveAppSetting("last_notified_repack_steamrip", anchor);
          localStorage.setItem("fitrepacks_last_notified_steamrip", anchor);
        }
      } else {
        const markTime = new Date(storedLastChecked).getTime();
        if (!isNaN(markTime)) {
          const isoDate = new Date(markTime).toISOString().replace("T", " ").slice(0, 19);
          const newer = await ab.collection("steamrip").getList(1, 25, {
            filter: `post_date > "${isoDate}"`,
            sort: "+post_date",
            requestKey: null,
            autoCancel: false,
          }).catch(() => null);

          if (newer?.items && newer.items.length > 0) {
            let maxDate = storedLastChecked;
            for (const item of newer.items) {
              await handleRepackEvent({ action: "create", record: item }, "steamrip");
              if (item.post_date && item.post_date > maxDate) {
                maxDate = String(item.post_date);
              }
            }
            await saveAppSetting("last_notified_repack_steamrip", maxDate);
            localStorage.setItem("fitrepacks_last_notified_steamrip", maxDate);
          }
        }
      }
    }
  } catch (err) {
    console.warn("[RepackSubscription] Error checking for new releases:", err);
  } finally {
    isCheckingNewReleases = false;
  }
}

/**
 * Initialize AlsaBase realtime subscriptions for both 'repacks' and 'steamrip' collections
 */
export async function initRepackSubscription(): Promise<() => void> {
  if (typeof window === "undefined") {return () => {};}
  if (isSubscribed) {return unsubscribeRepackSubscription;}
  if (subscribePromise) {return subscribePromise;}

  subscribePromise = (async () => {
    try {
      // Clean up any existing listeners first
      await ab.collection("fitgirl_posts").unsubscribe().catch(() => {});
      await ab.collection("steamrip").unsubscribe().catch(() => {});
      await ab.realtime.unsubscribe("fitgirl_posts").catch(() => {});
      await ab.realtime.unsubscribe("steamrip").catch(() => {});

      // Proactively request notification permission on startup if notifications are enabled
      if (getRepackNotificationsEnabled()) {
        requestNotificationPermission().catch(() => {});
      }

      // In AlsaBase SDK, passing callback as first argument subscribes to collection topic directly ("fitgirl_posts")
      await ab
        .collection("fitgirl_posts")
        .subscribe((e) => handleRepackEvent(e, "fitgirl"))
        .catch(() => {});

      await ab
        .collection("steamrip")
        .subscribe((e) => handleRepackEvent(e, "steamrip"))
        .catch(() => {});

      // Also subscribe directly to realtime topics to ensure full coverage
      await ab.realtime
        .subscribe("fitgirl_posts", (e) => handleRepackEvent(e, "fitgirl"))
        .catch(() => {});
      await ab.realtime
        .subscribe("steamrip", (e) => handleRepackEvent(e, "steamrip"))
        .catch(() => {});

      isSubscribed = true;
      console.log(
        "[AlsaBase] Successfully subscribed to 'repacks' and 'steamrip' realtime events.",
      );

      // Trigger initial release check after a brief grace period (3s) to catch any releases while app was closed
      setTimeout(() => {
        checkAndNotifyNewReleases().catch(() => {});
      }, 3000);

      // Schedule periodic catch-up poll every 15 minutes while app is running / in tray
      if (!pollingTimer) {
        pollingTimer = setInterval(() => {
          checkAndNotifyNewReleases().catch(() => {});
        }, 15 * 60 * 1000);
      }
    } catch (err) {
      console.error("[AlsaBase] Failed to subscribe to collections:", err);
    } finally {
      subscribePromise = null;
    }

    return unsubscribeRepackSubscription;
  })();

  return subscribePromise;
}

/**
 * Unsubscribe from AlsaBase realtime events
 */
export async function unsubscribeRepackSubscription(): Promise<void> {
  try {
    if (batchTimer) {
      clearTimeout(batchTimer);
      batchTimer = null;
      pendingBatch = [];
      batchStartTime = null;
    }

    if (pollingTimer) {
      clearInterval(pollingTimer);
      pollingTimer = null;
    }

    await ab.collection("fitgirl_posts").unsubscribe().catch(() => {});
    await ab.collection("steamrip").unsubscribe().catch(() => {});
    await ab.realtime.unsubscribe("fitgirl_posts").catch(() => {});
    await ab.realtime.unsubscribe("steamrip").catch(() => {});

    isSubscribed = false;
    subscribePromise = null;
    console.log(
      "[AlsaBase] Unsubscribed from 'repacks' and 'steamrip' collections.",
    );
  } catch (err) {
    console.error("[AlsaBase] Failed to unsubscribe:", err);
  }
}

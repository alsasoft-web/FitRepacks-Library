import { create } from "zustand";
import { persist, createJSONStorage, StateStorage } from "zustand/middleware";

import { getAppSetting, saveAppSetting, getDefaultDownloadDir, getTorrentSettings } from "./db";

const pendingSaves = new Map<string, string>();
let saveTimeout: ReturnType<typeof setTimeout> | null = null;

async function flushPendingSaves(): Promise<void> {
  if (pendingSaves.size === 0) {return;}
  const entries = Array.from(pendingSaves.entries());
  pendingSaves.clear();
  for (const [key, val] of entries) {
    try {
      await saveAppSetting(key, val);
    } catch (_) {}
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", () => {
    void flushPendingSaves();
  });
}

const sqliteStorage: StateStorage = {
  getItem: async (name: string): Promise<string | null> => {
    if (pendingSaves.has(name)) {
      return pendingSaves.get(name)!;
    }
    return await getAppSetting(name);
  },
  setItem: async (name: string, value: string): Promise<void> => {
    pendingSaves.set(name, value);
    if (saveTimeout) {clearTimeout(saveTimeout);}
    saveTimeout = setTimeout(flushPendingSaves, 1000);
  },
  removeItem: async (name: string): Promise<void> => {
    pendingSaves.delete(name);
    try {
      await saveAppSetting(name, "");
    } catch (_) {}
  },
};

export interface QueuedFile {
  id: string;
  name: string;
  url: string; // original link
  directUrl?: string;
  size: string;
  bytes?: number;
  downloadedBytes?: number;
  downloadedFormatted?: string;
  progressPercent?: number;
  status:
    | "pending"
    | "resolving"
    | "downloading"
    | "paused"
    | "completed"
    | "failed"
    | "skipped"
    | "checking";
  isOptional: boolean;
  isSelected: boolean;
  order: number;
}

export interface QueuedGame {
  id: string;
  title: string;
  coverUrl: string;
  source: string;
  addedAt: string;
  files: QueuedFile[];
  status: "downloading" | "paused" | "completed" | "error";
}

export interface MagnetDownloadItem {
  id: string;
  infoHash?: string;
  title: string;
  progress: number;
  speed: string;
  uploadSpeed?: string;
  eta: string;
  size: string;
  downloaded: string;
  status:
    | "downloading"
    | "paused"
    | "queued"
    | "completed"
    | "error"
    | "checking";
  magnetUrl?: string;
  downloadDir?: string;
  coverUrl?: string;
  addedAt: string;
  files?: QueuedFile[];
  peers?: number;
  kind?: "torrent" | "direct";
  directUrl?: string;
  destPath?: string;
  error?: string;
  speedBytes?: number;
}

export function extractHashFromMagnet(url?: string): string {
  if (!url) {return "";}
  const match = url.match(/xt=urn:btih:([a-zA-Z0-9]+)/i);
  return match ? match[1].toLowerCase() : "";
}

function normalizeTitleForMatch(title?: string): string {
  if (!title) {return "";}
  return title
    .replace(/\[.*?\]|\(.*?\)/g, " ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

export function findDownloadForGame(
  game: {
    title?: string;
    fitgirlTitle?: string;
    steamripTitle?: string;
    magnetLink?: string;
    magnetLinks?: string[];
  } | null | undefined,
  magnetDownloads: MagnetDownloadItem[],
): MagnetDownloadItem | undefined {
  if (!game || magnetDownloads.length === 0) {return undefined;}

  const gameHashes = new Set<string>();
  const allMagnets = [
    ...(game.magnetLink ? [game.magnetLink] : []),
    ...(game.magnetLinks || []),
  ];
  for (const m of allMagnets) {
    const h = extractHashFromMagnet(m);
    if (h) {gameHashes.add(h);}
  }

  const gameTitles = [game.title, game.fitgirlTitle, game.steamripTitle]
    .map(normalizeTitleForMatch)
    .filter(Boolean);

  let completedMatch: MagnetDownloadItem | undefined;
  for (const dl of magnetDownloads) {
    const dlHash = (
      dl.infoHash || extractHashFromMagnet(dl.magnetUrl)
    )?.toLowerCase();
    const hashMatches = Boolean(dlHash && gameHashes.has(dlHash));
    const dlNormTitle = normalizeTitleForMatch(dl.title);
    const titleMatches = Boolean(
      dlNormTitle &&
        gameTitles.some(
          (gt) => gt === dlNormTitle || (gt.length >= 6 && dlNormTitle.startsWith(gt)),
        ),
    );

    if (hashMatches || titleMatches) {
      if (dl.status !== "completed") {
        return dl;
      }
      if (!completedMatch) {
        completedMatch = dl;
      }
    }
  }
  return completedMatch;
}

export function isTorrentAlreadyInQueue(
  downloads: MagnetDownloadItem[],
  item: { infoHash?: string; magnetUrl?: string; title?: string },
): MagnetDownloadItem | undefined {
  const itemHash = (item.infoHash || extractHashFromMagnet(item.magnetUrl))?.toLowerCase().trim();
  const itemTitle = item.title?.trim().toLowerCase();
  const itemUrl = item.magnetUrl?.trim().toLowerCase();

  return downloads.find((d) => {
    const dHash = (d.infoHash || extractHashFromMagnet(d.magnetUrl))?.toLowerCase().trim();
    if (itemHash && dHash && itemHash === dHash) {
      return true;
    }
    if (itemUrl && d.magnetUrl && itemUrl === d.magnetUrl.trim().toLowerCase()) {
      return true;
    }
    if (itemTitle && d.title && itemTitle === d.title.trim().toLowerCase()) {
      return true;
    }
    return false;
  });
}

interface LiveAggregateStats {
  totalDownSpeed: string;
  totalUpSpeed: string;
  totalDownBytes: number;
  totalUpBytes: number;
  activeCount: number;
}

interface DownloadQueueState {
  queuedGames: QueuedGame[];
  magnetDownloads: MagnetDownloadItem[];
  aggregateStats: LiveAggregateStats;
  addGameToQueue: (game: Omit<QueuedGame, "addedAt">) => void;
  removeGameFromQueue: (gameId: string) => void;
  toggleFileSelection: (gameId: string, fileId: string) => void;
  moveFileOrder: (
    gameId: string,
    fileId: string,
    direction: "up" | "down",
  ) => void;
  updateFileStatus: (
    gameId: string,
    fileId: string,
    status: QueuedFile["status"],
    directUrl?: string,
  ) => void;
  toggleGamePause: (gameId: string) => void;
  addMagnetDownload: (item: {
    title: string;
    magnetUrl: string;
    size?: string;
    downloadDir?: string;
    coverUrl?: string;
    files?: QueuedFile[];
    infoHash?: string;
  }) => string;
  removeMagnetDownload: (id: string) => void;
  toggleMagnetPause: (id: string) => void;
  toggleMagnetFileSelection: (downloadId: string, fileId: string) => void;
  syncFromLiveStats: (stats: {
    total_down_speed_formatted: string;
    total_up_speed_formatted: string;
    total_down_speed_bytes: number;
    total_up_speed_bytes: number;
    active_downloads_count: number;
    torrents: Array<{
      info_hash: string;
      name: string;
      progress_percent: number;
      download_speed_bytes?: number;
      download_speed_formatted: string;
      upload_speed_formatted: string;
      downloaded_bytes?: number;
      total_bytes?: number;
      downloaded_formatted: string;
      total_formatted: string;
      status: string;
      eta: string;
      peers: number;
      file_progress_bytes?: number[];
      files?: Array<{
        name: string;
        path: string;
        bytes: number;
        size: string;
        included: boolean;
      }>;
    }>;
  }) => void;
}

function getMaxActiveDownloads(): number {
  const configured = getTorrentSettings().maxActiveDownloads;
  return typeof configured === "number" && configured > 0 ? configured : 1;
}

export function getSelectedFileIndices(files?: QueuedFile[]): number[] | null {
  if (!files || files.length === 0) {return null;}
  const selectedIndices: number[] = [];
  files.forEach((f, idx) => {
    if (f.isSelected) {selectedIndices.push(idx);}
  });
  return selectedIndices.length < files.length ? selectedIndices : null;
}

export async function ensureTorrentRunning(
  dl: Pick<MagnetDownloadItem, "id" | "infoHash" | "magnetUrl" | "downloadDir" | "files">,
): Promise<string | undefined> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
    return dl.infoHash;
  }
  const { invoke } = await import("@tauri-apps/api/core");
  let resumed = false;
  if (dl.infoHash) {
    resumed = await invoke<boolean>("resume_torrent_download", {
      infoHash: dl.infoHash,
    });
  }
  if (resumed) {return dl.infoHash;}
  if (!dl.magnetUrl) {return dl.infoHash;}

  const newHash = await invoke<string>("start_torrent_download", {
    magnetUrl: dl.magnetUrl,
    downloadDir: dl.downloadDir || "C:\\Games\\Downloads",
    selectedFileIndices: getSelectedFileIndices(dl.files),
  });
  if (newHash && newHash !== "list_only") {
    useDownloadQueueStore.setState((prev) => ({
      magnetDownloads: prev.magnetDownloads.map((item) =>
        item.id === dl.id ? { ...item, infoHash: newHash } : item,
      ),
    }));
    return newHash;
  }
  return dl.infoHash;
}

function formatBytesCompact(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(2)} KB`;
  }
  return `${bytes} B`;
}

export const useDownloadQueueStore = create<DownloadQueueState>()(
  persist(
    (set) => ({
      queuedGames: [],
      magnetDownloads: [],
      aggregateStats: {
        totalDownSpeed: "0.0 B/s",
        totalUpSpeed: "0.0 B/s",
        totalDownBytes: 0,
        totalUpBytes: 0,
        activeCount: 0,
      },

      addGameToQueue: (gameData) =>
        set((state) => {
          const existingIndex = state.queuedGames.findIndex(
            (g) => g.id === gameData.id,
          );
          const newGame: QueuedGame = {
            ...gameData,
            addedAt: new Date().toISOString(),
          };

          if (existingIndex >= 0) {
            const updated = [...state.queuedGames];
            updated[existingIndex] = newGame;
            return { queuedGames: updated };
          }

          return { queuedGames: [newGame, ...state.queuedGames] };
        }),

      removeGameFromQueue: (gameId) =>
        set((state) => ({
          queuedGames: state.queuedGames.filter((g) => g.id !== gameId),
        })),

      toggleFileSelection: (gameId, fileId) =>
        set((state) => ({
          queuedGames: state.queuedGames.map((game) => {
            if (game.id !== gameId) {return game;}
            return {
              ...game,
              files: game.files.map((file) => {
                if (file.id !== fileId) {return file;}
                if (!file.isOptional) {return file;} // Cannot deselect main files
                return {
                  ...file,
                  isSelected: !file.isSelected,
                  status: !file.isSelected ? "pending" : "skipped",
                };
              }),
            };
          }),
        })),

      moveFileOrder: (gameId, fileId, direction) =>
        set((state) => ({
          queuedGames: state.queuedGames.map((game) => {
            if (game.id !== gameId) {return game;}
            const index = game.files.findIndex((f) => f.id === fileId);
            if (index < 0) {return game;}

            const newIndex = direction === "up" ? index - 1 : index + 1;
            if (newIndex < 0 || newIndex >= game.files.length) {return game;}

            const newFiles = [...game.files];
            const [moved] = newFiles.splice(index, 1);
            newFiles.splice(newIndex, 0, moved);

            // Update internal order index
            return {
              ...game,
              files: newFiles.map((f, idx) => ({ ...f, order: idx + 1 })),
            };
          }),
        })),

      updateFileStatus: (gameId, fileId, status, directUrl) =>
        set((state) => ({
          queuedGames: state.queuedGames.map((game) => {
            if (game.id !== gameId) {return game;}
            return {
              ...game,
              files: game.files.map((file) => {
                if (file.id !== fileId) {return file;}
                return {
                  ...file,
                  status,
                  ...(directUrl ? { directUrl } : {}),
                };
              }),
            };
          }),
        })),

      toggleGamePause: (gameId) =>
        set((state) => ({
          queuedGames: state.queuedGames.map((game) => {
            if (game.id !== gameId) {return game;}
            return {
              ...game,
              status: game.status === "downloading" ? "paused" : "downloading",
            };
          }),
        })),

      addMagnetDownload: (item) => {
        const downloads = useDownloadQueueStore.getState().magnetDownloads;
        const existing = isTorrentAlreadyInQueue(downloads, item);
        if (existing) {
          // Torrent is already in queue - do not duplicate
          if (item.infoHash && !existing.infoHash) {
            set((state) => ({
              magnetDownloads: state.magnetDownloads.map((d) =>
                d.id === existing.id ? { ...d, infoHash: item.infoHash } : d,
              ),
            }));
          }
          return existing.id;
        }

        const id = `dl-${Date.now()}`;
        const activeCount = downloads.filter(
          (d) => d.status === "downloading" || d.status === "checking",
        ).length;

        const maxLimit = getMaxActiveDownloads();
        const isExceeded = activeCount >= maxLimit;
        const initialStatus = isExceeded
          ? ("queued" as const)
          : ("downloading" as const);

        const newDownload: MagnetDownloadItem = {
          id,
          infoHash: item.infoHash,
          title: item.title,
          magnetUrl: item.magnetUrl,
          size: item.size || "Unknown",
          downloadDir: item.downloadDir || "C:\\Games",
          coverUrl: item.coverUrl,
          files: item.files || [],
          progress: 0,
          speed: "0.0 B/s",
          uploadSpeed: "0.0 B/s",
          eta: isExceeded ? "Queued" : "Connecting...",
          downloaded: "0 B",
          status: initialStatus,
          addedAt: new Date().toISOString(),
          peers: 0,
        };

        set((state) => ({
          magnetDownloads: [newDownload, ...state.magnetDownloads],
        }));

        return id;
      },

      removeMagnetDownload: (id) => {
        set((state) => ({
          magnetDownloads: state.magnetDownloads.filter((d) => d.id !== id),
        }));
        checkAndProcessDownloadQueue();
      },

      toggleMagnetPause: (id) => {
        let freedSlot = false;
        set((state) => ({
          magnetDownloads: state.magnetDownloads.map((d) => {
            if (d.id !== id) {return d;}
            const isCurrentlyActive =
              d.status === "downloading" ||
              d.status === "checking" ||
              d.status === "queued";
            const newStatus = isCurrentlyActive
              ? ("paused" as const)
              : ("downloading" as const);

            if (isCurrentlyActive && newStatus === "paused") {
              freedSlot = true;
            }

            const updatedFiles = d.files?.map((f) => {
              if (
                !f.isSelected ||
                f.status === "completed" ||
                f.status === "skipped"
              )
                {return f;}
              return {
                ...f,
                status:
                  newStatus === "paused"
                    ? ("paused" as const)
                    : ("downloading" as const),
              };
            });
            return {
              ...d,
              status: newStatus,
              speed: newStatus === "paused" ? "0.0 B/s" : d.speed,
              uploadSpeed: newStatus === "paused" ? "0.0 B/s" : d.uploadSpeed,
              files: updatedFiles || d.files,
            };
          }),
        }));
        if (freedSlot) {
          checkAndProcessDownloadQueue();
        }
      },

      toggleMagnetFileSelection: (downloadId, fileId) =>
        set((state) => ({
          magnetDownloads: state.magnetDownloads.map((dl) => {
            if (dl.id !== downloadId || !dl.files) {return dl;}
            return {
              ...dl,
              files: dl.files.map((f) => {
                if (f.id !== fileId) {return f;}
                if (!f.isOptional) {return f;}
                return {
                  ...f,
                  isSelected: !f.isSelected,
                  status: !f.isSelected ? "pending" : "skipped",
                };
              }),
            };
          }),
        })),

      syncFromLiveStats: (stats) => {
        let shouldProcessQueue = false;
        set((state) => {
          let anyChanged = false;
          const updatedMagnetDownloads = state.magnetDownloads.map((dl) => {
            if (dl.kind === "direct") {return dl;}

            // Find matching live torrent by infoHash or magnet hash
            const liveMatch = stats.torrents.find((t) => {
              if (
                dl.infoHash &&
                t.info_hash.toLowerCase() === dl.infoHash.toLowerCase()
              ) {
                return true;
              }
              if (
                dl.magnetUrl &&
                dl.magnetUrl.toLowerCase().includes(t.info_hash.toLowerCase())
              ) {
                return true;
              }
              return false;
            });

            if (!liveMatch) {return dl;}

            const downloadedBytes = liveMatch.downloaded_bytes ?? 0;
            const totalBytes = liveMatch.total_bytes ?? 0;
            const isFullyFinished =
              totalBytes > 0 &&
              downloadedBytes >= totalBytes &&
              (liveMatch.status === "completed" ||
                liveMatch.progress_percent >= 100);

            // Preserve explicit queued/error state unless finished
            if (dl.status === "queued" && !isFullyFinished) {
              return dl;
            }

            const isRehashing =
              liveMatch.status === "checking" ||
              (!isFullyFinished &&
                (liveMatch.download_speed_bytes ?? 0) === 0 &&
                (liveMatch.eta?.includes("Rehashing") ||
                  liveMatch.eta?.includes("Checking")));

            const currentStatus: MagnetDownloadItem["status"] = isFullyFinished
              ? "completed"
              : liveMatch.status === "error"
                ? "error"
                : isRehashing
                  ? "checking"
                  : dl.status === "paused" || liveMatch.status === "paused"
                    ? "paused"
                    : "downloading";

            const isParentPaused = currentStatus === "paused";

            if (currentStatus === "completed" && dl.status !== "completed") {
              shouldProcessQueue = true;
            }

            const nextProgress = Math.min(100, Math.max(0, liveMatch.progress_percent));
            const nextEta = isRehashing ? "Rehashing / Checking..." : liveMatch.eta;
            const nextSize =
              totalBytes > 0 && liveMatch.total_formatted
                ? liveMatch.total_formatted
                : dl.size;

            // Reconcile file list with live torrent metadata when missing, stale, or estimated
            let filesChanged = false;
            let sourceFiles = dl.files;
            const liveFiles = liveMatch.files;
            if (liveFiles && liveFiles.length > 0) {
              const needsFileSync =
                !sourceFiles ||
                sourceFiles.length !== liveFiles.length ||
                sourceFiles.some(
                  (f, i) =>
                    typeof f.bytes !== "number" ||
                    f.name !== liveFiles[i]?.name,
                );
              if (needsFileSync) {
                filesChanged = true;
                sourceFiles = liveFiles.map((lf, idx) => ({
                  id: `real-f-${idx + 1}`,
                  name: lf.name,
                  url: lf.path || lf.name,
                  size: lf.size,
                  bytes: lf.bytes,
                  status: lf.included ? ("pending" as const) : ("skipped" as const),
                  isOptional: !lf.included,
                  isSelected: lf.included,
                  order: idx + 1,
                }));
              }
            }

            const updatedFiles = sourceFiles?.map((file, idx) => {
              if (!file.isSelected) {
                if (
                  file.status === "skipped" &&
                  (file.downloadedBytes ?? 0) === 0 &&
                  (file.progressPercent ?? 0) === 0
                ) {
                  return file;
                }
                filesChanged = true;
                return {
                  ...file,
                  status: "skipped" as const,
                  downloadedBytes: 0,
                  downloadedFormatted: "0 B",
                  progressPercent: 0,
                };
              }

              let fileDownloadedBytes = 0;
              if (
                liveMatch.file_progress_bytes &&
                liveMatch.file_progress_bytes[idx] !== undefined
              ) {
                fileDownloadedBytes = liveMatch.file_progress_bytes[idx];
              } else {
                let remainingBytes = downloadedBytes;
                for (let j = 0; j < idx; j++) {
                  const prevFile = dl.files?.[j];
                  if (prevFile && prevFile.isSelected) {
                    remainingBytes = Math.max(0, remainingBytes - (prevFile.bytes || 0));
                  }
                }
                const thisFileBytes = file.bytes || 0;
                fileDownloadedBytes =
                  thisFileBytes > 0
                    ? Math.min(thisFileBytes, remainingBytes)
                    : remainingBytes;
              }

              const fileTotalBytes = file.bytes ?? 0;
              let fileProgressPct = 0;
              if (fileTotalBytes > 0) {
                fileProgressPct = Math.min(
                  100,
                  (fileDownloadedBytes / fileTotalBytes) * 100,
                );
              } else if (isFullyFinished && file.bytes === 0) {
                fileProgressPct = 100;
              }

              const isFileCompleted =
                (fileTotalBytes > 0 && fileDownloadedBytes >= fileTotalBytes) ||
                (isFullyFinished && file.bytes === 0);

              const fileStatus = isFileCompleted
                ? ("completed" as const)
                : isRehashing
                  ? ("checking" as const)
                  : isParentPaused
                    ? ("paused" as const)
                    : liveMatch.status === "downloading"
                      ? ("downloading" as const)
                      : ("pending" as const);

              const nextPct = isFileCompleted ? 100 : fileProgressPct;
              if (
                file.downloadedBytes === fileDownloadedBytes &&
                file.status === fileStatus &&
                file.progressPercent === nextPct
              ) {
                return file;
              }

              filesChanged = true;
              return {
                ...file,
                downloadedBytes: fileDownloadedBytes,
                downloadedFormatted: formatBytesCompact(fileDownloadedBytes),
                progressPercent: nextPct,
                status: fileStatus,
              };
            });

            if (
              !filesChanged &&
              dl.infoHash === liveMatch.info_hash &&
              dl.progress === nextProgress &&
              dl.speed === liveMatch.download_speed_formatted &&
              dl.uploadSpeed === liveMatch.upload_speed_formatted &&
              dl.eta === nextEta &&
              dl.downloaded === liveMatch.downloaded_formatted &&
              dl.size === nextSize &&
              dl.status === currentStatus &&
              dl.peers === liveMatch.peers
            ) {
              return dl;
            }

            anyChanged = true;
            return {
              ...dl,
              infoHash: liveMatch.info_hash,
              progress: nextProgress,
              speed: liveMatch.download_speed_formatted,
              uploadSpeed: liveMatch.upload_speed_formatted,
              eta: nextEta,
              downloaded: liveMatch.downloaded_formatted,
              size: nextSize,
              status: currentStatus,
              peers: liveMatch.peers,
              files: filesChanged ? updatedFiles : dl.files,
            };
          });

          const activeDirect = updatedMagnetDownloads.filter(
            (d) => d.kind === "direct" && d.status === "downloading",
          );
          const directDownBytes = activeDirect.reduce(
            (acc, d) => acc + (d.speedBytes || 0),
            0,
          );
          const totalDownBytes = stats.total_down_speed_bytes + directDownBytes;
          const totalDownSpeed =
            directDownBytes > 0
              ? `${formatBytesCompact(totalDownBytes)}/s`
              : stats.total_down_speed_formatted;
          const activeCount = stats.active_downloads_count + activeDirect.length;

          const statsChanged =
            state.aggregateStats.totalDownSpeed !== totalDownSpeed ||
            state.aggregateStats.totalUpSpeed !== stats.total_up_speed_formatted ||
            state.aggregateStats.totalDownBytes !== totalDownBytes ||
            state.aggregateStats.totalUpBytes !== stats.total_up_speed_bytes ||
            state.aggregateStats.activeCount !== activeCount;

          if (!anyChanged && !statsChanged) {
            return state;
          }

          return {
            ...(anyChanged ? { magnetDownloads: updatedMagnetDownloads } : {}),
            ...(statsChanged
              ? {
                  aggregateStats: {
                    totalDownSpeed,
                    totalUpSpeed: stats.total_up_speed_formatted,
                    totalDownBytes,
                    totalUpBytes: stats.total_up_speed_bytes,
                    activeCount,
                  },
                }
              : {}),
          };
        });
        if (shouldProcessQueue) {
          setTimeout(() => {
            checkAndProcessDownloadQueue();
          }, 0);
        }
      },
    }),
    {
      name: "fitrepacks_download_queue",
      storage: createJSONStorage(() => sqliteStorage),
      partialize: (state) => ({
        queuedGames: state.queuedGames,
        magnetDownloads: state.magnetDownloads.map((dl) => ({
          ...dl,
          // Reset live speed on disk write
          speed: "0.0 B/s",
          uploadSpeed: "0.0 B/s",
          speedBytes: 0,
          peers: 0,
        })),
      }),
    },
  ),
);

/** Auto-resume active downloads in the Rust BitTorrent engine on app restart */
export async function resumeActiveDownloadsOnStartup(): Promise<void> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window))
    {return;}

  if (!useDownloadQueueStore.persist.hasHydrated()) {
    await new Promise<void>((resolve) => {
      const unsub = useDownloadQueueStore.persist.onFinishHydration(() => {
        unsub();
        resolve();
      });
      setTimeout(() => {
        unsub();
        resolve();
      }, 3000);
    });
  }

  const state = useDownloadQueueStore.getState();

  // Deduplicate any duplicate torrents loaded from storage
  const seenHashes = new Set<string>();
  const seenTitles = new Set<string>();
  const dedupedDownloads = state.magnetDownloads.filter((dl) => {
    const hash = (dl.infoHash || extractHashFromMagnet(dl.magnetUrl))?.toLowerCase().trim();
    if (hash) {
      if (seenHashes.has(hash)) {return false;}
      seenHashes.add(hash);
      return true;
    }
    const cleanTitle = dl.title?.trim().toLowerCase();
    if (cleanTitle) {
      if (seenTitles.has(cleanTitle)) {return false;}
      seenTitles.add(cleanTitle);
      return true;
    }
    return true;
  });

  if (dedupedDownloads.length !== state.magnetDownloads.length) {
    useDownloadQueueStore.setState({ magnetDownloads: dedupedDownloads });
  }

  const activeDownloads = (dedupedDownloads || []).filter(
    (dl) =>
      (dl.status === "downloading" || dl.status === "checking") &&
      dl.magnetUrl,
  );

  if (activeDownloads.length === 0) {return;}

  try {
    for (const dl of activeDownloads) {
      try {
        await ensureTorrentRunning(dl);
      } catch (err) {
        console.warn(`Failed to auto-resume torrent ${dl.title}:`, err);
      }
    }
  } catch (err) {
    console.error("Error in resumeActiveDownloadsOnStartup:", err);
  }
}

let isProcessingQueue = false;

/** Auto-process download queue based on max concurrent torrents setting */
export async function checkAndProcessDownloadQueue(): Promise<void> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window))
    {return;}
  if (isProcessingQueue) {return;}
  isProcessingQueue = true;

  try {
    const maxLimit = getMaxActiveDownloads();
    while (true) {
      const state = useDownloadQueueStore.getState();
      const activeCount = state.magnetDownloads.filter(
        (d) => d.status === "downloading" || d.status === "checking",
      ).length;

      if (activeCount >= maxLimit) {break;}

      const queuedItem = state.magnetDownloads.find(
        (d) => d.status === "queued" && d.progress < 100 && d.magnetUrl,
      );

      if (!queuedItem) {break;}

      // Mark downloading immediately to prevent duplicate pickup
      useDownloadQueueStore.setState((prev) => ({
        magnetDownloads: prev.magnetDownloads.map((item) =>
          item.id === queuedItem.id
            ? { ...item, status: "downloading" as const, eta: "Connecting..." }
            : item,
        ),
      }));

      try {
        await ensureTorrentRunning(queuedItem);
      } catch (err) {
        console.warn("Failed to auto-start queued torrent:", err);
        useDownloadQueueStore.setState((prev) => ({
          magnetDownloads: prev.magnetDownloads.map((item) =>
            item.id === queuedItem.id
              ? { ...item, status: "error" as const, error: String(err) }
              : item,
          ),
        }));
      }
    }
  } finally {
    isProcessingQueue = false;
  }
}
export async function toggleAllDownloadsPause(): Promise<void> {
  const state = useDownloadQueueStore.getState();
  const incomplete = state.magnetDownloads.filter(
    (d) => d.status !== "completed",
  );
  if (incomplete.length === 0) {return;}

  const hasActive = incomplete.some(
    (d) => d.status === "downloading" || d.status === "checking",
  );
  const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

  try {
    const invoke = isTauri
      ? (await import("@tauri-apps/api/core")).invoke
      : null;

    if (hasActive) {
      for (const dl of incomplete) {
        if (dl.status === "downloading" || dl.status === "checking") {
          if (invoke) {
            if (dl.kind === "direct") {
              await invoke("cancel_direct_download", { downloadId: dl.id }).catch(() => {});
            } else if (dl.infoHash) {
              await invoke("pause_torrent_download", { infoHash: dl.infoHash }).catch(() => {});
            }
          }
          useDownloadQueueStore.setState((prev) => ({
            magnetDownloads: prev.magnetDownloads.map((item) =>
              item.id === dl.id
                ? { ...item, status: "paused" as const, speed: "0.0 B/s", uploadSpeed: "0.0 B/s", speedBytes: 0 }
                : item,
            ),
          }));
        }
      }
    } else {
      const maxLimit = getMaxActiveDownloads();
      let started = 0;
      for (const dl of incomplete) {
        if (dl.status !== "paused" && dl.status !== "error") {continue;}
        if (dl.kind === "direct") {
          if (dl.directUrl) {
            await startDirectDownload({
              title: dl.title,
              url: dl.directUrl,
              size: dl.size,
              coverUrl: dl.coverUrl,
              downloadDir: dl.downloadDir,
            });
          }
          continue;
        }
        if (started < maxLimit) {
          started += 1;
          useDownloadQueueStore.setState((prev) => ({
            magnetDownloads: prev.magnetDownloads.map((item) =>
              item.id === dl.id
                ? { ...item, status: "downloading" as const, eta: "Connecting...", error: undefined }
                : item,
            ),
          }));
          if (invoke) {
            await ensureTorrentRunning(dl).catch((err) => {
              console.warn("Failed to resume torrent:", err);
            });
          }
        } else {
          useDownloadQueueStore.setState((prev) => ({
            magnetDownloads: prev.magnetDownloads.map((item) =>
              item.id === dl.id
                ? { ...item, status: "queued" as const, eta: "Queued" }
                : item,
            ),
          }));
        }
      }
    }
  } catch (err) {
    console.error("Failed to toggle all downloads pause/resume:", err);
  }
}

function formatDirectBytes(bytes: number): string {
  if (!bytes || bytes <= 0) {return "0 MB";}
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(1)} MB`;
}

let directListenerAttached = false;

async function ensureDirectDownloadListener(): Promise<void> {
  if (directListenerAttached) {return;}
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {return;}
  directListenerAttached = true;
  try {
    const { listen } = await import("@tauri-apps/api/event");
    await listen<{
      download_id: string;
      file_name: string;
      dest_path: string;
      downloaded_bytes: number;
      total_bytes?: number | null;
      progress: number;
      speed_bps: number;
      status: string;
      error?: string | null;
    }>("direct-download-progress", (ev) => {
      const p = ev.payload;
      useDownloadQueueStore.setState((prev) => ({
        magnetDownloads: prev.magnetDownloads.map((item) => {
          if (item.id !== p.download_id) {return item;}
          const nextStatus: MagnetDownloadItem["status"] =
            p.status === "completed"
              ? "completed"
              : p.status === "cancelled"
                ? "paused"
                : p.status === "error"
                  ? "error"
                  : "downloading";
          const etaSecs =
            p.total_bytes && p.speed_bps > 0 && p.total_bytes > p.downloaded_bytes
              ? Math.ceil((p.total_bytes - p.downloaded_bytes) / p.speed_bps)
              : 0;
          const etaText =
            nextStatus === "completed"
              ? "Completed"
              : nextStatus === "paused"
                ? "Paused"
                : nextStatus === "error"
                  ? p.error || "Failed"
                  : etaSecs > 60
                    ? `${Math.floor(etaSecs / 60)}m ${etaSecs % 60}s`
                    : etaSecs > 0
                      ? `${etaSecs}s`
                      : "Downloading...";
          return {
            ...item,
            progress: nextStatus === "completed" ? 100 : p.progress,
            downloaded: formatDirectBytes(p.downloaded_bytes),
            size: p.total_bytes ? formatDirectBytes(p.total_bytes) : item.size,
            speed: nextStatus === "downloading" ? `${formatDirectBytes(p.speed_bps)}/s` : "0 MB/s",
            speedBytes: nextStatus === "downloading" ? p.speed_bps : 0,
            eta: etaText,
            status: nextStatus,
            destPath: p.dest_path || item.destPath,
            error: p.error || undefined,
          };
        }),
      }));
    });
  } catch (err) {
    directListenerAttached = false;
    console.warn("Failed to attach direct-download-progress listener:", err);
  }
}

export async function startDirectDownload(opts: {
  title: string;
  url: string;
  size?: string;
  coverUrl?: string;
  downloadDir?: string;
}): Promise<string> {
  const { title, url, size, coverUrl } = opts;
  const state = useDownloadQueueStore.getState();
  const existing = state.magnetDownloads.find(
    (d) => d.kind === "direct" && d.directUrl === url,
  );
  if (existing && existing.status === "downloading") {
    return existing.id;
  }

  let targetDir = opts.downloadDir;
  if (!targetDir) {
    const savedDir = await getAppSetting("default_download_dir").catch(() => null);
    targetDir = savedDir || getDefaultDownloadDir() || "";
  }

  const downloadId =
    existing?.id ||
    `direct-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const newItem: MagnetDownloadItem = {
    id: downloadId,
    title,
    progress: 0,
    speed: "0 MB/s",
    eta: "Starting...",
    size: size || "Unknown",
    downloaded: "0 MB",
    status: "downloading",
    downloadDir: targetDir,
    coverUrl,
    addedAt: existing?.addedAt || new Date().toISOString(),
    kind: "direct",
    directUrl: url,
  };

  useDownloadQueueStore.setState((prev) => ({
    magnetDownloads: existing
      ? prev.magnetDownloads.map((d) => (d.id === downloadId ? newItem : d))
      : [newItem, ...prev.magnetDownloads],
  }));

  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
    await ensureDirectDownloadListener();
    const { invoke } = await import("@tauri-apps/api/core");
    const fileName = decodeURIComponent(
      url.split("/").pop()?.split("?")[0] || "recomp-download.zip",
    );
    invoke<string>("download_direct_file", {
      downloadId,
      url,
      downloadDir: targetDir,
      fileName,
    }).catch((err) => {
      const msg = typeof err === "string" ? err : err?.message || "Download failed";
      useDownloadQueueStore.setState((prev) => ({
        magnetDownloads: prev.magnetDownloads.map((d) =>
          d.id === downloadId
            ? {
                ...d,
                status: msg.toLowerCase().includes("cancel") ? "paused" : "error",
                speed: "0 MB/s",
                eta: msg,
                error: msg,
              }
            : d,
        ),
      }));
    });
  }

  return downloadId;
}

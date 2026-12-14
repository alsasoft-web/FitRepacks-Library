"use client";

import React, { useState, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Stack,
  Group,
  Paper,
  Title,
  Text,
  TextInput,
  Button,
  Badge,
  Progress,
  ActionIcon,
  Tooltip,
  Box,
  Checkbox,
  Image,
  Modal,
  Alert,
  Divider,
  SegmentedControl,
} from "@mantine/core";
import {
  Download,
  DownloadCloud,
  Play,
  Pause,
  X,
  Magnet,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Clock,
  FileCode,
  HardDrive,
  FileText,
  AlertTriangle,
  Folder,
  FolderOpen,
  RotateCw,
} from "lucide-react";
import { addGameToStorage, findMatchingGameInLibrary } from "../lib/db";
import { linkGameToIgdb } from "../lib/gameLinker";
import { Game } from "../lib/types";
import {
  useDownloadQueueStore,
  QueuedGame,
  MagnetDownloadItem,
  isTorrentAlreadyInQueue,
  startDirectDownload,
  ensureTorrentRunning,
  getSelectedFileIndices,
  toggleAllDownloadsPause,
} from "../lib/downloadQueueStore";
import { HoldToConfirmButton } from "./HoldToConfirmButton";

export const DownloadsView: React.FC = () => {
  const [magnetInput, setMagnetInput] = useState<string>("");
  const [expandedGames, setExpandedGames] = useState<Record<string, boolean>>({});
  const [activeFilesFilter, setActiveFilesFilter] = useState<Record<string, boolean>>({});
  const [deleteTarget, setDeleteTarget] = useState<MagnetDownloadItem | null>(null);

  const queuedGames = useDownloadQueueStore((s) => s.queuedGames);
  const magnetDownloads = useDownloadQueueStore((s) => s.magnetDownloads);
  const aggregateStats = useDownloadQueueStore((s) => s.aggregateStats);
  const removeGameFromQueue = useDownloadQueueStore((s) => s.removeGameFromQueue);
  const toggleFileSelection = useDownloadQueueStore((s) => s.toggleFileSelection);
  const moveFileOrder = useDownloadQueueStore((s) => s.moveFileOrder);
  const toggleGamePause = useDownloadQueueStore((s) => s.toggleGamePause);
  const addMagnetDownload = useDownloadQueueStore((s) => s.addMagnetDownload);
  const removeMagnetDownload = useDownloadQueueStore((s) => s.removeMagnetDownload);
  const toggleMagnetPause = useDownloadQueueStore((s) => s.toggleMagnetPause);
  const toggleMagnetFileSelection = useDownloadQueueStore((s) => s.toggleMagnetFileSelection);

  const [installStatusMsg, setInstallStatusMsg] = useState<{
    id: string;
    type: "success" | "info" | "error";
    text: string;
  } | null>(null);

  const handleOpenFolder = async (dir?: string) => {
    if (!dir) {return;}
    if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
      try {
        await invoke("open_folder_in_explorer", { folderPath: dir });
      } catch (err) {
        console.warn("Backend open_folder_in_explorer error, trying plugin-opener:", err);
        try {
          const { openPath } = await import("@tauri-apps/plugin-opener");
          await openPath(dir);
        } catch (fallbackErr) {
          console.error("Failed to open directory:", fallbackErr);
        }
      }
    }
  };

  const handleInstallDownloadedGame = async (item: MagnetDownloadItem) => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      setInstallStatusMsg({
        id: item.id,
        type: "info",
        text: "Installer auto-detection is available in the desktop application.",
      });
      return;
    }

    const targetDir = item.downloadDir || "C:\\Games\\Downloads";
    setInstallStatusMsg({
      id: item.id,
      type: "info",
      text: "Scanning download directory for setup.exe...",
    });

    try {
      if (item.infoHash) {
        try {
          await invoke("release_torrent_for_install", { infoHash: item.infoHash });
        } catch (releaseErr) {
          console.warn("Could not release torrent handles before install:", releaseErr);
        }
      }

      const installerPath = await invoke<string | null>("find_installer_exe", {
        folderPath: targetDir,
      });

      if (!installerPath) {
        setInstallStatusMsg({
          id: item.id,
          type: "error",
          text: `No installer executable (setup.exe) found in ${targetDir}`,
        });
        return;
      }

      const initialShortcuts = await invoke<string[]>("get_desktop_shortcuts").catch(() => []);
      const initialSet = new Set(initialShortcuts);

      setInstallStatusMsg({
        id: item.id,
        type: "info",
        text: `Launching ${installerPath.split(/[\\/]/).pop()}... Watching desktop for new shortcuts!`,
      });

      const { isLinuxPlatform, buildLinuxInstallerLaunchConfiguration } =
        await import("../lib/linuxRunner");

      if (isLinuxPlatform()) {
        const config = await buildLinuxInstallerLaunchConfiguration(
          installerPath,
          targetDir,
          item.id,
        );
        await invoke("launch_game_exe", {
          exePath: installerPath,
          workingDir: config.workingDir,
          gameId: `installer-${item.id}`,
          runnerCommand: config.runnerCommand,
          runnerArgs: config.runnerArgs,
          envVars: config.envVars,
        });
      } else {
        await invoke("launch_game_exe", {
          exePath: installerPath,
          workingDir: targetDir,
          gameId: `installer-${item.id}`,
          runnerCommand: null,
          runnerArgs: null,
          envVars: null,
        });
      }

      let checksLeft = 200;
      const watchInterval = setInterval(async () => {
        checksLeft -= 1;
        if (checksLeft <= 0) {
          clearInterval(watchInterval);
          return;
        }

        try {
          const currentShortcuts = await invoke<string[]>("get_desktop_shortcuts");
          const newShortcut = currentShortcuts.find((s) => !initialSet.has(s));

          if (newShortcut) {
            clearInterval(watchInterval);
            initialSet.add(newShortcut);

            const info = await invoke<{
              shortcut_path: string;
              target_exe: string;
              working_dir: string;
              name: string;
            }>("resolve_shortcut_target", { shortcutPath: newShortcut });

            if (info && info.target_exe) {
              const rawTitle = info.name || item.title;
              const newGame: Game = {
                id: `game-${Math.random().toString(36).substring(2, 9)}`,
                title: rawTitle,
                exePath: info.target_exe,
                workingDir: info.working_dir || undefined,
                installDirectory: info.working_dir || undefined,
                coverUrl:
                  item.coverUrl ||
                  `https://placehold.co/600x800/0f172a/3b82f6?text=${encodeURIComponent(rawTitle)}`,
                playtimeMinutes: 0,
                hoursPlayed: 0,
                playSessions: [],
                isFavorite: false,
                isInstalled: true,
                dateAdded: new Date().toISOString(),
                source: "manual",
                tags: ["Auto-Installed"],
              };

              const updatedList = addGameToStorage(newGame);
              const savedGame =
                findMatchingGameInLibrary(newGame, updatedList) || newGame;
              linkGameToIgdb(savedGame).catch(() => {});
              window.dispatchEvent(new CustomEvent("fitrepacks-games-updated"));

              setInstallStatusMsg({
                id: item.id,
                type: "success",
                text: `Installation complete! Added "${rawTitle}" to your Library.`,
              });
            }
          }
        } catch (_) {}
      }, 3000);
    } catch (err: any) {
      setInstallStatusMsg({
        id: item.id,
        type: "error",
        text: `Failed to launch installer: ${err?.message || err}`,
      });
    }
  };



  const handleToggleMagnetPause = useCallback(async (
    id: string,
    infoHash?: string,
    currentStatus?: string,
  ) => {
    const dl = useDownloadQueueStore
      .getState()
      .magnetDownloads.find((d) => d.id === id);
    if (dl?.kind === "direct") {
      if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
        if (currentStatus === "downloading") {
          await invoke("cancel_direct_download", { downloadId: id }).catch(() => {});
          toggleMagnetPause(id);
        } else if (dl.directUrl) {
          await startDirectDownload({
            title: dl.title,
            url: dl.directUrl,
            size: dl.size,
            coverUrl: dl.coverUrl,
            downloadDir: dl.downloadDir,
          });
        }
      }
      return;
    }

    toggleMagnetPause(id);
    if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
      try {
        if (currentStatus === "downloading" || currentStatus === "checking") {
          if (infoHash) {
            await invoke("pause_torrent_download", { infoHash });
          }
        } else if (dl) {
          await ensureTorrentRunning(dl);
        }
      } catch (err) {
        console.error("Failed to toggle torrent pause:", err);
        useDownloadQueueStore.setState((prev) => ({
          magnetDownloads: prev.magnetDownloads.map((item) =>
            item.id === id
              ? { ...item, status: "error" as const, error: String(err) }
              : item,
          ),
        }));
      }
    }
  }, [toggleMagnetPause]);

  const handleRecheckMagnet = useCallback(async (item: MagnetDownloadItem) => {
    if (!item.magnetUrl) {return;}
    if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
      try {
        useDownloadQueueStore.setState((prev) => ({
          magnetDownloads: prev.magnetDownloads.map((d) =>
            d.id === item.id
              ? {
                  ...d,
                  status: "checking" as const,
                  eta: "Rehashing / Verifying...",
                  error: undefined,
                  files: d.files?.map((f) =>
                    !f.isSelected || f.status === "completed" || f.status === "skipped"
                      ? f
                      : { ...f, status: "checking" as const },
                  ),
                }
              : d,
          ),
        }));

        const newHash = await invoke<string>("recheck_torrent_download", {
          infoHash: item.infoHash || "",
          magnetUrl: item.magnetUrl,
          downloadDir: item.downloadDir || "C:\\Games\\Downloads",
          selectedFileIndices: getSelectedFileIndices(item.files),
        });

        if (newHash && newHash !== "list_only") {
          useDownloadQueueStore.setState((prev) => ({
            magnetDownloads: prev.magnetDownloads.map((d) =>
              d.id === item.id
                ? {
                    ...d,
                    infoHash: newHash,
                    status: "downloading" as const,
                    eta: "Connecting...",
                  }
                : d,
            ),
          }));
        }
      } catch (err) {
        console.error("Failed to recheck torrent:", err);
        useDownloadQueueStore.setState((prev) => ({
          magnetDownloads: prev.magnetDownloads.map((d) =>
            d.id === item.id
              ? { ...d, status: "error" as const, error: String(err) }
              : d,
          ),
        }));
      }
    }
  }, []);

  const handleRemoveMagnet = async (id: string, infoHash?: string) => {
    const target = magnetDownloads.find((d) => d.id === id);
    removeMagnetDownload(id);
    if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
      if (target?.kind === "direct" && target.status === "downloading") {
        await invoke("cancel_direct_download", { downloadId: id }).catch(() => {});
      }
      if (infoHash) {
        try {
          await invoke("cancel_torrent_download", { infoHash });
        } catch (err) {
          console.error("Failed to cancel torrent:", err);
        }
      }
    }
  };

  const handleConfirmDeleteFiles = async () => {
    if (!deleteTarget) {return;}
    const target = deleteTarget;
    setDeleteTarget(null);

    await handleRemoveMagnet(target.id, target.infoHash);

    if (
      target.downloadDir &&
      typeof window !== "undefined" &&
      "__TAURI_INTERNALS__" in window
    ) {
      try {
        const { exists, remove } = await import("@tauri-apps/plugin-fs");
        if (await exists(target.downloadDir)) {
          await remove(target.downloadDir, { recursive: true });
        }
      } catch (err) {
        console.error("Failed to delete download folder from disk:", err);
      }
    }
  };

  const handleRemoveAppOnly = async () => {
    if (!deleteTarget) {return;}
    const target = deleteTarget;
    setDeleteTarget(null);
    await handleRemoveMagnet(target.id, target.infoHash);
  };

  const handleAddMagnet = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanMagnet = magnetInput.trim();
    if (!cleanMagnet) {return;}

    const existing = isTorrentAlreadyInQueue(magnetDownloads, {
      magnetUrl: cleanMagnet,
    });
    if (existing) {
      setMagnetInput("");
      return;
    }

    const downloadDir = "C:\\Games\\Downloads";
    const downloadId = addMagnetDownload({
      title: cleanMagnet.startsWith("magnet:")
        ? decodeURIComponent(
            cleanMagnet.split("dn=")[1]?.split("&")[0] || "Direct Torrent Download",
          ).replace(/\+/g, " ")
        : "Manual Torrent Download",
      magnetUrl: cleanMagnet,
      size: "Dynamic",
      downloadDir,
    });

    setMagnetInput("");

    const addedItem = useDownloadQueueStore
      .getState()
      .magnetDownloads.find((d) => d.id === downloadId);

    if (
      addedItem &&
      addedItem.status !== "queued" &&
      typeof window !== "undefined" &&
      "__TAURI_INTERNALS__" in window
    ) {
      try {
        const infoHash = await invoke<string>("start_torrent_download", {
          magnetUrl: cleanMagnet,
          downloadDir,
          selectedFileIndices: null,
        });
        if (infoHash && infoHash !== "list_only") {
          useDownloadQueueStore.setState((prev) => ({
            magnetDownloads: prev.magnetDownloads.map((item) =>
              item.id === downloadId ? { ...item, infoHash } : item,
            ),
          }));
        }
      } catch (err) {
        console.error("Failed to start torrent download:", err);
        useDownloadQueueStore.setState((prev) => ({
          magnetDownloads: prev.magnetDownloads.map((item) =>
            item.id === downloadId
              ? { ...item, status: "error" as const, error: String(err) }
              : item,
          ),
        }));
      }
    }
  };

  const toggleExpandItem = (id: string) => {
    setExpandedGames((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const calculateGameProgress = (game: QueuedGame) => {
    const selectedFiles = game.files.filter((f) => f.isSelected);
    if (selectedFiles.length === 0) {return 0;}
    const completedFiles = selectedFiles.filter((f) => f.status === "completed").length;
    return Math.round((completedFiles / selectedFiles.length) * 100);
  };

  return (
    <Stack gap="lg">
      {/* Header section */}
      <Group justify="space-between" align="center" wrap="wrap">
        <Box>
          <Group gap="xs">
            <Download size={24} color="#3b82f6" />
            <Title order={3}>Downloads</Title>
          </Group>
          <Text size="xs" c="dimmed">
            Track your downloads, active torrents, and repack packages
          </Text>
        </Box>

        {/* Aggregate Bandwidth Stats & Global Pause/Resume */}
        <Group gap="md">
          {magnetDownloads.some((d) => d.status !== "completed") && (
            <Button
              size="xs"
              variant="light"
              color={
                magnetDownloads.some(
                  (d) => d.status === "downloading" || d.status === "checking",
                )
                  ? "yellow"
                  : "teal"
              }
              leftSection={
                magnetDownloads.some(
                  (d) => d.status === "downloading" || d.status === "checking",
                ) ? (
                  <Pause size={14} />
                ) : (
                  <Play size={14} />
                )
              }
              radius="md"
              onClick={() => toggleAllDownloadsPause()}
            >
              {magnetDownloads.some(
                (d) => d.status === "downloading" || d.status === "checking",
              )
                ? "Pause All"
                : "Resume All"}
            </Button>
          )}
          <Paper p="xs" radius="md" bg="var(--mantine-color-default)">
            <Group gap="xs">
              <ArrowDown size={16} color="#38d9a9" />
              <Box>
                <Text size="xs" c="dimmed" style={{ lineHeight: 1 }}>
                  Download
                </Text>
                <Text size="sm" fw={700} ff="monospace" c="teal.4">
                  {aggregateStats.totalDownSpeed}
                </Text>
              </Box>
            </Group>
          </Paper>

          <Paper p="xs" radius="md" bg="var(--mantine-color-default)">
            <Group gap="xs">
              <ArrowUp size={16} color="#4dabf7" />
              <Box>
                <Text size="xs" c="dimmed" style={{ lineHeight: 1 }}>
                  Upload
                </Text>
                <Text size="sm" fw={700} ff="monospace" c="blue.4">
                  {aggregateStats.totalUpSpeed}
                </Text>
              </Box>
            </Group>
          </Paper>
        </Group>
      </Group>

      {/* Magnet Link Quick Paste Bar */}
      <Paper p="md" radius="md" bg="var(--mantine-color-default)">
        <form onSubmit={handleAddMagnet}>
          <Group gap="sm">
            <TextInput
              style={{ flex: 1 }}
              placeholder="Paste a magnet link or torrent URL..."
              value={magnetInput}
              onChange={(e) => setMagnetInput(e.target.value)}
              leftSection={<Magnet size={16} color="#3b82f6" />}
              radius="md"
              size="sm"
            />
            <Button
              type="submit"
              color="blue"
              size="sm"
              radius="md"
              leftSection={<DownloadCloud size={16} />}
            >
              Add Download
            </Button>
          </Group>
        </form>
      </Paper>

      {/* In-App Magnet / Torrent Downloads List */}
      {magnetDownloads.length > 0 && (
        <Stack gap="sm">
          <Group justify="space-between" align="center">
            <Text fw={700} size="sm" c="blue.4">
              Torrent Downloads ({magnetDownloads.length})
            </Text>
          </Group>

          {magnetDownloads.map((item) => {
            const isExpanded = expandedGames[item.id] ?? false;
            const selectedFiles = item.files?.filter((f) => f.isSelected) || [];
            const completedCount = item.files?.filter((f) => f.isSelected && f.status === "completed").length || 0;

            return (
              <Paper
                key={item.id}
                p="md"
                radius="md"
                bg="var(--mantine-color-default)"
                style={{
                  border:
                    item.status === "downloading"
                      ? "1px solid var(--mantine-color-blue-8)"
                      : "1px solid var(--mantine-color-default-border)",
                }}
              >
                <Stack gap="sm">
                  <Group justify="space-between" align="center" wrap="nowrap">
                    <Group gap="md" style={{ flex: 1, minWidth: 0 }}>
                      {item.coverUrl && (
                        <Image
                          src={item.coverUrl}
                          w={45}
                          h={60}
                          radius="xs"
                          fallbackSrc="https://placehold.co/45x60/12141d/3b82f6?text=DL"
                          style={{ objectFit: "cover", borderRadius: "4px", flexShrink: 0 }}
                        />
                      )}
                      <Box style={{ flex: 1, minWidth: 0 }}>
                        <Group gap="xs" mb={2}>
                          <Text fw={700} size="sm" lineClamp={1}>
                            {item.title}
                          </Text>
                          <Badge
                            color={item.kind === "direct" ? "violet" : "blue"}
                            size="xs"
                            variant="filled"
                          >
                            {item.kind === "direct" ? "Direct" : "Torrent"}
                          </Badge>
                          {(() => {
                            const isParentChecking =
                              item.status === "checking" ||
                              (item.status === "downloading" &&
                                (item.eta?.includes("Rehashing") ||
                                  item.eta?.includes("Checking")));
                            return (
                              <Badge
                                color={
                                  item.status === "completed"
                                    ? "teal"
                                    : item.status === "error"
                                    ? "red"
                                    : isParentChecking
                                    ? "orange"
                                    : item.status === "downloading"
                                    ? "cyan"
                                    : "yellow"
                                }
                                size="xs"
                                variant="light"
                              >
                                {isParentChecking ? "checking files" : item.status}
                              </Badge>
                            );
                          })()}
                        </Group>
                        <Group gap="md">
                          <Text size="xs" c="dimmed" ff="monospace">
                            {item.downloaded} / {item.size} (
                            {item.progress > 0 && item.progress < 1
                              ? item.progress.toFixed(2)
                              : item.progress.toFixed(1)}
                            %)
                          </Text>
                          {item.files && item.files.length > 0 && (
                            <Text size="xs" c="dimmed">
                              • {completedCount} / {selectedFiles.length} files
                            </Text>
                          )}
                          {(item.status === "downloading" || item.status === "checking") && (
                            <Group gap={6}>
                              {item.status === "downloading" && (
                                <>
                                  <Text size="xs" c="teal.4" ff="monospace" fw={600}>
                                    ⚡ ↓ {item.speed}
                                  </Text>
                                  {item.uploadSpeed && (
                                    <Text size="xs" c="blue.4" ff="monospace" fw={600}>
                                      ↑ {item.uploadSpeed}
                                    </Text>
                                  )}
                                  {typeof item.peers === "number" && item.peers > 0 && (
                                    <Badge size="xs" color="indigo" variant="outline">
                                      {item.peers} peers
                                    </Badge>
                                  )}
                                </>
                              )}
                              <Text size="xs" c="dimmed">
                                • {item.eta}
                              </Text>
                            </Group>
                          )}
                          {item.downloadDir && (
                            <Tooltip label="Open Download Folder in File Explorer">
                              <Group
                                gap={4}
                                style={{ cursor: "pointer" }}
                                onClick={() => handleOpenFolder(item.downloadDir)}
                              >
                                <FolderOpen size={12} color="var(--mantine-color-blue-4)" />
                                <Text
                                  size="11px"
                                  c="blue.4"
                                  truncate
                                  style={{
                                    maxWidth: 240,
                                    textDecoration: "underline",
                                    textUnderlineOffset: "2px",
                                  }}
                                >
                                  {item.downloadDir}
                                </Text>
                              </Group>
                            </Tooltip>
                          )}
                        </Group>
                      </Box>
                    </Group>

                    <Group gap="xs">
                      {item.kind !== "direct" && (item.status === "completed" || item.progress >= 100) && (
                        <Tooltip label="Detect setup.exe, launch installer, and auto-add to Library via desktop shortcut watcher">
                          <Button
                            size="xs"
                            color="teal"
                            variant="filled"
                            leftSection={<Play size={13} fill="white" />}
                            radius="md"
                            onClick={() => handleInstallDownloadedGame(item)}
                          >
                            INSTALL
                          </Button>
                        </Tooltip>
                      )}

                      {item.downloadDir && (
                        <Tooltip label="Open Download Folder">
                          <ActionIcon
                            variant="light"
                            color="blue"
                            size="sm"
                            radius="md"
                            onClick={() => handleOpenFolder(item.downloadDir)}
                          >
                            <FolderOpen size={14} />
                          </ActionIcon>
                        </Tooltip>
                      )}

                      {item.magnetUrl && (
                        <Tooltip label="Force Recheck / Verify Existing Files on Disk">
                          <ActionIcon
                            variant="light"
                            color="indigo"
                            size="sm"
                            radius="md"
                            loading={item.status === "checking"}
                            onClick={() => handleRecheckMagnet(item)}
                          >
                            <RotateCw size={14} />
                          </ActionIcon>
                        </Tooltip>
                      )}

                      {item.status !== "completed" && (
                        <Tooltip
                          label={
                            item.status === "downloading" ||
                            item.status === "checking"
                              ? "Pause"
                              : "Resume"
                          }
                        >
                          <ActionIcon
                            variant="light"
                            color={
                              item.status === "downloading" ||
                              item.status === "checking"
                                ? "yellow"
                                : "teal"
                            }
                            size="sm"
                            radius="md"
                            onClick={() =>
                              handleToggleMagnetPause(
                                item.id,
                                item.infoHash,
                                item.status,
                              )
                            }
                          >
                            {item.status === "downloading" ||
                            item.status === "checking" ? (
                              <Pause size={14} />
                            ) : (
                              <Play size={14} />
                            )}
                          </ActionIcon>
                        </Tooltip>
                      )}

                      {item.files && item.files.length > 0 && (
                        <Tooltip label="Expand/Collapse Selective Files">
                          <ActionIcon
                            variant="default"
                            size="sm"
                            radius="md"
                            onClick={() => toggleExpandItem(item.id)}
                          >
                            {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                          </ActionIcon>
                        </Tooltip>
                      )}

                      <Tooltip label="Remove / Delete from Downloads">
                        <ActionIcon
                          variant="subtle"
                          color="red"
                          size="sm"
                          radius="md"
                          onClick={() => setDeleteTarget(item)}
                        >
                          <X size={14} />
                        </ActionIcon>
                      </Tooltip>
                    </Group>
                  </Group>

                  <Progress
                    value={item.progress}
                    color={
                      item.status === "completed"
                        ? "teal"
                        : item.status === "error"
                        ? "red"
                        : item.status === "checking"
                        ? "orange"
                        : "blue"
                    }
                    size="sm"
                    radius="xl"
                    animated={item.status === "downloading" || item.status === "checking"}
                  />

                  {item.status === "error" && item.error && (
                    <Alert color="red" variant="light" radius="md" p="xs">
                      <Text size="xs" fw={500}>
                        {item.error}
                      </Text>
                    </Alert>
                  )}

                  {installStatusMsg && installStatusMsg.id === item.id && (
                    <Alert
                      color={
                        installStatusMsg.type === "success"
                          ? "teal"
                          : installStatusMsg.type === "error"
                            ? "red"
                            : "blue"
                      }
                      radius="md"
                      p="xs"
                      withCloseButton
                      onClose={() => setInstallStatusMsg(null)}
                    >
                      <Text size="xs" fw={600}>
                        {installStatusMsg.text}
                      </Text>
                    </Alert>
                  )}

                  {/* Expandable Files List for Torrent */}
                  {isExpanded && item.files && (
                    <Paper
                      p="xs"
                      bg="var(--mantine-color-default)"
                      style={{ border: "1px solid var(--mantine-color-default-border)" }}
                      radius="sm"
                      mt="xs"
                    >
                      <Stack gap={6}>
                        <Group justify="space-between" align="center" mb={4} wrap="wrap" gap="xs">
                          <Text size="xs" fw={700} c="dimmed">
                            Selective Files Breakdown:
                          </Text>

                          <SegmentedControl
                            size="xs"
                            value={activeFilesFilter[item.id] ? "active" : "all"}
                            onChange={(val) =>
                              setActiveFilesFilter((prev) => ({
                                ...prev,
                                [item.id]: val === "active",
                              }))
                            }
                            data={[
                              {
                                label: `All Files (${item.files.length})`,
                                value: "all",
                              },
                              {
                                label: `Active Only (${item.files.filter((f) => f.isSelected).length})`,
                                value: "active",
                              },
                            ]}
                            color="brandCyan"
                            radius="md"
                          />
                        </Group>

                        {(() => {
                          const isOnlyActive = Boolean(activeFilesFilter[item.id]);
                          const filteredFiles = item.files.filter(
                            (file) => !isOnlyActive || file.isSelected,
                          );

                          if (filteredFiles.length === 0) {
                            return (
                              <Paper p="sm" bg="var(--mantine-color-body)" radius="xs">
                                <Text size="xs" c="dimmed" ta="center">
                                  No active files selected for download.
                                </Text>
                              </Paper>
                            );
                          }

                          return filteredFiles.map((file) => {
                            const filePct = file.progressPercent ?? (file.status === "completed" ? 100 : 0);
                            const isParentRehashing =
                              item.status === "checking" ||
                              (item.status === "downloading" &&
                                (item.eta?.includes("Rehashing") ||
                                  item.eta?.includes("Checking")));
                            const effectiveFileStatus =
                              file.isSelected &&
                              file.status !== "completed" &&
                              file.status !== "skipped" &&
                              isParentRehashing
                                ? "checking"
                                : file.status;
                            return (
                              <Paper
                                key={file.id}
                              p="xs"
                              radius="xs"
                              bg={file.isSelected ? "var(--mantine-color-default)" : "var(--mantine-color-body)"}
                              style={{
                                opacity: file.isSelected ? 1 : 0.5,
                                border:
                                  effectiveFileStatus === "checking"
                                    ? "1px solid var(--mantine-color-orange-7)"
                                    : effectiveFileStatus === "downloading"
                                    ? "1px solid var(--mantine-color-teal-7)"
                                    : effectiveFileStatus === "paused"
                                    ? "1px solid var(--mantine-color-orange-7)"
                                    : "1px solid var(--mantine-color-default-border)",
                              }}
                            >
                              <Stack gap={4}>
                                <Group justify="space-between" align="center">
                                  <Group gap="xs" style={{ flex: 1, minWidth: 0 }}>
                                    <Checkbox
                                      checked={file.isSelected}
                                      disabled={!file.isOptional}
                                      onChange={() =>
                                        toggleMagnetFileSelection(item.id, file.id)
                                      }
                                      size="xs"
                                    />
                                    {file.name.endsWith(".exe") ? (
                                      <FileCode size={13} color="#38d9a9" />
                                    ) : file.name.includes(".bin") ? (
                                      <HardDrive size={13} color="#4dabf7" />
                                    ) : (
                                      <FileText size={13} color="#adb5bd" />
                                    )}
                                    <Text size="xs" fw={600} lineClamp={1}>
                                      {file.name}
                                    </Text>
                                    {file.isOptional && (
                                      <Badge size="xs" color="violet" variant="subtle">
                                        Optional
                                      </Badge>
                                    )}
                                  </Group>

                                  <Group gap="xs">
                                    <Text size="11px" c="dimmed" ff="monospace">
                                      {file.downloadedFormatted
                                        ? `${file.downloadedFormatted} / ${file.size} (${filePct.toFixed(1)}%)`
                                        : `${file.size} (0.0%)`}
                                    </Text>
                                    {effectiveFileStatus === "completed" && (
                                      <Badge
                                        size="xs"
                                        color="teal"
                                        variant="light"
                                        leftSection={<CheckCircle2 size={10} />}
                                      >
                                        Done
                                      </Badge>
                                    )}
                                    {effectiveFileStatus === "checking" && (
                                      <Badge
                                        size="xs"
                                        color="orange"
                                        variant="light"
                                        leftSection={<RotateCw size={10} />}
                                      >
                                        Verifying
                                      </Badge>
                                    )}
                                    {effectiveFileStatus === "downloading" && (
                                      <Badge size="xs" color="teal" variant="filled">
                                        Downloading
                                      </Badge>
                                    )}
                                    {effectiveFileStatus === "paused" && (
                                      <Badge
                                        size="xs"
                                        color="orange"
                                        variant="light"
                                        leftSection={<Pause size={10} />}
                                      >
                                        Paused
                                      </Badge>
                                    )}
                                    {effectiveFileStatus === "pending" && (
                                      <Badge
                                        size="xs"
                                        color="gray"
                                        variant="light"
                                        leftSection={<Clock size={10} />}
                                      >
                                        Queued
                                      </Badge>
                                    )}
                                    {effectiveFileStatus === "skipped" && (
                                      <Badge size="xs" color="dark" variant="outline">
                                        Skipped
                                      </Badge>
                                    )}
                                  </Group>
                                </Group>

                                {file.isSelected && (
                                  <Progress
                                    value={filePct}
                                    color={
                                      file.status === "completed"
                                        ? "teal"
                                        : file.status === "checking"
                                        ? "orange"
                                        : file.status === "paused"
                                        ? "orange"
                                        : "teal"
                                    }
                                    size="xs"
                                    radius="xl"
                                    animated={file.status === "downloading" || file.status === "checking"}
                                  />
                                )}
                              </Stack>
                            </Paper>
                          );
                        });
                      })()}
                    </Stack>
                    </Paper>
                  )}
                </Stack>
              </Paper>
            );
          })}
        </Stack>
      )}

      {/* Queued Direct Filehost Repack Games */}
      {queuedGames.length > 0 && (
        <Stack gap="sm">
          <Group justify="space-between" align="center">
            <Text fw={700} size="sm" c="blue.4">
              Direct Filehost Repacks ({queuedGames.length})
            </Text>
          </Group>

          {queuedGames.map((game) => {
            const isExpanded = expandedGames[game.id] ?? true;
            const progress = calculateGameProgress(game);
            const totalSelected = game.files.filter((f) => f.isSelected).length;
            const completedCount = game.files.filter((f) => f.isSelected && f.status === "completed").length;

            return (
              <Paper
                key={game.id}
                p="md"
                radius="md"
                bg="var(--mantine-color-default)"
                style={{ border: "1px solid var(--mantine-color-blue-8)" }}
              >
                <Stack gap="sm">
                  <Group justify="space-between" align="center">
                    <Group gap="md" style={{ flex: 1, minWidth: 0 }}>
                      {game.coverUrl && (
                        <Image
                          src={game.coverUrl}
                          w={45}
                          h={60}
                          radius="xs"
                          style={{ objectFit: "cover", borderRadius: "4px" }}
                        />
                      )}
                      <Box style={{ flex: 1, minWidth: 0 }}>
                        <Group gap="xs" mb={2}>
                          <Text fw={700} size="sm" lineClamp={1}>
                            {game.title}
                          </Text>
                          <Badge color="blue" size="xs" variant="filled">
                            Direct Link
                          </Badge>
                          <Badge color={game.status === "downloading" ? "teal" : "yellow"} size="xs" variant="light">
                            {game.status}
                          </Badge>
                        </Group>
                        <Text size="xs" c="dimmed">
                          {completedCount} of {totalSelected} files finished
                        </Text>
                      </Box>
                    </Group>

                    <Group gap="xs">
                      <Tooltip label={game.status === "downloading" ? "Pause All" : "Resume All"}>
                        <ActionIcon
                          variant="light"
                          color={game.status === "downloading" ? "yellow" : "teal"}
                          size="sm"
                          radius="md"
                          onClick={() => toggleGamePause(game.id)}
                        >
                          {game.status === "downloading" ? <Pause size={14} /> : <Play size={14} />}
                        </ActionIcon>
                      </Tooltip>

                      <Tooltip label="Expand/Collapse Files Breakdown">
                        <ActionIcon
                          variant="default"
                          size="sm"
                          radius="md"
                          onClick={() => toggleExpandItem(game.id)}
                        >
                          {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        </ActionIcon>
                      </Tooltip>

                      <Tooltip label="Remove Game from Queue">
                        <ActionIcon
                          variant="subtle"
                          color="red"
                          size="sm"
                          radius="md"
                          onClick={() => removeGameFromQueue(game.id)}
                        >
                          <X size={14} />
                        </ActionIcon>
                      </Tooltip>
                    </Group>
                  </Group>

                  <Progress value={progress} color="teal" size="sm" radius="xl" animated={game.status === "downloading"} />

                  {/* Expandable File List with Reordering & Selection */}
                  {isExpanded && (
                    <Paper
                      p="xs"
                      bg="var(--mantine-color-default)"
                      style={{ border: "1px solid var(--mantine-color-default-border)" }}
                      radius="sm"
                      mt="xs"
                    >
                      <Stack gap={6}>
                        <Text size="xs" fw={700} c="dimmed" mb={4}>
                          File Parts Breakdown & Download Priority Order:
                        </Text>
                        {game.files.map((file, idx) => (
                          <Paper
                            key={file.id}
                            p="xs"
                            radius="xs"
                            bg={file.isSelected ? "var(--mantine-color-default)" : "var(--mantine-color-body)"}
                            style={{
                              opacity: file.isSelected ? 1 : 0.6,
                              border:
                                file.status === "downloading"
                                  ? "1px solid var(--mantine-color-teal-7)"
                                  : "1px solid var(--mantine-color-default-border)",
                            }}
                          >
                            <Group justify="space-between" align="center">
                              <Group gap="xs" style={{ flex: 1, minWidth: 0 }}>
                                <Badge size="xs" variant="outline" color="gray">
                                  #{file.order}
                                </Badge>

                                <Checkbox
                                  checked={file.isSelected}
                                  disabled={!file.isOptional}
                                  onChange={() => toggleFileSelection(game.id, file.id)}
                                  size="xs"
                                />

                                <Text size="xs" fw={600} lineClamp={1}>
                                  {file.name}
                                </Text>

                                {file.isOptional && (
                                  <Badge size="xs" color="violet" variant="subtle">
                                    Optional
                                  </Badge>
                                )}
                              </Group>

                              <Group gap="xs">
                                <Text size="11px" c="dimmed" ff="monospace">
                                  {file.size}
                                </Text>

                                {file.status === "completed" && (
                                  <Badge size="xs" color="teal" variant="light" leftSection={<CheckCircle2 size={10} />}>
                                    Done
                                  </Badge>
                                )}
                                {file.status === "downloading" && (
                                  <Badge size="xs" color="teal" variant="filled">
                                    Downloading
                                  </Badge>
                                )}
                                {file.status === "pending" && (
                                  <Badge size="xs" color="gray" variant="light" leftSection={<Clock size={10} />}>
                                    Queued
                                  </Badge>
                                )}
                                {file.status === "skipped" && (
                                  <Badge size="xs" color="dark" variant="outline">
                                    Skipped
                                  </Badge>
                                )}

                                {/* File Reordering Buttons */}
                                <Group gap={2}>
                                  <ActionIcon
                                    size="xs"
                                    variant="subtle"
                                    disabled={idx === 0}
                                    onClick={() => moveFileOrder(game.id, file.id, "up")}
                                  >
                                    <ChevronUp size={12} />
                                  </ActionIcon>
                                  <ActionIcon
                                    size="xs"
                                    variant="subtle"
                                    disabled={idx === game.files.length - 1}
                                    onClick={() => moveFileOrder(game.id, file.id, "down")}
                                  >
                                    <ChevronDown size={12} />
                                  </ActionIcon>
                                </Group>
                              </Group>
                            </Group>
                          </Paper>
                        ))}
                      </Stack>
                    </Paper>
                  )}
                </Stack>
              </Paper>
            );
          })}
        </Stack>
      )}
      {queuedGames.length === 0 && magnetDownloads.length === 0 && (
        <Paper
          p={60}
          radius="lg"
          style={{ textAlign: "center" }}
          bg="var(--mantine-color-default)"
        >
          <DownloadCloud
            size={40}
            color="#5c5f66"
            style={{ margin: "0 auto" }}
          />
          <Text size="md" fw={700} c="white" mt="xs">
            No Active Downloads
          </Text>
          <Text size="xs" c="dimmed">
            Paste a magnet link or select download options on any FitGirl repack
            to start downloading.
          </Text>
        </Paper>
      )}

      {/* Delete Confirmation Modal with Hold to Delete */}
      <Modal
        opened={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title={
          <Group gap="xs">
            <AlertTriangle size={18} color="var(--mantine-color-red-4)" />
            <Text fw={700} size="sm" c="red.4">
              Delete Torrent Download
            </Text>
          </Group>
        }
        radius="lg"
        centered
        size="md"
        styles={{
          content: {
            backgroundColor: "var(--mantine-color-body)",
            border: "1px solid var(--mantine-color-dark-4)",
          },
        }}
      >
        {deleteTarget && (
          <Stack gap="md">
            <Paper p="sm" radius="md" bg="var(--mantine-color-default)">
              <Group align="flex-start" gap="md" wrap="nowrap">
                {deleteTarget.coverUrl && (
                  <Image
                    src={deleteTarget.coverUrl}
                    w={55}
                    h={75}
                    radius="sm"
                    fallbackSrc="https://placehold.co/55x75/12141d/3b82f6?text=Cover"
                    style={{ objectFit: "cover", flexShrink: 0 }}
                  />
                )}
                <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
                  <Text fw={700} size="sm" lineClamp={2}>
                    {deleteTarget.title}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {deleteTarget.downloaded} of {deleteTarget.size} ({deleteTarget.progress.toFixed(1)}%)
                  </Text>
                  {deleteTarget.downloadDir && (
                    <Group gap={4}>
                      <Folder size={12} color="var(--mantine-color-blue-4)" />
                      <Text size="11px" c="dimmed" truncate style={{ maxWidth: 280 }}>
                        {deleteTarget.downloadDir}
                      </Text>
                    </Group>
                  )}
                </Stack>
              </Group>
            </Paper>

            <Alert
              variant="light"
              color="red"
              title="Choose Deletion Scope"
              icon={<AlertTriangle size={16} />}
              radius="md"
            >
              <Text size="xs">
                You can remove this item from your app queue while keeping your files, or permanently delete the downloaded folder from disk.
              </Text>
            </Alert>

            <Divider my="xs" />

            <Stack gap="sm">
              <Button
                variant="light"
                color="gray"
                fullWidth
                radius="md"
                size="sm"
                onClick={handleRemoveAppOnly}
              >
                Remove from App Only (Keep Files on Disk)
              </Button>

              <HoldToConfirmButton
                label="HOLD TO DELETE FILES & REMOVE"
                holdingLabel="DELETING DOWNLOADED FILES..."
                color="red"
                size="sm"
                fullWidth
                onConfirmed={handleConfirmDeleteFiles}
              />
            </Stack>
          </Stack>
        )}
      </Modal>
    </Stack>
  );
};

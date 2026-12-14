"use client";

import React, { useState, useMemo, useCallback, useEffect } from "react";
import {
  Modal,
  Box,
  Group,
  Stack,
  Text,
  Title,
  TextInput,
  SimpleGrid,
  Card,
  Badge,
  Button,
  ActionIcon,
  ScrollArea,
  Tooltip,
  Loader,
  Center,
  Menu,
} from "@mantine/core";
import {
  Search,
  X,
  RefreshCw,
  ExternalLink,
  MapPin,
  ChevronDown,
  Layers,
  Map as MapIcon,
  PictureInPicture2,
  Check,
} from "lucide-react";
import { GameMapInfo, useAllGameMaps } from "../../lib/gameMaps";
import { MapViewerModal } from "./MapViewerModal";
import { openInBrowser } from "../../lib/openUrl";
import { openMapOverlay } from "../../lib/mapOverlay";
import { listOfflineMaps, checkOfflineMapUpdateAvailable } from "../../lib/offlineMapStore";

interface MapsBrowserModalProps {
  opened: boolean;
  onClose: () => void;
  onSelectMap?: (gameSlug: string, mapSlug: string, gameTitle: string) => void;
}

interface GameGroupItem {
  groupKey: string;
  gameTitle: string;
  gameSlug: string;
  maps: GameMapInfo[];
  primaryMap: GameMapInfo;
  totalLocations: number;
}

const ROMAN_TO_NUM: Record<string, string> = {
  i: "1", ii: "2", iii: "3", iv: "4", v: "5",
  vi: "6", vii: "7", viii: "8", ix: "9", x: "10",
};

const ACRONYM_EXPANSIONS: Array<[RegExp, string]> = [
  [/\bgta\b/g, "grand theft auto"],
  [/\brdr\b/g, "red dead redemption"],
  [/\btes\b/g, "the elder scrolls"],
  [/\bac\b/g, "assassins creed"],
  [/\bbg\b/g, "baldurs gate"],
  [/\bfnv\b/g, "fallout new vegas"],
  [/\bmgs\b/g, "metal gear solid"],
];

function normalizeMapText(val: string): string {
  let s = String(val || "")
    .toLowerCase()
    .replace(/\.(?=[a-z0-9])/gi, "")
    .replace(/[’'`™®©:–—-]/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (const [re, rep] of ACRONYM_EXPANSIONS) {
    s = s.replace(re, rep);
  }
  s = s
    .split(" ")
    .map((tok) => ROMAN_TO_NUM[tok] || tok)
    .join(" ");
  return s;
}

function getCanonicalGroupKey(gameSlug: string, gameTitle: string): string {
  return normalizeMapText(gameTitle || gameSlug).replace(/^the\s+/, "").trim() || gameSlug;
}

// ---------------------------------------------------------------------------
// Game Map Card
// ---------------------------------------------------------------------------

interface GameMapGridCardProps {
  group: GameGroupItem;
  onOpenMap: (gameSlug: string, mapSlug: string, gameTitle: string) => void;
  downloadedMaps?: string[];
  updatedMaps?: Set<string>;
  isDevMode?: boolean;
}

const GameMapGridCard = React.memo(function GameMapGridCard({
  group,
  onOpenMap,
  downloadedMaps,
  updatedMaps,
  isDevMode = false,
}: GameMapGridCardProps) {
  const { gameTitle, gameSlug, maps, primaryMap } = group;
  const mgMaps = useMemo(() => maps.filter((m) => m.source !== "wand"), [maps]);
  const wandMaps = useMemo(() => maps.filter((m) => m.source === "wand"), [maps]);
  const hasV1 = mgMaps.length > 0;
  const hasV2 = wandMaps.length > 0;
  const hasBothSources = hasV1 && hasV2;

  const [selectedSource, setSelectedSource] = useState<"mapgenie" | "wand">(
    hasV1 ? "mapgenie" : "wand",
  );

  const activeMaps = hasBothSources
    ? (selectedSource === "wand" ? wandMaps : mgMaps)
    : maps;
  const activePrimary = activeMaps[0] || primaryMap;
  const primaryMSlug = activePrimary.slug || activePrimary.map_slug || "default";
  const activeLocations = useMemo(
    () => activeMaps.reduce((sum, m) => sum + (m.locations_count || 0), 0),
    [activeMaps],
  );
  const mgLocs = useMemo(
    () => mgMaps.reduce((sum, m) => sum + (m.locations_count || 0), 0),
    [mgMaps],
  );
  const wandLocs = useMemo(
    () => wandMaps.reduce((sum, m) => sum + (m.locations_count || 0), 0),
    [wandMaps],
  );

  const imageCandidates = useMemo(() => {
    const list: string[] = [];
    if (primaryMap.game_card && primaryMap.game_card.startsWith("http")) {list.push(primaryMap.game_card);}
    if (primaryMap.game_image && primaryMap.game_image.startsWith("http")) {list.push(primaryMap.game_image);}
    if (primaryMap.thumbnail_url && primaryMap.thumbnail_url.startsWith("http")) {list.push(primaryMap.thumbnail_url);}
    list.push(`https://media.mapgenie.io/v2/assets/prod/games/${gameSlug}/gamecard.jpg`);
    list.push(`https://media.mapgenie.io/v2/assets/prod/games/${gameSlug}/preview.jpg`);
    list.push(`https://cdn.mapgenie.io/images/games/${gameSlug}/gamecard.jpg`);
    return Array.from(new Set(list.filter(Boolean)));
  }, [primaryMap, gameSlug]);

  const [imgIdx, setImgIdx] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);

  const currentImg = imageCandidates[imgIdx] || "";

  const handleImgError = useCallback(() => {
    if (imgIdx + 1 < imageCandidates.length) {
      setImgIdx((prev) => prev + 1);
    } else {
      setImgFailed(true);
    }
  }, [imgIdx, imageCandidates.length]);

  const hasMultipleMaps = activeMaps.length > 1;

  const isAnyMapUpdated = useMemo(() => {
    if (!updatedMaps) {return false;}
    return maps.some((m) => {
      const s = m.map_slug || "default";
      return updatedMaps.has(`${gameSlug}_${s}`);
    });
  }, [maps, gameSlug, updatedMaps]);

  const isAnyMapDownloaded = useMemo(() => {
    if (!downloadedMaps) {return false;}
    return maps.some((m) => {
      const s = m.map_slug || "default";
      return downloadedMaps.includes(`${gameSlug}_${s}`);
    });
  }, [maps, gameSlug, downloadedMaps]);

  return (
    <Card
      radius="md"
      padding={0}
      style={{
        backgroundColor: "#11141c",
        border: "1px solid #1e2433",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        transition: "transform 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease",
      }}
      styles={{
        root: {
          "&:hover": {
            transform: "translateY(-3px)",
            borderColor: "#3b4661",
            boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
          },
        },
      }}
    >
      {/* Artwork Header */}
      <Box
        style={{
          position: "relative",
          width: "100%",
          height: 140,
          backgroundColor: "#090b10",
          overflow: "hidden",
          cursor: "pointer",
        }}
        onClick={() => onOpenMap(gameSlug, primaryMSlug, gameTitle)}
      >
        {!imgFailed && currentImg ? (
          <img
            src={currentImg}
            alt={gameTitle}
            onError={handleImgError}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              display: "block",
            }}
          />
        ) : (
          <Center style={{ height: "100%", width: "100%", backgroundColor: "#141721" }}>
            <MapIcon size={36} color="#3b4661" />
          </Center>
        )}

        {/* Gradient Overlay */}
        <Box
          style={{
            position: "absolute",
            inset: 0,
            background: "linear-gradient(180deg, rgba(0,0,0,0.1) 0%, rgba(9,11,16,0.95) 100%)",
          }}
        />

        {/* Badge - Locations */}
        {activeLocations > 0 && (
          <Badge
            size="xs"
            variant="filled"
            color="dark"
            leftSection={<MapPin size={10} />}
            style={{
              position: "absolute",
              top: 8,
              left: 8,
              backgroundColor: "rgba(10,12,18,0.85)",
              border: "1px solid #283042",
              color: "#e2e8f0",
              fontWeight: 700,
            }}
          >
            {activeLocations.toLocaleString()} locations
          </Badge>
        )}

        {/* Multi-map badge */}
        {hasMultipleMaps && (
          <Badge
            size="xs"
            variant="filled"
            color="red"
            leftSection={<Layers size={10} />}
            style={{
              position: "absolute",
              top: 8,
              right: 8,
              fontWeight: 700,
            }}
          >
            {activeMaps.length} Maps
          </Badge>
        )}

        {/* Offline / Update Status Badge */}
        {isAnyMapUpdated ? (
          <Badge
            size="xs"
            variant="filled"
            leftSection={<RefreshCw size={10} />}
            style={{
              position: "absolute",
              bottom: 8,
              left: 8,
              backgroundColor: "#d97706",
              color: "#ffffff",
              fontWeight: 700,
            }}
          >
            UPDATE AVAILABLE
          </Badge>
        ) : isAnyMapDownloaded ? (
          <Badge
            size="xs"
            variant="filled"
            leftSection={<Check size={10} />}
            style={{
              position: "absolute",
              bottom: 8,
              left: 8,
              backgroundColor: "rgba(22, 101, 52, 0.9)",
              color: "#4ade80",
              fontWeight: 700,
            }}
          >
            OFFLINE READY
          </Badge>
        ) : null}

        {/* MapGenie / Wand Source Switcher Badges */}
        <Group
          gap={4}
          style={{
            position: "absolute",
            bottom: 8,
            right: 8,
          }}
        >
          {hasV1 && (
            <Badge
              size="xs"
              variant="filled"
              onClick={
                hasBothSources
                  ? (e) => {
                      e.stopPropagation();
                      setSelectedSource("mapgenie");
                    }
                  : undefined
              }
              style={{
                cursor: hasBothSources ? "pointer" : "default",
                backgroundColor:
                  !hasBothSources || selectedSource === "mapgenie"
                    ? "rgba(14, 116, 144, 0.95)"
                    : "rgba(10, 12, 18, 0.8)",
                border:
                  !hasBothSources || selectedSource === "mapgenie"
                    ? "1px solid rgba(56, 189, 248, 0.85)"
                    : "1px solid rgba(56, 189, 248, 0.25)",
                color: !hasBothSources || selectedSource === "mapgenie" ? "#ffffff" : "#94a3b8",
                fontWeight: 700,
                letterSpacing: "0.02em",
              }}
            >
              MapGenie
            </Badge>
          )}
          {hasV2 && (
            <Badge
              size="xs"
              variant="filled"
              onClick={
                hasBothSources
                  ? (e) => {
                      e.stopPropagation();
                      setSelectedSource("wand");
                    }
                  : undefined
              }
              style={{
                cursor: hasBothSources ? "pointer" : "default",
                backgroundColor:
                  !hasBothSources || selectedSource === "wand"
                    ? "rgba(109, 40, 217, 0.95)"
                    : "rgba(10, 12, 18, 0.8)",
                border:
                  !hasBothSources || selectedSource === "wand"
                    ? "1px solid rgba(167, 139, 250, 0.85)"
                    : "1px solid rgba(167, 139, 250, 0.25)",
                color: !hasBothSources || selectedSource === "wand" ? "#ffffff" : "#94a3b8",
                fontWeight: 700,
                letterSpacing: "0.02em",
              }}
            >
              Wand
            </Badge>
          )}
        </Group>
      </Box>

      {/* Card Content */}
      <Box style={{ padding: "12px 14px", flex: 1, display: "flex", flexDirection: "column" }}>
        <Text
          fw={700}
          size="sm"
          c="white"
          lineClamp={1}
          title={gameTitle}
          style={{ cursor: "pointer" }}
          onClick={() => onOpenMap(gameSlug, primaryMSlug, gameTitle)}
        >
          {gameTitle}
        </Text>

        <Text size="xs" c="dimmed" mt={2} lineClamp={1}>
          {hasMultipleMaps
            ? activeMaps.map((m) => m.title.replace(new RegExp(`^${gameTitle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*-\\s*`, "i"), "")).join(", ")
            : activePrimary.title}
        </Text>

        {hasBothSources && (
          <Group gap={6} mt={6} wrap="nowrap" style={{ fontSize: 11 }}>
            <Box
              onClick={() => setSelectedSource("mapgenie")}
              style={{
                cursor: "pointer",
                padding: "2px 6px",
                borderRadius: 4,
                backgroundColor: selectedSource === "mapgenie" ? "rgba(14, 116, 144, 0.22)" : "rgba(255,255,255,0.03)",
                border: `1px solid ${selectedSource === "mapgenie" ? "rgba(56, 189, 248, 0.5)" : "#1e2433"}`,
                color: selectedSource === "mapgenie" ? "#38bdf8" : "#94a3b8",
                fontWeight: 600,
                whiteSpace: "nowrap",
              }}
            >
              MG: {mgMaps.length}m · {mgLocs.toLocaleString()}
            </Box>
            <Box
              onClick={() => setSelectedSource("wand")}
              style={{
                cursor: "pointer",
                padding: "2px 6px",
                borderRadius: 4,
                backgroundColor: selectedSource === "wand" ? "rgba(109, 40, 217, 0.22)" : "rgba(255,255,255,0.03)",
                border: `1px solid ${selectedSource === "wand" ? "rgba(167, 139, 250, 0.5)" : "#1e2433"}`,
                color: selectedSource === "wand" ? "#c4b5fd" : "#94a3b8",
                fontWeight: 600,
                whiteSpace: "nowrap",
              }}
            >
              Wand: {wandMaps.length}m · {wandLocs.toLocaleString()}
            </Box>
          </Group>
        )}

        {/* Action Buttons */}
        <Group gap={6} mt="auto" pt={12}>
          {hasMultipleMaps ? (
            <Menu shadow="md" width={220} position="bottom-start">
              <Menu.Target>
                <Button
                  size="xs"
                  variant="filled"
                  color="red"
                  fullWidth
                  rightSection={<ChevronDown size={14} />}
                  style={{ flex: 1, fontSize: 12, fontWeight: 700 }}
                >
                  Explore Maps
                </Button>
              </Menu.Target>
              <Menu.Dropdown style={{ backgroundColor: "#141722", border: "1px solid #283042" }}>
                <Menu.Label style={{ color: "#718096", fontSize: 10, fontWeight: 800 }}>SELECT MAP</Menu.Label>
                {activeMaps.map((m) => {
                  const mSlug = m.map_slug || "default";
                  const targetSlug = m.slug || mSlug;
                  const cleanName = m.title.replace(new RegExp(`^${gameTitle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*-\\s*`, "i"), "");
                  const isDownloaded = downloadedMaps?.includes(`${gameSlug}_${mSlug}`);
                  const hasUpdate = updatedMaps?.has(`${gameSlug}_${mSlug}`);
                  const isV2 = m.source === "wand";
                  return (
                    <Menu.Item
                      key={targetSlug}
                      onClick={() => onOpenMap(gameSlug, targetSlug, gameTitle)}
                      rightSection={
                        <Group gap={6}>
                          <Badge
                            size="xs"
                            variant="light"
                            color={isV2 ? "violet" : "cyan"}
                            style={{ fontSize: 9 }}
                          >
                            {isV2 ? "Wand" : "MapGenie"}
                          </Badge>
                          {hasUpdate ? (
                            <Badge size="xs" color="yellow" variant="filled" style={{ fontSize: 9 }}>
                              UPDATE
                            </Badge>
                          ) : isDownloaded ? (
                            <Badge size="xs" color="green" variant="light" style={{ fontSize: 9 }}>
                              OFFLINE
                            </Badge>
                          ) : null}
                          {m.locations_count ? (
                            <Text size="xs" c="dimmed">
                              {m.locations_count}
                            </Text>
                          ) : null}
                        </Group>
                      }
                      style={{ color: "#e2e8f0", fontSize: 12, fontWeight: 600 }}
                    >
                      {cleanName}
                    </Menu.Item>
                  );
                })}
              </Menu.Dropdown>
            </Menu>
          ) : (
            <Button
              size="xs"
              variant="filled"
              color="red"
              fullWidth
              onClick={() => onOpenMap(gameSlug, primaryMSlug, gameTitle)}
              style={{ flex: 1, fontSize: 12, fontWeight: 700 }}
            >
              Open Map
            </Button>
          )}

          <Tooltip label="Open as Floating Overlay" position="top" withArrow>
            <ActionIcon
              size="md"
              variant="default"
              style={{ backgroundColor: "#181c27", borderColor: "#283042", color: "#60a5fa" }}
              onClick={(e) => {
                e.stopPropagation();
                openMapOverlay({
                  gameSlug,
                  mapSlug: primaryMSlug,
                  gameTitle,
                });
              }}
            >
              <PictureInPicture2 size={14} />
            </ActionIcon>
          </Tooltip>

          <Tooltip label="Open in MapGenie Browser" position="top" withArrow>
            <ActionIcon
              size="md"
              variant="default"
              style={{ backgroundColor: "#181c27", borderColor: "#283042", color: "#a0aec0" }}
              onClick={(e) => {
                e.stopPropagation();
                openInBrowser(primaryMap.url || `https://mapgenie.io/${gameSlug}`);
              }}
            >
              <ExternalLink size={14} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </Box>
    </Card>
  );
});

// ---------------------------------------------------------------------------
// Main Modal Component
// ---------------------------------------------------------------------------

export function MapsBrowserModal({ opened, onClose, onSelectMap }: MapsBrowserModalProps) {
  const { maps, isLoading, refresh } = useAllGameMaps();
  const [search, setSearch] = useState("");
  const [activeViewer, setActiveViewer] = useState<{
    gameSlug: string;
    mapSlug: string;
    gameTitle: string;
  } | null>(null);

  const [downloadedMaps, setDownloadedMaps] = useState<string[]>([]);
  const [updatedMaps, setUpdatedMaps] = useState<Set<string>>(new Set());
  const [isDevMode, setIsDevMode] = useState<boolean>(
    process.env.NODE_ENV === "development",
  );

  useEffect(() => {
    if (process.env.NODE_ENV === "development") {
      setIsDevMode(true);
      return;
    }
    if (typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__) {
      import("@tauri-apps/api/core")
        .then(({ invoke }) => invoke<boolean>("is_dev_mode"))
        .then((res) => {
          if (res) {setIsDevMode(true);}
        })
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!opened) {return;}
    let isMounted = true;
    listOfflineMaps().then(async (list) => {
      if (!isMounted) {return;}
      setDownloadedMaps(list);

      const updates = new Set<string>();
      for (const item of list) {
        const idx = item.indexOf("_");
        if (idx > 0) {
          const gSlug = item.substring(0, idx);
          const mSlug = item.substring(idx + 1);
          try {
            const res = await checkOfflineMapUpdateAvailable(gSlug, mSlug);
            if (res.hasUpdate) {
              updates.add(item);
            }
          } catch (_) {}
        }
      }
      if (isMounted) {
        setUpdatedMaps(updates);
      }
    });
    return () => {
      isMounted = false;
    };
  }, [opened]);

  // Group maps by canonical game key (unifies MapGenie & Wand e.g. GTA 6 / GTA VI, GTA 5 / GTA V)
  const gameGroups = useMemo(() => {
    const mapDict = new Map<string, GameMapInfo[]>();

    maps.forEach((m) => {
      const gSlug = m.game_slug || (m.slug ? m.slug.replace(/^wand--/, "").split("--")[0] : "unknown");
      const gTitle = m.game_title || m.title || gSlug;
      const key = getCanonicalGroupKey(gSlug, gTitle);
      const list = mapDict.get(key) || [];
      list.push(m);
      mapDict.set(key, list);
    });

    const groups: GameGroupItem[] = [];

    mapDict.forEach((gMaps, key) => {
      // Prefer MapGenie entry as primary when both exist
      const sorted = [...gMaps].sort((a, b) => {
        const sa = a.source === "wand" ? 1 : 0;
        const sb = b.source === "wand" ? 1 : 0;
        if (sa !== sb) {return sa - sb;}
        return (a.title || "").localeCompare(b.title || "");
      });
      const primary = sorted[0];
      const gSlug = primary.game_slug || (primary.slug ? primary.slug.replace(/^wand--/, "").split("--")[0] : "unknown");
      const gTitle = primary.game_title || primary.title || gSlug;
      const totalLocs = sorted.reduce((sum, m) => sum + (m.locations_count || 0), 0);

      groups.push({
        groupKey: key,
        gameTitle: gTitle,
        gameSlug: gSlug,
        maps: sorted,
        primaryMap: primary,
        totalLocations: totalLocs,
      });
    });

    groups.sort((a, b) => a.gameTitle.localeCompare(b.gameTitle));
    return groups;
  }, [maps]);

  // Filter groups by search query (supports Roman/Arabic numerals & acronyms like gta, rdr, tes)
  const filteredGroups = useMemo(() => {
    if (!search.trim()) {return gameGroups;}
    const qRaw = search.toLowerCase().trim();
    const qNorm = normalizeMapText(qRaw);
    return gameGroups.filter((g) => {
      const titleNorm = normalizeMapText(g.gameTitle);
      const slugNorm = normalizeMapText(g.gameSlug);
      return (
        g.gameTitle.toLowerCase().includes(qRaw) ||
        g.gameSlug.toLowerCase().includes(qRaw) ||
        (qNorm && (titleNorm.includes(qNorm) || slugNorm.includes(qNorm))) ||
        g.maps.some(
          (m) =>
            m.title.toLowerCase().includes(qRaw) ||
            (m.map_slug && m.map_slug.toLowerCase().includes(qRaw)) ||
            (qNorm && normalizeMapText(m.title).includes(qNorm)),
        )
      );
    });
  }, [gameGroups, search]);

  const handleOpenMap = useCallback(
    (gameSlug: string, mapSlug: string, gameTitle: string) => {
      if (onSelectMap) {
        onSelectMap(gameSlug, mapSlug, gameTitle);
      } else {
        setActiveViewer({ gameSlug, mapSlug, gameTitle });
      }
    },
    [onSelectMap]
  );

  return (
    <>
      <Modal
        opened={opened && !activeViewer}
        onClose={onClose}
        size="85vw"
        centered
        radius="lg"
        withCloseButton={false}
        padding={0}
        overlayProps={{ backgroundOpacity: 0.75 }}
        styles={{
          content: {
            backgroundColor: "#0b0d13",
            border: "1px solid #1e2433",
            height: "85vh",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            boxShadow: "0 25px 60px rgba(0,0,0,0.9)",
          },
          body: {
            padding: 0,
            flex: 1,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          },
        }}
      >
        {/* Header Bar */}
        <Box
          style={{
            padding: "16px 24px",
            borderBottom: "1px solid #1e2433",
            backgroundColor: "#0f121a",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <Group gap="sm">
            <MapIcon size={22} color="#e03131" />
            <div>
              <Title order={4} c="white" fw={800} style={{ letterSpacing: -0.2 }}>
                Game Maps Catalog
              </Title>
              <Text size="xs" c="dimmed">
                Interactive game maps powered by AlsaBase — MapGenie &amp; Wand ({gameGroups.length} Games, {maps.length} Maps)
              </Text>
            </div>
          </Group>

          <Group gap="sm">
            <Tooltip label="Refresh Map Catalog" position="bottom">
              <ActionIcon
                variant="default"
                size="lg"
                radius="md"
                onClick={() => refresh(true)}
                loading={isLoading}
                style={{ backgroundColor: "#161a26", borderColor: "#283042", color: "#a0aec0" }}
              >
                <RefreshCw size={16} />
              </ActionIcon>
            </Tooltip>

            <ActionIcon
              variant="subtle"
              color="gray"
              size="lg"
              radius="md"
              onClick={onClose}
            >
              <X size={20} />
            </ActionIcon>
          </Group>
        </Box>

        {/* Search & Filter Bar */}
        <Box style={{ padding: "12px 24px", borderBottom: "1px solid #181c27", backgroundColor: "#0b0d13" }}>
          <TextInput
            placeholder="Search games or maps (e.g. Skyrim, Witcher 3, GTA, Elden Ring)..."
            value={search}
            onChange={(e) => setSearch(e.currentTarget.value)}
            leftSection={<Search size={16} color="#666" />}
            rightSection={
              search ? (
                <ActionIcon size="xs" variant="transparent" onClick={() => setSearch("")}>
                  <X size={14} color="#888" />
                </ActionIcon>
              ) : null
            }
            styles={{
              input: {
                backgroundColor: "#131722",
                borderColor: "#242c3d",
                color: "#fff",
                borderRadius: 8,
                fontSize: 13,
              },
            }}
          />
        </Box>

        {/* Content Area */}
        <ScrollArea style={{ flex: 1 }} p={24}>
          {isLoading && gameGroups.length === 0 ? (
            <Center style={{ height: 350 }}>
              <Stack align="center" gap="sm">
                <Loader color="red" size="md" />
                <Text size="sm" c="dimmed">
                  Loading game maps catalog...
                </Text>
              </Stack>
            </Center>
          ) : filteredGroups.length === 0 ? (
            <Center style={{ height: 350 }}>
              <Stack align="center" gap="xs">
                <MapIcon size={40} color="#3b4661" />
                <Text size="sm" fw={600} c="white">
                  No game maps found
                </Text>
                <Text size="xs" c="dimmed">
                  Try searching for a different game name or keyword.
                </Text>
              </Stack>
            </Center>
          ) : (
            <SimpleGrid cols={{ base: 1, sm: 2, md: 3, lg: 4 }} spacing="md">
              {filteredGroups.map((group) => (
                <GameMapGridCard
                  key={group.groupKey}
                  group={group}
                  onOpenMap={handleOpenMap}
                  downloadedMaps={downloadedMaps}
                  updatedMaps={updatedMaps}
                  isDevMode={isDevMode}
                />
              ))}
            </SimpleGrid>
          )}
        </ScrollArea>
      </Modal>

      {/* Internal Map Viewer Modal */}
      {activeViewer && (
        <MapViewerModal
          opened={Boolean(activeViewer)}
          onClose={() => setActiveViewer(null)}
          gameSlug={activeViewer.gameSlug}
          mapSlug={activeViewer.mapSlug}
          gameTitle={activeViewer.gameTitle}
        />
      )}
    </>
  );
}

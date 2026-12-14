"use client";

import React, { useEffect, useState } from "react";
import { Modal, Center, Loader, Text, Stack, Button, ActionIcon, Box, Group } from "@mantine/core";
import { X, AlertCircle } from "lucide-react";
import { MapViewer } from "./MapViewer";
import { MapData, MapItem, MapViewerModalProps } from "./types";
import {
  loadMapsFromMapGenie,
  fetchMapDataFromAlsaBase,
  getLastOpenedMapSlug,
  saveLastOpenedMapSlug,
  resolveCanonicalMapGenieSlug,
} from "../../lib/gameMaps";
import {
  getOfflineMapData,
  isMapOfflineReady,
} from "../../lib/offlineMapStore";
import { openMapOverlay } from "../../lib/mapOverlay";

export function MapViewerModal({
  opened,
  onClose,
  gameSlug,
  mapSlug,
  gameTitle,
  mapData: initialMapData,
  storageKey,
  size = "95vw",
  height = "90vh",
  minZoom,
  maxZoom,
}: MapViewerModalProps) {
  const cleanGameSlug = resolveCanonicalMapGenieSlug(gameSlug, gameTitle);

  const [activeMapSlug, setActiveMapSlug] = useState<string>(() => {
    const saved = getLastOpenedMapSlug(cleanGameSlug);
    return saved || mapSlug || "default";
  });
  const [availableMaps, setAvailableMaps] = useState<MapItem[]>([]);
  const [loadedMapData, setLoadedMapData] = useState<MapData | null>(initialMapData || null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoadedMapData(initialMapData || null);
    setAvailableMaps([]);
    const saved = getLastOpenedMapSlug(cleanGameSlug);
    setActiveMapSlug(saved || mapSlug || "default");
    setError(null);
    setIsLoading(false);
  }, [gameSlug, initialMapData]);

  useEffect(() => {
    if (mapSlug && mapSlug !== "default") {
      const saved = getLastOpenedMapSlug(cleanGameSlug);
      setActiveMapSlug(saved || mapSlug);
    }
  }, [mapSlug, cleanGameSlug]);

  useEffect(() => {
    if (initialMapData) {
      setLoadedMapData(initialMapData);
      return;
    }

    if (!opened || !gameSlug) {return;}

    let isMounted = true;

    async function fetchOnlineMapData() {
      const savedMap = getLastOpenedMapSlug(cleanGameSlug);
      let resolvedMapSlug = activeMapSlug && activeMapSlug !== "default" ? activeMapSlug : (savedMap || mapSlug || "default");

      let hadOfflineData = false;
      let offlineCached: any = null;

      // 1. Instant Offline Load (only if explicitly downloaded for offline use)
      try {
        const ready = await isMapOfflineReady(cleanGameSlug, resolvedMapSlug);
        if (ready) {
          offlineCached = await getOfflineMapData(cleanGameSlug, resolvedMapSlug);
          if (!offlineCached && cleanGameSlug) {
            offlineCached =
              (await getOfflineMapData(cleanGameSlug, "default")) ||
              (await getOfflineMapData(cleanGameSlug, "world")) ||
              (await getOfflineMapData(cleanGameSlug, "empire-bay"));
          }
          if (offlineCached && isMounted) {
            const hasLocations =
              Array.isArray(offlineCached.locations) &&
              offlineCached.locations.length > 0;
            hadOfflineData = true;
            setLoadedMapData(offlineCached);
            if (hasLocations) {
              setIsLoading(false);
            } else {
              setIsLoading(true);
            }
          }
        }
      } catch (_) {}

      if (!hadOfflineData && isMounted) {
        setIsLoading(true);
      }

      try {
        // 2. Online fetch from AlsaBase
        const allMaps = await loadMapsFromMapGenie();
        const gLower = cleanGameSlug.toLowerCase();
        const normKey = (v: string) =>
          v
            .toLowerCase()
            .replace(/[’'`™®©:–—-]/g, " ")
            .replace(/[^a-z0-9\s]/g, " ")
            .replace(/\bgta\b/g, "grand theft auto")
            .split(/\s+/)
            .map((t) => ({ i: "1", ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9", x: "10" }[t] || t))
            .join(" ")
            .replace(/^the\s+/, "")
            .trim();
        const targetNorm = normKey(gameTitle || cleanGameSlug);
        const matched = allMaps.filter((m) => {
          const mgSlug = (m.game_slug || "").toLowerCase();
          const mSlug = (m.slug || "").toLowerCase();
          if (
            mgSlug === gLower ||
            mSlug === gLower ||
            mSlug.startsWith(`${gLower}--`) ||
            mSlug.startsWith(`wand--${gLower}--`)
          ) {
            return true;
          }
          if (targetNorm && normKey(m.game_title || m.game_slug || "") === targetNorm) {
            return true;
          }
          return false;
        });

        if (matched.length === 0 && !hadOfflineData) {
          throw new Error(`No maps found in AlsaBase for '${cleanGameSlug}'.`);
        }

        // Sort so Version 1 (MapGenie) comes before Version 2 (Wand)
        const sortedMatched = [...matched].sort((a, b) => {
          const sa = a.source === "wand" ? 1 : 0;
          const sb = b.source === "wand" ? 1 : 0;
          if (sa !== sb) {return sa - sb;}
          return (a.title || "").localeCompare(b.title || "");
        });

        if (sortedMatched.length > 0 && isMounted) {
          const items: MapItem[] = sortedMatched.map((item) => {
            const rawSub =
              item.map_slug ||
              (item.slug ? item.slug.replace(/^wand--/, "").replace(`${gLower}--`, "") : "default");
            const cleanTitle =
              item.title?.replace(new RegExp(`^${(item.game_title || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*-\\s*`, "i"), "") ||
              rawSub;
            return {
              id: item.ab_id || item.id,
              title: cleanTitle,
              slug: item.slug,
              source: item.source === "wand" ? "wand" : "mapgenie",
              url: item.url,
              web_url: item.web_url || item.url,
              locations_count: item.locations_count,
            };
          });
          setAvailableMaps(items);

          const exactMatch = sortedMatched.find(
            (m) =>
              m.slug.toLowerCase() === resolvedMapSlug.toLowerCase() ||
              m.map_slug?.toLowerCase() === resolvedMapSlug.toLowerCase(),
          );
          if (!exactMatch || resolvedMapSlug === "default") {
            const savedLast = getLastOpenedMapSlug(cleanGameSlug);
            const savedItem =
              savedLast &&
              sortedMatched.find(
                (m) =>
                  m.slug.toLowerCase() === savedLast.toLowerCase() ||
                  m.map_slug?.toLowerCase() === savedLast.toLowerCase(),
              );
            resolvedMapSlug = savedItem ? savedItem.slug : sortedMatched[0].slug;
            if (resolvedMapSlug !== activeMapSlug) {
              setActiveMapSlug(resolvedMapSlug);
            }
          } else if (exactMatch.slug !== resolvedMapSlug) {
            resolvedMapSlug = exactMatch.slug;
          }
        }

        const targetMapSlug = resolvedMapSlug;
        if (cleanGameSlug && targetMapSlug && targetMapSlug !== "default") {
          saveLastOpenedMapSlug(cleanGameSlug, targetMapSlug);
        }

        const currentMapItem =
          sortedMatched.find(
            (m) =>
              m.slug.toLowerCase() === targetMapSlug.toLowerCase() ||
              m.map_slug?.toLowerCase() === targetMapSlug.toLowerCase(),
          ) || sortedMatched[0];

        const recordId = currentMapItem?.ab_id || currentMapItem?.id || "";
        const rawData = await fetchMapDataFromAlsaBase(recordId).catch(() => null);

        if (!rawData && !hadOfflineData) {
          throw new Error(
            `Failed to load map data for '${cleanGameSlug}' from AlsaBase.`,
          );
        }
        if (!isMounted || !rawData) {return;}

        const groups = Array.isArray(rawData.groups) ? rawData.groups : [];
        let categories: any[] = [];
        if (Array.isArray(rawData.categories) && rawData.categories.length > 0) {
          categories = rawData.categories;
        } else if (rawData.categories && typeof rawData.categories === "object") {
          categories = Object.values(rawData.categories);
        } else if (groups.length > 0) {
          for (const g of groups) {
            for (const c of g.categories || []) {
              categories.push({ ...c, group_id: c.group_id || g.id, color: c.color || g.color });
            }
          }
        }

        const finalMapData: MapData = {
          ...rawData,
          groups,
          categories,
          locations: Array.isArray(rawData.locations) ? rawData.locations : [],
          mapConfig: {
            ...(rawData.mapConfig || {}),
            gameTitle: rawData.mapConfig?.gameTitle || rawData.game?.title || gameTitle || cleanGameSlug,
          },
        };

        if (isMounted) {
          setLoadedMapData(finalMapData);
          setIsLoading(false);
        }
      } catch (err: any) {
        if (isMounted) {
          if (!hadOfflineData) {
            console.warn("Failed to load map data from MapGenie:", err);
            setError(err.message || "Unable to fetch map data");
            setIsLoading(false);
          }
        }
      }
    }

    fetchOnlineMapData();

    return () => {
      isMounted = false;
    };
  }, [opened, gameSlug, mapSlug, activeMapSlug, initialMapData]);

  const activeStorageKey =
    storageKey || (gameSlug ? `map_found_${gameSlug}_${activeMapSlug || mapSlug || "default"}` : undefined);

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      size={size}
      centered
      radius="md"
      withCloseButton={false}
      padding={0}
      overlayProps={{ backgroundOpacity: 0.75 }}
      styles={{
        content: {
          backgroundColor: "#000000",
          overflow: "hidden",
          height,
          maxHeight: height,
          boxShadow: "0 25px 60px rgba(0, 0, 0, 0.95)",
          border: "1px solid #222",
        },
        body: {
          padding: 0,
          height: "100%",
        },
      }}
    >
      {isLoading ? (
        <Box style={{ height: "100%", width: "100%", position: "relative", backgroundColor: "#000" }}>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="md"
            radius="xl"
            pos="absolute"
            top={16}
            right={16}
            style={{ zIndex: 10 }}
            onClick={onClose}
          >
            <X size={18} />
          </ActionIcon>
          <Center style={{ height: "100%", width: "100%" }}>
            <Stack align="center" gap="sm">
              <Loader color="red" size="md" />
              <Text size="sm" c="dimmed">
                Loading interactive map...
              </Text>
              {gameTitle && (
                <Text size="xs" c="gray.6">
                  {gameTitle}
                </Text>
              )}
            </Stack>
          </Center>
        </Box>
      ) : error ? (
        <Box style={{ height: "100%", width: "100%", position: "relative", backgroundColor: "#0a0a0a" }}>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="md"
            radius="xl"
            pos="absolute"
            top={16}
            right={16}
            style={{ zIndex: 10 }}
            onClick={onClose}
          >
            <X size={18} />
          </ActionIcon>
          <Center style={{ height: "100%", width: "100%" }}>
            <Stack align="center" gap="sm" style={{ maxWidth: 400, textAlign: "center", padding: 24 }}>
              <AlertCircle size={40} color="#e03131" />
              <Text size="md" fw={600} c="white">
                Map Not Available
              </Text>
              <Text size="xs" c="dimmed">
                {error}
              </Text>
              <Group gap="xs" mt="xs">
                <Button size="xs" variant="default" onClick={onClose}>
                  Close
                </Button>
                <Button
                  size="xs"
                  variant="light"
                  color="red"
                  onClick={() => {
                    setError(null);
                    setIsLoading(true);
                  }}
                >
                  Retry
                </Button>
              </Group>
            </Stack>
          </Center>
        </Box>
      ) : loadedMapData ? (
        <MapViewer
          mapData={loadedMapData}
          storageKey={activeStorageKey}
          gameSlug={gameSlug}
          mapSlug={activeMapSlug}
          availableMaps={availableMaps}
          currentMapSlug={activeMapSlug}
          minZoom={minZoom}
          maxZoom={maxZoom}
          onSelectMap={(newSlug) => {
            setActiveMapSlug(newSlug);
            if (cleanGameSlug) {
              saveLastOpenedMapSlug(cleanGameSlug, newSlug);
            }
          }}
          onOpenOverlay={() => {
            openMapOverlay({
              gameSlug: gameSlug || "",
              mapSlug: activeMapSlug || mapSlug || "default",
              gameTitle,
              minZoom,
              maxZoom,
            });
            onClose();
          }}
          onOpenAllMaps={() => {
            onClose();
            if (typeof window !== "undefined") {
              window.dispatchEvent(new CustomEvent("fitrepacks-open-all-maps"));
            }
          }}
          onClose={onClose}
          style={{ height: "100%", width: "100%" }}
        />
      ) : null}
    </Modal>
  );
}

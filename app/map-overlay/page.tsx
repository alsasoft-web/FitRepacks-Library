"use client";

import React, {
  useEffect,
  useState,
  useCallback,
  useMemo,
  Suspense,
  useRef,
} from "react";
import { useSearchParams } from "next/navigation";
import {
  Box,
  Flex,
  Group,
  Text,
  Badge,
  ActionIcon,
  Tooltip,
  Popover,
  Menu,
  UnstyledButton,
  Loader,
  Center,
  Stack,
  Button,
  TextInput,
  ScrollArea,
  Divider,
} from "@mantine/core";
import {
  Pin,
  PinOff,
  Minimize2,
  Maximize2,
  X,
  Minus,
  GripHorizontal,
  Layers,
  ChevronDown,
  AlertCircle,
  RotateCcw,
  Gamepad2,
  Search,
  Check,
  Sparkles,
  MapPin,
  Globe,
  Map as MapIcon,
  Home,
  ArrowLeft,
  ArrowRight,
} from "lucide-react";
import { MapViewer } from "../../components/maps/MapViewer";
import { MapData, MapItem } from "../../components/maps/types";
import {
  loadMapsFromMapGenie,
  getMapGenieGameBySlug,
  fetchRawMapGenieMapFull,
  fetchRawMapGenieHtml,
  getLastOpenedMapSlug,
  saveLastOpenedMapSlug,
  findMatchingMap,
  resolveCanonicalMapGenieSlug,
  STATIC_POPULAR_MAPS,
  KNOWN_GAME_ALIASES,
} from "../../lib/gameMaps";
import { findWandFallbackForGame, resolveWandMapForViewer } from "../../lib/wandMaps";
import {
  getOfflineMapData,
  saveOfflineMapData,
  fetchAndCacheOfflineAsset,
  isMapOfflineReady,
} from "../../lib/offlineMapStore";
import { getStoredGames, syncTauriLibraryData } from "../../lib/db";
import { Game } from "../../lib/types";
import { isTauriEnvironment } from "../../lib/mapOverlay";
import { useOverlayShortcuts } from "../../lib/useOverlayShortcuts";
import { invoke } from "@tauri-apps/api/core";

async function getOverlayWindow() {
  if (isTauriEnvironment()) {
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      return getCurrentWindow();
    } catch (_) {}
  }
  return null;
}

function MapOverlayContent() {
  const searchParams = useSearchParams();
  const initialGameSlug = searchParams.get("gameSlug") || "";
  const initialMapSlug = searchParams.get("mapSlug") || "default";
  const initialGameTitle = searchParams.get("gameTitle") || "";
  const initialMinZoom = searchParams.get("minZoom")
    ? Number(searchParams.get("minZoom"))
    : undefined;
  const initialMaxZoom = searchParams.get("maxZoom")
    ? Number(searchParams.get("maxZoom"))
    : undefined;

  const [gameSlug, setGameSlug] = useState(initialGameSlug);
  const [gameTitle, setGameTitle] = useState(initialGameTitle);
  const cleanGameSlug = resolveCanonicalMapGenieSlug(gameSlug, gameTitle);

  const [activeMapSlug, setActiveMapSlug] = useState(() => {
    const saved = getLastOpenedMapSlug(cleanGameSlug);
    if (initialMapSlug && initialMapSlug !== "default") {return initialMapSlug;}
    return saved || initialMapSlug || "default";
  });
  const [availableMaps, setAvailableMaps] = useState<MapItem[]>([]);
  const [loadedMapData, setLoadedMapData] = useState<MapData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [hasResolvedInitialGame, setHasResolvedInitialGame] = useState(() =>
    Boolean(initialGameSlug),
  );
  const loadedKeyRef = useRef<string>("");

  // Library games for game switcher
  const [libraryGames, setLibraryGames] = useState<Game[]>([]);
  const [gameSearchQuery, setGameSearchQuery] = useState("");

  // Overlay Hub / Mode ("hub" | "map" | "browser") & Floating Window State
  const [overlayMode, setOverlayMode] = useState<"hub" | "map" | "browser">("hub");
  const [hubSelectedIdx, setHubSelectedIdx] = useState<0 | 1>(0);
  const [browserUrl, setBrowserUrl] = useState("https://www.google.com");
  const [browserInputUrl, setBrowserInputUrl] = useState("https://www.google.com");
  const browserContainerRef = useRef<HTMLDivElement | null>(null);
  const [panelPos, setPanelPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [panelSize, setPanelSize] = useState<{ width: number; height: number } | null>(null);
  const [isPanelMinimized, setIsPanelMinimized] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [overlayShowTick, setOverlayShowTick] = useState(0);
  const hasRestoredWindowStateRef = useRef(false);

  // Restore last opened section (hub/map/browser), position, and size
  useEffect(() => {
    if (typeof window === "undefined") {return;}
    try {
      const raw = localStorage.getItem("fitrepacks_overlay_window_state_v1");
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved.overlayMode === "hub" || saved.overlayMode === "map" || saved.overlayMode === "browser") {
          setOverlayMode(saved.overlayMode);
        }
        if (saved.panelPos && typeof saved.panelPos.x === "number" && typeof saved.panelPos.y === "number") {
          setPanelPos(saved.panelPos);
        }
        if (saved.panelSize && typeof saved.panelSize.width === "number" && typeof saved.panelSize.height === "number") {
          setPanelSize(saved.panelSize);
        }
        if (typeof saved.isPanelMinimized === "boolean") {
          setIsPanelMinimized(saved.isPanelMinimized);
        }
        if (typeof saved.isMaximized === "boolean") {
          setIsMaximized(saved.isMaximized);
        }
      }
    } catch (_) {}
    hasRestoredWindowStateRef.current = true;
  }, []);

  // Persist last opened section, position, and size
  useEffect(() => {
    if (typeof window === "undefined" || !hasRestoredWindowStateRef.current) {return;}
    try {
      localStorage.setItem(
        "fitrepacks_overlay_window_state_v1",
        JSON.stringify({
          overlayMode,
          panelPos,
          panelSize,
          isPanelMinimized,
          isMaximized,
        }),
      );
    } catch (_) {}
  }, [overlayMode, panelPos, panelSize, isPanelMinimized, isMaximized]);

  // Hydration safety flag & live HUD clock
  const [mounted, setMounted] = useState(false);
  const [hudClock, setHudClock] = useState("");

  useEffect(() => {
    const updateClock = () => {
      try {
        setHudClock(
          new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        );
      } catch (_) {}
    };
    updateClock();
    const timer = setInterval(updateClock, 15000);
    return () => clearInterval(timer);
  }, []);

  const switchOverlayMode = useCallback(async (nextMode: "hub" | "map" | "browser") => {
    setOverlayMode(nextMode);
    setIsPanelMinimized(false);
    if (nextMode !== "browser" && isTauriEnvironment()) {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("hide_overlay_browser_webview");
      } catch (_) {}
    }
  }, []);

  const handleMinimizePanel = useCallback(async () => {
    setIsPanelMinimized(true);
    if (overlayMode === "browser" && isTauriEnvironment()) {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("hide_overlay_browser_webview");
      } catch (_) {}
    }
  }, [overlayMode]);

  const handlePanelDragStart = useCallback(
    (e: React.MouseEvent) => {
      if (e.button !== 0 || isMaximized) {return;}
      const target = e.target as HTMLElement | null;
      if (target?.closest("button, [role='button'], input")) {return;}
      e.preventDefault();
      e.stopPropagation();

      const startMouseX = e.clientX;
      const startMouseY = e.clientY;
      const startX = panelPos.x;
      const startY = panelPos.y;

      const onMove = (moveEvent: MouseEvent) => {
        const dx = moveEvent.clientX - startMouseX;
        const dy = moveEvent.clientY - startMouseY;
        const maxX = Math.max(80, window.innerWidth * 0.45);
        const maxY = Math.max(80, window.innerHeight * 0.4);
        setPanelPos({
          x: Math.max(-maxX, Math.min(maxX, startX + dx)),
          y: Math.max(-maxY, Math.min(maxY, startY + dy)),
        });
      };

      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [isMaximized, panelPos],
  );

  const handlePanelResizeStart = useCallback(
    (e: React.MouseEvent) => {
      if (e.button !== 0 || isMaximized) {return;}
      e.preventDefault();
      e.stopPropagation();

      const startMouseX = e.clientX;
      const startMouseY = e.clientY;
      const startW = panelSize?.width ?? Math.round(window.innerWidth * 0.88);
      const startH = panelSize?.height ?? Math.round(window.innerHeight * 0.82);

      const onMove = (moveEvent: MouseEvent) => {
        const dw = moveEvent.clientX - startMouseX;
        const dh = moveEvent.clientY - startMouseY;
        setPanelSize({
          width: Math.max(420, Math.min(window.innerWidth - 24, startW + dw)),
          height: Math.max(300, Math.min(window.innerHeight - 72, startH + dh)),
        });
      };

      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [isMaximized, panelSize],
  );

  // Re-sync embedded browser when overlay is shown again (without resetting open section/position/size)
  useEffect(() => {
    if (!isTauriEnvironment()) {return;}
    let unlisten: (() => void) | null = null;
    import("@tauri-apps/api/event").then(({ listen }) => {
      listen("overlay-shown", () => {
        setOverlayShowTick((t) => t + 1);
      }).then((fn) => {
        unlisten = fn;
      });
    });
    return () => {
      if (unlisten) {unlisten();}
    };
  }, []);

  // Auto-hide overlay when it loses focus (e.g. Alt+Tab to another app)
  useEffect(() => {
    if (!isTauriEnvironment()) {return;}
    const onWindowBlur = () => {
      setTimeout(() => {
        if (!document.hasFocus() && overlayMode !== "browser") {
          import("@tauri-apps/api/core").then(({ invoke }) => {
            invoke("hide_map_overlay_cmd", { restoreFocus: false }).catch(() => {});
          });
        }
      }, 120);
    };
    window.addEventListener("blur", onWindowBlur);
    return () => {
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [overlayMode]);

  // Sync embedded WebView2 child browser bounds & URL when in "browser" mode
  useEffect(() => {
    if (overlayMode !== "browser" || isPanelMinimized || !isTauriEnvironment()) {return;}

    let cancelled = false;
    const syncBoundsAndOpen = async (navigateToUrl?: string) => {
      const el = browserContainerRef.current;
      if (!el || cancelled) {return;}
      const rect = el.getBoundingClientRect();
      if (rect.width < 50 || rect.height < 50) {return;}
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        if (navigateToUrl) {
          await invoke("open_overlay_browser_webview", {
            url: navigateToUrl,
            x: rect.left,
            y: rect.top,
            width: rect.width,
            height: rect.height,
          });
        } else {
          await invoke("set_webview_bounds", {
            label: "overlay-browser",
            x: Math.round(rect.left),
            y: Math.round(rect.top),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          });
        }
      } catch (_) {}
    };

    syncBoundsAndOpen(browserUrl);

    const el = browserContainerRef.current;
    let ro: ResizeObserver | null = null;
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    if (el && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        if (resizeTimer) {clearTimeout(resizeTimer);}
        resizeTimer = setTimeout(() => {
          syncBoundsAndOpen();
        }, 50);
      });
      ro.observe(el);
    }
    return () => {
      cancelled = true;
      if (resizeTimer) {clearTimeout(resizeTimer);}
      if (ro) {ro.disconnect();}
    };
  }, [overlayMode, browserUrl, isPanelMinimized, panelPos, panelSize, isMaximized, overlayShowTick]);

  const handleBrowserNavigate = useCallback((rawInput?: string) => {
    const raw = (rawInput ?? browserInputUrl).trim();
    if (!raw) {return;}
    let target = raw;
    if (!/^https?:\/\//i.test(target)) {
      if (target.includes(".") && !target.includes(" ")) {
        target = `https://${target}`;
      } else {
        target = `https://www.google.com/search?q=${encodeURIComponent(target)}`;
      }
    }
    setBrowserInputUrl(target);
    setBrowserUrl(target);
  }, [browserInputUrl]);

  // Keyboard shortcuts inside overlay (Hub navigation, M for Map, B for Browser, Alt+H for Hub)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (!inInput && e.key === "Escape") {
        e.preventDefault();
        if (isTauriEnvironment()) {
          import("@tauri-apps/api/core").then(({ invoke }) => {
            invoke("hide_map_overlay_cmd", { restoreFocus: false }).catch(() => {});
          });
        }
        return;
      }

      if (overlayMode === "hub" && !inInput) {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Tab") {
          e.preventDefault();
          setHubSelectedIdx((prev) => (prev === 0 ? 1 : 0));
        } else if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          switchOverlayMode(hubSelectedIdx === 0 ? "map" : "browser");
        } else if (e.key === "1" || e.key.toLowerCase() === "m") {
          e.preventDefault();
          switchOverlayMode("map");
        } else if (e.key === "2" || e.key.toLowerCase() === "b") {
          e.preventDefault();
          switchOverlayMode("browser");
        }
      } else if (overlayMode !== "hub" && e.altKey && e.key.toLowerCase() === "h") {
        e.preventDefault();
        switchOverlayMode("hub");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [overlayMode, hubSelectedIdx, switchOverlayMode]);

  // Controller navigation inside Overlay Hub (D-Pad/Stick Left/Right, A=Open, X=Map, Y=Browser, B=Close, LB+RB=Hub)
  useEffect(() => {
    if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") {
      return;
    }
    let rafId = 0;
    let lastMoveTs = 0;
    let prevBtns: Record<number, boolean> = {};

    const poll = () => {
      const pads = navigator.getGamepads();
      const pad = pads ? Array.from(pads).find((p) => p && p.connected) : null;
      if (pad) {
        const now = performance.now();
        const pressed = (idx: number) => Boolean(pad.buttons[idx]?.pressed);
        const justPressed = (idx: number) => pressed(idx) && !prevBtns[idx];

        if (overlayMode === "hub") {
          const axisX = pad.axes[0] ?? 0;
          if ((justPressed(14) || justPressed(15) || Math.abs(axisX) > 0.55) && now - lastMoveTs > 220) {
            lastMoveTs = now;
            setHubSelectedIdx((prev) => (prev === 0 ? 1 : 0));
          }
          if (justPressed(0)) {
            switchOverlayMode(hubSelectedIdx === 0 ? "map" : "browser");
          } else if (justPressed(2)) {
            switchOverlayMode("map");
          } else if (justPressed(3)) {
            switchOverlayMode("browser");
          } else if (justPressed(1)) {
            if (isTauriEnvironment()) {
              import("@tauri-apps/api/core").then(({ invoke }) => {
                invoke("hide_map_overlay_cmd").catch(() => {});
              });
            }
          }
        } else if (pressed(4) && pressed(5) && now - lastMoveTs > 400) {
          lastMoveTs = now;
          switchOverlayMode("hub");
        }

        const nextPrev: Record<number, boolean> = {};
        for (let i = 0; i < pad.buttons.length; i++) {
          nextPrev[i] = Boolean(pad.buttons[i]?.pressed);
        }
        prevBtns = nextPrev;
      }
      rafId = requestAnimationFrame(poll);
    };

    rafId = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(rafId);
  }, [overlayMode, hubSelectedIdx, switchOverlayMode]);

  useEffect(() => {
    async function loadLibrary() {
      try {
        const g = await syncTauriLibraryData();
        if (Array.isArray(g) && g.length > 0) {
          setLibraryGames(g);
        } else {
          const stored = getStoredGames();
          if (stored.length > 0) {setLibraryGames(stored);}
        }
      } catch (_) {
        const stored = getStoredGames();
        if (stored.length > 0) {setLibraryGames(stored);}
      }
    }
    loadLibrary();
  }, []);

  useEffect(() => {
    console.log("[MapOverlayPage] Mounted. Initial params:", {
      initialGameSlug,
      initialMapSlug,
      initialGameTitle,
    });
    setMounted(true);
    if (isTauriEnvironment()) {
      import("@tauri-apps/api/core").then(async ({ invoke }) => {
        if (typeof window !== "undefined") {
          window.focus();
        }
        try {
          const info = await invoke<{
            game_slug: string;
            map_slug: string;
            game_title: string;
          }>("get_active_overlay_game");
          console.log(
            "[MapOverlayPage] Received active overlay game from Rust:",
            info,
          );
          if (info?.game_slug) {
            const rawSlug = info.game_slug.includes("--")
              ? info.game_slug.split("--")[0]
              : info.game_slug;
            let matched = findMatchingMap(info.game_title, rawSlug);
            if (!matched) {
              try {
                await loadMapsFromMapGenie();
                matched = findMatchingMap(info.game_title, rawSlug);
              } catch (_) {}
            }
            if (matched) {
              const gSlug =
                matched.game_slug ||
                (matched.slug.includes("--")
                  ? matched.slug.split("--")[0]
                  : matched.slug);
              const savedMap = getLastOpenedMapSlug(gSlug);
              setGameSlug(gSlug);
              setActiveMapSlug(
                info.map_slug && info.map_slug !== "default"
                  ? info.map_slug
                  : savedMap || matched.map_slug || "default",
              );
              setGameTitle(matched.game_title || info.game_title || gSlug);
            } else {
              const savedMap = getLastOpenedMapSlug(rawSlug);
              setGameSlug(rawSlug);
              setActiveMapSlug(
                info.map_slug && info.map_slug !== "default"
                  ? info.map_slug
                  : savedMap || "default",
              );
              setGameTitle(info.game_title || rawSlug);
            }
          } else if (info?.game_title) {
            const matchedByTitle = findMatchingMap(info.game_title);
            if (matchedByTitle) {
              const gSlug =
                matchedByTitle.game_slug ||
                (matchedByTitle.slug.includes("--")
                  ? matchedByTitle.slug.split("--")[0]
                  : matchedByTitle.slug);
              const savedMap = getLastOpenedMapSlug(gSlug);
              setGameSlug(gSlug);
              setActiveMapSlug(savedMap || matchedByTitle.map_slug || "default");
              setGameTitle(matchedByTitle.game_title || info.game_title);
            } else {
              const derivedSlug = info.game_title
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-+|-+$/g, "");
              if (derivedSlug) {
                setGameSlug(derivedSlug);
                setGameTitle(info.game_title);
              }
            }
          }
        } catch (err) {
          console.error("[MapOverlayPage] get_active_overlay_game error:", err);
        } finally {
          setHasResolvedInitialGame(true);
        }
      });
    } else if (typeof window !== "undefined") {
      window.focus();
      try {
        const storedSlug = localStorage.getItem("fitrepacks_active_game_slug");
        const storedTitle = localStorage.getItem(
          "fitrepacks_active_game_title",
        );
        console.log("[MapOverlayPage] Browser fallback storage:", {
          storedSlug,
          storedTitle,
        });
        if (storedSlug) {
          const clean = storedSlug.includes("--")
            ? storedSlug.split("--")[0]
            : storedSlug;
          const matched = findMatchingMap(storedTitle || undefined, clean);
          if (matched) {
            const gSlug = matched.game_slug || (matched.slug.includes("--") ? matched.slug.split("--")[0] : matched.slug);
            const savedMap = getLastOpenedMapSlug(gSlug);
            setGameSlug(gSlug);
            setGameTitle(matched.game_title || storedTitle || gSlug);
            if (savedMap) {
              setActiveMapSlug((prev) => (prev === "default" || !prev ? savedMap : prev));
            }
          } else {
            const lastValid = localStorage.getItem("fitrepacks_last_valid_map_game");
            const fallbackMatch = lastValid ? findMatchingMap(undefined, lastValid) : null;
            const target = fallbackMatch || findMatchingMap(undefined, "witcher-3") || STATIC_POPULAR_MAPS[0];
            if (target) {
              const gSlug = target.game_slug || target.slug;
              const savedMap = getLastOpenedMapSlug(gSlug);
              setGameSlug(gSlug);
              setActiveMapSlug(savedMap || target.map_slug || "default");
              setGameTitle(target.game_title || target.title);
            }
          }
        }
      } catch (_) {}
      setHasResolvedInitialGame(true);
    } else {
      setHasResolvedInitialGame(true);
    }
  }, [initialGameSlug]);

  // Installed games in user library matching MapGenie maps
  const installedGamesWithMaps = useMemo(() => {
    const result: Array<{
      id: string;
      title: string;
      gameSlug: string;
      mapSlug: string;
      gameTitle: string;
      isInstalled: boolean;
    }> = [];
    const seenSlugs = new Set<string>();

    libraryGames.forEach((g) => {
      const isInstalled = Boolean(
        g.isInstalled || (g.exePath && g.exePath.trim() !== ""),
      );
      if (!isInstalled) {return;}

      const matched = findMatchingMap(g.title, g.id);
      if (matched) {
        const gSlug =
          matched.game_slug ||
          (matched.slug.includes("--")
            ? matched.slug.split("--")[0]
            : matched.slug);
        const cleanSlug = gSlug.toLowerCase();
        if (!seenSlugs.has(cleanSlug)) {
          seenSlugs.add(cleanSlug);
          const lastMap =
            getLastOpenedMapSlug(gSlug) || matched.map_slug || "default";
          result.push({
            id: g.id,
            title: g.title,
            gameSlug: gSlug,
            mapSlug: lastMap,
            gameTitle: g.title,
            isInstalled: true,
          });
        }
      }
    });

    return result;
  }, [libraryGames]);

  // Popular games from catalog
  const popularGamesWithMaps = useMemo(() => {
    const result: Array<{
      title: string;
      gameSlug: string;
      mapSlug: string;
      gameTitle: string;
      isInstalled: boolean;
    }> = [];
    const seenSlugs = new Set<string>();

    STATIC_POPULAR_MAPS.forEach((m) => {
      const gSlug =
        m.game_slug ||
        (m.slug.includes("--") ? m.slug.split("--")[0] : m.slug);
      const cleanSlug = gSlug.toLowerCase();
      if (!seenSlugs.has(cleanSlug)) {
        seenSlugs.add(cleanSlug);
        const gTitle = m.game_title || m.title.split(" - ")[0] || gSlug;
        const isInstalled = libraryGames.some(
          (lg) =>
            Boolean(
              lg.isInstalled || (lg.exePath && lg.exePath.trim() !== ""),
            ) &&
            findMatchingMap(lg.title, lg.id)?.game_slug?.toLowerCase() ===
              cleanSlug,
        );
        const lastMap = getLastOpenedMapSlug(gSlug) || m.map_slug || "default";
        result.push({
          title: gTitle,
          gameSlug: gSlug,
          mapSlug: lastMap,
          gameTitle: gTitle,
          isInstalled,
        });
      }
    });

    return result;
  }, [libraryGames]);

  const filteredInstalledGames = useMemo(() => {
    const query = gameSearchQuery.trim().toLowerCase();
    if (!query) {return installedGamesWithMaps;}
    return installedGamesWithMaps.filter(
      (g) =>
        g.title.toLowerCase().includes(query) ||
        g.gameSlug.toLowerCase().includes(query),
    );
  }, [installedGamesWithMaps, gameSearchQuery]);

  const filteredPopularGames = useMemo(() => {
    const query = gameSearchQuery.trim().toLowerCase();
    const installedSlugSet = new Set(
      installedGamesWithMaps.map((g) => g.gameSlug.toLowerCase()),
    );
    const others = popularGamesWithMaps.filter(
      (g) => !installedSlugSet.has(g.gameSlug.toLowerCase()),
    );
    if (!query) {return others;}
    return others.filter(
      (g) =>
        g.title.toLowerCase().includes(query) ||
        g.gameSlug.toLowerCase().includes(query),
    );
  }, [popularGamesWithMaps, installedGamesWithMaps, gameSearchQuery]);

  // Switch overlay to a chosen game
  const handleSwitchGame = useCallback(
    async (newGameSlug: string, newGameTitle: string) => {
      const clean = newGameSlug.includes("--")
        ? newGameSlug.split("--")[0]
        : newGameSlug;
      const savedLastMap = getLastOpenedMapSlug(clean) || "default";

      loadedKeyRef.current = "";
      setError(null);
      setGameSlug(clean);
      setGameTitle(newGameTitle);
      setActiveMapSlug(savedLastMap);
      setLoadedMapData(null);
      setIsLoading(true);

      if (typeof window !== "undefined") {
        try {
          localStorage.setItem("fitrepacks_active_game_slug", clean);
          localStorage.setItem("fitrepacks_active_game_title", newGameTitle);
          localStorage.setItem("fitrepacks_last_valid_map_game", clean);
        } catch (_) {}
      }

      if (isTauriEnvironment()) {
        try {
          const { invoke } = await import("@tauri-apps/api/core");
          await invoke("set_active_overlay_game", {
            gameSlug: clean,
            mapSlug: savedLastMap,
            gameTitle: newGameTitle,
          });
        } catch (_) {}
      }
    },
    [],
  );

  // Switch active sub-map
  const handleSelectSubMap = useCallback(
    (newMapSlug: string) => {
      setActiveMapSlug(newMapSlug);
      if (cleanGameSlug) {
        saveLastOpenedMapSlug(cleanGameSlug, newMapSlug);
      }
      if (isTauriEnvironment()) {
        import("@tauri-apps/api/core").then(({ invoke }) => {
          invoke("set_active_overlay_game", {
            gameSlug: cleanGameSlug,
            mapSlug: newMapSlug,
            gameTitle: gameTitle,
          }).catch(() => {});
        });
      }
    },
    [cleanGameSlug, gameTitle],
  );

  const activeFetchIdRef = useRef(0);

  // Overlay Window State
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      try {
        const clean = initialGameSlug.includes("--")
          ? initialGameSlug.split("--")[0]
          : initialGameSlug;
        if (clean) {
          const saved = localStorage.getItem(`fitrepacks_map_sidebar_${clean}`);
          if (saved !== null) {return JSON.parse(saved);}
        }
      } catch (_) {}
    }
    return false;
  });
  const isRestoredRef = useRef(false);

  // Window Edge Resize Dragging
  const handleResize = useCallback(
    async (
      e: React.MouseEvent,
      direction:
        | "East"
        | "North"
        | "NorthEast"
        | "NorthWest"
        | "South"
        | "SouthEast"
        | "SouthWest"
        | "West",
    ) => {
      e.preventDefault();
      e.stopPropagation();
      const win = await getOverlayWindow();
      if (win && typeof win.startResizeDragging === "function") {
        try {
          await win.startResizeDragging(direction);
        } catch (err) {
          console.error("[MapOverlay] startResizeDragging error:", err);
        }
      }
    },
    [],
  );

  // Listen for route update events from main window
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    if (isTauriEnvironment()) {
      import("@tauri-apps/api/event").then(({ listen }) => {
        listen<{
          gameSlug?: string;
          mapSlug?: string;
          gameTitle?: string;
          minZoom?: number;
          maxZoom?: number;
        }>("map-overlay-change", (event) => {
          if (event.payload) {
            if (event.payload.gameSlug) {
              const nextGameSlug = event.payload.gameSlug.includes("--")
                ? event.payload.gameSlug.split("--")[0]
                : event.payload.gameSlug;
              const savedMap = getLastOpenedMapSlug(nextGameSlug);
              setGameSlug(nextGameSlug);
              if (event.payload.mapSlug && event.payload.mapSlug !== "default") {
                setActiveMapSlug(event.payload.mapSlug);
                saveLastOpenedMapSlug(nextGameSlug, event.payload.mapSlug);
              } else if (savedMap) {
                setActiveMapSlug(savedMap);
              }
            }
            if (event.payload.gameTitle) {setGameTitle(event.payload.gameTitle);}
          }
          if (typeof window !== "undefined") {
            window.focus();
          }
          invoke("force_overlay_focus", { label: "map-overlay" }).catch(
            () => {},
          );
        }).then((fn) => {
          unlisten = fn;
        });
      });
    }
    return () => {
      if (unlisten) {unlisten();}
    };
  }, []);

  // Overlay is locked fullscreen over the game (no window dragging)

  // Load and apply per-game sidebar state
  useEffect(() => {
    if (typeof window === "undefined") {return;}
    try {
      if (cleanGameSlug) {
        const savedSidebar = localStorage.getItem(
          `fitrepacks_map_sidebar_${cleanGameSlug}`,
        );
        if (savedSidebar !== null) {
          setIsSidebarOpen(JSON.parse(savedSidebar));
        }
      }
    } catch (_) {}
  }, [cleanGameSlug]);

  // Persist sidebar state when changed
  useEffect(() => {
    if (
      !cleanGameSlug ||
      typeof window === "undefined" ||
      !isRestoredRef.current
    )
      {return;}
    try {
      localStorage.setItem(
        `fitrepacks_map_sidebar_${cleanGameSlug}`,
        JSON.stringify(isSidebarOpen),
      );
    } catch (_) {}
  }, [cleanGameSlug, isSidebarOpen]);

  // Track initial restore
  useEffect(() => {
    const timer = setTimeout(() => {
      isRestoredRef.current = true;
    }, 600);
    return () => clearTimeout(timer);
  }, []);

  // Window resize listeners
  useEffect(() => {
    let unlistenResize: (() => void) | undefined;

    getOverlayWindow().then(async (win) => {
      if (!win) {return;}
      try {
        if (typeof (win as any).onResized === "function") {
          unlistenResize = await (win as any).onResized((event: any) => {
            if (!isRestoredRef.current) {return;}
            const size = event?.payload || event;
            if (
              size &&
              typeof size.width === "number" &&
              typeof size.height === "number"
            ) {
              const scale = window.devicePixelRatio || 1;
              const logicalW = Math.round(size.width / scale);
              const logicalH = Math.round(size.height / scale);

              if (logicalW >= 160 && logicalH >= 160) {
                try {
                  localStorage.setItem(
                    "fitrepacks_overlay_size",
                    JSON.stringify({ width: logicalW, height: logicalH }),
                  );
                  if (cleanGameSlug) {
                    localStorage.setItem(
                      `fitrepacks_overlay_${cleanGameSlug}_size`,
                      JSON.stringify({ width: logicalW, height: logicalH }),
                    );
                  }
                } catch (_) {}

                if (isTauriEnvironment()) {
                  import("@tauri-apps/api/core").then(({ invoke }) => {
                    invoke("save_overlay_size", {
                      width: logicalW,
                      height: logicalH,
                    }).catch(() => {});
                  });
                }
              }
            }
          });
        }
      } catch (_) {}
    });

    return () => {
      if (unlistenResize) {
        try {
          unlistenResize();
        } catch (_) {}
      }
    };
  }, [cleanGameSlug]);

  // Window Action Controls
  const handleMinimize = useCallback(async (e: React.MouseEvent) => {
    e.stopPropagation();
    const win = await getOverlayWindow();
    if (win) {
      try {
        await win.minimize();
      } catch (_) {}
    }
  }, []);

  const handleToggleMaximize = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setIsMaximized((prev) => !prev);
  }, []);

  const handleClose = useCallback(async (e?: React.MouseEvent) => {
    if (e) {e.stopPropagation();}
    if (isTauriEnvironment()) {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("hide_map_overlay_cmd");
        return;
      } catch (_) {}
    }
    const win = await getOverlayWindow();
    if (win) {
      try {
        await win.hide();
      } catch (_) {
        try {
          await win.close();
        } catch (_) {}
      }
    } else {
      window.close();
    }
  }, []);

  // Map Data Loading
  useEffect(() => {
    if (!gameSlug) {
      if (hasResolvedInitialGame) {
        setIsLoading(false);
        setError("No game selected. Choose a game from the selector above.");
      }
      return;
    }

    const fetchId = ++activeFetchIdRef.current;
    let cancelled = false;
    const safetyTimer = setTimeout(() => {
      if (!cancelled && fetchId === activeFetchIdRef.current) {
        activeFetchIdRef.current++;
        setError("Map loading timed out. Please check your connection and try again.");
        setIsLoading(false);
      }
    }, 35000);

    async function fetchOnlineMapData() {
      const cleanGameSlug = resolveCanonicalMapGenieSlug(gameSlug, gameTitle);
      let resolvedMapSlug = activeMapSlug || "default";
      let hadOfflineData = false;
      let offlineCached: any = null;
      let discoveredItems: MapItem[] = [];
      let handoffToUpdatedSlug = false;
      const expectedKey = `${cleanGameSlug.toLowerCase()}::${resolvedMapSlug.toLowerCase()}`;

      // If loadedMapData already has this exact game and map with locations, don't re-show loader
      if (
        loadedMapData &&
        (loadedKeyRef.current === expectedKey ||
          (loadedMapData.game?.slug?.toLowerCase() === cleanGameSlug.toLowerCase() &&
            (loadedMapData.map?.slug?.toLowerCase() === resolvedMapSlug.toLowerCase() ||
              resolvedMapSlug === "default"))) &&
        Array.isArray(loadedMapData.locations) &&
        loadedMapData.locations.length > 0
      ) {
        setIsLoading(false);
        return;
      }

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
          if (offlineCached && fetchId === activeFetchIdRef.current) {
            const hasLocations =
              Array.isArray(offlineCached.locations) &&
              offlineCached.locations.length > 0;
            hadOfflineData = true;
            setLoadedMapData(offlineCached);
            if (hasLocations) {
              setIsLoading(false);
            }
          }
        }
      } catch (_) {}

      if (!hadOfflineData && fetchId === activeFetchIdRef.current) {
        setIsLoading(true);
      }

      try {
        // 1. Instant check against static maps & memory cache (0ms, no network delay)
        const staticOrCached = STATIC_POPULAR_MAPS || [];
        let matched = staticOrCached.filter(
          (m) =>
            m.game_slug?.toLowerCase() === cleanGameSlug.toLowerCase() ||
            m.slug?.toLowerCase() === cleanGameSlug.toLowerCase() ||
            m.slug
              ?.toLowerCase()
              .startsWith(`${cleanGameSlug.toLowerCase()}--`),
        );

        // If not in static maps, query MapGenie API
        if (matched.length === 0) {
          try {
            const allMaps = await loadMapsFromMapGenie();
            matched = allMaps.filter(
              (m) =>
                m.game_slug?.toLowerCase() === cleanGameSlug.toLowerCase() ||
                m.slug?.toLowerCase() === cleanGameSlug.toLowerCase() ||
                m.slug
                  ?.toLowerCase()
                  .startsWith(`${cleanGameSlug.toLowerCase()}--`),
            );
          } catch (_) {}
        } else {
          // If we already have static maps, refresh catalog in background without blocking
          loadMapsFromMapGenie().catch(() => {});
        }

        const gameData = getMapGenieGameBySlug(cleanGameSlug);

        if (matched.length > 0 && matched.every((m) => m.source === "wand")) {
          const wandRes = await resolveWandMapForViewer(
            cleanGameSlug,
            resolvedMapSlug,
            gameTitle || matched[0]?.game_title,
          );
          if (fetchId !== activeFetchIdRef.current) {return;}
          if (wandRes.availableMaps.length > 0) {
            setAvailableMaps(wandRes.availableMaps);
          }
          if (wandRes.resolvedMapSlug && wandRes.resolvedMapSlug !== activeMapSlug) {
            setActiveMapSlug(wandRes.resolvedMapSlug);
          }
          if (wandRes.resolvedMapSlug && wandRes.resolvedMapSlug !== "default") {
            saveLastOpenedMapSlug(cleanGameSlug, wandRes.resolvedMapSlug);
          }
          if (wandRes.mapData) {
            loadedKeyRef.current = `${cleanGameSlug.toLowerCase()}::${(wandRes.resolvedMapSlug || resolvedMapSlug).toLowerCase()}`;
            setLoadedMapData(wandRes.mapData);
            setIsLoading(false);
            return;
          }
          if (!hadOfflineData) {
            throw new Error(`Failed to load Wand map data for '${cleanGameSlug}'.`);
          }
          return;
        }

        if (matched.length > 0 && fetchId === activeFetchIdRef.current) {
          const mapItemsMap = new Map<string, MapItem>();
          matched.forEach((item) => {
            const s =
              item.map_slug ||
              (item.slug ? item.slug.replace(`${cleanGameSlug}--`, "") : "");
            if (s) {
              const cleanTitle =
                item.title?.replace(
                  new RegExp(`^${item.game_title || ""}\\s*-\\s*`, "i"),
                  "",
                ) || s;
              mapItemsMap.set(s, {
                id: item.id,
                title: cleanTitle,
                slug: s,
                url: `https://mapgenie.io/${cleanGameSlug}/maps/${s}`,
                web_url: `https://mapgenie.io/${cleanGameSlug}/maps/${s}`,
                locations_count: item.locations_count,
              });
            }
          });

          if (mapItemsMap.size > 0) {
            discoveredItems = Array.from(mapItemsMap.values());
            setAvailableMaps((prev) => {
              if (
                prev.length === discoveredItems.length &&
                prev.every(
                  (p, idx) =>
                    p.slug === discoveredItems[idx]?.slug &&
                    p.id === discoveredItems[idx]?.id,
                )
              ) {
                return prev;
              }
              return discoveredItems;
            });
            const isCurrentSlugValid = discoveredItems.some(
              (i) => i.slug.toLowerCase() === resolvedMapSlug.toLowerCase(),
            );
            if (!isCurrentSlugValid || resolvedMapSlug === "default") {
              const savedMap = getLastOpenedMapSlug(cleanGameSlug);
              if (
                savedMap &&
                discoveredItems.some(
                  (i) => i.slug.toLowerCase() === savedMap.toLowerCase(),
                )
              ) {
                resolvedMapSlug = savedMap;
              } else if (discoveredItems.length > 0 && discoveredItems[0].slug) {
                resolvedMapSlug = discoveredItems[0].slug;
              }
              if (resolvedMapSlug !== activeMapSlug) {
                handoffToUpdatedSlug = true;
                setActiveMapSlug(resolvedMapSlug);
                return;
              }
            }
          }
        }

        const targetMapSlug = resolvedMapSlug;
        if (cleanGameSlug && targetMapSlug && targetMapSlug !== "default") {
          saveLastOpenedMapSlug(cleanGameSlug, targetMapSlug);
          if (typeof window !== "undefined") {
            try {
              localStorage.setItem("fitrepacks_last_valid_map_game", cleanGameSlug);
            } catch (_) {}
          }
        }
        const currentMapItem =
          matched.find(
            (m) => m.map_slug?.toLowerCase() === targetMapSlug.toLowerCase(),
          ) || matched[0];

        let targetMapId = currentMapItem?.id;
        if (!targetMapId && gameData?.maps && gameData.maps.length > 0) {
          const foundInGame =
            gameData.maps.find(
              (m) => m.slug.toLowerCase() === targetMapSlug.toLowerCase(),
            ) || gameData.maps[0];
          if (foundInGame) {
            targetMapId = String(foundInGame.id);
          }
        }

        if (!targetMapId && !hadOfflineData) {
          const wandFallback = await findWandFallbackForGame(
            cleanGameSlug,
            gameTitle || currentMapItem?.game_title,
            KNOWN_GAME_ALIASES[cleanGameSlug] || [],
          ).catch(() => null);

          if (wandFallback) {
            const wandRes = await resolveWandMapForViewer(
              wandFallback.slug,
              targetMapSlug,
              wandFallback.name,
            ).catch(() => null);
            if (fetchId !== activeFetchIdRef.current) {return;}
            if (wandRes?.mapData) {
              if (wandRes.availableMaps.length > 0) {
                setAvailableMaps(wandRes.availableMaps);
              }
              if (wandRes.resolvedMapSlug && wandRes.resolvedMapSlug !== activeMapSlug) {
                setActiveMapSlug(wandRes.resolvedMapSlug);
              }
              loadedKeyRef.current = `${cleanGameSlug.toLowerCase()}::${(wandRes.resolvedMapSlug || targetMapSlug).toLowerCase()}`;
              setLoadedMapData(wandRes.mapData);
              setIsLoading(false);
              return;
            }
          }

          throw new Error(
            `No interactive map found for '${gameTitle || cleanGameSlug}'.`,
          );
        }

        let rawData: any = null;
        let mapHtml = "";
        if (targetMapId) {
          const mapPromise = fetchRawMapGenieMapFull(targetMapId).catch(() => null);
          const htmlPromise = fetchRawMapGenieHtml(cleanGameSlug, targetMapSlug).catch(() => "");
          [rawData, mapHtml] = await Promise.all([mapPromise, htmlPromise]);
        }

        if (fetchId !== activeFetchIdRef.current) {return;}

        let htmlMapData: any = null;
        if (mapHtml) {
          const mapDataMatch =
            mapHtml.match(
              /(?:window\.|var\s+|let\s+|const\s+)mapData\s*=\s*(\{[\s\S]*?\});(?:\s*window\.|\s*<\/script>)/,
            ) || mapHtml.match(/(?:window\.|var\s+|let\s+|const\s+)mapData\s*=\s*(\{[\s\S]*?\});/);
          if (mapDataMatch) {
            try {
              htmlMapData = JSON.parse(mapDataMatch[1]);
            } catch (_) {}
          }
        }

        if (!rawData) {
          rawData =
            htmlMapData ||
            (await getOfflineMapData(cleanGameSlug, targetMapSlug));
        }

        if (!rawData && !hadOfflineData) {
          const wandFallback = await findWandFallbackForGame(
            cleanGameSlug,
            gameTitle || currentMapItem?.game_title,
            KNOWN_GAME_ALIASES[cleanGameSlug] || [],
          ).catch(() => null);

          if (wandFallback) {
            const wandRes = await resolveWandMapForViewer(
              wandFallback.slug,
              targetMapSlug,
              wandFallback.name,
            ).catch(() => null);
            if (fetchId !== activeFetchIdRef.current) {return;}
            if (wandRes?.mapData) {
              if (wandRes.availableMaps.length > 0) {
                setAvailableMaps(wandRes.availableMaps);
              }
              if (wandRes.resolvedMapSlug && wandRes.resolvedMapSlug !== activeMapSlug) {
                setActiveMapSlug(wandRes.resolvedMapSlug);
              }
              loadedKeyRef.current = `${cleanGameSlug.toLowerCase()}::${(wandRes.resolvedMapSlug || targetMapSlug).toLowerCase()}`;
              setLoadedMapData(wandRes.mapData);
              setIsLoading(false);
              return;
            }
          }

          throw new Error(
            `Failed to load map data for '${cleanGameSlug}'. Please check your internet connection and try again.`,
          );
        }

        if (fetchId !== activeFetchIdRef.current || !rawData) {return;}

        let extractedSpritePositions: Record<string, any> = {};
        let extractedMarkerUrl = "";
        let extractedMarkerWidth: number | undefined;
        let extractedMarkerHeight: number | undefined;

        if (mapHtml) {
          const spriteMatch =
            mapHtml.match(
              /const\s+MARKER_SPRITE_POSITIONS(?:_V\d+)?\s*=\s*(\{[\s\S]*?\});/,
            ) ||
            mapHtml.match(
              /MARKER_SPRITE_POSITIONS(?:_V\d+)?\s*=\s*(\{[\s\S]*?\});/,
            );
          if (spriteMatch) {
            try {
              extractedSpritePositions = JSON.parse(spriteMatch[1]);
            } catch (_) {}
          }

          const urlMatch =
            mapHtml.match(/const\s+MARKER_IMAGES_URL\s*=\s*['"]([^'"]+)['"]/) ||
            mapHtml.match(/MARKER_IMAGES_URL\s*=\s*['"]([^'"]+)['"]/);
          if (urlMatch) {
            extractedMarkerUrl = urlMatch[1];
          }

          const wMatch =
            mapHtml.match(/const\s+MARKER_IMAGES_WIDTH\s*=\s*(\d+)/) ||
            mapHtml.match(/MARKER_IMAGES_WIDTH\s*=\s*(\d+)/);
          if (wMatch) {
            extractedMarkerWidth = parseInt(wMatch[1], 10);
          }

          const hMatch =
            mapHtml.match(/const\s+MARKER_IMAGES_HEIGHT\s*=\s*(\d+)/) ||
            mapHtml.match(/MARKER_IMAGES_HEIGHT\s*=\s*(\d+)/);
          if (hMatch) {
            extractedMarkerHeight = parseInt(hMatch[1], 10);
          }
        }

        if (
          Object.keys(extractedSpritePositions).length === 0 &&
          offlineCached?.mapConfig?.markerSpritePositions
        ) {
          extractedSpritePositions =
            offlineCached.mapConfig.markerSpritePositions;
          extractedMarkerUrl =
            extractedMarkerUrl || offlineCached.mapConfig.markerImagesUrl || "";
          extractedMarkerWidth =
            extractedMarkerWidth || offlineCached.mapConfig.markerImagesWidth;
          extractedMarkerHeight =
            extractedMarkerHeight || offlineCached.mapConfig.markerImagesHeight;
        }

        const rawMap = rawData.map || htmlMapData?.map || rawData;
        const groups = Array.isArray(rawData.groups)
          ? rawData.groups
          : Array.isArray(htmlMapData?.groups)
            ? htmlMapData.groups
            : [];

        const categories: any[] = [];
        const rawCategories =
          Array.isArray(rawData?.categories) && rawData.categories.length > 0
            ? rawData.categories
            : Array.isArray(htmlMapData?.categories) &&
                htmlMapData.categories.length > 0
              ? htmlMapData.categories
              : null;

        if (rawCategories) {
          categories.push(...rawCategories);
        } else if (htmlMapData?.categories && typeof htmlMapData.categories === "object") {
          categories.push(...Object.values(htmlMapData.categories));
        } else if (groups.length > 0) {
          for (const g of groups) {
            if (Array.isArray(g.categories)) {
              for (const c of g.categories) {
                categories.push({ ...c, group_id: c.group_id || g.id });
              }
            }
          }
        }

        const locations: any[] = [];
        if (Array.isArray(rawData?.locations) && rawData.locations.length > 0) {
          locations.push(...rawData.locations);
        } else if (Array.isArray(htmlMapData?.locations) && htmlMapData.locations.length > 0) {
          locations.push(...htmlMapData.locations);
        } else if (categories.length > 0) {
          for (const cat of categories) {
            if (Array.isArray(cat.locations)) {
              for (const loc of cat.locations) {
                locations.push({
                  ...loc,
                  category_id: loc.category_id || cat.id,
                });
              }
            }
          }
        }

        const tileSets =
          htmlMapData?.mapConfig?.tile_sets ||
          htmlMapData?.tile_sets ||
          rawData.config?.tile_sets ||
          rawMap.config?.tile_sets ||
          rawMap.tile_sets ||
          rawData.tile_sets ||
          [];
        const primaryTileSet = tileSets[0] || {};
        const tilePattern = primaryTileSet.pattern
          ? primaryTileSet.pattern.startsWith("http")
            ? primaryTileSet.pattern
            : `https://tiles.mapgenie.io/games/${primaryTileSet.pattern}`
          : `https://tiles.mapgenie.io/games/${cleanGameSlug}/${targetMapSlug}/default-v1/{z}/{y}/{x}.jpg`;

        const resolvedGame =
          rawData.game || htmlMapData?.game || gameData || {};
        const gameConfig = resolvedGame.config || {};

        const startLat =
          htmlMapData?.mapConfig?.start_lat ??
          rawData.config?.start_lat ??
          rawMap.initial_latitude ??
          0;
        const startLng =
          htmlMapData?.mapConfig?.start_lng ??
          rawData.config?.start_lng ??
          rawMap.initial_longitude ??
          0;
        const initialZoom =
          htmlMapData?.mapConfig?.initial_zoom ??
          rawData.config?.initial_zoom ??
          rawMap.initial_zoom ??
          10;

        const mapConfig = {
          id: targetMapId || rawData.mapConfig?.id || "0",
          title: rawMap.title || currentMapItem?.title || targetMapSlug,
          gameTitle: resolvedGame.title || gameTitle || cleanGameSlug,
          slug: targetMapSlug,
          tile_sets: tileSets,
          tilePattern,
          initial_zoom: initialZoom,
          min_zoom: primaryTileSet.min_zoom ?? rawMap.min_zoom ?? 1,
          max_zoom:
            primaryTileSet.tiles_max_zoom ??
            primaryTileSet.max_zoom ??
            rawMap.max_zoom ??
            16,
          start_lat: startLat,
          start_lng: startLng,
          center: [startLat, startLng] as [number, number],
          markerSpritePositions:
            Object.keys(extractedSpritePositions).length > 0
              ? extractedSpritePositions
              : undefined,
          markerImagesUrl:
            extractedMarkerUrl ||
            (gameConfig.marker_sprite_url
              ? gameConfig.marker_sprite_url.startsWith("http")
                ? gameConfig.marker_sprite_url
                : `https://cdn.mapgenie.io${gameConfig.marker_sprite_url}`
              : `https://cdn.mapgenie.io/images/games/${cleanGameSlug}/markers@2x.png`),
          markerImagesWidth: extractedMarkerWidth,
          markerImagesHeight: extractedMarkerHeight,
          iconsCssUrl: `https://cdn.mapgenie.io/css/themes/icons/${cleanGameSlug}-icons.css`,
          icomoonUrl: `https://cdn.mapgenie.io/fonts/${cleanGameSlug}/icons/icomoon.woff`,
          mgIconsUrl: `https://cdn.mapgenie.io/fonts/${cleanGameSlug}/icons/icomoon.ttf`,
        };

        const finalMapData: MapData = {
          game: {
            id: resolvedGame.id,
            title: resolvedGame.title || gameTitle || cleanGameSlug,
            slug: cleanGameSlug,
            config: gameConfig,
          },
          map: {
            id: targetMapId || rawData.map?.id || "0",
            title: rawMap.title || currentMapItem?.title || targetMapSlug,
            slug: targetMapSlug,
            config: mapConfig,
            tile_sets: tileSets,
            start_lat: startLat,
            start_lng: startLng,
          },
          mapConfig,
          maps: discoveredItems.length > 0 ? discoveredItems : availableMaps,
          groups: groups.map((g: any) => ({
            id: g.id,
            title: g.title,
            color: g.color,
            categories: (g.categories || []).map((c: any) => ({
              id: c.id,
              group_id: c.group_id || g.id,
              title: c.title,
              icon: c.icon,
              color: c.color,
              locations_count: c.locations_count,
            })),
          })),
          categories: categories.map((c: any) => ({
            id: c.id,
            group_id: c.group_id,
            title: c.title,
            icon: c.icon,
            color: c.color,
            locations_count: c.locations_count,
          })),
          locations: locations.map((loc: any) => ({
            id: loc.id,
            map_id: loc.map_id,
            region_id: loc.region_id,
            category_id: loc.category_id,
            title: loc.title,
            description: loc.description,
            latitude: loc.latitude,
            longitude: loc.longitude,
            features: loc.features,
            ign_object_id: loc.ign_object_id,
            ign_wiki_slug: loc.ign_wiki_slug,
            media: loc.media,
            tags: loc.tags,
          })),
        };

        if (fetchId === activeFetchIdRef.current) {
          loadedKeyRef.current = `${cleanGameSlug.toLowerCase()}::${targetMapSlug.toLowerCase()}`;
          setLoadedMapData(finalMapData);
          setIsLoading(false);
          setError(null);
        }
      } catch (err: any) {
        if (fetchId === activeFetchIdRef.current) {
          if (!hadOfflineData) {
            setError(err?.message || "Failed to load map data.");
          }
          setIsLoading(false);
        }
      } finally {
        clearTimeout(safetyTimer);
        if (fetchId === activeFetchIdRef.current && !handoffToUpdatedSlug) {
          setIsLoading(false);
        }
      }
    }

    fetchOnlineMapData();
    return () => {
      cancelled = true;
      clearTimeout(safetyTimer);
    };
  }, [gameSlug, activeMapSlug, gameTitle, hasResolvedInitialGame, retryNonce]);

  const activeStorageKey = gameSlug
    ? `map_found_${gameSlug}_${activeMapSlug || "default"}`
    : undefined;

  const allAvailableMaps: MapItem[] = useMemo(() => {
    if (loadedMapData?.maps && loadedMapData.maps.length > 0) {
      return loadedMapData.maps;
    }
    return availableMaps;
  }, [loadedMapData?.maps, availableMaps]);

  const currentActiveMapTitle = useMemo(() => {
    const found = allAvailableMaps.find(
      (m) => m.slug.toLowerCase() === activeMapSlug.toLowerCase(),
    );
    if (found?.title) {return found.title;}
    if (loadedMapData?.mapConfig?.title) {return loadedMapData.mapConfig.title;}
    return activeMapSlug || "Select Map";
  }, [allAvailableMaps, activeMapSlug, loadedMapData?.mapConfig?.title]);

  if (!mounted) {
    return (
      <Center
        style={{ width: "100vw", height: "100vh", backgroundColor: "#07080b" }}
      >
        <Loader color="blue" size="md" />
      </Center>
    );
  }

  return (
    <>
      <style>{`
        html, body, #__next {
          background: transparent !important;
          background-color: transparent !important;
          overflow: hidden !important;
          margin: 0 !important;
          padding: 0 !important;
        }
      `}</style>

      {/* Full-Screen Translucent In-Game HUD Backdrop */}
      <Box
        style={{
          width: "100vw",
          height: "100vh",
          display: "flex",
          flexDirection: "column",
          backgroundColor: "rgba(6, 9, 16, 0.76)",
          backdropFilter: "blur(18px)",
          WebkitBackdropFilter: "blur(18px)",
          overflow: "hidden",
          position: "relative",
          userSelect: "none",
        }}
      >
        {/* Top Translucent HUD Bar */}
        <Box
          style={{
            height: 44,
            minHeight: 44,
            backgroundColor: "rgba(10, 14, 24, 0.78)",
            backdropFilter: "blur(16px)",
            WebkitBackdropFilter: "blur(16px)",
            borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 16px",
            zIndex: 1000,
            position: "relative",
            gap: 8,
          }}
        >
          {/* HUD Brand Pill */}
          <Box
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              height: "100%",
              overflow: "hidden",
              marginRight: 4,
              flexShrink: 0,
            }}
          >
            <Box
              style={{
                width: 8,
                height: 8,
                borderRadius: "50%",
                backgroundColor: "#22c55e",
                boxShadow: "0 0 8px #22c55e",
                flexShrink: 0,
              }}
            />
            <Text
              size="11px"
              fw={800}
              style={{
                letterSpacing: 1.1,
                textTransform: "uppercase",
                fontFamily: "'Oswald', 'Arial Narrow', sans-serif",
                color: "#e2e8f0",
                whiteSpace: "nowrap",
                pointerEvents: "none",
                flexShrink: 0,
              }}
            >
              IN-GAME OVERLAY
            </Text>
          </Box>

          {/* Mode Switcher Pills (Hub / Map / Browser) */}
          <Group gap={4} data-tauri-drag-region="false" style={{ flexShrink: 0 }}>
            <Tooltip label="Overlay Hub (Alt+H / LB+RB)" withArrow>
              <ActionIcon
                size="sm"
                variant={overlayMode === "hub" ? "filled" : "subtle"}
                color={overlayMode === "hub" ? "blue" : "gray"}
                onClick={() => switchOverlayMode("hub")}
                style={{ cursor: "pointer" }}
              >
                <Home size={12} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label="Interactive Map (M)" withArrow>
              <ActionIcon
                size="sm"
                variant={overlayMode === "map" ? "filled" : "subtle"}
                color={overlayMode === "map" ? "red" : "gray"}
                onClick={() => switchOverlayMode("map")}
                style={{ cursor: "pointer" }}
              >
                <MapIcon size={12} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label="Web Browser (B)" withArrow>
              <ActionIcon
                size="sm"
                variant={overlayMode === "browser" ? "filled" : "subtle"}
                color={overlayMode === "browser" ? "teal" : "gray"}
                onClick={() => switchOverlayMode("browser")}
                style={{ cursor: "pointer" }}
              >
                <Globe size={12} />
              </ActionIcon>
            </Tooltip>
          </Group>

          {/* Game Selector Menu (Change overlay to one of the installed games) */}
          <Menu shadow="xl" width={280} position="bottom-start" withinPortal>
            <Menu.Target>
              <UnstyledButton
                data-tauri-drag-region="false"
                title="Change overlay game"
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  padding: "4px 8px",
                  borderRadius: 6,
                  backgroundColor: "rgba(15, 23, 42, 0.95)",
                  border: "1px solid rgba(59, 130, 246, 0.45)",
                  color: "#93c5fd",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  flexShrink: 1,
                  maxWidth: 160,
                  transition: "all 0.15s ease",
                }}
              >
                <Gamepad2 size={13} color="#60a5fa" style={{ flexShrink: 0 }} />
                <Text
                  size="11px"
                  fw={700}
                  style={{
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    flex: 1,
                    color: "#f1f5f9",
                  }}
                >
                  {gameTitle || cleanGameSlug || "Select Game"}
                </Text>
                <ChevronDown
                  size={11}
                  color="#94a3b8"
                  style={{ flexShrink: 0 }}
                />
              </UnstyledButton>
            </Menu.Target>
            <Menu.Dropdown
              style={{
                backgroundColor: "#0b0f19",
                borderColor: "#1e293b",
                padding: 6,
                zIndex: 9999,
                maxHeight: 380,
                display: "flex",
                flexDirection: "column",
                boxShadow: "0 10px 30px rgba(0,0,0,0.8)",
              }}
            >
              {/* Search Box */}
              <Box p={4} pb={6}>
                <TextInput
                  size="xs"
                  placeholder="Search games..."
                  value={gameSearchQuery}
                  onChange={(e) => setGameSearchQuery(e.currentTarget.value)}
                  leftSection={<Search size={12} color="#64748b" />}
                  styles={{
                    input: {
                      backgroundColor: "#131824",
                      borderColor: "#1e293b",
                      color: "#f1f5f9",
                      fontSize: 11,
                    },
                  }}
                />
              </Box>

              <ScrollArea.Autosize mah={280} scrollbarSize={6} offsetScrollbars>
                {/* Installed Games Section */}
                {filteredInstalledGames.length > 0 && (
                  <>
                    <Menu.Label
                      style={{
                        color: "#38bdf8",
                        fontSize: 10,
                        fontWeight: 800,
                        textTransform: "uppercase",
                        letterSpacing: 0.6,
                        display: "flex",
                        alignItems: "center",
                        gap: 4,
                      }}
                    >
                      <Sparkles size={11} /> Installed Games ({filteredInstalledGames.length})
                    </Menu.Label>
                    {filteredInstalledGames.map((g) => {
                      const isCurrent =
                        g.gameSlug.toLowerCase() === cleanGameSlug.toLowerCase();
                      return (
                        <Menu.Item
                          key={`installed-${g.gameSlug}-${g.title}`}
                          onClick={() => handleSwitchGame(g.gameSlug, g.title)}
                          leftSection={
                            isCurrent ? (
                              <Check size={12} color="#60a5fa" />
                            ) : (
                              <Gamepad2 size={12} color="#64748b" />
                            )
                          }
                          style={{
                            fontSize: 11.5,
                            fontWeight: isCurrent ? 700 : 500,
                            color: isCurrent ? "#60a5fa" : "#e2e8f0",
                            backgroundColor: isCurrent
                              ? "rgba(59, 130, 246, 0.15)"
                              : "transparent",
                            borderRadius: 4,
                            padding: "6px 8px",
                            margin: "1px 0",
                          }}
                        >
                          <Group justify="space-between" wrap="nowrap" gap={6}>
                            <Text size="11.5px" truncate style={{ flex: 1 }}>
                              {g.title}
                            </Text>
                            <Badge
                              size="xs"
                              variant="light"
                              color="teal"
                              style={{ fontSize: 9, height: 16, padding: "0 4px" }}
                            >
                              Installed
                            </Badge>
                          </Group>
                        </Menu.Item>
                      );
                    })}
                  </>
                )}

                {/* Other Available Maps Section */}
                {filteredPopularGames.length > 0 && (
                  <>
                    {filteredInstalledGames.length > 0 && <Menu.Divider style={{ borderColor: "#1e293b" }} />}
                    <Menu.Label
                      style={{
                        color: "#94a3b8",
                        fontSize: 10,
                        fontWeight: 800,
                        textTransform: "uppercase",
                        letterSpacing: 0.6,
                        display: "flex",
                        alignItems: "center",
                        gap: 4,
                      }}
                    >
                      <MapPin size={11} /> Other Available Maps ({filteredPopularGames.length})
                    </Menu.Label>
                    {filteredPopularGames.map((g) => {
                      const isCurrent =
                        g.gameSlug.toLowerCase() === cleanGameSlug.toLowerCase();
                      return (
                        <Menu.Item
                          key={`popular-${g.gameSlug}-${g.title}`}
                          onClick={() => handleSwitchGame(g.gameSlug, g.title)}
                          leftSection={
                            isCurrent ? (
                              <Check size={12} color="#60a5fa" />
                            ) : (
                              <MapPin size={12} color="#64748b" />
                            )
                          }
                          style={{
                            fontSize: 11.5,
                            fontWeight: isCurrent ? 700 : 500,
                            color: isCurrent ? "#60a5fa" : "#cbd5e1",
                            backgroundColor: isCurrent
                              ? "rgba(59, 130, 246, 0.15)"
                              : "transparent",
                            borderRadius: 4,
                            padding: "6px 8px",
                            margin: "1px 0",
                          }}
                        >
                          <Text size="11.5px" truncate>
                            {g.title}
                          </Text>
                        </Menu.Item>
                      );
                    })}
                  </>
                )}

                {filteredInstalledGames.length === 0 &&
                  filteredPopularGames.length === 0 && (
                    <Box p="sm" style={{ textAlign: "center" }}>
                      <Text size="xs" c="dimmed">
                        No games or maps found matching &quot;{gameSearchQuery}&quot;
                      </Text>
                    </Box>
                  )}
              </ScrollArea.Autosize>
            </Menu.Dropdown>
          </Menu>

          {/* Map Selector Dropdown (Sub-maps for current game) */}
          {allAvailableMaps.length > 1 && (
            <Menu shadow="md" width={220} position="bottom-end" withinPortal>
              <Menu.Target>
                <UnstyledButton
                  data-tauri-drag-region="false"
                  title="Select Sub-Map"
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: "4px 8px",
                    borderRadius: 6,
                    backgroundColor: "rgba(30, 41, 59, 0.95)",
                    border: "1px solid rgba(59, 130, 246, 0.4)",
                    color: "#f1f5f9",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    flexShrink: 1,
                    maxWidth: 160,
                  }}
                >
                  <Layers size={12} color="#60a5fa" style={{ flexShrink: 0 }} />
                  <Text
                    size="11px"
                    fw={700}
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      flex: 1,
                    }}
                  >
                    {currentActiveMapTitle}
                  </Text>
                  <ChevronDown
                    size={11}
                    color="#94a3b8"
                    style={{ flexShrink: 0 }}
                  />
                </UnstyledButton>
              </Menu.Target>
              <Menu.Dropdown
                style={{
                  backgroundColor: "#0b0f19",
                  borderColor: "#1e293b",
                  zIndex: 9999,
                }}
              >
                <Menu.Label
                  style={{
                    color: "#94a3b8",
                    fontSize: 10,
                    textTransform: "uppercase",
                    letterSpacing: 0.5,
                  }}
                >
                  Select Map
                </Menu.Label>
                {allAvailableMaps.map((m) => {
                  const isCur =
                    m.slug.toLowerCase() === activeMapSlug.toLowerCase();
                  return (
                    <Menu.Item
                      key={m.slug}
                      onClick={() => handleSelectSubMap(m.slug)}
                      leftSection={
                        isCur ? (
                          <Check size={12} color="#60a5fa" />
                        ) : (
                          <Layers size={12} color="#64748b" />
                        )
                      }
                      style={{
                        fontSize: 12,
                        color: isCur ? "#60a5fa" : "#e2e8f0",
                        fontWeight: isCur ? 700 : 500,
                        backgroundColor: isCur
                          ? "rgba(59, 130, 246, 0.12)"
                          : "transparent",
                      }}
                    >
                      {m.title}
                    </Menu.Item>
                  );
                })}
              </Menu.Dropdown>
            </Menu>
          )}

          {/* Header Spacer */}
          <Box
            style={{
              flex: 1,
              height: "100%",
              minWidth: 40,
            }}
          />

          {/* Right Toolbar Actions */}
          <Group
            gap={4}
            style={{ flexShrink: 0, marginLeft: "auto" }}
            data-tauri-drag-region="false"
          >
            {hudClock && (
              <Text
                size="xs"
                fw={700}
                style={{
                  color: "#cbd5e1",
                  fontVariantNumeric: "tabular-nums",
                  marginRight: 6,
                }}
              >
                {hudClock}
              </Text>
            )}

            {/* Expand/Collapse Panel Size */}
            {overlayMode !== "hub" && (
              <ActionIcon
                size="sm"
                variant="subtle"
                color="gray"
                onClick={handleToggleMaximize}
                data-tauri-drag-region="false"
                title={isMaximized ? "Restore Panel Size" : "Expand Panel"}
                style={{
                  cursor: "pointer",
                  color: "#cbd5e1",
                }}
              >
                {isMaximized ? (
                  <Minimize2 size={11} color="#cbd5e1" />
                ) : (
                  <Maximize2 size={11} color="#cbd5e1" />
                )}
              </ActionIcon>
            )}

            {/* Resume Game / Close Overlay */}
            <Button
              size="compact-xs"
              variant="light"
              color="red"
              leftSection={<X size={12} />}
              onClick={handleClose}
              data-tauri-drag-region="false"
              title="Resume Game (Esc / B)"
              style={{ cursor: "pointer" }}
            >
              Resume Game
            </Button>
          </Group>
        </Box>

        {/* Main Overlay Body (Hub / Map / Browser) */}
        <Box
          onClick={() => {
            if (overlayMode === "hub") {
              handleClose();
            }
          }}
          style={{
            flex: 1,
            position: "relative",
            overflow: "hidden",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: overlayMode === "hub" ? 24 : isMaximized ? 6 : 20,
          }}
        >
          {overlayMode === "hub" ? (
            <Stack
              align="center"
              justify="space-between"
              style={{
                width: "100%",
                height: "100%",
                maxWidth: 680,
                paddingTop: 28,
                paddingBottom: 12,
              }}
            >
              <Box />
              <Stack
                align="center"
                gap="lg"
                onClick={(e) => e.stopPropagation()}
                style={{
                  width: "100%",
                  padding: "28px 28px 24px",
                  borderRadius: 18,
                  backgroundColor: "rgba(10, 14, 24, 0.72)",
                  backdropFilter: "blur(20px)",
                  WebkitBackdropFilter: "blur(20px)",
                  border: "1px solid rgba(255, 255, 255, 0.12)",
                  boxShadow: "0 24px 72px rgba(0, 0, 0, 0.65)",
                }}
              >
                <Stack align="center" gap={4}>
                  <Badge variant="dot" color="green" size="sm">
                    RUNNING GAME
                  </Badge>
                  <Text size="xl" fw={800} c="white" ta="center">
                    {gameTitle || cleanGameSlug || "Game Overlay"}
                  </Text>
                  <Text size="xs" c="dimmed" ta="center">
                    Choose an overlay tool or click outside to return to game
                  </Text>
                </Stack>

                <Group grow gap="md" style={{ width: "100%" }}>
                  <UnstyledButton
                    onClick={() => switchOverlayMode("map")}
                    onMouseEnter={() => setHubSelectedIdx(0)}
                    style={{
                      padding: 22,
                      borderRadius: 14,
                      backgroundColor:
                        hubSelectedIdx === 0
                          ? "rgba(220, 38, 38, 0.2)"
                          : "rgba(15, 23, 42, 0.6)",
                      border:
                        hubSelectedIdx === 0
                          ? "2px solid #ef4444"
                          : "1px solid rgba(255, 255, 255, 0.1)",
                      boxShadow:
                        hubSelectedIdx === 0
                          ? "0 0 24px rgba(239, 68, 68, 0.25)"
                          : "none",
                      transition: "all 0.15s ease",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: 10,
                      textAlign: "center",
                    }}
                  >
                    <Box
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: 12,
                        backgroundColor: "rgba(239, 68, 68, 0.22)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <MapIcon size={24} color="#f87171" />
                    </Box>
                    <Text fw={700} size="md" c="white">
                      Interactive Map
                    </Text>
                    <Text size="xs" c="dimmed">
                      Explore collectibles, locations & pins
                    </Text>
                    <Badge size="xs" variant="outline" color="red">
                      Key: M / 1 · Pad: X
                    </Badge>
                  </UnstyledButton>

                  <UnstyledButton
                    onClick={() => switchOverlayMode("browser")}
                    onMouseEnter={() => setHubSelectedIdx(1)}
                    style={{
                      padding: 22,
                      borderRadius: 14,
                      backgroundColor:
                        hubSelectedIdx === 1
                          ? "rgba(20, 184, 166, 0.2)"
                          : "rgba(15, 23, 42, 0.6)",
                      border:
                        hubSelectedIdx === 1
                          ? "2px solid #14b8a6"
                          : "1px solid rgba(255, 255, 255, 0.1)",
                      boxShadow:
                        hubSelectedIdx === 1
                          ? "0 0 24px rgba(20, 184, 166, 0.25)"
                          : "none",
                      transition: "all 0.15s ease",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: 10,
                      textAlign: "center",
                    }}
                  >
                    <Box
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: 12,
                        backgroundColor: "rgba(20, 184, 166, 0.22)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Globe size={24} color="#2dd4bf" />
                    </Box>
                    <Text fw={700} size="md" c="white">
                      Web Browser
                    </Text>
                    <Text size="xs" c="dimmed">
                      Search guides, wikis & walkthroughs
                    </Text>
                    <Badge size="xs" variant="outline" color="teal">
                      Key: B / 2 · Pad: Y
                    </Badge>
                  </UnstyledButton>
                </Group>
              </Stack>

              <Group
                gap="md"
                px={16}
                py={8}
                onClick={(e) => e.stopPropagation()}
                style={{
                  borderRadius: 999,
                  backgroundColor: "rgba(10, 14, 24, 0.72)",
                  backdropFilter: "blur(12px)",
                  border: "1px solid rgba(255, 255, 255, 0.08)",
                }}
              >
                <Text size="11px" c="dimmed">
                  <strong style={{ color: "#e2e8f0" }}>Arrows / D-Pad</strong> Navigate
                </Text>
                <Text size="11px" c="dimmed">
                  <strong style={{ color: "#e2e8f0" }}>Enter / A</strong> Open
                </Text>
                <Text size="11px" c="dimmed">
                  <strong style={{ color: "#e2e8f0" }}>Shift+Tab / Select+Options</strong> Toggle Overlay
                </Text>
                <Text size="11px" c="dimmed">
                  <strong style={{ color: "#e2e8f0" }}>Esc / B</strong> Resume Game
                </Text>
              </Group>
            </Stack>
          ) : isPanelMinimized ? (
            <Box
              style={{
                width: "100%",
                height: "100%",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "flex-end",
                paddingBottom: 18,
              }}
              onClick={() => handleClose()}
            >
              <Group
                gap="sm"
                px={16}
                py={10}
                onClick={(e) => e.stopPropagation()}
                style={{
                  borderRadius: 14,
                  backgroundColor: "rgba(12, 17, 29, 0.9)",
                  backdropFilter: "blur(16px)",
                  border: "1px solid rgba(255, 255, 255, 0.14)",
                  boxShadow: "0 14px 36px rgba(0, 0, 0, 0.65)",
                }}
              >
                {overlayMode === "map" ? (
                  <MapIcon size={16} color="#f87171" />
                ) : (
                  <Globe size={16} color="#2dd4bf" />
                )}
                <Text size="xs" fw={700} c="white">
                  {overlayMode === "map"
                    ? `Interactive Map${gameTitle ? ` · ${gameTitle}` : ""}`
                    : "Web Browser"}
                </Text>
                <Button
                  size="compact-xs"
                  variant="light"
                  color={overlayMode === "map" ? "red" : "teal"}
                  onClick={() => setIsPanelMinimized(false)}
                >
                  Restore
                </Button>
                <ActionIcon
                  size="sm"
                  variant="subtle"
                  color="gray"
                  title="Close Window"
                  onClick={() => switchOverlayMode("hub")}
                >
                  <X size={13} />
                </ActionIcon>
              </Group>
            </Box>
          ) : (
            <Box
              onClick={(e) => e.stopPropagation()}
              style={{
                width: isMaximized
                  ? "100%"
                  : panelSize
                    ? panelSize.width
                    : "88vw",
                height: isMaximized
                  ? "100%"
                  : panelSize
                    ? panelSize.height
                    : "82vh",
                transform: isMaximized
                  ? "none"
                  : `translate(${panelPos.x}px, ${panelPos.y}px)`,
                borderRadius: isMaximized ? 8 : 14,
                overflow: "hidden",
                backgroundColor: "rgba(10, 14, 22, 0.94)",
                border: "1px solid rgba(255, 255, 255, 0.16)",
                boxShadow: "0 24px 72px rgba(0, 0, 0, 0.8)",
                position: "relative",
                display: "flex",
                flexDirection: "column",
              }}
            >
              {/* Floating Window Titlebar (Drag to move, Minimize, Maximize, Close) */}
              <Group
                justify="space-between"
                px={12}
                onMouseDown={handlePanelDragStart}
                style={{
                  height: 34,
                  minHeight: 34,
                  backgroundColor: "rgba(15, 21, 35, 0.96)",
                  borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
                  cursor: isMaximized ? "default" : "grab",
                  flexShrink: 0,
                }}
              >
                <Group gap={8} style={{ pointerEvents: "none" }}>
                  <GripHorizontal size={13} color="#64748b" />
                  {overlayMode === "map" ? (
                    <MapIcon size={13} color="#f87171" />
                  ) : (
                    <Globe size={13} color="#2dd4bf" />
                  )}
                  <Text size="xs" fw={700} c="#e2e8f0">
                    {overlayMode === "map"
                      ? `Interactive Map${gameTitle ? ` — ${gameTitle}` : ""}`
                      : "Web Browser"}
                  </Text>
                </Group>
                <Group gap={4}>
                  <ActionIcon
                    size="sm"
                    variant="subtle"
                    color="gray"
                    title="Minimize Window"
                    onClick={handleMinimizePanel}
                  >
                    <Minus size={12} color="#cbd5e1" />
                  </ActionIcon>
                  <ActionIcon
                    size="sm"
                    variant="subtle"
                    color="gray"
                    title={isMaximized ? "Restore Window" : "Maximize Window"}
                    onClick={handleToggleMaximize}
                  >
                    {isMaximized ? (
                      <Minimize2 size={11} color="#cbd5e1" />
                    ) : (
                      <Maximize2 size={11} color="#cbd5e1" />
                    )}
                  </ActionIcon>
                  <ActionIcon
                    size="sm"
                    variant="subtle"
                    color="red"
                    title="Close Window (Back to Hub)"
                    onClick={() => switchOverlayMode("hub")}
                  >
                    <X size={13} color="#f87171" />
                  </ActionIcon>
                </Group>
              </Group>

              <Box style={{ flex: 1, minHeight: 0, position: "relative" }}>
                {overlayMode === "browser" ? (
            <Flex direction="column" style={{ height: "100%", width: "100%", backgroundColor: "#0b0f19" }}>
              <Group
                gap={6}
                px={10}
                py={6}
                style={{
                  borderBottom: "1px solid #1e293b",
                  backgroundColor: "#0f1523",
                  flexShrink: 0,
                }}
              >
                <ActionIcon
                  size="sm"
                  variant="subtle"
                  color="gray"
                  title="Back"
                  onClick={() => {
                    if (isTauriEnvironment()) {
                      import("@tauri-apps/api/core").then(({ invoke }) => {
                        invoke("eval_in_webview", { label: "overlay-browser", script: "history.back();" }).catch(() => {});
                      });
                    }
                  }}
                >
                  <ArrowLeft size={13} />
                </ActionIcon>
                <ActionIcon
                  size="sm"
                  variant="subtle"
                  color="gray"
                  title="Forward"
                  onClick={() => {
                    if (isTauriEnvironment()) {
                      import("@tauri-apps/api/core").then(({ invoke }) => {
                        invoke("eval_in_webview", { label: "overlay-browser", script: "history.forward();" }).catch(() => {});
                      });
                    }
                  }}
                >
                  <ArrowRight size={13} />
                </ActionIcon>
                <ActionIcon
                  size="sm"
                  variant="subtle"
                  color="gray"
                  title="Reload"
                  onClick={() => {
                    if (isTauriEnvironment()) {
                      import("@tauri-apps/api/core").then(({ invoke }) => {
                        invoke("eval_in_webview", { label: "overlay-browser", script: "location.reload();" }).catch(() => {});
                      });
                    }
                  }}
                >
                  <RotateCcw size={13} />
                </ActionIcon>
                <TextInput
                  size="xs"
                  style={{ flex: 1 }}
                  value={browserInputUrl}
                  onChange={(e) => setBrowserInputUrl(e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      handleBrowserNavigate();
                    }
                  }}
                  placeholder="Enter URL or search..."
                  styles={{
                    input: {
                      backgroundColor: "#070a12",
                      borderColor: "#1e293b",
                      color: "#e2e8f0",
                      fontSize: 12,
                    },
                  }}
                />
                <Button size="xs" variant="light" color="teal" onClick={() => handleBrowserNavigate()}>
                  Go
                </Button>
              </Group>
              <Box ref={browserContainerRef} style={{ flex: 1, position: "relative", width: "100%" }}>
                {!isTauriEnvironment() && (
                  <iframe
                    src={browserUrl}
                    style={{ width: "100%", height: "100%", border: "none", backgroundColor: "#fff" }}
                    title="Overlay Browser"
                  />
                )}
              </Box>
            </Flex>
          ) : isLoading ? (
            <Center
              style={{
                height: "100%",
                width: "100%",
                backgroundColor: "#07080b",
              }}
            >
              <Stack align="center" gap="sm">
                <Loader color="blue" size="md" />
                <Text size="xs" c="dimmed">
                  Loading interactive map...
                </Text>
              </Stack>
            </Center>
          ) : error ? (
            <Center
              style={{
                height: "100%",
                width: "100%",
                backgroundColor: "#07080b",
              }}
            >
              <Stack
                align="center"
                gap="sm"
                style={{ maxWidth: 360, textAlign: "center", padding: 20 }}
              >
                <AlertCircle size={32} color="#ef4444" />
                <Text size="sm" fw={700} c="white">
                  Map Unavailable
                </Text>
                <Text size="xs" c="dimmed">
                  {error}
                </Text>
                <Button
                  size="xs"
                  variant="light"
                  color="blue"
                  leftSection={<RotateCcw size={12} />}
                  onClick={() => {
                    loadedKeyRef.current = "";
                    setError(null);
                    setIsLoading(true);
                    setRetryNonce((n) => n + 1);
                  }}
                >
                  Retry
                </Button>
              </Stack>
            </Center>
          ) : loadedMapData ? (
              <MapViewer
                mapData={loadedMapData}
                storageKey={activeStorageKey}
                gameSlug={gameSlug}
                mapSlug={activeMapSlug}
                gameTitle={gameTitle}
                availableMaps={allAvailableMaps}
                currentMapSlug={activeMapSlug}
                minZoom={initialMinZoom}
                maxZoom={initialMaxZoom}
                isOverlay
                isSidebarOpen={isSidebarOpen}
                onSelectMap={handleSelectSubMap}
                onToggleSidebar={() => setIsSidebarOpen((v) => !v)}
                onCloseSidebar={() => setIsSidebarOpen(false)}
                style={{ height: "100%", width: "100%" }}
              />
            ) : null}
              </Box>
              {!isMaximized && (
                <Box
                  onMouseDown={handlePanelResizeStart}
                  title="Resize Window"
                  style={{
                    position: "absolute",
                    right: 0,
                    bottom: 0,
                    width: 16,
                    height: 16,
                    cursor: "nwse-resize",
                    zIndex: 20,
                  }}
                />
              )}
            </Box>
          )}
        </Box>
      </Box>
    </>
  );
}

export default function MapOverlayPage() {
  return (
    <Suspense
      fallback={
        <Center
          style={{
            width: "100vw",
            height: "100vh",
            backgroundColor: "#07080b",
          }}
        >
          <Loader color="blue" size="md" />
        </Center>
      }
    >
      <MapOverlayContent />
    </Suspense>
  );
}

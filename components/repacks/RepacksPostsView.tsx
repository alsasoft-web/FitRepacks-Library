"use client";

import React, {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
} from "react";
import { createPortal } from "react-dom";
import {
  Stack,
  Group,
  Paper,
  Title,
  Text,
  Button,
  Badge,
  SimpleGrid,
  Card,
  Image,
  ActionIcon,
  Tooltip,
  Alert,
  SegmentedControl,
  Box,
  Select,
  MultiSelect,
  Pagination,
  Loader,
  Skeleton,
  Center,
  useComputedColorScheme,
  Menu,
  Progress,
  ThemeIcon,
  Modal,
  TextInput,
  ScrollArea,
  Divider,
  UnstyledButton,
} from "@mantine/core";
import { useDebouncedValue, useHover, useNetwork } from "@mantine/hooks";
import {
  CheckCircle2,
  Circle,
  DownloadCloud,
  Eye,
  CheckCheck,
  Flame,
  Sparkles,
  ArrowUpDown,
  Play,
  LayoutGrid,
  List,
  Layers,
  Magnet,
  Film,
  Maximize2,
  Filter,
  Bookmark,
  RefreshCw,
  AlertCircle,
  Lock,
  WifiOff,
  Star,
  HardDrive,
  Check,
  RotateCcw,
  ChevronDown,
  Zap,
  Square,
  Search,
  X,
  ExternalLink,
} from "lucide-react";
import { CLOSE_CONTEXT_MENUS_EVENT } from "../CustomContextMenu";
import { Carousel } from "@mantine/carousel";
import { RepackPost } from "../../lib/repackTypes";
import { IgdbGameMetadata } from "../../lib/types";
import {
  fetchTopIgdbGames,
  fetchUpcomingAnticipatedIgdbGames,
} from "../../lib/igdb";
import {
  startSteamRipScrape,
  stopSteamRipScrape,
  subscribeSteamRipScrape,
  getSteamRipScrapeState,
  SteamRipScrapeProgress,
  checkForNewSteamRipPosts,
} from "../../lib/steamripScraper";
import {
  loadRepacksPaginated,
  togglePostReadState,
  markAllRepacksAsRead,
  getRepackDatasetStats,
  RepackDatasetStats,
  isWishlistedInStorage,
  isCompletedRepackInStorage,
  isFavoriteRepackInStorage,
  isInstalledRepackInStorage,
  toggleFavoriteRepack,
  setRepackStatus,
  promptForGameExePath,
  getCarouselVideoPosition,
  invalidateRepacksCache,
} from "../../lib/db";
import { sendDesktopNotification } from "../../lib/notification";
import {
  cleanGameTitle,
  extractGameVersion,
  getRiotpixels240pUrl,
} from "../../lib/gameLinker";
import { RepackDetailModal } from "./RepackDetailModal";

// Curated comprehensive genre list for catalog filtering
const CATALOG_GENRES = [
  "Action",
  "Action (Shooter)",
  "Action RPG",
  "Adventure",
  "Adult",
  "Anime",
  "Arcade",
  "Beat 'em up",
  "Building",
  "Card game",
  "Casual",
  "City Builder",
  "Comedy",
  "Cyberpunk",
  "Deck-building",
  "Driving",
  "Dungeon Crawler",
  "Early Access",
  "Fantasy",
  "Fighting",
  "First-Person",
  "First-Person Shooter",
  "FPS",
  "Grand Strategy",
  "Hack and Slash",
  "Hack'n slash",
  "Hidden Object",
  "Horror",
  "Hypervisor",
  "Indie",
  "Interactive Fiction",
  "Isometric",
  "JRPG",
  "Management",
  "Massively Multiplayer",
  "Medieval",
  "Metroidvania",
  "Multiplayer",
  "Mystery",
  "Open World",
  "Party Game",
  "Platformer",
  "Point-and-Click",
  "Post-apocalyptic",
  "Puzzle",
  "Racing",
  "Retro",
  "Rhythm",
  "Roguelike",
  "Roguelite",
  "Role-Playing",
  "RPG",
  "RTS",
  "Sandbox",
  "Sci-fi",
  "Science Fiction",
  "Shooter",
  "Simulation",
  "Singleplayer",
  "Space",
  "Sports",
  "Stealth",
  "Strategy",
  "Survival",
  "Survival Horror",
  "Tactical",
  "Tactics",
  "Third-Person",
  "Third-Person Shooter",
  "Top-down",
  "Tower Defense",
  "Turn-Based",
  "Vehicular Combat",
  "Virtual Reality",
  "Visual Novel",
  "VR",
  "War",
  "Western",
  "Zombie",
  "Zombies",
];

const formatDate = (dateStr: string | null | undefined): string => {
  if (!dateStr) {return "";}
  if (!dateStr.includes("T")) {return dateStr;}
  try {
    const d = new Date(dateStr);
    return isNaN(d.getTime())
      ? dateStr
      : d.toLocaleDateString("en-UK", {
          year: "numeric",
          month: "numeric",
          day: "numeric",
        });
  } catch {
    return dateStr;
  }
};

const getYoutubeEmbedUrl = (urlOrId: string): string | null => {
  if (!urlOrId) {return null;}
  const str = String(urlOrId).trim();
  if (!str) {return null;}
  if (/^[a-zA-Z0-9_-]{11}$/.test(str)) {
    return `https://www.youtube.com/embed/${str}`;
  }
  const match = str.match(
    /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?.*v=|embed\/|v\/|shorts\/))([a-zA-Z0-9_-]{11})/i,
  );
  if (match && match[1]) {
    return `https://www.youtube.com/embed/${match[1]}`;
  }
  if (str.includes("youtube.com/embed/") || str.includes("youtube-nocookie.com/embed/")) {
    return str.split("?")[0];
  }
  return null;
};

const getOptimizedImageUrl = (url: string): string => {
  if (!url) {return url;}
  if (/\.gif(?:\?.*)?$/i.test(url)) {return url;}
  return getRiotpixels240pUrl(url);
};

const getMagnetLink = (post: RepackPost): string | null => {
  for (const group of post.mirrorGroups || []) {
    for (const link of group.links || []) {
      if (link.url && link.url.startsWith("magnet:")) {
        return link.url;
      }
    }
  }
  for (const group of post.mirrorGroups || []) {
    for (const link of group.links || []) {
      if (
        link.url &&
        (link.url.includes(".torrent") ||
          link.name.toLowerCase().includes("torrent") ||
          link.name.toLowerCase().includes("magnet"))
      ) {
        return link.url;
      }
    }
  }
  return post.mirrorGroups?.[0]?.links?.[0]?.url || post.url || null;
};

// Sub-component: Video Slide in Carousel
const VideoSlide: React.FC<{
  item: { type: "video" | "image"; url: string; embedUrl?: string };
  title: string;
  isHovered?: boolean;
}> = ({ item, title, isHovered = false }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isSelfHovered, setIsSelfHovered] = useState(false);
  const activeHover = isHovered || isSelfHovered;

  useEffect(() => {
    if (videoRef.current) {
      if (activeHover) {
        videoRef.current.play().catch(() => {});
      } else {
        videoRef.current.pause();
      }
    }
  }, [activeHover]);

  if (item.embedUrl) {
    return (
      <Box
        style={{
          width: "100%",
          height: "100%",
          position: "relative",
          pointerEvents: "none",
          backgroundColor: "#000000",
        }}
      >
        <iframe
          src={item.embedUrl}
          title={title}
          allow="autoplay; encrypted-media; picture-in-picture"
          tabIndex={-1}
          style={{
            width: "100%",
            height: "100%",
            border: "none",
            objectFit: "cover",
          }}
        />
      </Box>
    );
  }

  return (
    <Box
      style={{ width: "100%", height: "100%", position: "relative" }}
      onMouseEnter={() => setIsSelfHovered(true)}
      onMouseLeave={() => setIsSelfHovered(false)}
      onClick={(e) => e.stopPropagation()}
    >
      <video
        ref={videoRef}
        src={item.url}
        loop
        muted
        playsInline
        preload="metadata"
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
        }}
      />
    </Box>
  );
};

// Sub-component: Mantine Carousel Media Slider for Repack Post Cards
const RepackCardCarousel: React.FC<{
  post: RepackPost;
  onOpenModal: () => void;
  height?: number;
  isCardHovered?: boolean;
}> = React.memo(({ post, onOpenModal, height = 230, isCardHovered = false }) => {
  const [isCarouselHovered, setIsCarouselHovered] = useState(false);
  const [videoPosition, setVideoPosition] = useState<"first" | "last">(getCarouselVideoPosition());
  const activeHover = isCardHovered || isCarouselHovered;

  useEffect(() => {
    const handleSettingUpdated = (event: any) => {
      if (event?.detail?.key === "carousel_video_position") {
        const val = event.detail.value;
        if (val === "first" || val === "last") {
          setVideoPosition(val);
        }
      }
    };
    window.addEventListener("fitrepacks-settings-updated", handleSettingUpdated);
    return () => window.removeEventListener("fitrepacks-settings-updated", handleSettingUpdated);
  }, []);

  const mediaItems = useMemo(() => {
    const videoItems: Array<{ type: "video" | "image"; url: string; embedUrl?: string; label: string; isGif?: boolean }> = [];
    (post.videos || []).forEach((vid, i) => {
      if (!vid) {return;}
      // Never show YouTube videos in the card carousel; only direct FitGirl/HTML5 videos
      if (getYoutubeEmbedUrl(vid)) {return;}
      videoItems.push({
        type: "video",
        url: vid,
        label: `Trailer #${i + 1}`,
      });
    });

    const gifItems: Array<{ type: "video" | "image"; url: string; embedUrl?: string; label: string; isGif?: boolean }> = [];
    const screenshotItems: Array<{ type: "video" | "image"; url: string; embedUrl?: string; label: string; isGif?: boolean }> = [];

    (post.screenshots || []).forEach((sc, i) => {
      if (!sc) {return;}
      if (/\.gif(?:\?.*)?$/i.test(sc)) {
        gifItems.push({
          type: "image",
          url: sc,
          label: `Gameplay GIF #${i + 1}`,
          isGif: true,
        });
      } else {
        screenshotItems.push({
          type: "image",
          url: getOptimizedImageUrl(sc),
          label: `Screenshot #${i + 1}`,
        });
      }
    });

    const items =
      videoPosition === "last"
        ? [...gifItems, ...screenshotItems, ...videoItems]
        : [...videoItems, ...gifItems, ...screenshotItems];

    if (items.length === 0 && post.coverUrl) {
      items.push({
        type: "image",
        url: getOptimizedImageUrl(post.coverUrl),
        label: "Cover Art",
      });
    }

    if (items.length === 0) {
      items.push({
        type: "image",
        url: "https://placehold.co/380x230/12141d/3b82f6?text=FitGirl+Repack",
        label: "FitGirl Repack",
      });
    }

    return items;
  }, [post, videoPosition]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const currentItem = mediaItems[currentIndex] || mediaItems[0];
  const isCurrentGif = Boolean(currentItem?.isGif || (currentItem?.url && /\.gif(?:\?.*)?$/i.test(currentItem.url)));

  return (
    <Box
      className="repack-carousel-container"
      style={{ position: "relative", height }}
      onMouseEnter={() => setIsCarouselHovered(true)}
      onMouseLeave={() => setIsCarouselHovered(false)}
    >
      <Carousel
        withIndicators={mediaItems.length > 1}
        withControls={mediaItems.length > 1}
        height={height}
        slideSize="100%"
        onSlideChange={(index) => setCurrentIndex(index)}
        styles={{
          control: {
            backgroundColor: "rgba(10, 10, 20, 0.85)",
            borderColor: "var(--mantine-color-dark-5)",
            color: "#3b82f6",
            transition: "all 150ms ease",
            zIndex: 4,
          },
          indicators: { bottom: 8, zIndex: 4 },
          indicator: { width: 6, height: 6, backgroundColor: "rgba(255, 255, 255, 0.5)", transition: "all 200ms ease" },
        }}
      >
        {mediaItems.map((item, idx) => (
          <Carousel.Slide key={idx}>
            {item.type === "video" ? (
              <VideoSlide item={item} title={post.title} isHovered={activeHover} />
            ) : (
              <Image
                src={item.url}
                className="repack-carousel-image"
                h={height}
                loading="lazy"
                decoding="async"
                fallbackSrc="https://placehold.co/380x230/12141d/3b82f6?text=FitGirl+Repack"
                alt={post.title}
              />
            )}
          </Carousel.Slide>
        ))}
      </Carousel>

      {currentItem?.type === "image" && (
        <Box
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            background: "linear-gradient(to top, var(--mantine-color-dark-9) 0%, rgba(11, 12, 16, 0.25) 50%, rgba(11, 12, 16, 0.4) 100%)",
            zIndex: 2,
          }}
        />
      )}

      {/* Media Type / Counter Badge */}
      <Group gap={6} style={{ position: "absolute", top: 10, left: 10, zIndex: 3 }}>
        <Badge
          color={currentItem?.type === "video" ? "blue" : isCurrentGif ? "violet" : "dark"}
          variant="filled"
          size="xs"
          leftSection={
            currentItem?.type === "video" ? (
              <Play size={10} fill="currentColor" />
            ) : isCurrentGif ? (
              <Film size={10} />
            ) : (
              <Layers size={10} />
            )
          }
          style={{
            backgroundColor:
              currentItem?.type === "video"
                ? "rgba(59, 130, 246, 0.9)"
                : isCurrentGif
                  ? "rgba(139, 92, 246, 0.9)"
                  : "rgba(15, 15, 25, 0.8)",
            backdropFilter: "blur(6px)",
            border: "1px solid var(--mantine-color-dark-4)",
            fontFamily: "monospace",
          }}
        >
          {mediaItems.length > 1
            ? `${currentIndex + 1}/${mediaItems.length}${isCurrentGif ? " (GIF)" : ""}`
            : currentItem?.type === "video"
              ? "TRAILER"
              : isCurrentGif
                ? "GAMEPLAY GIF"
                : "IMAGE"}
        </Badge>
      </Group>

      {/* Expand Lightbox Button */}
      <Box style={{ position: "absolute", top: 10, right: 10, zIndex: 3 }}>
        <Tooltip label="Expand Details">
          <ActionIcon
            variant="filled"
            color="dark"
            size="sm"
            radius="xl"
            style={{ backdropFilter: "blur(4px)" }}
            onClick={(e) => {
              e.stopPropagation();
              onOpenModal();
            }}
          >
            <Maximize2 size={13} color="#e2e8f0" />
          </ActionIcon>
        </Tooltip>
      </Box>
    </Box>
  );
});

// Dedicated Quick Status & Favorite Action Group
const RepackStatusActionGroup: React.FC<{
  post: RepackPost;
  size?: "xs" | "sm" | "md" | "lg";
}> = React.memo(({ post, size = "sm" }) => {
  const [isWish, setIsWish] = useState(() => isWishlistedInStorage(post.id, post));
  const [isComp, setIsComp] = useState(() => isCompletedRepackInStorage(post.id, post));
  const [isInst, setIsInst] = useState(() => isInstalledRepackInStorage(post.id, post));
  const [isFav, setIsFav] = useState(() => isFavoriteRepackInStorage(post.id, post));

  const syncState = useCallback(() => {
    setIsWish(isWishlistedInStorage(post.id, post));
    setIsComp(isCompletedRepackInStorage(post.id, post));
    setIsInst(isInstalledRepackInStorage(post.id, post));
    setIsFav(isFavoriteRepackInStorage(post.id, post));
  }, [post]);

  useEffect(() => {
    syncState();
    window.addEventListener("fitrepacks-games-updated", syncState);
    return () => window.removeEventListener("fitrepacks-games-updated", syncState);
  }, [syncState]);

  const handleStatusChange = async (status: "installed" | "wishlist" | "completed" | "none") => {
    let targetStatus = status;
    if (status === "installed" && isInst) {targetStatus = "none";}
    else if (status === "wishlist" && isWish) {targetStatus = "none";}
    else if (status === "completed" && isComp) {targetStatus = "none";}

    let chosenExePath: string | undefined;
    if (targetStatus === "installed") {
      const picked = await promptForGameExePath(post.title);
      if (picked) {chosenExePath = picked;}
    }

    setRepackStatus(post.id, post, targetStatus, chosenExePath);
    syncState();
  };

  const handleToggleFavorite = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = toggleFavoriteRepack(post.id, post);
    setIsFav(next);
  };

  const isAssigned = isInst || isWish || isComp;

  return (
    <Group gap={6} wrap="nowrap" align="center" onClick={(e) => e.stopPropagation()}>
      <Tooltip label={isFav ? "Remove from Favorites" : "Add to Favorites"}>
        <ActionIcon
          variant={isFav ? "filled" : "light"}
          color={isFav ? "yellow" : "gray"}
          size={size === "xs" ? "sm" : size}
          radius="md"
          style={{
            backgroundColor: isFav ? "#fcc419" : undefined,
            color: isFav ? "#000" : undefined,
            boxShadow: isFav ? "0 0 8px rgba(252, 196, 25, 0.4)" : undefined,
            transition: "all 0.15s ease",
          }}
          onClick={handleToggleFavorite}
        >
          <Star size={13} fill={isFav ? "#000" : "none"} strokeWidth={2.2} />
        </ActionIcon>
      </Tooltip>

      <Menu shadow="md" width={180} position="bottom-end" withinPortal radius="md">
        <Menu.Target>
          <Box component="div" style={{ display: "inline-flex", cursor: "pointer" }}>
            {isInst ? (
              <Badge
                color="blue"
                variant="filled"
                size={size === "xs" ? "xs" : "sm"}
                leftSection={<HardDrive size={11} />}
                rightSection={<ChevronDown size={9} style={{ opacity: 0.8 }} />}
                style={{ boxShadow: "0 2px 6px rgba(0,0,0,0.3)", cursor: "pointer", fontWeight: 600, height: size === "xs" ? 24 : 28, padding: "0 8px" }}
              >
                INSTALLED
              </Badge>
            ) : isWish ? (
              <Badge
                color="orange"
                variant="filled"
                size={size === "xs" ? "xs" : "sm"}
                leftSection={<Bookmark size={11} fill="white" />}
                rightSection={<ChevronDown size={9} style={{ opacity: 0.8 }} />}
                style={{ boxShadow: "0 2px 6px rgba(0,0,0,0.3)", cursor: "pointer", fontWeight: 600, height: size === "xs" ? 24 : 28, padding: "0 8px" }}
              >
                WISHLIST
              </Badge>
            ) : isComp ? (
              <Badge
                color="teal"
                variant="filled"
                size={size === "xs" ? "xs" : "sm"}
                leftSection={<CheckCircle2 size={12} />}
                rightSection={<ChevronDown size={9} style={{ opacity: 0.8 }} />}
                style={{ boxShadow: "0 2px 6px rgba(0,0,0,0.3)", cursor: "pointer", fontWeight: 600, height: size === "xs" ? 24 : 28, padding: "0 8px" }}
              >
                COMPLETED
              </Badge>
            ) : (
              <Tooltip label="Set Status (Installed, Wishlist, Completed)">
                <ActionIcon variant="light" color="gray" size={size === "xs" ? "sm" : size} radius="md">
                  <Bookmark size={14} />
                </ActionIcon>
              </Tooltip>
            )}
          </Box>
        </Menu.Target>

        <Menu.Dropdown onClick={(e) => e.stopPropagation()}>
          <Menu.Label>Library Status</Menu.Label>
          <Menu.Item
            leftSection={<HardDrive size={14} color="#3b82f6" />}
            rightSection={isInst ? <Check size={13} color="#3b82f6" /> : undefined}
            onClick={() => handleStatusChange("installed")}
          >
            Mark as Installed
          </Menu.Item>
          <Menu.Item
            leftSection={<Bookmark size={14} color="#f97316" fill={isWish ? "#f97316" : "none"} />}
            rightSection={isWish ? <Check size={13} color="#f97316" /> : undefined}
            onClick={() => handleStatusChange("wishlist")}
          >
            Mark as Wishlist
          </Menu.Item>
          <Menu.Item
            leftSection={<CheckCircle2 size={14} color="#10b981" />}
            rightSection={isComp ? <Check size={13} color="#10b981" /> : undefined}
            onClick={() => handleStatusChange("completed")}
          >
            Mark as Completed
          </Menu.Item>
          {isAssigned && (
            <>
              <Menu.Divider />
              <Menu.Item leftSection={<RotateCcw size={14} />} color="dimmed" onClick={() => handleStatusChange("none")}>
                Clear Status
              </Menu.Item>
            </>
          )}
        </Menu.Dropdown>
      </Menu>
    </Group>
  );
});

// Grid View Repack Post Card
const RepackGridCard: React.FC<{
  post: RepackPost;
  setSelectedPost: (post: RepackPost) => void;
  handleToggleRead: (id: string, date?: string, e?: React.MouseEvent) => void;
  onOpenTorrentDownload?: (magnetUrl: string, title?: string, coverUrl?: string, repackSize?: string) => void;
}> = React.memo(({ post, setSelectedPost, handleToggleRead, onOpenTorrentDownload }) => {
  const { ref: cardRef, hovered: isCardHovered } = useHover<HTMLDivElement>();
  const computedColorScheme = useComputedColorScheme("dark", { getInitialValueInEffect: true });
  const isDark = computedColorScheme === "dark";

  const [contextMenuPos, setContextMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [isFav, setIsFav] = useState(false);
  const [isInst, setIsInst] = useState(false);
  const [isWish, setIsWish] = useState(false);
  const [isComp, setIsComp] = useState(false);

  const syncContextState = useCallback(() => {
    setIsFav(isFavoriteRepackInStorage(post.id, post));
    setIsInst(isInstalledRepackInStorage(post.id, post));
    setIsWish(isWishlistedInStorage(post.id, post));
    setIsComp(isCompletedRepackInStorage(post.id, post));
  }, [post]);

  useEffect(() => {
    syncContextState();
    window.addEventListener("fitrepacks-games-updated", syncContextState);
    const handleCloseAll = () => setContextMenuPos(null);
    window.addEventListener(CLOSE_CONTEXT_MENUS_EVENT, handleCloseAll);
    return () => {
      window.removeEventListener("fitrepacks-games-updated", syncContextState);
      window.removeEventListener(CLOSE_CONTEXT_MENUS_EVENT, handleCloseAll);
    };
  }, [syncContextState]);

  const handleContextStatusChange = async (
    status: "installed" | "wishlist" | "completed" | "none",
  ) => {
    let targetStatus = status;
    if (status === "installed" && isInst) {targetStatus = "none";}
    else if (status === "wishlist" && isWish) {targetStatus = "none";}
    else if (status === "completed" && isComp) {targetStatus = "none";}

    let chosenExePath: string | undefined;
    if (targetStatus === "installed") {
      const picked = await promptForGameExePath(post.title);
      if (picked) {chosenExePath = picked;}
    }

    setRepackStatus(post.id, post, targetStatus, chosenExePath);
    syncContextState();
  };

  const handleOpenSourcePost = async () => {
    if (!post.url) {return;}
    try {
      if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
        const { openUrl } = await import("@tauri-apps/plugin-opener");
        await openUrl(post.url);
        return;
      }
      window.open(post.url, "_blank", "noopener,noreferrer");
    } catch {
      window.open(post.url, "_blank", "noopener,noreferrer");
    }
  };

  const isUnread = !post.isRead;
  const isHyperVisor = Boolean(post.isHypervisor);
  const magnetUrl = getMagnetLink(post);

  return (
    <Card
      ref={cardRef}
      data-game-card-context="true"
      p="0"
      radius="lg"
      bg="var(--mantine-color-default)"
      className={`repack-card ${isUnread ? "unread-border" : "read-card"}`}
      onClick={() => setSelectedPost(post)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        syncContextState();
        window.dispatchEvent(new Event(CLOSE_CONTEXT_MENUS_EVENT));
        setContextMenuPos({ x: e.clientX, y: e.clientY });
      }}
      style={{
        cursor: "pointer",
        overflow: "hidden",
        contentVisibility: "auto" as any,
        containIntrinsicSize: "800px 230px",
      }}
    >
      <Group wrap="nowrap" align="stretch" gap={0} style={{ maxHeight: 230 }}>
        {/* Cover Image Container */}
        <Box
          style={{
            position: "relative",
            width: 220,
            minWidth: 200,
            minHeight: 230,
            overflow: "hidden",
            backgroundColor: "var(--mantine-color-body)",
            alignSelf: "stretch",
          }}
        >
          <Image
            src={post.coverUrl}
            alt={post.title}
            h="100%"
            w="100%"
            loading="lazy"
            decoding="async"
            fallbackSrc="https://placehold.co/220x230/12141d/3b82f6?text=Cover"
            style={{ objectFit: "cover" }}
          />
          <Box
            style={{
              position: "absolute",
              inset: 0,
              pointerEvents: "none",
              background: "linear-gradient(to right, transparent 60%, var(--mantine-color-default) 100%)",
            }}
          />
          {isUnread && (
            <Badge color="blue" variant="filled" size="xs" style={{ position: "absolute", top: 10, left: 10, fontWeight: 700 }}>
              NEW REPACK
            </Badge>
          )}
          {isHyperVisor && (
            <Badge color="red" variant="filled" size="xs" style={{ position: "absolute", top: 10, right: 10, fontWeight: 700 }}>
              HYPERVISOR
            </Badge>
          )}
          <Badge size="xs" color="dark" variant="filled" leftSection={<Zap size={10} />} style={{ position: "absolute", bottom: 10, left: 10 }}>
            {post.repackSize}
          </Badge>
        </Box>

        {/* Content & Metadata */}
        <Stack justify="space-between" p="sm" style={{ flex: 1, minWidth: 260, maxHeight: 230 }}>
          <Stack gap={4}>
            <Group justify="space-between" align="center">
              <Text size="11px" c="dimmed" ff="monospace">
                {formatDate(post.date)}
              </Text>
              <Group gap={4}>
                {post.topMonthlyRank && (
                  <Badge color="orange" variant="light" size="xs">
                    #{post.topMonthlyRank} Month
                  </Badge>
                )}
                {post.topYearlyRank && (
                  <Badge color="yellow" variant="light" size="xs">
                    #{post.topYearlyRank} Year
                  </Badge>
                )}
              </Group>
            </Group>

            <Text size="lg" fw={700} lineClamp={1} style={{ fontFamily: "Chakra Petch, sans-serif", lineHeight: 1.25 }}>
              {cleanGameTitle(post.title)}
            </Text>

            <Group gap="xs" wrap="wrap" mt={-2} mb={1}>
              {extractGameVersion(post.title, post.description) && (
                <Badge color="teal" variant="light" size="xs">
                  {extractGameVersion(post.title, post.description)}
                </Badge>
              )}
            </Group>

            {post.companies && (
              <Text size="11px" c="blue.4" truncate fw={600}>
                {post.companies}
              </Text>
            )}

            {post.description && (
              <Text size="11px" c="dimmed" lineClamp={1} style={{ lineHeight: 1.35 }}>
                {post.description.replace(/<[^>]*>?/gm, "")}
              </Text>
            )}

            <Group gap={4} wrap="wrap" mt={1}>
              {(post.genres || []).slice(0, 3).map((g, gIdx) => (
                <Badge
                  key={gIdx}
                  variant={isDark ? "filled" : "light"}
                  color={isDark ? "dark.5" : "gray"}
                  size="xs"
                  radius="xs"
                  c={isDark ? "gray.3" : "dark.4"}
                >
                  {g}
                </Badge>
              ))}
              {(post.genres || []).length > 3 && (
                <Text size="10px" c="dimmed" style={{ fontStyle: "italic" }}>
                  and {post.genres.length - 3} more
                </Text>
              )}
            </Group>
          </Stack>

          {/* Action Bar */}
          <Group
            justify={post.source !== "steamrip" ? "space-between" : "flex-end"}
            align="center"
            pt={6}
            mt={4}
            style={{ borderTop: "1px solid var(--mantine-color-default-border)" }}
          >
            {post.source !== "steamrip" && (
              <Tooltip label="Download Torrent Magnet (In-App)">
                <Button
                  variant="filled"
                  color="blue"
                  size="xs"
                  leftSection={<Magnet size={13} />}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onOpenTorrentDownload) {
                      onOpenTorrentDownload(magnetUrl || post.url, post.title, post.coverUrl, post.repackSize);
                    }
                  }}
                >
                  Torrent Magnet
                </Button>
              </Tooltip>
            )}

            <Group gap="xs">
              <RepackStatusActionGroup post={post} size="sm" />

              <Tooltip label={post.isRead ? "Mark Unread" : "Mark Read"}>
                <ActionIcon
                  variant="light"
                  color={post.isRead ? "teal" : "blue"}
                  size="md"
                  radius="md"
                  onClick={(e) => handleToggleRead(post.id, post.date, e)}
                >
                  {post.isRead ? <CheckCircle2 size={15} color="#38d9a9" /> : <Circle size={15} />}
                </ActionIcon>
              </Tooltip>

              <Button
                variant="light"
                color="blue"
                size="xs"
                rightSection={<Eye size={13} />}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedPost(post);
                }}
              >
                View Details
              </Button>
            </Group>
          </Group>
        </Stack>

        {/* Carousel Media Section */}
        <Box
          style={{
            width: 380,
            minWidth: 300,
            maxWidth: 420,
            minHeight: 230,
            position: "relative",
            borderLeft: "1px solid var(--mantine-color-default-border)",
            overflow: "hidden",
            alignSelf: "stretch",
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <RepackCardCarousel
            post={post}
            onOpenModal={() => setSelectedPost(post)}
            height={230}
            isCardHovered={isCardHovered}
          />
        </Box>
      </Group>

      {typeof document !== "undefined" &&
        createPortal(
          <Menu
            opened={Boolean(contextMenuPos)}
            onChange={(opened) => {
              if (!opened) {setContextMenuPos(null);}
            }}
            withinPortal
            position="bottom-start"
            shadow="md"
            width={220}
          >
            <Menu.Target>
              <Box
                style={{
                  position: "fixed",
                  top: contextMenuPos?.y ?? -9999,
                  left: contextMenuPos?.x ?? -9999,
                  width: 1,
                  height: 1,
                  pointerEvents: "none",
                }}
              />
            </Menu.Target>

            <Menu.Dropdown onClick={(e) => e.stopPropagation()}>
              <Menu.Label>{cleanGameTitle(post.title)}</Menu.Label>
              <Menu.Item
                leftSection={<Eye size={14} />}
                onClick={() => {
                  setContextMenuPos(null);
                  setSelectedPost(post);
                }}
              >
                View Details
              </Menu.Item>
              {post.source !== "steamrip" &&
                onOpenTorrentDownload && (
                  <Menu.Item
                    leftSection={<Magnet size={14} color="#38bdf8" />}
                    onClick={() => {
                      setContextMenuPos(null);
                      onOpenTorrentDownload(
                        magnetUrl || post.url,
                        post.title,
                        post.coverUrl,
                        post.repackSize,
                      );
                    }}
                  >
                    Torrent Magnet
                  </Menu.Item>
                )}
              {post.url && (
                <Menu.Item
                  leftSection={<ExternalLink size={14} />}
                  onClick={() => {
                    setContextMenuPos(null);
                    handleOpenSourcePost();
                  }}
                >
                  Open Source Page
                </Menu.Item>
              )}

              <Menu.Divider />

              <Menu.Item
                leftSection={
                  <Star
                    size={14}
                    color="#fcc419"
                    fill={isFav ? "#fcc419" : "none"}
                  />
                }
                onClick={() => {
                  setContextMenuPos(null);
                  const next = toggleFavoriteRepack(post.id, post);
                  setIsFav(next);
                }}
              >
                {isFav ? "Remove from Favorites" : "Add to Favorites"}
              </Menu.Item>

              <Menu.Item
                leftSection={
                  post.isRead ? (
                    <CheckCircle2 size={14} color="#38d9a9" />
                  ) : (
                    <Circle size={14} color="#3b82f6" />
                  )
                }
                onClick={() => {
                  setContextMenuPos(null);
                  handleToggleRead(post.id, post.date);
                }}
              >
                {post.isRead ? "Mark Unread" : "Mark Read"}
              </Menu.Item>

              <Menu.Sub openDelay={100} closeDelay={150}>
                <Menu.Sub.Target>
                  <Menu.Sub.Item leftSection={<HardDrive size={14} />}>
                    Move to Category
                  </Menu.Sub.Item>
                </Menu.Sub.Target>
                <Menu.Sub.Dropdown>
                  <Menu.Item
                    leftSection={<HardDrive size={14} color="#3b82f6" />}
                    rightSection={
                      isInst ? <Check size={13} color="#3b82f6" /> : undefined
                    }
                    onClick={() => {
                      setContextMenuPos(null);
                      handleContextStatusChange("installed");
                    }}
                  >
                    Installed
                  </Menu.Item>
                  <Menu.Item
                    leftSection={<Bookmark size={14} color="#f97316" />}
                    rightSection={
                      isWish ? <Check size={13} color="#f97316" /> : undefined
                    }
                    onClick={() => {
                      setContextMenuPos(null);
                      handleContextStatusChange("wishlist");
                    }}
                  >
                    Wishlist
                  </Menu.Item>
                  <Menu.Item
                    leftSection={<CheckCircle2 size={14} color="#10b981" />}
                    rightSection={
                      isComp ? <Check size={13} color="#10b981" /> : undefined
                    }
                    onClick={() => {
                      setContextMenuPos(null);
                      handleContextStatusChange("completed");
                    }}
                  >
                    Completed
                  </Menu.Item>
                  {(isInst || isWish || isComp) && (
                    <>
                      <Menu.Divider />
                      <Menu.Item
                        leftSection={<RotateCcw size={14} />}
                        color="dimmed"
                        onClick={() => {
                          setContextMenuPos(null);
                          handleContextStatusChange("none");
                        }}
                      >
                        Clear Status
                      </Menu.Item>
                    </>
                  )}
                </Menu.Sub.Dropdown>
              </Menu.Sub>
            </Menu.Dropdown>
          </Menu>,
          document.body,
        )}
    </Card>
  );
});

type CatalogDataSource = "all" | "fitgirl" | "steamrip";

interface RepacksPostsViewProps {
  activeGameTitle?: string;
  externalSearchQuery?: string;
  onSearchChange?: (query: string) => void;
  dataSource?: CatalogDataSource;
  onDataSourceChange?: (source: CatalogDataSource) => void;
  onAmbientArtworkChange?: (url: string | null) => void;
  onOpenTorrentDownload?: (magnetUrl: string, title?: string, coverUrl?: string, repackSize?: string) => void;
}

function igdbToRepackPost(ig: IgdbGameMetadata): RepackPost {
  return {
    id: `igdb-${ig.id}`,
    title: ig.name,
    url: `https://www.igdb.com/games/${ig.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    coverUrl: ig.coverUrl,
    repackSize: "",
    originalSize: "",
    genres: ig.genres || [],
    companies: ig.developer || "IGDB",
    languages: "",
    description: ig.summary || ig.storyline || "",
    screenshots: ig.screenshots || [],
    videos: ig.videos || [],
    mirrorGroups: [],
    gameUpdates: [],
    date: ig.releaseDate || (ig.releaseYear ? `${ig.releaseYear}-01-01` : ""),
    isRead: true,
    scrapedAt: "",
    source: "fitgirl",
  };
}

export const RepacksPostsView: React.FC<RepacksPostsViewProps> = ({
  activeGameTitle,
  externalSearchQuery,
  onSearchChange,
  dataSource: initialDataSource = "all",
  onDataSourceChange,
  onAmbientArtworkChange,
  onOpenTorrentDownload,
}) => {
  const [internalDataSource, setInternalDataSource] = useState<CatalogDataSource>(initialDataSource);
  const dataSource = onDataSourceChange ? initialDataSource : internalDataSource;
  const [posts, setPosts] = useState<RepackPost[]>([]);
  const [heroPosts, setHeroPosts] = useState<RepackPost[]>([]);
  const [heroIndex, setHeroIndex] = useState(0);
  const [heroSlideIndex, setHeroSlideIndex] = useState(0);
  const [isHeroPaused, setIsHeroPaused] = useState(false);
  const [topIgdbGames, setTopIgdbGames] = useState<IgdbGameMetadata[]>([]);
  const [upcomingIgdbGames, setUpcomingIgdbGames] = useState<IgdbGameMetadata[]>([]);
  const [isIgdbLoading, setIsIgdbLoading] = useState(true);
  const [popularFilter, setPopularFilter] = useState<"all" | "popular_month" | "popular_year">("all");
  const handleDataSourceChange = useCallback(
    (nextSource: CatalogDataSource) => {
      if (nextSource !== "fitgirl") {
        setPopularFilter("all");
      }
      if (onDataSourceChange) {
        onDataSourceChange(nextSource);
      } else {
        setInternalDataSource(nextSource);
      }
    },
    [onDataSourceChange],
  );
  const [internalSearchQuery, setInternalSearchQuery] = useState("");
  const searchQuery = externalSearchQuery !== undefined ? externalSearchQuery : internalSearchQuery;
  const setSearchQuery = onSearchChange || setInternalSearchQuery;
  const [debouncedSearchQuery] = useDebouncedValue(searchQuery, 250);

  const [readFilter, setReadFilter] = useState<"all" | "unread" | "read">("all");
  const [selectedCategories, setSelectedCategories] = useState<string[]>(["All"]);
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "title">("newest");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [selectedPost, setSelectedPost] = useState<RepackPost | null>(null);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isMarkingAllRead, setIsMarkingAllRead] = useState(false);

  const [globalStats, setGlobalStats] = useState<RepackDatasetStats>({
    totalCount: 0,
    unreadCount: 0,
    readCount: 0,
    topMonthCount: 0,
    topYearCount: 0,
  });

  const [scrapeProgress, setScrapeProgress] = useState<SteamRipScrapeProgress>(
    () => getSteamRipScrapeState(),
  );
  const [isPromptDismissed, setIsPromptDismissed] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      try {
        return Boolean(localStorage.getItem("steamrip_prompt_dismissed"));
      } catch (_) {}
    }
    return false;
  });
  const [hideFitGirlDuplicates, setHideFitGirlDuplicates] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      try {
        return localStorage.getItem("fitrepacks_hide_steamrip_fg_dupes") === "true";
      } catch (_) {}
    }
    return false;
  });

  const handleToggleHideFitGirlDuplicates = useCallback(() => {
    setHideFitGirlDuplicates((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("fitrepacks_hide_steamrip_fg_dupes", String(next));
      } catch (_) {}
      return next;
    });
    setCurrentPage(1);
  }, []);
  const [firstTimeModalOpened, setFirstTimeModalOpened] = useState(false);
  const hasCheckedFirstTime = useRef(false);

  const topContainerRef = useRef<HTMLDivElement>(null);
  const scrollViewportRef = useRef<HTMLDivElement>(null);
  const isInitialMount = useRef(true);

  const scrollToTop = useCallback(() => {
    if (scrollViewportRef.current) {
      scrollViewportRef.current.scrollTo({ top: 0, behavior: "smooth" });
    }
    if (topContainerRef.current) {
      topContainerRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    const mainEl = document.querySelector(".mantine-AppShell-main") || document.querySelector("main");
    if (mainEl) {
      mainEl.scrollTo({ top: 0, behavior: "smooth" });
    }
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, []);

  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    scrollToTop();
  }, [currentPage, scrollToTop]);

  const colorScheme = useComputedColorScheme("dark", { getInitialValueInEffect: true });
  const isDark = colorScheme === "dark";
  const { online: isOnline = true } = useNetwork();

  const refreshGlobalStats = useCallback(() => {
    if (dataSource === "all") {
      Promise.all([
        getRepackDatasetStats("fitgirl"),
        getRepackDatasetStats("steamrip"),
      ])
        .then(([fg, sr]) => {
          setGlobalStats({
            totalCount: fg.totalCount + sr.totalCount,
            unreadCount: fg.unreadCount + sr.unreadCount,
            readCount: fg.readCount + sr.readCount,
            topMonthCount: fg.topMonthCount,
            topYearCount: fg.topYearCount,
          });
        })
        .catch(() => {});
      return;
    }
    getRepackDatasetStats(dataSource)
      .then(setGlobalStats)
      .catch(() => {});
  }, [dataSource]);

  useEffect(() => {
    refreshGlobalStats();
  }, [refreshGlobalStats]);

  // Fetch FitGirl Top This Week hero posts & IGDB Top Games for the catalog landing page
  useEffect(() => {
    let cancelled = false;
    loadRepacksPaginated({
      page: 1,
      perPage: 6,
      popularFilter: "popular_month",
      dataSource: "fitgirl",
    })
      .then((res) => {
        if (cancelled) {return;}
        if (res.items.length > 0) {
          setHeroPosts(res.items);
          setHeroIndex(0);
        } else {
          loadRepacksPaginated({ page: 1, perPage: 6, dataSource: "fitgirl" })
            .then((fallback) => {
              if (!cancelled && fallback.items.length > 0) {
                setHeroPosts(fallback.items);
                setHeroIndex(0);
              }
            })
            .catch(() => {});
        }
      })
      .catch(() => {});

    Promise.allSettled([
      fetchTopIgdbGames(10).then((games) => {
        if (!cancelled && games.length > 0) {
          setTopIgdbGames(games);
        }
      }),
      fetchUpcomingAnticipatedIgdbGames(10).then((games) => {
        if (!cancelled && games.length > 0) {
          setUpcomingIgdbGames(games);
        }
      }),
    ]).finally(() => {
      if (!cancelled) {
        setIsIgdbLoading(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  // Auto-cycle hero screenshots & top weekly games
  useEffect(() => {
    setHeroSlideIndex(0);
  }, [heroIndex]);

  useEffect(() => {
    if (heroPosts.length === 0 || isHeroPaused) {return;}
    const activeHero = heroPosts[heroIndex] || heroPosts[0];
    const slides =
      activeHero?.screenshots && activeHero.screenshots.length > 0
        ? activeHero.screenshots.slice(0, 4)
        : activeHero?.coverUrl
          ? [activeHero.coverUrl]
          : [];

    const timer = setInterval(() => {
      if (slides.length > 1 && heroSlideIndex + 1 < slides.length) {
        setHeroSlideIndex((s) => s + 1);
      } else {
        setHeroSlideIndex(0);
        setHeroIndex((i) => (i + 1) % heroPosts.length);
      }
    }, 3500);
    return () => clearInterval(timer);
  }, [heroPosts, heroIndex, heroSlideIndex, isHeroPaused]);

  // Keep Catalog background blur synced with active hero game
  useEffect(() => {
    if (!onAmbientArtworkChange) {return;}
    const activeHero = heroPosts[heroIndex] || posts[0];
    const art =
      activeHero?.screenshots?.[0] || activeHero?.coverUrl || null;
    if (art) {
      onAmbientArtworkChange(art);
    }
  }, [heroPosts, heroIndex, posts, onAmbientArtworkChange]);

  const handleOpenIgdbDetails = useCallback(
    async (ig: IgdbGameMetadata) => {
      const basePost = igdbToRepackPost(ig);
      setSelectedPost(basePost);
      if (onAmbientArtworkChange) {
        onAmbientArtworkChange(
          ig.bannerUrl || ig.screenshots?.[0] || ig.coverUrl || null,
        );
      }

      // Enrich with matching FitGirl / SteamRIP download mirrors if available
      try {
        const [fgRes, srRes] = await Promise.all([
          loadRepacksPaginated({
            page: 1,
            perPage: 3,
            searchQuery: ig.name,
            dataSource: "fitgirl",
          }),
          loadRepacksPaginated({
            page: 1,
            perPage: 3,
            searchQuery: ig.name,
            dataSource: "steamrip",
          }),
        ]);
        const candidates = [...fgRes.items, ...srRes.items];
        const match = candidates.find(
          (item) => item.mirrorGroups && item.mirrorGroups.length > 0,
        );
        if (match) {
          setSelectedPost((prev) =>
            prev && prev.id === basePost.id
              ? {
                  ...prev,
                  url: match.url || prev.url,
                  repackSize: match.repackSize || prev.repackSize,
                  originalSize: match.originalSize || prev.originalSize,
                  mirrorGroups: match.mirrorGroups,
                  gameUpdates: match.gameUpdates || prev.gameUpdates,
                }
              : prev,
          );
        }
      } catch (_) {}
    },
    [onAmbientArtworkChange],
  );

  // Load paginated repacks
  const fetchRepacks = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      if (dataSource === "all") {
        const perSource = Math.max(6, Math.ceil(itemsPerPage / 2));
        const [fgRes, srRes] = await Promise.all([
          loadRepacksPaginated({
            page: currentPage,
            perPage: perSource,
            searchQuery: debouncedSearchQuery,
            sortBy,
            selectedCategories,
            readFilter,
            dataSource: "fitgirl",
          }),
          loadRepacksPaginated({
            page: currentPage,
            perPage: perSource,
            searchQuery: debouncedSearchQuery,
            sortBy,
            selectedCategories,
            readFilter,
            dataSource: "steamrip",
            hideFitGirlDuplicates,
          }),
        ]);

        const combined = [...fgRes.items, ...srRes.items].sort(
          (a, b) => {
            if (sortBy === "title") {return a.title.localeCompare(b.title);}
            const ta = Date.parse(a.date || "") || 0;
            const tb = Date.parse(b.date || "") || 0;
            return sortBy === "oldest" ? ta - tb : tb - ta;
          },
        );
        setPosts(combined);
        setTotalItems(fgRes.totalItems + srRes.totalItems);
        setTotalPages(Math.max(1, fgRes.totalPages, srRes.totalPages));
        return;
      }

      const res = await loadRepacksPaginated({
        page: currentPage,
        perPage: itemsPerPage,
        searchQuery: debouncedSearchQuery,
        sortBy,
        popularFilter,
        selectedCategories,
        readFilter,
        dataSource,
        hideFitGirlDuplicates,
      });
      if (res.error && res.items.length === 0) {
        setLoadError(res.error);
      }
      setPosts(res.items);
      setTotalItems(res.totalItems);
      setTotalPages(res.totalPages);
    } catch (err: any) {
      console.error("Error loading paginated repacks:", err);
      setLoadError(err?.message || "Failed to load repacks from catalog server.");
    } finally {
      setIsLoading(false);
    }
  }, [currentPage, itemsPerPage, debouncedSearchQuery, sortBy, popularFilter, selectedCategories, readFilter, dataSource, hideFitGirlDuplicates]);

  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      invalidateRepacksCache();

      if (dataSource === "steamrip") {
        const { newCount } = await checkForNewSteamRipPosts();
        if (newCount > 0) {
          sendDesktopNotification({
            title: "SteamRIP Catalog Updated",
            body: `Discovered and added ${newCount} new game repack${newCount > 1 ? "s" : ""}!`,
          }).catch(() => {});
        }
      }

      await fetchRepacks();
      await refreshGlobalStats();
    } catch (err) {
      console.error("Refresh error:", err);
      await fetchRepacks();
    } finally {
      setIsRefreshing(false);
    }
  }, [dataSource, fetchRepacks, refreshGlobalStats]);

  useEffect(() => {
    fetchRepacks();
  }, [fetchRepacks]);

  // Reset to page 1 on filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearchQuery, readFilter, selectedCategories, sortBy, popularFilter, itemsPerPage, dataSource]);

  // Realtime listeners
  useEffect(() => {
    const handleNewRepackCreated = (event: any) => {
      const eventSource = event?.detail?.source || "fitgirl";
      if (dataSource === eventSource && currentPage === 1) {
        fetchRepacks();
      }
    };

    const handleSettingsUpdated = (event: any) => {
      if (event?.detail?.key === "excluded_genres") {
        fetchRepacks();
      }
    };

    const handlePostReadUpdated = (e: Event) => {
      const customEvent = e as CustomEvent<{ id?: string; all?: boolean; isRead?: boolean }>;
      const { id, isRead = true, all } = customEvent.detail || {};
      if (all) {
        setPosts((prev) => prev.map((p) => ({ ...p, isRead: true })));
        refreshGlobalStats();
      } else if (id) {
        setPosts((prev) => prev.map((p) => (p.id === id ? { ...p, isRead } : p)));
        setSelectedPost((prev) => (prev && prev.id === id ? { ...prev, isRead } : prev));
        refreshGlobalStats();
      }
    };

    window.addEventListener("fitrepacks-repack-created", handleNewRepackCreated);
    window.addEventListener("fitrepacks-settings-updated", handleSettingsUpdated);
    window.addEventListener("fitrepacks-post-read-updated", handlePostReadUpdated);

    return () => {
      window.removeEventListener("fitrepacks-repack-created", handleNewRepackCreated);
      window.removeEventListener("fitrepacks-settings-updated", handleSettingsUpdated);
      window.removeEventListener("fitrepacks-post-read-updated", handlePostReadUpdated);
    };
  }, [dataSource, currentPage, fetchRepacks, refreshGlobalStats]);

  // SteamRIP Scraper live updates & initial prompt trigger
  useEffect(() => {
    if (dataSource !== "steamrip") {return;}
    const unsub = subscribeSteamRipScrape((st) => {
      setScrapeProgress(st);
    });
    const handleDataUpdated = () => {
      fetchRepacks();
      refreshGlobalStats();
    };
    window.addEventListener("steamrip-data-updated", handleDataUpdated);
    return () => {
      unsub();
      window.removeEventListener("steamrip-data-updated", handleDataUpdated);
    };
  }, [dataSource, fetchRepacks, refreshGlobalStats]);

  // Check if opening SteamRIP and catalog is empty
  useEffect(() => {
    if (dataSource === "steamrip" && !isLoading && !hasCheckedFirstTime.current) {
      if (totalItems === 0 && !scrapeProgress.isRunning && !isPromptDismissed) {
        setFirstTimeModalOpened(true);
      }
      hasCheckedFirstTime.current = true;
    }
  }, [dataSource, isLoading, totalItems, scrapeProgress.isRunning, isPromptDismissed]);

  const handleStartScraping = useCallback(() => {
    setFirstTimeModalOpened(false);
    startSteamRipScrape();
  }, []);

  const handleStopScraping = useCallback(() => {
    stopSteamRipScrape();
  }, []);

  const handleDismissPrompt = useCallback(() => {
    setIsPromptDismissed(true);
    setFirstTimeModalOpened(false);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("steamrip_prompt_dismissed", "1");
      } catch (_) {}
    }
  }, []);

  const handleToggleRead = (id: string, date?: string, e?: React.MouseEvent) => {
    if (e) {e.stopPropagation();}
    const targetPost = posts.find((p) => p.id === id);
    const postDate = date || targetPost?.date;
    const postSource = (
      targetPost?.source || (dataSource === "all" ? "fitgirl" : dataSource)
    ) as "fitgirl" | "steamrip";
    const newIsRead = togglePostReadState(id, postDate, postSource);
    setPosts((prev) => prev.map((p) => (p.id === id ? { ...p, isRead: newIsRead } : p)));
    if (selectedPost && selectedPost.id === id) {
      setSelectedPost((prev) => (prev ? { ...prev, isRead: newIsRead } : null));
    }
    refreshGlobalStats();
  };

  const handleMarkAllRead = async () => {
    setIsMarkingAllRead(true);
    try {
      setPosts((prev) => prev.map((p) => ({ ...p, isRead: true })));
      setGlobalStats((prev) => ({ ...prev, unreadCount: 0, readCount: prev.totalCount }));
      if (dataSource === "all") {
        await Promise.all([
          markAllRepacksAsRead("fitgirl"),
          markAllRepacksAsRead("steamrip"),
        ]);
      } else {
        await markAllRepacksAsRead(dataSource);
      }
      refreshGlobalStats();
      fetchRepacks();
    } catch (err) {
      console.error("Failed to mark all as read:", err);
    } finally {
      setIsMarkingAllRead(false);
    }
  };

  if (!isOnline) {
    return (
      <Box p="lg" style={{ width: "100%", overflowY: "auto" }}>
        <Paper
          p={60}
          radius="lg"
          className="daze-glass-panel"
          style={{
            textAlign: "center",
            border: "1px solid var(--mantine-color-default-border)",
            boxShadow: "0 10px 30px rgba(0, 0, 0, 0.2)",
            marginTop: 10,
          }}
        >
          <Box
            w={72}
            h={72}
            bg="var(--mantine-color-red-9)"
            style={{
              borderRadius: "50%",
              margin: "0 auto",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              border: "1px solid var(--mantine-color-red-7)",
              boxShadow: "0 0 24px rgba(239, 68, 68, 0.25)",
            }}
          >
            <WifiOff size={36} color="#ffffff" />
          </Box>

          <Title order={2} mt="lg" className="heading-font">
            Offline Mode
          </Title>

          <Text size="sm" c="dimmed" mt="xs" style={{ maxWidth: 460, margin: "8px auto 0" }}>
            Connect to the internet to browse, search, and download releases from{" "}
            {dataSource === "steamrip" ? "SteamRIP" : "FitGirl"}.
          </Text>

          <Group justify="center" mt="xl" gap="md">
            <Badge color="red" variant="filled" size="lg" radius="md" leftSection={<Lock size={14} />}>
              Offline
            </Badge>
          </Group>
        </Paper>
      </Box>
    );
  }

  return (
    <Box
      style={{
        display: "flex",
        width: "100%",
        height: "100%",
        overflow: "hidden",
      }}
    >
      {/* Left Catalog Search & Filter Sidebar */}
      <Box
        w={{ base: 255, md: 295 }}
        className="daze-glass-panel"
        style={{
          height: "100%",
          flexShrink: 0,
          borderRight: "1px solid rgba(255, 255, 255, 0.08)",
          display: "flex",
          flexDirection: "column",
        }}
      >
        {/* Sidebar Top: Search Field */}
        <Box
          p="sm"
          style={{
            borderBottom: "1px solid rgba(255, 255, 255, 0.06)",
          }}
        >
          <TextInput
            placeholder={
              dataSource === "all"
                ? "Search all sources..."
                : dataSource === "steamrip"
                  ? "Search SteamRIP games..."
                  : "Search FitGirl repacks..."
            }
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.currentTarget.value)}
            leftSection={<Search size={14} color="#909296" />}
            rightSection={
              searchQuery ? (
                <ActionIcon
                  size="xs"
                  variant="subtle"
                  color="gray"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                >
                  <X size={12} />
                </ActionIcon>
              ) : null
            }
            radius="md"
            size="xs"
            styles={{
              input: {
                backgroundColor: "rgba(255, 255, 255, 0.05)",
                borderColor: "rgba(255, 255, 255, 0.12)",
              },
            }}
          />
        </Box>

        <ScrollArea style={{ flex: 1 }} p="sm" type="hover">
          <Stack gap="sm">
            {/* Source Switcher */}
            <Box>
              <Text size="10px" fw={700} c="dimmed" tt="uppercase" mb={6} style={{ letterSpacing: "0.5px" }}>
                Source
              </Text>
              <SegmentedControl
                fullWidth
                value={dataSource}
                onChange={(val) => handleDataSourceChange(val as CatalogDataSource)}
                size="xs"
                radius="md"
                color={
                  dataSource === "all"
                    ? "teal"
                    : dataSource === "steamrip"
                      ? "cyan"
                      : "blue"
                }
                bg="var(--mantine-color-body)"
                data={[
                  {
                    value: "all",
                    label: (
                      <Group gap={4} wrap="nowrap" justify="center">
                        <LayoutGrid size={12} />
                        <span>All</span>
                      </Group>
                    ),
                  },
                  {
                    value: "fitgirl",
                    label: (
                      <Group gap={4} wrap="nowrap" justify="center">
                        <DownloadCloud size={12} />
                        <span>FitGirl</span>
                      </Group>
                    ),
                  },
                  {
                    value: "steamrip",
                    label: (
                      <Group gap={4} wrap="nowrap" justify="center">
                        <Flame size={12} />
                        <span>SteamRIP</span>
                      </Group>
                    ),
                  },
                ]}
              />
            </Box>

            {/* Popularity Filter (FitGirl only) */}
            {dataSource === "fitgirl" && (
              <Box>
                <Text size="10px" fw={700} c="dimmed" tt="uppercase" mb={6} style={{ letterSpacing: "0.5px" }}>
                  Popularity
                </Text>
                <SegmentedControl
                  fullWidth
                  value={popularFilter}
                  onChange={(val) => setPopularFilter(val as "all" | "popular_month" | "popular_year")}
                  size="xs"
                  radius="md"
                  bg="var(--mantine-color-body)"
                  data={[
                    { label: "All", value: "all" },
                    { label: `Month (${globalStats.topMonthCount})`, value: "popular_month" },
                    { label: `Year (${globalStats.topYearCount})`, value: "popular_year" },
                  ]}
                />
              </Box>
            )}

            {/* Read Status */}
            <Box>
              <Text size="10px" fw={700} c="dimmed" tt="uppercase" mb={6} style={{ letterSpacing: "0.5px" }}>
                Read Status
              </Text>
              <SegmentedControl
                fullWidth
                value={readFilter}
                onChange={(val: any) => setReadFilter(val)}
                color="brandCyan"
                radius="md"
                bg="var(--mantine-color-body)"
                size="xs"
                data={[
                  {
                    label: `All (${(
                      debouncedSearchQuery ||
                      popularFilter !== "all" ||
                      (selectedCategories.length > 0 && !selectedCategories.includes("All"))
                        ? (totalItems ?? 0)
                        : (globalStats.totalCount ?? totalItems ?? 0)
                    ).toLocaleString()})`,
                    value: "all",
                  },
                  { label: `Unread (${(globalStats.unreadCount ?? 0).toLocaleString()})`, value: "unread" },
                  { label: `Read (${(globalStats.readCount ?? 0).toLocaleString()})`, value: "read" },
                ]}
              />
            </Box>

            <Divider opacity={0.14} />

            {/* Genres */}
            <MultiSelect
              label="Genres"
              placeholder="Filter genres..."
              data={CATALOG_GENRES}
              value={selectedCategories.filter((c) => c !== "All")}
              onChange={(selected) => setSelectedCategories(selected.length === 0 ? ["All"] : selected)}
              searchable
              clearable
              leftSection={<Filter size={14} color="#00adb5" />}
              radius="md"
              size="xs"
              maxDropdownHeight={240}
            />

            {/* Sort By */}
            <Select
              label="Sort By"
              leftSection={<ArrowUpDown size={14} color="#00adb5" />}
              value={sortBy}
              onChange={(val: any) => setSortBy(val)}
              data={[
                { label: "Newest First", value: "newest" },
                { label: "Oldest First", value: "oldest" },
                { label: "Title (A-Z)", value: "title" },
              ]}
              radius="md"
              size="xs"
            />

            {/* Layout Mode & Item Count */}
            <Group justify="space-between" align="center" wrap="nowrap">
              <SegmentedControl
                value={viewMode}
                onChange={(val: any) => setViewMode(val)}
                data={[
                  {
                    label: (
                      <Tooltip label="Grid View" withArrow position="top">
                        <Center style={{ width: "100%", height: "100%" }}>
                          <LayoutGrid size={15} />
                        </Center>
                      </Tooltip>
                    ),
                    value: "grid",
                  },
                  {
                    label: (
                      <Tooltip label="List View" withArrow position="top">
                        <Center style={{ width: "100%", height: "100%" }}>
                          <List size={15} />
                        </Center>
                      </Tooltip>
                    ),
                    value: "list",
                  },
                ]}
                color="brandCyan"
                radius="md"
                bg="var(--mantine-color-body)"
                size="xs"
              />

              {isLoading ? (
                <Badge size="sm" color="brandCyan" variant="light" radius="md" leftSection={<Loader size={10} color="brandCyan" />}>
                  Loading...
                </Badge>
              ) : (
                <Badge size="sm" variant="subtle" color="gray" radius="md" style={{ textTransform: "none" }}>
                  {(totalItems ?? 0).toLocaleString()} items
                </Badge>
              )}
            </Group>

            <Divider opacity={0.14} />

            {/* Actions */}
            <Stack gap="xs">
              <Button
                fullWidth
                size="xs"
                variant="light"
                color="blue"
                leftSection={<RefreshCw size={14} className={isRefreshing ? "animate-spin" : ""} />}
                onClick={handleRefresh}
                loading={isRefreshing || isLoading}
                radius="md"
              >
                Refresh
              </Button>

              {dataSource === "steamrip" && (
                scrapeProgress.isRunning ? (
                  <Button
                    fullWidth
                    size="xs"
                    variant="light"
                    color="red"
                    leftSection={<Square size={12} fill="currentColor" />}
                    onClick={handleStopScraping}
                    radius="md"
                  >
                    Stop Scraping
                  </Button>
                ) : (
                  <Button
                    fullWidth
                    size="xs"
                    variant="light"
                    color="cyan"
                    leftSection={<DownloadCloud size={14} />}
                    onClick={handleStartScraping}
                    radius="md"
                  >
                    {totalItems === 0 ? "Start Scraping" : "Scrape SteamRIP"}
                  </Button>
                )
              )}

              <Button
                fullWidth
                size="xs"
                variant="light"
                color="brandCyan"
                leftSection={<CheckCheck size={14} />}
                onClick={handleMarkAllRead}
                loading={isMarkingAllRead}
                disabled={isMarkingAllRead}
                radius="md"
              >
                Mark All Read
              </Button>

              {(searchQuery ||
                popularFilter !== "all" ||
                readFilter !== "all" ||
                (selectedCategories.length > 0 && (selectedCategories.length > 1 || selectedCategories[0] !== "All"))) && (
                <Button
                  fullWidth
                  size="xs"
                  variant="subtle"
                  color="gray"
                  leftSection={<RotateCcw size={13} />}
                  onClick={() => {
                    setSearchQuery("");
                    setPopularFilter("all");
                    setReadFilter("all");
                    setSelectedCategories(["All"]);
                  }}
                  radius="md"
                >
                  Reset Filters
                </Button>
              )}
            </Stack>
          </Stack>
        </ScrollArea>
      </Box>

      {/* Right Scrollable Repacks Area */}
      <Box style={{ flex: 1, minWidth: 0, height: "100%" }}>
        <ScrollArea h="100%" type="auto" viewportRef={scrollViewportRef}>
          <Stack gap="md" p="lg" ref={topContainerRef}>
      {activeGameTitle && (
        <Alert icon={<AlertCircle size={16} />} color="orange" radius="md" p="xs">
          <Text size="xs" fw={700}>
            Game Running ({activeGameTitle}): Background sync is paused while playing.
          </Text>
        </Alert>
      )}

      {/* SteamRIP Scraping Active Progress Bar */}
      {dataSource === "steamrip" && scrapeProgress.isRunning && (
        <Paper
          p="sm"
          radius="lg"
          bg="var(--mantine-color-default)"
          style={{
            border: "1px solid var(--mantine-color-cyan-7)",
            boxShadow: "0 2px 10px rgba(0, 0, 0, 0.1)",
          }}
        >
          <Stack gap={8}>
            <Group justify="space-between" align="center" wrap="wrap" gap="xs">
              <Group gap="xs">
                <Loader size={14} color="cyan" />
                <Text size="xs" fw={700} c="cyan">
                  {scrapeProgress.statusMessage}
                </Text>
              </Group>
              <Button
                size="xs"
                variant="light"
                color="red"
                leftSection={<Square size={12} fill="currentColor" />}
                onClick={handleStopScraping}
                radius="md"
              >
                Stop Scraping
              </Button>
            </Group>
            <Progress
              value={
                scrapeProgress.totalPages > 0
                  ? Math.min(
                      100,
                      Math.round(
                        (scrapeProgress.currentPage / scrapeProgress.totalPages) * 100,
                      ),
                    )
                  : 0
              }
              animated
              striped
              color="cyan"
              radius="md"
              size="sm"
            />
          </Stack>
        </Paper>
      )}

      {/* Catalog Landing Hero & IGDB Top Games (when in All/Combined view without active search) */}
      {dataSource === "all" && !debouncedSearchQuery.trim() && (
        <Stack gap="lg">
          {/* 1. FitGirl Top This Week Hero Section */}
          {heroPosts.length > 0 && (() => {
            const activeHero = heroPosts[heroIndex] || heroPosts[0];
            const heroSlides =
              activeHero.screenshots && activeHero.screenshots.length > 0
                ? activeHero.screenshots.slice(0, 4)
                : activeHero.coverUrl
                  ? [activeHero.coverUrl]
                  : [];
            const heroBg =
              heroSlides[heroSlideIndex % Math.max(1, heroSlides.length)] ||
              activeHero.coverUrl;
            return (
              <Paper
                radius="lg"
                onMouseEnter={() => setIsHeroPaused(true)}
                onMouseLeave={() => setIsHeroPaused(false)}
                style={{
                  position: "relative",
                  overflow: "hidden",
                  minHeight: 380,
                  border: "1px solid rgba(255, 255, 255, 0.14)",
                  backgroundColor: "#0b0d13",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "flex-end",
                }}
              >
                {heroBg && (
                  <Box
                    key={heroBg}
                    className="hero-ken-burns"
                    style={{
                      position: "absolute",
                      inset: -16,
                      backgroundImage: `url(${heroBg})`,
                      backgroundSize: "cover",
                      backgroundPosition: "center center",
                      filter: "brightness(0.85) saturate(1.25)",
                      transition: "opacity 600ms ease",
                    }}
                  />
                )}
                <Box
                  style={{
                    position: "absolute",
                    inset: 0,
                    background:
                      "linear-gradient(90deg, rgba(8, 10, 15, 0.86) 0%, rgba(8, 10, 15, 0.42) 55%, rgba(8, 10, 15, 0.15) 100%), linear-gradient(180deg, rgba(8, 10, 15, 0.08) 0%, rgba(8, 10, 15, 0.84) 100%)",
                  }}
                />

                <Box pos="relative" p={{ base: "md", sm: "xl" }} style={{ zIndex: 2 }}>
                  <Group align="flex-end" justify="space-between" gap="lg" wrap="wrap">
                    <Stack gap="xs" style={{ maxWidth: 560, flex: 1 }}>
                      <Group gap="xs">
                        <Badge
                          color="blue"
                          variant="filled"
                          size="sm"
                          leftSection={<Flame size={12} />}
                        >
                          #{heroIndex + 1} Top This Week • FitGirl
                        </Badge>
                        {activeHero.repackSize && (
                          <Badge color="dark.5" variant="filled" size="sm">
                            {activeHero.repackSize}
                          </Badge>
                        )}
                      </Group>
                      <Title order={2} c="white" style={{ lineHeight: 1.15 }}>
                        {cleanGameTitle(activeHero.title)}
                      </Title>
                      {activeHero.genres && activeHero.genres.length > 0 && (
                        <Group gap={6} wrap="wrap">
                          {activeHero.genres.slice(0, 4).map((g) => (
                            <Badge key={g} size="xs" variant="light" color="gray">
                              {g}
                            </Badge>
                          ))}
                        </Group>
                      )}
                      <Group gap="sm" mt={6}>
                        <Button
                          size="sm"
                          radius="md"
                          color="blue"
                          leftSection={<Eye size={15} />}
                          onClick={() => setSelectedPost(activeHero)}
                        >
                          View Details
                        </Button>
                        <Button
                          size="sm"
                          radius="md"
                          variant="light"
                          color="gray"
                          onClick={() => handleDataSourceChange("fitgirl")}
                        >
                          Browse FitGirl
                        </Button>
                      </Group>
                    </Stack>

                    {/* Top 6 Selector Strip */}
                    <Group gap="xs" wrap="nowrap" style={{ overflowX: "auto", maxWidth: "100%" }}>
                      {heroPosts.map((hp, idx) => {
                        const isSelected = idx === heroIndex;
                        return (
                          <UnstyledButton
                            key={hp.id}
                            onClick={() => setHeroIndex(idx)}
                            style={{
                              width: 72,
                              borderRadius: 8,
                              overflow: "hidden",
                              border: isSelected
                                ? "2px solid var(--mantine-color-blue-4)"
                                : "1px solid rgba(255, 255, 255, 0.16)",
                              opacity: isSelected ? 1 : 0.65,
                              transform: isSelected ? "translateY(-2px)" : "none",
                              transition: "all 150ms ease",
                              flexShrink: 0,
                            }}
                            title={cleanGameTitle(hp.title)}
                          >
                            <Image
                              src={hp.coverUrl}
                              alt={cleanGameTitle(hp.title)}
                              h={96}
                              w={72}
                              fit="cover"
                            />
                          </UnstyledButton>
                        );
                      })}
                    </Group>
                  </Group>
                </Box>
              </Paper>
            );
          })()}

          {/* 2. Top Rated Games on IGDB */}
          {(isIgdbLoading || topIgdbGames.length > 0) && (
            <Box>
              <Group justify="space-between" align="center" mb="sm">
                <Group gap="xs">
                  <Star size={16} color="#fcc419" fill="#fcc419" />
                  <Title order={4}>Top Games of {new Date().getFullYear()}</Title>
                </Group>
                <Text size="xs" c="dimmed">
                  {isIgdbLoading ? "Loading from IGDB..." : "Click any game to view details"}
                </Text>
              </Group>
              <SimpleGrid cols={{ base: 2, sm: 3, md: 5 }} spacing="sm">
                {isIgdbLoading && topIgdbGames.length === 0
                  ? Array.from({ length: 10 }).map((_, idx) => (
                      <Skeleton
                        key={`top-igdb-skel-${idx}`}
                        radius="md"
                        style={{ aspectRatio: "3 / 4" }}
                      />
                    ))
                  : topIgdbGames.slice(0, 10).map((ig) => (
                  <Card
                    key={ig.id}
                    p={0}
                    radius="md"
                    className="daze-glass-card"
                    onClick={() => handleOpenIgdbDetails(ig)}
                    onMouseEnter={() => {
                      if (onAmbientArtworkChange) {
                        onAmbientArtworkChange(
                          ig.bannerUrl || ig.screenshots?.[0] || ig.coverUrl || null,
                        );
                      }
                    }}
                    style={{
                      cursor: "pointer",
                      overflow: "hidden",
                      transition: "transform 160ms ease, border-color 160ms ease",
                    }}
                  >
                    <Box pos="relative" style={{ aspectRatio: "3 / 4", overflow: "hidden" }}>
                      <Image
                        src={ig.coverUrl}
                        alt={ig.name}
                        w="100%"
                        h="100%"
                        fit="cover"
                      />
                      <Box
                        style={{
                          position: "absolute",
                          inset: 0,
                          background:
                            "linear-gradient(180deg, transparent 45%, rgba(8, 10, 15, 0.92) 100%)",
                        }}
                      />
                      {typeof ig.rating === "number" && (
                        <Badge
                          size="xs"
                          color="yellow"
                          variant="filled"
                          style={{ position: "absolute", top: 8, right: 8 }}
                        >
                          {Math.round(ig.rating)}
                        </Badge>
                      )}
                      <Box pos="absolute" bottom={8} left={8} right={8}>
                        <Text size="xs" fw={700} c="white" lineClamp={1}>
                          {ig.name}
                        </Text>
                        {ig.releaseYear && (
                          <Text size="10px" c="gray.4">
                            {ig.releaseYear}
                          </Text>
                        )}
                      </Box>
                    </Box>
                  </Card>
                ))}
              </SimpleGrid>
            </Box>
          )}

          {/* 3. Most Anticipated Upcoming Games on IGDB */}
          {(isIgdbLoading || upcomingIgdbGames.length > 0) && (
            <Box>
              <Group justify="space-between" align="center" mb="sm">
                <Group gap="xs">
                  <Sparkles size={16} color="#38bdf8" />
                  <Title order={4}>Most Anticipated Upcoming Games</Title>
                </Group>
                <Text size="xs" c="dimmed">
                  {isIgdbLoading ? "Loading from IGDB..." : "Click any game to view details"}
                </Text>
              </Group>
              <SimpleGrid cols={{ base: 2, sm: 3, md: 5 }} spacing="sm">
                {isIgdbLoading && upcomingIgdbGames.length === 0
                  ? Array.from({ length: 10 }).map((_, idx) => (
                      <Skeleton
                        key={`upcoming-igdb-skel-${idx}`}
                        radius="md"
                        style={{ aspectRatio: "3 / 4" }}
                      />
                    ))
                  : upcomingIgdbGames.slice(0, 10).map((ig) => (
                  <Card
                    key={ig.id}
                    p={0}
                    radius="md"
                    className="daze-glass-card"
                    onClick={() => handleOpenIgdbDetails(ig)}
                    onMouseEnter={() => {
                      if (onAmbientArtworkChange) {
                        onAmbientArtworkChange(
                          ig.bannerUrl || ig.screenshots?.[0] || ig.coverUrl || null,
                        );
                      }
                    }}
                    style={{
                      cursor: "pointer",
                      overflow: "hidden",
                      transition: "transform 160ms ease, border-color 160ms ease",
                    }}
                  >
                    <Box pos="relative" style={{ aspectRatio: "3 / 4", overflow: "hidden" }}>
                      <Image
                        src={ig.coverUrl}
                        alt={ig.name}
                        w="100%"
                        h="100%"
                        fit="cover"
                      />
                      <Box
                        style={{
                          position: "absolute",
                          inset: 0,
                          background:
                            "linear-gradient(180deg, transparent 45%, rgba(8, 10, 15, 0.92) 100%)",
                        }}
                      />
                      {ig.releaseDate && (
                        <Badge
                          size="xs"
                          color="cyan"
                          variant="filled"
                          style={{ position: "absolute", top: 8, right: 8 }}
                        >
                          {Number.isNaN(Date.parse(ig.releaseDate))
                            ? ig.releaseDate.slice(0, 10)
                            : new Date(ig.releaseDate).toLocaleDateString(
                                undefined,
                                {
                                  month: "short",
                                  day: "numeric",
                                  year: "numeric",
                                },
                              )}
                        </Badge>
                      )}
                      <Box pos="absolute" bottom={8} left={8} right={8}>
                        <Text size="xs" fw={700} c="white" lineClamp={1}>
                          {ig.name}
                        </Text>
                        {ig.genres?.[0] && (
                          <Text size="10px" c="gray.4" lineClamp={1}>
                            {ig.genres[0]}
                          </Text>
                        )}
                      </Box>
                    </Box>
                  </Card>
                ))}
              </SimpleGrid>
            </Box>
          )}
        </Stack>
      )}

      {/* Latest Posts Header & Quick Source Filter */}
      <Group justify="space-between" align="center" wrap="wrap" gap="xs">
        <Title order={4}>
          {dataSource === "all"
            ? "Latest Posts (Combined)"
            : dataSource === "fitgirl"
              ? "FitGirl Repacks"
              : "SteamRIP Releases"}
        </Title>
        <Group gap={6} wrap="wrap">
          {(
            [
              { id: "all", label: "All Combined", color: "teal" },
              { id: "fitgirl", label: "FitGirl", color: "blue" },
              { id: "steamrip", label: "SteamRIP", color: "cyan" },
            ] as const
          ).map((src) => (
            <Button
              key={src.id}
              size="xs"
              radius="xl"
              variant={dataSource === src.id ? "filled" : "light"}
              color={src.color}
              onClick={() => handleDataSourceChange(src.id)}
            >
              {src.label}
            </Button>
          ))}
          {(dataSource === "all" || dataSource === "steamrip") && (
            <Tooltip label="Hide SteamRIP games that already exist in FitGirl">
              <Button
                size="xs"
                radius="xl"
                variant={hideFitGirlDuplicates ? "filled" : "light"}
                color={hideFitGirlDuplicates ? "orange" : "gray"}
                leftSection={<Filter size={12} />}
                onClick={handleToggleHideFitGirlDuplicates}
              >
                {hideFitGirlDuplicates ? "FitGirl Dupes Hidden" : "Hide FitGirl Dupes"}
              </Button>
            </Tooltip>
          )}
        </Group>
      </Group>

      {/* Main Repacks Listing */}
      {isLoading && posts.length === 0 ? (
        <Stack gap="md">
          <Center p="xs">
            <Badge size="md" color="blue" variant="light" leftSection={<Loader size={13} color="blue" />} radius="xl">
              Loading {dataSource === "steamrip" ? "SteamRIP" : "FitGirl"} repacks...
            </Badge>
          </Center>

          {viewMode === "grid" ? (
            <SimpleGrid cols={1} spacing="md">
              {Array.from({ length: 5 }).map((_, i) => (
                <Card
                  key={i}
                  p="md"
                  radius="md"
                  bg="var(--mantine-color-default)"
                  style={{ border: "1px solid var(--mantine-color-default-border)", minHeight: 200 }}
                >
                  <Group align="flex-start" gap="md" wrap="nowrap">
                    <Skeleton height={180} w={{ base: 140, sm: 260 }} radius="md" />
                    <Stack gap="sm" style={{ flex: 1 }}>
                      <Group justify="space-between">
                        <Skeleton height={22} width="45%" radius="sm" />
                        <Skeleton height={22} width={75} radius="xl" />
                      </Group>
                      <Skeleton height={14} width="85%" radius="sm" />
                      <Skeleton height={14} width="65%" radius="sm" />
                      <Group gap="xs" mt="xs">
                        <Skeleton height={18} width={60} radius="xl" />
                        <Skeleton height={18} width={70} radius="xl" />
                        <Skeleton height={18} width={50} radius="xl" />
                      </Group>
                      <Group justify="space-between" mt="auto">
                        <Skeleton height={28} width={110} radius="md" />
                        <Group gap="xs">
                          <Skeleton height={28} width={28} radius="md" />
                          <Skeleton height={28} width={70} radius="md" />
                        </Group>
                      </Group>
                    </Stack>
                  </Group>
                </Card>
              ))}
            </SimpleGrid>
          ) : (
            <Stack gap="xs">
              {Array.from({ length: 7 }).map((_, i) => (
                <Paper
                  key={i}
                  p="sm"
                  radius="md"
                  bg="var(--mantine-color-default)"
                  style={{ border: "1px solid var(--mantine-color-default-border)" }}
                >
                  <Group justify="space-between" align="center">
                    <Group gap="md">
                      <Skeleton height={50} width={80} radius="sm" />
                      <Stack gap={6}>
                        <Skeleton height={16} width={200} radius="sm" />
                        <Skeleton height={12} width={130} radius="sm" />
                      </Stack>
                    </Group>
                    <Group gap="xs">
                      <Skeleton height={28} width={28} radius="md" />
                      <Skeleton height={28} width={28} radius="md" />
                      <Skeleton height={28} width={70} radius="md" />
                    </Group>
                  </Group>
                </Paper>
              ))}
            </Stack>
          )}
        </Stack>
      ) : posts.length > 0 ? (
        <Box style={{ opacity: isLoading ? 0.6 : 1, transition: "opacity 150ms ease" }}>
          {viewMode === "grid" ? (
            <SimpleGrid cols={1} spacing="md">
              {posts.map((post, idx) => (
                <RepackGridCard
                  key={`${post.id}-${idx}`}
                  post={post}
                  setSelectedPost={setSelectedPost}
                  handleToggleRead={handleToggleRead}
                  onOpenTorrentDownload={onOpenTorrentDownload}
                />
              ))}
            </SimpleGrid>
          ) : (
            <Stack gap="xs">
              {posts.map((post, idx) => {
                const isUnread = !post.isRead;
                const magnetUrl = getMagnetLink(post);

                return (
                  <Paper
                    key={`${post.id}-${idx}`}
                    p="sm"
                    className="repack-list-row"
                    onClick={() => setSelectedPost(post)}
                    style={{
                      cursor: "pointer",
                      contentVisibility: "auto" as any,
                      containIntrinsicSize: "800px 70px",
                    }}
                  >
                    <Group justify="space-between" align="center" wrap="nowrap">
                      <Group gap="md" wrap="nowrap" style={{ flex: 1, minWidth: 0 }}>
                        <Image
                          src={post.coverUrl}
                          w={80}
                          h={50}
                          radius="sm"
                          loading="lazy"
                          decoding="async"
                          fallbackSrc="https://placehold.co/120x80/12141d/3b82f6?text=Repack"
                          alt={post.title}
                          style={{ objectFit: "cover" }}
                        />

                        <Stack gap={2} style={{ minWidth: 0, flex: 1 }}>
                          <Group gap="xs" wrap="nowrap">
                            {isUnread && (
                              <Badge color="blue" size="10px" variant="filled">
                                NEW
                              </Badge>
                            )}
                            <Text size="sm" fw={700} truncate style={{ fontFamily: "Chakra Petch, sans-serif" }}>
                              {cleanGameTitle(post.title)}
                            </Text>
                          </Group>

                          <Group gap="xs" wrap="nowrap">
                            {extractGameVersion(post.title, post.description) && (
                              <Badge color="teal" variant="light" size="xs">
                                {extractGameVersion(post.title, post.description)}
                              </Badge>
                            )}
                            <Text size="11px" c="blue.4" truncate>
                              {post.companies || "FitGirl"}
                            </Text>
                            <Text size="11px" c="dimmed">
                              • {formatDate(post.date)}
                            </Text>
                            <Badge
                              size="xs"
                              variant={isDark ? "filled" : "light"}
                              color={isDark ? "dark.5" : "gray"}
                              c={isDark ? "gray.3" : "dark.4"}
                            >
                              {post.repackSize}
                            </Badge>
                          </Group>
                        </Stack>
                      </Group>

                      <Group gap="xs" wrap="nowrap">
                        {post.source !== "steamrip" && (
                          <Tooltip label="Download Torrent">
                            <ActionIcon
                              variant="filled"
                              color="blue"
                              size="md"
                              radius="md"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (onOpenTorrentDownload) {
                                  onOpenTorrentDownload(magnetUrl || post.url, post.title, post.coverUrl, post.repackSize);
                                }
                              }}
                            >
                              <Magnet size={15} />
                            </ActionIcon>
                          </Tooltip>
                        )}

                        <RepackStatusActionGroup post={post} size="sm" />

                        <Tooltip label={post.isRead ? "Mark Unread" : "Mark Read"}>
                          <ActionIcon
                            variant="filled"
                            color={post.isRead ? "dark.6" : "blue"}
                            size="md"
                            radius="md"
                            onClick={(e) => handleToggleRead(post.id, post.date, e)}
                          >
                            {post.isRead ? <CheckCircle2 size={15} color="#38d9a9" /> : <Circle size={15} />}
                          </ActionIcon>
                        </Tooltip>

                        <Button
                          variant="light"
                          color="blue"
                          size="xs"
                          rightSection={<Eye size={13} />}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedPost(post);
                          }}
                        >
                          Details
                        </Button>
                      </Group>
                    </Group>
                  </Paper>
                );
              })}
            </Stack>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <Group justify="space-between" align="center" mt="md">
              <Group gap="sm" align="center">
                <Text size="sm" c="dimmed">
                  Items per page:
                </Text>
                <Select
                  value={String(itemsPerPage)}
                  onChange={(val) => {
                    setItemsPerPage(Number(val));
                    setCurrentPage(1);
                    scrollToTop();
                  }}
                  data={[
                    { label: "10", value: "10" },
                    { label: "25", value: "25" },
                    { label: "50", value: "50" },
                    { label: "100", value: "100" },
                  ]}
                  w={100}
                  size="sm"
                  radius="md"
                />
                <Text size="sm" c="dimmed">
                  Showing {(currentPage - 1) * itemsPerPage + 1} - {Math.min(currentPage * itemsPerPage, totalItems)} of {totalItems}
                </Text>
              </Group>

              <Pagination
                value={currentPage}
                onChange={(p) => {
                  setCurrentPage(p);
                  scrollToTop();
                }}
                total={totalPages}
                color="blue"
                radius="md"
                size="sm"
                withEdges
              />
            </Group>
          )}
        </Box>
      ) : dataSource === "steamrip" && totalItems === 0 && !scrapeProgress.isRunning ? (
        <Paper
          p={40}
          radius="lg"
          className="repack-glass-card"
          style={{
            textAlign: "center",
            border: "1px dashed var(--mantine-color-cyan-7)",
            background: "rgba(6, 182, 212, 0.04)",
          }}
        >
          <Box
            w={64}
            h={64}
            bg="var(--mantine-color-default)"
            style={{
              borderRadius: "50%",
              margin: "0 auto",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              border: "1px solid var(--mantine-color-default-border)",
            }}
          >
            <DownloadCloud size={32} color="#00adb5" />
          </Box>

          <Title order={3} mt="md" className="heading-font">
            SteamRIP Needs Scraping
          </Title>

          <Text size="xs" c="dimmed" mt={6} style={{ maxWidth: 480, margin: "6px auto 0" }}>
            SteamRIP games are now saved and indexed directly in your local database for fast access. SteamRIP needs to be scraped to show its games.
          </Text>

          <Group justify="center" gap="sm" mt="md">
            <Button
              color="cyan"
              radius="md"
              size="sm"
              leftSection={<DownloadCloud size={16} />}
              onClick={handleStartScraping}
            >
              Start Scraping Now
            </Button>
            <Button
              variant="default"
              radius="md"
              size="sm"
              onClick={handleDismissPrompt}
            >
              Later
            </Button>
          </Group>
        </Paper>
      ) : (
        <Paper p={60} radius="lg" className="repack-glass-card" style={{ textAlign: "center" }}>
          {loadError ? (
            <Box style={{ maxWidth: 450, margin: "0 auto" }}>
              <Box
                w={64}
                h={64}
                style={{
                  borderRadius: "50%",
                  backgroundColor: "rgba(239, 68, 68, 0.12)",
                  margin: "0 auto",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  border: "1px solid rgba(239, 68, 68, 0.3)",
                }}
              >
                <AlertCircle size={32} color="#ef4444" />
              </Box>
              <Title order={3} mt="md" className="heading-font" c="red.4">
                Connection Error
              </Title>
              <Text size="xs" c="dimmed" mt={6}>
                Could not connect to the repack catalog server. Check your network connection or click below to retry.
              </Text>
              <Button
                size="xs"
                variant="light"
                color="red"
                mt="md"
                radius="md"
                leftSection={<RotateCcw size={14} />}
                loading={isRefreshing || isLoading}
                onClick={handleRefresh}
              >
                Retry Connection
              </Button>
            </Box>
          ) : (
            <>
              <Box
                w={64}
                h={64}
                bg="var(--mantine-color-default)"
                style={{
                  borderRadius: "50%",
                  margin: "0 auto",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  border: "1px solid var(--mantine-color-default-border)",
                }}
              >
                <DownloadCloud size={32} color="#a78bfa" />
              </Box>

              <Title order={3} mt="md" className="heading-font">
                {posts.length === 0 ? "No Repack Posts Available" : "No Matching Repacks Found"}
              </Title>

              <Text size="xs" c="dimmed" mt={6} style={{ maxWidth: 450, margin: "6px auto 0" }}>
                {posts.length === 0
                  ? 'Click "Refresh" to load the latest repack catalog.'
                  : "Try adjusting your search query, clearing category filter, or toggling read status."}
              </Text>
            </>
          )}
        </Paper>
      )}
          </Stack>
        </ScrollArea>
      </Box>

      {/* Detail Modal */}
      <RepackDetailModal
        post={selectedPost}
        opened={Boolean(selectedPost)}
        onClose={() => setSelectedPost(null)}
        onToggleRead={(id, date) => handleToggleRead(id, date || selectedPost?.date)}
        onOpenTorrentDownload={onOpenTorrentDownload}
      />

      {/* First-Time SteamRIP Scraping Modal */}
      <Modal
        opened={firstTimeModalOpened}
        onClose={handleDismissPrompt}
        title={
          <Group gap="xs">
            <ThemeIcon size={28} radius="md" color="cyan" variant="light">
              <DownloadCloud size={16} />
            </ThemeIcon>
            <Text fw={700}>SteamRIP Catalog</Text>
          </Group>
        }
        radius="lg"
        centered
        overlayProps={{ backgroundOpacity: 0.55, blur: 3 }}
      >
        <Stack gap="md">
          <Text size="sm" c="dimmed">
            SteamRIP games are now stored directly in your local database for maximum speed and privacy. SteamRIP needs to be scraped to show its games.
          </Text>
          <Group justify="flex-end" gap="sm" mt="xs">
            <Button variant="default" radius="md" onClick={handleDismissPrompt}>
              Later
            </Button>
            <Button
              color="cyan"
              radius="md"
              leftSection={<DownloadCloud size={16} />}
              onClick={handleStartScraping}
            >
              Start Scraping Now
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Box>
  );
};

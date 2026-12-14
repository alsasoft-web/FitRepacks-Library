"use client";
import { isMediaOrBadDownloadUrl } from "../../lib/urlFilters";
import { GameRatingsChatSection } from "../social/GameRatingsChatSection";
import React, { useState, useEffect, useMemo } from "react";
import {
  Drawer,
  Image,
  Title,
  Text,
  Badge,
  Group,
  Stack,
  Button,
  Paper,
  Box,
  SimpleGrid,
  ActionIcon,
  Tooltip,
  CopyButton,
  Collapse,
  UnstyledButton,
  Menu,
} from "@mantine/core";
import {
  ExternalLink,
  Info,
  Download,
  DownloadCloud,
  CheckCircle2,
  Circle,
  HardDrive,
  FileCode,
  Film,
  Image as ImageIcon,
  Sparkles,
  Zap,
  Copy,
  Check,
  Play,
  Calendar,
  Globe,
  Tag,
  Percent,
  Maximize2,
  Bookmark,
  ChevronDown,
  ChevronRight,
  Star,
  RotateCcw,
  Trophy,
} from "lucide-react";
import { RepackPost } from "../../lib/repackTypes";
import {
  isWishlistedInStorage,
  isCompletedRepackInStorage,
  isFavoriteRepackInStorage,
  isInstalledRepackInStorage,
  toggleFavoriteRepack,
  setRepackStatus, promptForGameExePath,
} from "../../lib/db";
import {
  cleanGameTitle,
  extractGameVersion,
  getRiotpixels240pUrl,
} from "../../lib/gameLinker";
import { openInBrowser, openInSteamStore } from "../../lib/openUrl";
import {
  getSystemSpecs,
  evaluateCanIRunIt,
  SystemSpecs,
} from "../../lib/canIRunIt";
import { startDirectDownload, useDownloadQueueStore } from "../../lib/downloadQueueStore";
import { ImageLightboxModal } from "../common/ImageLightboxModal";

/** Extract a clean hoster display name from a URL or link name */
function getHosterName(url: string, name?: string): string {
  if (isMediaOrBadDownloadUrl(url)) {return "";}
  if (name && name.trim()) {
    const cleanName = name
      .replace(/\[\s*Use\s*(?:JDownloader2?|IDM)[^\]]*\]/gi, "")
      .replace(/\[\s*Direct\s*Link\s*\]/gi, "")
      .replace(/\[.*\]/g, "")
      .replace(/\(.*\)/g, "")
      .trim();
    if (
      cleanName &&
      !/^(download|link|mirror|click\s*here|here|part\s*\d+)$/i.test(cleanName) &&
      cleanName.length < 30
    ) {
      if (cleanName.toLowerCase().includes("fileditch")) {return "FileDitch";}
      if (cleanName.toLowerCase().includes("steamstatic")) {return "";}
      return cleanName;
    }
  }
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (host.includes("github.com")) {return "GitHub";}
    if (host.includes("gitlab.com")) {return "GitLab";}
    if (host.includes("sourceforge.net")) {return "SourceForge";}
    if (host.includes("paste.fitgirl-repacks.site") || host.includes("pastefg.")) {
      return "FitGirl Pastebin";
    }
    if (host.includes("megadb.net")) {return "MegaDB";}
    if (host.includes("bzzhr.to") || host.includes("buzzheavier.")) {return "BuzzHeavier";}
    if (host.includes("fileditch")) {return "FileDitch";}
    if (host.includes("datanodes.to")) {return "DataNodes";}
    if (host.includes("fuckingfast.co")) {return "FuckingFast";}
    if (host.includes("filekeeper.net")) {return "Filekeeper";}
    if (host.includes("krakenfiles.com")) {return "KrakenFiles";}
    if (host.includes("multiupload.")) {return "MultiUpload";}
    if (host.includes("qiwi.")) {return "Qiwi";}
    if (host.includes("pixeldrain.com")) {return "Pixeldrain";}
    if (host.includes("1fichier.com")) {return "1fichier";}
    if (host.includes("gofile.io")) {return "GoFile";}
    if (host.includes("mega.nz") || host.includes("mega.co.nz")) {return "Mega";}
    if (host.includes("drive.google.com")) {return "Google Drive";}
    if (host.includes("onedrive.") || host.includes("1drv.ms")) {return "OneDrive";}
    if (host.includes("mediafire.com")) {return "MediaFire";}
    if (host.includes("send.cm")) {return "Send.cm";}
    if (host.includes("rapidgator.net")) {return "Rapidgator";}
    if (host.includes("1337x.")) {return "1337x";}
    if (host.includes("rutor.")) {return "RuTor";}
    if (host.includes("tapochek.")) {return "Tapochek";}
    if (host.includes("torrentgalaxy.")) {return "TorrentGalaxy";}
    const parts = host.split(".");
    if (parts.length > 2) {return parts.slice(-2).join(".");}
    return host;
  } catch {
    const m = url.match(/\/\/([^/]+)/);
    return m ? m[1].replace(/^www\./, "") : url.slice(0, 30);
  }
}

/** Achievement icon with graceful fallback to Trophy badge if Steam CDN returns 404 */
const AchievementIcon: React.FC<{ icon?: string; icongray?: string }> = ({
  icon,
  icongray,
}) => {
  const [src, setSrc] = useState<string | null>(icon || icongray || null);
  const [triedGray, setTriedGray] = useState(false);

  if (!src) {
    return (
      <Box
        w={44}
        h={44}
        style={{
          flexShrink: 0,
          borderRadius: "var(--mantine-radius-sm)",
          background: "rgba(250, 176, 5, 0.1)",
          border: "1px solid rgba(250, 176, 5, 0.25)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Trophy size={20} color="var(--mantine-color-yellow-4)" />
      </Box>
    );
  }

  return (
    <Image
      src={src}
      w={44}
      h={44}
      radius="sm"
      alt=""
      style={{ flexShrink: 0, objectFit: "cover" }}
      onError={() => {
        if (!triedGray && icongray && icongray !== src) {
          setTriedGray(true);
          setSrc(icongray);
        } else {
          setSrc(null);
        }
      }}
    />
  );
};

interface RepackDetailModalProps {
  post: RepackPost | null;
  opened: boolean;
  onClose: () => void;
  onToggleRead: (id: string, date?: string) => void;
  onOpenTorrentDownload?: (
    magnetUrl: string,
    title?: string,
    coverUrl?: string,
    repackSize?: string,
  ) => void;
}

/** Collapsible accordion row for a single hoster inside a mirror group */
interface HosterAccordionProps {
  hoster: string;
  links: { name: string; url: string; sourceUrl?: string }[];
  onOpenTorrentDownload?: RepackDetailModalProps["onOpenTorrentDownload"];
  postTitle: string;
  postCoverUrl: string;
  postRepackSize?: string;
  postUrl?: string;
}

const HosterAccordion: React.FC<HosterAccordionProps> = ({
  hoster,
  links,
  onOpenTorrentDownload: _onOpenTorrentDownload,
  postUrl,
}) => {
  const [open, setOpen] = useState(false);
  const isMultiPart = links.length > 1;
  const isMegaDb =
    hoster.toUpperCase() === "MEGADB" ||
    links.some((l) => l.url.includes("megadb.net"));

  return (
    <Box>
      <UnstyledButton
        onClick={() => setOpen((o) => !o)}
        style={{ width: "100%" }}
      >
        <Group
          justify="space-between"
          align="center"
          px="xs"
          py={6}
          style={{
            borderRadius: 6,
            background: "var(--mantine-color-default-hover)",
            cursor: "pointer",
          }}
        >
          <Group gap="xs">
            {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <Globe size={13} color="var(--mantine-color-dimmed)" />
            <Text size="xs" fw={600}>
              {hoster}
            </Text>
            {isMegaDb && (
              <Badge size="xs" variant="light" color="teal">
                Anti-Hotlink Protected
              </Badge>
            )}
          </Group>
          <Badge size="xs" variant="dot" color={isMegaDb ? "teal" : "blue"}>
            {links.length} {isMultiPart ? "parts" : "link"}
          </Badge>
        </Group>
      </UnstyledButton>

      <Collapse expanded={open}>
        <Stack gap={6} pt={4} pl="xs">
          {isMegaDb && (
            <Paper
              p="xs"
              radius="md"
              bg="rgba(14, 165, 233, 0.08)"
              style={{ border: "1px solid rgba(14, 165, 233, 0.2)" }}
            >
              <Group gap="xs" wrap="nowrap" align="flex-start">
                <Info size={14} color="var(--mantine-color-blue-4)" style={{ flexShrink: 0, marginTop: 2 }} />
                <Text size="xs" c="dimmed">
                  MegaDB requires opening from the official SteamRIP post to prevent hotlinking errors (&ldquo;Referrer not allowed&rdquo;). The download button opens the game page directly.
                </Text>
              </Group>
            </Paper>
          )}

          {links.map((link, lIdx) => {
            const isMegaDbLink = link.url.includes("megadb.net");
            const targetUrl =
              isMegaDbLink && (link.sourceUrl || postUrl)
                ? (link.sourceUrl || postUrl)
                : link.url;

            return (
              <Group key={lIdx} gap={4} wrap="nowrap">
                <Button
                  onClick={() => openInBrowser(targetUrl)}
                  variant="light"
                  color={isMegaDbLink ? "teal" : "blue"}
                  size="xs"
                  radius="md"
                  justify="space-between"
                  rightSection={<ExternalLink size={12} />}
                  style={{ flex: 1, cursor: "pointer", minWidth: 0 }}
                >
                  <Text size="xs" truncate style={{ maxWidth: "100%" }}>
                    {isMegaDbLink ? `${link.name} (via SteamRIP)` : link.name}
                  </Text>
                </Button>

                {isMegaDbLink && (
                  <>
                    <CopyButton value={link.url} timeout={2000}>
                      {({ copied, copy }) => (
                        <Tooltip label={copied ? "Copied direct link!" : "Copy direct MegaDB link"} withArrow>
                          <ActionIcon
                            size="input-xs"
                            variant="subtle"
                            color={copied ? "teal" : "gray"}
                            onClick={copy}
                            aria-label="Copy direct MegaDB link"
                          >
                            {copied ? <Check size={13} /> : <Copy size={13} />}
                          </ActionIcon>
                        </Tooltip>
                      )}
                    </CopyButton>

                    <Tooltip label="Open direct MegaDB link (Requires referer modifier extension in browser)" withArrow>
                      <ActionIcon
                        size="input-xs"
                        variant="subtle"
                        color="gray"
                        onClick={() => openInBrowser(link.url)}
                        aria-label="Open direct MegaDB link"
                      >
                        <ExternalLink size={13} />
                      </ActionIcon>
                    </Tooltip>
                  </>
                )}
              </Group>
            );
          })}
        </Stack>
      </Collapse>
    </Box>
  );
};

// Helper to convert YouTube watch links or raw IDs to embed links
const getYoutubeEmbedUrl = (urlOrId: string): string | null => {
  if (!urlOrId) {return null;}
  const str = String(urlOrId).trim();
  if (!str) {return null;}

  // Direct 11-char YouTube ID (e.g. from FitGirl / IGDB scrapers)
  if (/^[a-zA-Z0-9_-]{11}$/.test(str)) {
    return `https://www.youtube.com/embed/${str}?autoplay=0&rel=0`;
  }

  // YouTube URLs (standard, shorts, embed, youtu.be, nocookie)
  const match = str.match(
    /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?.*v=|embed\/|v\/|shorts\/))([a-zA-Z0-9_-]{11})/i,
  );
  if (match && match[1]) {
    return `https://www.youtube.com/embed/${match[1]}?autoplay=0&rel=0`;
  }

  if (
    str.includes("youtube.com/embed/") ||
    str.includes("youtube-nocookie.com/embed/")
  ) {
    const clean = str.split("?")[0];
    return `${clean}?autoplay=0&rel=0`;
  }

  return null;
};

// Helper to parse size string to numerical gigabytes for comparison
const parseSizeGB = (sizeStr: string): number | null => {
  if (!sizeStr) {return null;}
  const match = sizeStr.match(/([\d.,]+)\s*(GB|MB|TB)/i);
  if (!match) {return null;}
  const num = parseFloat(match[1].replace(",", "."));
  const unit = match[2].toUpperCase();
  if (isNaN(num)) {return null;}
  if (unit === "TB") {return num * 1024;}
  if (unit === "MB") {return num / 1024;}
  return num;
};

export const RepackDetailModal: React.FC<RepackDetailModalProps> = ({
  post,
  opened,
  onClose,
  onToggleRead,
  onOpenTorrentDownload,
}) => {
  const [isLightboxOpen, setIsLightboxOpen] = useState<boolean>(false);
  const [selectedScreenshotIndex, setSelectedScreenshotIndex] = useState<number>(0);
  const [activeVideoIndex, setActiveVideoIndex] = useState<number>(0);
  const [isWishlisted, setIsWishlisted] = useState<boolean>(false);
  const [isCompleted, setIsCompleted] = useState<boolean>(false);
  const [isInstalled, setIsInstalled] = useState<boolean>(false);
  const [isFavorite, setIsFavorite] = useState<boolean>(false);

  const sortedScreenshots = useMemo(() => {
    if (!post?.screenshots || post.screenshots.length === 0) {return [];}
    const allScreenshots = post.screenshots || [];
    const gifScreenshots = allScreenshots.filter(
      (s) => s && /\.gif(?:\?.*)?$/i.test(s),
    );
    const staticScreenshots = allScreenshots.filter(
      (s) => s && !/\.gif(?:\?.*)?$/i.test(s),
    );
    return [...gifScreenshots, ...staticScreenshots];
  }, [post?.screenshots]);

  useEffect(() => {
    if (post) {
      const sync = () => {
        setIsWishlisted(isWishlistedInStorage(post.id, post));
        setIsCompleted(isCompletedRepackInStorage(post.id, post));
        setIsInstalled(isInstalledRepackInStorage(post.id, post));
        setIsFavorite(isFavoriteRepackInStorage(post.id, post));
      };
      sync();
      window.addEventListener("fitrepacks-games-updated", sync);
      return () =>
        window.removeEventListener("fitrepacks-games-updated", sync);
    }
  }, [post]);

  const [mirrorsOpen, setMirrorsOpen] = useState(false);
  const [showAllTags, setShowAllTags] = useState(false);
  const [systemSpecs, setSystemSpecs] = useState<SystemSpecs | null>(null);
  const [fetchedReqs, setFetchedReqs] = useState<{
    minimum: string;
    recommended: string;
  } | null>(null);
  const mirrorsSectionRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!opened) return;
    getSystemSpecs().then(setSystemSpecs).catch(() => {});
  }, [opened]);

  // On-demand Steam requirements fetch if DB record has steamId but missing systemRequirements
  useEffect(() => {
    setFetchedReqs(null);
    if (!opened || !post?.steamId) return;
    const existing = post.systemRequirements;
    if (existing && (existing.minimum || existing.recommended)) return;

    let cancelled = false;
    (async () => {
      try {
        const url = `https://store.steampowered.com/api/appdetails?appids=${post.steamId}&l=english`;
        let res: Response;
        if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
          const { fetch: tauriFetch } = await import("@tauri-apps/plugin-http");
          res = await tauriFetch(url);
        } else {
          res = await fetch(url);
        }
        if (!res.ok) return;
        const data = await res.json();
        const pcReq = data?.[post.steamId!]?.data?.pc_requirements;
        if (!pcReq || Array.isArray(pcReq)) return;
        const cleanHtml = (html: string) =>
          html
            .replace(/<br\s*\/?>/gi, "\n")
            .replace(/<\/(?:p|li|div|h[1-6])>/gi, "\n")
            .replace(/<\/?[^>]+(>|$)/g, "")
            .replace(/[ \t]+\n/g, "\n")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
        const parsed = {
          minimum: pcReq.minimum ? cleanHtml(pcReq.minimum) : "",
          recommended: pcReq.recommended ? cleanHtml(pcReq.recommended) : "",
        };
        if (!cancelled && (parsed.minimum || parsed.recommended)) {
          setFetchedReqs(parsed);
        }
      } catch {
        // ignore network errors
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [opened, post?.steamId, post?.systemRequirements]);

  const effectiveRequirements = useMemo(() => {
    if (
      post?.systemRequirements &&
      (post.systemRequirements.minimum || post.systemRequirements.recommended)
    ) {
      return post.systemRequirements;
    }
    return fetchedReqs;
  }, [post?.systemRequirements, fetchedReqs]);

  const canIRunResult = useMemo(
    () =>
      systemSpecs && effectiveRequirements
        ? evaluateCanIRunIt(systemSpecs, effectiveRequirements)
        : null,
    [systemSpecs, effectiveRequirements],
  );

  const effectiveMirrorGroups = post?.mirrorGroups ?? [];

  if (!post) {return null;}

  const handleToggleFavorite = () => {
    const newState = toggleFavoriteRepack(post.id, post);
    setIsFavorite(newState);
  };

  const handleStatusChange = async (status: "installed" | "wishlist" | "completed" | "none") => {
    let targetStatus = status;
    if (status === "installed" && isInstalled) {targetStatus = "none";}
    else if (status === "wishlist" && isWishlisted) {targetStatus = "none";}
    else if (status === "completed" && isCompleted) {targetStatus = "none";}

    let chosenExePath: string | undefined;
    if (targetStatus === "installed") {
      const picked = await promptForGameExePath(post.title);
      if (picked) {chosenExePath = picked;}
    }

    setRepackStatus(post.id, post, targetStatus, chosenExePath);
  };

  // Calculate compression savings percentage if both sizes available
  const repackGB = parseSizeGB(post.repackSize);
  const origGB = parseSizeGB(post.originalSize);
  let savingsPercent: number | null = null;
  if (repackGB && origGB && origGB > repackGB) {
    savingsPercent = Math.round(((origGB - repackGB) / origGB) * 100);
  }

  // Find primary magnet link if exists
  const allMagnetLinks = post.mirrorGroups
    .flatMap((g) => g.links)
    .filter((l) => l.url.startsWith("magnet:"));
  const mainMagnetUrl =
    allMagnetLinks.length > 0 ? allMagnetLinks[0].url : null;

  const heroBackdrop =
    post.screenshots?.[0] ||
    post.coverUrl ||
    "https://placehold.co/1000x500/141517/3b82f6?text=FitGirl+Repack";
  const displayVersion =
    post.currentVersion || extractGameVersion(post.title, post.description);
  const accentColor = post.source === "steamrip" ? "cyan" : "blue";

  const formatDisplayDate = (raw?: string | null) => {
    if (!raw) return "";
    if (!raw.includes("T")) return raw;
    try {
      const d = new Date(raw);
      return isNaN(d.getTime())
        ? raw
        : d.toLocaleDateString("en-US", {
            year: "numeric",
            month: "short",
            day: "numeric",
          });
    } catch {
      return raw;
    }
  };

  return (
    <>
      <Drawer
        opened={opened}
        onClose={onClose}
        position="right"
        size="min(900px, 94vw)"
        padding={0}
        withCloseButton
        overlayProps={{ backgroundOpacity: 0.55, blur: 6 }}
        styles={{
          content: {
            backgroundColor: "var(--mantine-color-body)",
            borderLeft: "1px solid var(--mantine-color-default-border)",
            boxShadow: "-16px 0 48px rgba(0, 0, 0, 0.55)",
            overflow: "hidden",
            color: "var(--mantine-color-text)",
          },
          body: {
            height: "100%",
            overflowY: "auto",
            padding: 0,
          },
          header: {
            backgroundColor: "transparent",
            position: "absolute",
            right: 14,
            top: 14,
            zIndex: 20,
          },
          close: {
            color: "var(--mantine-color-gray-2)",
            backgroundColor: "rgba(10, 12, 16, 0.65)",
            backdropFilter: "blur(8px)",
            border: "1px solid rgba(255, 255, 255, 0.12)",
            borderRadius: "50%",
            transition: "all 150ms ease",
          },
        }}
      >
        <Box style={{ position: "relative" }}>
          {/* Cinematic Hero Banner */}
          <Box
            style={{
              position: "relative",
              overflow: "hidden",
              borderBottom: "1px solid var(--mantine-color-default-border)",
            }}
          >
            {/* Atmospheric Backdrop */}
            <Box
              style={{
                position: "absolute",
                inset: 0,
                backgroundImage: `url(${heroBackdrop})`,
                backgroundSize: "cover",
                backgroundPosition: "center",
                filter: "blur(10px) saturate(1.15)",
                transform: "scale(1.08)",
                opacity: 0.35,
              }}
            />
            <Box
              style={{
                position: "absolute",
                inset: 0,
                background:
                  "linear-gradient(180deg, rgba(11, 13, 18, 0.45) 0%, rgba(15, 17, 23, 0.88) 65%, var(--mantine-color-body) 100%)",
              }}
            />

            {/* Top Accent Bar */}
            <Box
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                height: "3px",
                background: `var(--mantine-color-${accentColor}-6)`,
                zIndex: 2,
              }}
            />

            <Stack
              gap="md"
              p="lg"
              pt={28}
              style={{ position: "relative", zIndex: 1 }}
            >
              {/* Top Row: Cover + Title & Metadata */}
              <Group gap="lg" align="flex-start" wrap="nowrap">
                <Box style={{ position: "relative", flexShrink: 0 }}>
                  <Image
                    src={post.coverUrl}
                    w={120}
                    h={162}
                    radius="md"
                    fallbackSrc="https://placehold.co/120x162/141517/3b82f6?text=No+Cover"
                    style={{
                      border: `2px solid var(--mantine-color-${accentColor}-6)`,
                      boxShadow: "0 10px 28px rgba(0, 0, 0, 0.65)",
                      objectFit: "cover",
                    }}
                  />
                  {savingsPercent !== null && (
                    <Badge
                      size="xs"
                      variant="filled"
                      color="teal"
                      style={{
                        position: "absolute",
                        top: -8,
                        right: -8,
                        boxShadow: "0 2px 8px rgba(0, 0, 0, 0.55)",
                        fontWeight: 700,
                      }}
                    >
                      -{savingsPercent}%
                    </Badge>
                  )}
                </Box>

                <Stack gap={8} style={{ minWidth: 0, flex: 1, paddingRight: 28 }}>
                  {/* Source / Date / Rating / Release Type Pills */}
                  <Group gap={6} wrap="wrap">
                    <Badge
                      variant="filled"
                      color={accentColor}
                      size="sm"
                      leftSection={<Zap size={11} />}
                      style={{
                        textTransform: "uppercase",
                        letterSpacing: "0.5px",
                      }}
                    >
                      {post.source === "steamrip" ? "SteamRip" : "FitGirl Repack"}
                    </Badge>

                    {post.releaseType && (
                      <Badge variant="light" color="violet" size="sm">
                        {post.releaseType}
                      </Badge>
                    )}

                    {typeof post.igdbRating === "number" && (
                      <Badge
                        variant="light"
                        color="yellow"
                        size="sm"
                        leftSection={<Star size={11} />}
                      >
                        IGDB {post.igdbRating}/100
                      </Badge>
                    )}

                    {post.date && (
                      <Badge
                        variant="outline"
                        color="gray"
                        size="sm"
                        leftSection={<Calendar size={11} />}
                      >
                        {formatDisplayDate(post.date)}
                      </Badge>
                    )}
                  </Group>

                  <Title
                    order={2}
                    c="white"
                    className="heading-font"
                    style={{
                      lineHeight: 1.2,
                      fontSize: "1.5rem",
                      letterSpacing: "-0.01em",
                    }}
                  >
                    {cleanGameTitle(post.title)}
                  </Title>

                  {/* Version & Size Metrics */}
                  <Group gap={6} wrap="wrap" mt={2}>
                    {displayVersion && (
                      <Badge variant="light" color="teal" size="sm">
                        {displayVersion}
                      </Badge>
                    )}

                    <Badge
                      variant="filled"
                      color="dark"
                      size="sm"
                      leftSection={<HardDrive size={11} />}
                    >
                      Repack: {post.repackSize}
                    </Badge>

                    {post.originalSize && post.originalSize !== "N/A" && (
                      <Badge variant="outline" color="gray" size="sm">
                        Original: {post.originalSize}
                      </Badge>
                    )}

                    {savingsPercent !== null && (
                      <Badge
                        variant="light"
                        color="teal"
                        size="sm"
                        leftSection={<Percent size={11} />}
                      >
                        Saved {savingsPercent}%
                      </Badge>
                    )}
                  </Group>
                </Stack>
              </Group>

              {/* Action Bar */}
              <Group justify="space-between" align="center" wrap="wrap" gap="xs">
                <Group gap="xs" wrap="wrap">
                  {mainMagnetUrl && (
                    <Tooltip
                      label="Download Torrent Magnet (In-App)"
                      position="top"
                      withArrow
                    >
                      <Button
                        variant="gradient"
                        gradient={{ from: "blue.6", to: "cyan.6", deg: 90 }}
                        size="xs"
                        radius="md"
                        leftSection={<DownloadCloud size={15} />}
                        onClick={() => {
                          if (onOpenTorrentDownload) {
                            onOpenTorrentDownload(
                              mainMagnetUrl,
                              post.title,
                              post.coverUrl,
                              post.repackSize,
                            );
                          }
                        }}
                        style={{
                          cursor: "pointer",
                          fontWeight: 700,
                          boxShadow: "0 2px 12px rgba(34, 139, 230, 0.35)",
                        }}
                      >
                        Download
                      </Button>
                    </Tooltip>
                  )}

                  <Button
                    variant="light"
                    color={accentColor}
                    size="xs"
                    radius="md"
                    leftSection={<Download size={14} />}
                    onClick={() => {
                      setMirrorsOpen(true);
                      setTimeout(() => {
                        mirrorsSectionRef.current?.scrollIntoView({
                          behavior: "smooth",
                          block: "start",
                        });
                      }, 50);
                    }}
                    style={{ cursor: "pointer", fontWeight: 600 }}
                  >
                    Download Links ({effectiveMirrorGroups.reduce((acc, g) => acc + g.links.length, 0)})
                  </Button>

                  {/* Status Dropdown Menu */}
                  <Menu
                    shadow="md"
                    width={185}
                    position="bottom-start"
                    withinPortal
                    radius="md"
                  >
                    <Menu.Target>
                      <Button
                        variant={
                          isInstalled || isCompleted || isWishlisted
                            ? "filled"
                            : "default"
                        }
                        color={
                          isInstalled
                            ? "blue"
                            : isCompleted
                              ? "teal"
                              : isWishlisted
                                ? "orange"
                                : "gray"
                        }
                        size="xs"
                        radius="md"
                        leftSection={
                          isInstalled ? (
                            <HardDrive size={14} />
                          ) : isCompleted ? (
                            <CheckCircle2 size={14} />
                          ) : isWishlisted ? (
                            <Bookmark size={14} fill="white" />
                          ) : (
                            <Bookmark size={14} />
                          )
                        }
                        rightSection={<ChevronDown size={12} />}
                        style={{ cursor: "pointer", fontWeight: 600 }}
                      >
                        {isInstalled
                          ? "Installed"
                          : isCompleted
                            ? "Completed"
                            : isWishlisted
                              ? "Wishlist"
                              : "Set Status"}
                      </Button>
                    </Menu.Target>

                    <Menu.Dropdown onClick={(e) => e.stopPropagation()}>
                      <Menu.Label>Library Status</Menu.Label>
                      <Menu.Item
                        leftSection={<HardDrive size={14} color="#3b82f6" />}
                        rightSection={
                          isInstalled ? (
                            <Check size={13} color="#3b82f6" />
                          ) : undefined
                        }
                        onClick={() => handleStatusChange("installed")}
                      >
                        Mark as Installed
                      </Menu.Item>
                      <Menu.Item
                        leftSection={
                          <Bookmark
                            size={14}
                            color="#f97316"
                            fill={isWishlisted ? "#f97316" : "none"}
                          />
                        }
                        rightSection={
                          isWishlisted ? (
                            <Check size={13} color="#f97316" />
                          ) : undefined
                        }
                        onClick={() => handleStatusChange("wishlist")}
                      >
                        Mark as Wishlist
                      </Menu.Item>
                      <Menu.Item
                        leftSection={<CheckCircle2 size={14} color="#10b981" />}
                        rightSection={
                          isCompleted ? (
                            <Check size={13} color="#10b981" />
                          ) : undefined
                        }
                        onClick={() => handleStatusChange("completed")}
                      >
                        Mark as Completed
                      </Menu.Item>
                      {(isInstalled || isWishlisted || isCompleted) && (
                        <>
                          <Menu.Divider />
                          <Menu.Item
                            leftSection={<RotateCcw size={14} />}
                            color="dimmed"
                            onClick={() => handleStatusChange("none")}
                          >
                            Clear Status
                          </Menu.Item>
                        </>
                      )}
                    </Menu.Dropdown>
                  </Menu>

                  <Button
                    variant={post.isRead ? "light" : "default"}
                    color={post.isRead ? "teal" : "gray"}
                    size="xs"
                    radius="md"
                    leftSection={
                      post.isRead ? (
                        <CheckCircle2 size={14} />
                      ) : (
                        <Circle size={14} />
                      )
                    }
                    onClick={() => onToggleRead(post.id, post.date)}
                    style={{ cursor: "pointer" }}
                  >
                    {post.isRead ? "Read" : "Mark Read"}
                  </Button>
                </Group>

                <Group gap="xs">
                  <Tooltip
                    label={
                      isFavorite ? "Remove from Favorites" : "Add to Favorites"
                    }
                    position="top"
                    withArrow
                  >
                    <ActionIcon
                      variant={isFavorite ? "filled" : "default"}
                      color={isFavorite ? "yellow" : "gray"}
                      size={30}
                      radius="md"
                      style={{
                        backgroundColor: isFavorite ? "#fcc419" : undefined,
                        color: isFavorite ? "#000" : undefined,
                      }}
                      onClick={handleToggleFavorite}
                    >
                      <Star
                        size={15}
                        fill={isFavorite ? "#000" : "none"}
                        strokeWidth={2.2}
                      />
                    </ActionIcon>
                  </Tooltip>

                  {post.steamId && (
                    <Tooltip label="Open on Steam Store" position="top" withArrow>
                      <Button
                        variant="default"
                        size="xs"
                        radius="md"
                        rightSection={<ExternalLink size={12} />}
                        onClick={() => openInSteamStore(post.steamId)}
                        style={{ cursor: "pointer" }}
                      >
                        Steam
                      </Button>
                    </Tooltip>
                  )}

                  <Tooltip
                    label={
                      post.source && post.source === "steamrip"
                        ? "Open on SteamRip Website"
                        : "Open on FitGirl Website"
                    }
                    position="top"
                    withArrow
                  >
                    <ActionIcon
                      onClick={() => openInBrowser(post.url)}
                      size={30}
                      variant="default"
                      radius="md"
                      aria-label={
                        post.source && post.source === "steamrip"
                          ? "Open on SteamRip Website"
                          : "Open on FitGirl Website"
                      }
                      style={{ cursor: "pointer" }}
                    >
                      <ExternalLink size={15} />
                    </ActionIcon>
                  </Tooltip>
                </Group>
              </Group>
            </Stack>
          </Box>

          {/* Modal Body: Single-Page All-Info Layout */}
          <Box p="lg" bg="var(--mantine-color-body)">
            <Stack gap="xl">
              {/* SECTION 5: Game Info & Specs */}
              <Box>
                <Group gap="xs" mb="sm">
                  <HardDrive size={16} color={`var(--mantine-color-${accentColor}-4)`} />
                  <Title order={5} className="heading-font">
                    Game Info &amp; Specs
                  </Title>
                </Group>
                <Stack gap="md">
                    {/* Support Game Developer on Steam */}
                    {post.steamId && (
                      <Paper
                        p="sm"
                        radius="md"
                        style={{
                          background: "rgba(34, 139, 230, 0.08)",
                          border: "1px solid rgba(34, 139, 230, 0.3)",
                        }}
                      >
                        <Group justify="space-between" align="center" wrap="wrap" gap="sm">
                          <Stack gap={2}>
                            <Text size="xs" fw={700} c="blue.3">
                              Support the Game Developer
                            </Text>
                            <Text size="xs" c="dimmed">
                              Enjoying this game? Support the developers by purchasing it on Steam.
                            </Text>
                          </Stack>
                          <Button
                            size="xs"
                            radius="md"
                            variant="filled"
                            color="blue"
                            rightSection={<ExternalLink size={13} />}
                            onClick={() => openInSteamStore(post.steamId)}
                            style={{ cursor: "pointer", fontWeight: 600 }}
                          >
                            Open Steam Store
                          </Button>
                        </Group>
                      </Paper>
                    )}

                    {/* Genres, Tags, Companies, Languages */}
                    {(post.companies || post.languages || post.genres.length > 0 || (post.tags && post.tags.length > 0)) && (
                      <Paper
                        p="md"
                        bg="var(--mantine-color-default)"
                        radius="md"
                        style={{
                          border: "1px solid var(--mantine-color-default-border)",
                        }}
                      >
                        <Stack gap="xs">
                          {post.companies && (
                            <Group gap="xs" align="flex-start">
                              <Globe
                                size={14}
                                color="var(--mantine-color-blue-4)"
                                style={{ marginTop: 2 }}
                              />
                              <Text size="xs" c="dimmed">
                                <Text span fw={700} c="var(--mantine-color-text)">
                                  Companies / Developers:
                                </Text>{" "}
                                {post.companies}
                              </Text>
                            </Group>
                          )}

                          {post.languages && (
                            <Group gap="xs" align="flex-start">
                              <Tag
                                size={14}
                                color="var(--mantine-color-blue-4)"
                                style={{ marginTop: 2 }}
                              />
                              <Text size="xs" c="dimmed">
                                <Text span fw={700} c="var(--mantine-color-text)">
                                  Languages Supported:
                                </Text>{" "}
                                {post.languages}
                              </Text>
                            </Group>
                          )}

                          {post.genres.length > 0 && (
                            <Stack gap={6} mt={2}>
                              <Text size="10px" tt="uppercase" fw={700} c="dimmed">
                                Genres
                              </Text>
                              <Group gap={6} wrap="wrap">
                                {post.genres.map((g, i) => (
                                  <Badge
                                    key={i}
                                    size="sm"
                                    radius="sm"
                                    variant="light"
                                    color={accentColor}
                                    tt="none"
                                    fw={600}
                                  >
                                    {g}
                                  </Badge>
                                ))}
                              </Group>
                            </Stack>
                          )}

                          {post.tags && post.tags.length > 0 && (() => {
                            const formatTag = (raw: string) =>
                              raw
                                .trim()
                                .replace(/\b\w/g, (c) => c.toUpperCase());
                            const sortedTags = [...post.tags].sort((a, b) => {
                              const aLong = a.length > 26 ? 1 : 0;
                              const bLong = b.length > 26 ? 1 : 0;
                              return aLong - bLong;
                            });
                            const visibleTags = showAllTags
                              ? sortedTags
                              : sortedTags.slice(0, 8);
                            const hiddenCount = sortedTags.length - 8;

                            return (
                              <Stack gap={6} mt={4}>
                                <Text size="10px" tt="uppercase" fw={700} c="dimmed">
                                  Tags
                                </Text>
                                <Group gap={6} wrap="wrap">
                                  {visibleTags.map((t, i) => (
                                    <Badge
                                      key={i}
                                      size="sm"
                                      radius="sm"
                                      variant="default"
                                      tt="none"
                                      fw={500}
                                      style={{
                                        backgroundColor: "rgba(255, 255, 255, 0.03)",
                                        borderColor: "var(--mantine-color-default-border)",
                                        color: "var(--mantine-color-gray-3)",
                                      }}
                                    >
                                      <Text span c="dimmed" mr={4} size="xs">
                                        #
                                      </Text>
                                      {formatTag(t)}
                                    </Badge>
                                  ))}
                                  {hiddenCount > 0 && (
                                    <UnstyledButton
                                      onClick={() => setShowAllTags((v) => !v)}
                                      style={{
                                        padding: "2px 8px",
                                        borderRadius: "var(--mantine-radius-sm)",
                                        border: "1px dashed var(--mantine-color-default-border)",
                                        fontSize: "11px",
                                        fontWeight: 600,
                                        color: `var(--mantine-color-${accentColor}-4)`,
                                        cursor: "pointer",
                                      }}
                                    >
                                      {showAllTags ? "Show less" : `+${hiddenCount} more`}
                                    </UnstyledButton>
                                  )}
                                </Group>
                              </Stack>
                            );
                          })()}
                        </Stack>
                      </Paper>
                    )}

                    {/* Game Description */}
                    <Paper
                      p="md"
                      bg="var(--mantine-color-default)"
                      radius="md"
                      style={{
                        border: "1px solid var(--mantine-color-default-border)",
                      }}
                    >
                      <Title
                        order={5}
                        c={`${accentColor}.4`}
                        mb="xs"
                        className="heading-font"
                      >
                        Overview
                      </Title>
                      <Text
                        size="xs"
                        c="var(--mantine-color-text)"
                        style={{
                          whiteSpace: "pre-line",
                          lineHeight: 1.55,
                          opacity: 0.9,
                        }}
                      >
                        {post.description ||
                          "No detailed description provided for this repack."}
                      </Text>
                    </Paper>

                    {/* Game Features */}
                    {post.gameFeatures && post.gameFeatures.length > 0 && (
                      <Paper
                        p="md"
                        bg="var(--mantine-color-default)"
                        radius="md"
                        style={{
                          border: "1px solid var(--mantine-color-default-border)",
                        }}
                      >
                        <Title
                          order={5}
                          c={`${accentColor}.4`}
                          mb="xs"
                          className="heading-font"
                        >
                          Game Features
                        </Title>
                        <Stack gap={6}>
                          {post.gameFeatures.map((feat, idx) => (
                            <Group key={idx} gap={8} align="flex-start" wrap="nowrap">
                              <Sparkles
                                size={13}
                                color="var(--mantine-color-teal-4)"
                                style={{ marginTop: 3, flexShrink: 0 }}
                              />
                              <Text size="xs" c="var(--mantine-color-text)" style={{ lineHeight: 1.45, opacity: 0.9 }}>
                                {feat}
                              </Text>
                            </Group>
                          ))}
                        </Stack>
                      </Paper>
                    )}

                    {/* System Requirements */}
                    <Box>
                      <Group justify="space-between" align="center" mb="xs" wrap="wrap" gap="xs">
                        <Group gap="xs">
                          <HardDrive size={15} color="var(--mantine-color-teal-4)" />
                          <Title order={6} tt="uppercase" c="dimmed">
                            System Requirements
                          </Title>
                        </Group>
                        {canIRunResult && canIRunResult.overall !== "unknown" && (
                          <Badge
                            size="sm"
                            variant="light"
                            color={
                              canIRunResult.overall === "recommended"
                                ? "teal"
                                : canIRunResult.overall === "minimum"
                                  ? "yellow"
                                  : "red"
                            }
                            leftSection={
                              canIRunResult.overall === "below" ? (
                                <Circle size={10} />
                              ) : (
                                <CheckCircle2 size={12} />
                              )
                            }
                          >
                            {canIRunResult.overall === "recommended"
                              ? "Can Run: Meets Recommended"
                              : canIRunResult.overall === "minimum"
                                ? "Can Run: Meets Minimum"
                                : "Below Minimum Specs"}
                          </Badge>
                        )}
                      </Group>

                      {canIRunResult && canIRunResult.checks.length > 0 && (
                        <Paper
                          p="sm"
                          mb="sm"
                          bg="var(--mantine-color-default)"
                          radius="md"
                          style={{
                            border: `1px solid ${
                              canIRunResult.overall === "recommended"
                                ? "rgba(18, 184, 134, 0.35)"
                                : canIRunResult.overall === "minimum"
                                  ? "rgba(250, 176, 5, 0.35)"
                                  : canIRunResult.overall === "below"
                                    ? "rgba(250, 82, 82, 0.35)"
                                    : "var(--mantine-color-default-border)"
                            }`,
                          }}
                        >
                          <Stack gap={6}>
                            <Text size="10px" tt="uppercase" fw={700} c="dimmed">
                              Can I Run It? (Your PC vs Game Specs)
                            </Text>
                            {canIRunResult.checks.map((item) => (
                              <Group
                                key={item.label}
                                justify="space-between"
                                align="center"
                                wrap="wrap"
                                gap="xs"
                                style={{
                                  padding: "4px 8px",
                                  borderRadius: "var(--mantine-radius-sm)",
                                  backgroundColor: "rgba(255, 255, 255, 0.02)",
                                }}
                              >
                                <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
                                  <Badge
                                    size="xs"
                                    variant="dot"
                                    color={
                                      item.status === "pass_rec"
                                        ? "teal"
                                        : item.status === "pass_min"
                                          ? "yellow"
                                          : item.status === "fail"
                                            ? "red"
                                            : "gray"
                                    }
                                    style={{ flexShrink: 0 }}
                                  >
                                    {item.label}
                                  </Badge>
                                  <Text size="xs" fw={600} lineClamp={1}>
                                    {item.yourSpec}
                                  </Text>
                                </Group>
                                {(item.minSpec || item.recSpec) && (
                                  <Text size="11px" c="dimmed" lineClamp={1}>
                                    {item.minSpec ? `Min: ${item.minSpec}` : ""}
                                    {item.minSpec && item.recSpec ? " · " : ""}
                                    {item.recSpec ? `Rec: ${item.recSpec}` : ""}
                                  </Text>
                                )}
                              </Group>
                            ))}
                          </Stack>
                        </Paper>
                      )}
                      {effectiveRequirements &&
                      (effectiveRequirements.minimum ||
                        effectiveRequirements.recommended) ? (
                        <SimpleGrid
                          cols={{
                            base: 1,
                            sm:
                              effectiveRequirements.minimum &&
                              effectiveRequirements.recommended
                                ? 2
                                : 1,
                          }}
                          spacing="sm"
                        >
                          {effectiveRequirements.minimum && (
                            <Paper
                              p="md"
                              bg="var(--mantine-color-default)"
                              radius="md"
                              style={{
                                border: "1px solid var(--mantine-color-default-border)",
                              }}
                            >
                              <Title order={6} c="dimmed" mb="xs" tt="uppercase">
                                Minimum
                              </Title>
                              <Text
                                size="xs"
                                style={{
                                  whiteSpace: "pre-line",
                                  lineHeight: 1.5,
                                  opacity: 0.9,
                                }}
                              >
                                {effectiveRequirements.minimum}
                              </Text>
                            </Paper>
                          )}
                          {effectiveRequirements.recommended && (
                            <Paper
                              p="md"
                              bg="var(--mantine-color-default)"
                              radius="md"
                              style={{
                                border: "1px solid var(--mantine-color-default-border)",
                              }}
                            >
                              <Title order={6} c="teal.4" mb="xs" tt="uppercase">
                                Recommended
                              </Title>
                              <Text
                                size="xs"
                                style={{
                                  whiteSpace: "pre-line",
                                  lineHeight: 1.5,
                                  opacity: 0.9,
                                }}
                              >
                                {effectiveRequirements.recommended}
                              </Text>
                            </Paper>
                          )}
                        </SimpleGrid>
                      ) : (
                        <Paper
                          p="md"
                          bg="var(--mantine-color-default)"
                          radius="md"
                          style={{
                            border: "1px dashed var(--mantine-color-default-border)",
                          }}
                        >
                          <Text size="xs" c="dimmed">
                            System requirements are not available for this release yet.
                          </Text>
                        </Paper>
                      )}
                    </Box>
                  </Stack>
              </Box>

              {/* SECTION 3: Screenshots Gallery */}
              {post.screenshots.length > 0 && (
                <Box>
                  <Group gap="xs" mb="sm">
                    <ImageIcon size={16} color={`var(--mantine-color-${accentColor}-4)`} />
                    <Title order={5} className="heading-font">
                      Screenshots
                    </Title>
                    <Badge size="xs" variant="light" color={accentColor}>
                      {post.screenshots.length}
                    </Badge>
                  </Group>
                  <Box>
                  {(() => {
                    const allScreenshots = post.screenshots || [];
                    const gifScreenshots = allScreenshots.filter(
                      (s) => s && /\.gif(?:\?.*)?$/i.test(s),
                    );
                    const staticScreenshots = allScreenshots.filter(
                      (s) => s && !/\.gif(?:\?.*)?$/i.test(s),
                    );
                    const sortedScreenshots = [
                      ...gifScreenshots,
                      ...staticScreenshots,
                    ];

                    return (
                      <SimpleGrid
                        cols={{ base: 2, sm: 3 }}
                        spacing="sm"
                        pr="xs"
                      >
                        {sortedScreenshots.map((src, idx) => {
                          const isGif = /\.gif(?:\?.*)?$/i.test(src);
                          const thumbUrl = getRiotpixels240pUrl(src);
                          return (
                            <Box
                              key={idx}
                              onClick={() => {
                                setSelectedScreenshotIndex(idx);
                                setIsLightboxOpen(true);
                              }}
                              style={{
                                position: "relative",
                                borderRadius: "8px",
                                overflow: "hidden",
                                border: isGif
                                  ? "1px solid var(--mantine-color-grape-6)"
                                  : "1px solid var(--mantine-color-default-border)",
                                cursor: "pointer",
                                transition: "all 150ms ease",
                                contentVisibility: "auto" as any,
                                containIntrinsicSize: "200px 130px",
                              }}
                            >
                              <Image
                                src={thumbUrl}
                                radius="md"
                                h={130}
                                loading="lazy"
                                decoding="async"
                                fallbackSrc="https://placehold.co/300x180/1a1b1e/909296?text=Screenshot"
                                style={{ objectFit: "cover" }}
                              />
                              {isGif && (
                                <Badge
                                  size="xs"
                                  color="grape"
                                  variant="filled"
                                  style={{
                                    position: "absolute",
                                    top: 6,
                                    left: 6,
                                    zIndex: 2,
                                    pointerEvents: "none",
                                    boxShadow: "0 2px 8px rgba(0,0,0,0.5)",
                                  }}
                                >
                                  GIF
                                </Badge>
                              )}
                              <Box
                                style={{
                                  position: "absolute",
                                  bottom: 6,
                                  right: 6,
                                  backgroundColor: "rgba(0, 0, 0, 0.7)",
                                  padding: "4px",
                                  borderRadius: "4px",
                                  display: "flex",
                                  alignItems: "center",
                                }}
                              >
                                <Maximize2 size={12} color="#ffffff" />
                              </Box>
                            </Box>
                          );
                        })}
                      </SimpleGrid>
                    );
                  })()}
                  </Box>
                </Box>
              )}

              {/* SECTION 4: Videos & Trailers */}
              {post.videos.length > 0 && (
                <Box>
                  <Group gap="xs" mb="sm">
                    <Film size={16} color={`var(--mantine-color-${accentColor}-4)`} />
                    <Title order={5} className="heading-font">
                      Trailers
                    </Title>
                    <Badge size="xs" variant="light" color={accentColor}>
                      {post.videos.length}
                    </Badge>
                  </Group>
                  <Stack gap="md">
                    {post.videos.length > 0 ? (
                      <>
                        {/* Currently Selected Active Video Player */}
                        {(() => {
                          const currentVidUrl =
                            post.videos[activeVideoIndex] || post.videos[0];
                          const embedUrl = getYoutubeEmbedUrl(currentVidUrl);

                          return (
                            <Paper
                              p="xs"
                              bg="var(--mantine-color-default)"
                              radius="md"
                              style={{
                                border: "1px solid var(--mantine-color-blue-6)",
                              }}
                            >
                              {embedUrl ? (
                                <Box
                                  style={{
                                    position: "relative",
                                    paddingTop: "56.25%",
                                    borderRadius: "8px",
                                    overflow: "hidden",
                                  }}
                                >
                                  <iframe
                                    src={embedUrl}
                                    title={`Trailer ${activeVideoIndex + 1}`}
                                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                    allowFullScreen
                                    style={{
                                      position: "absolute",
                                      top: 0,
                                      left: 0,
                                      width: "100%",
                                      height: "100%",
                                      border: "none",
                                    }}
                                  />
                                </Box>
                              ) : (
                                <Box
                                  style={{
                                    position: "relative",
                                    paddingTop: "56.25%",
                                    borderRadius: "8px",
                                    overflow: "hidden",
                                    backgroundColor: "#000000",
                                  }}
                                >
                                  <video
                                    src={currentVidUrl}
                                    controls
                                    playsInline
                                    style={{
                                      position: "absolute",
                                      top: 0,
                                      left: 0,
                                      width: "100%",
                                      height: "100%",
                                      objectFit: "contain",
                                    }}
                                  />
                                </Box>
                              )}
                            </Paper>
                          );
                        })()}

                        {/* Video Selector Buttons */}
                        {post.videos.length > 1 && (
                          <Group gap="xs" wrap="wrap">
                            {post.videos.map((_vid, idx) => (
                              <Button
                                key={idx}
                                size="xs"
                                radius="md"
                                variant={
                                  activeVideoIndex === idx
                                    ? "filled"
                                    : "outline"
                                }
                                color={post.source === "steamrip" ? "cyan" : "blue"}
                                leftSection={<Play size={12} />}
                                onClick={() => setActiveVideoIndex(idx)}
                                style={{ cursor: "pointer" }}
                              >
                                Video #{idx + 1}
                              </Button>
                            ))}
                          </Group>
                        )}
                      </>
                    ) : (
                      <Paper
                        p="xl"
                        bg="var(--mantine-color-default)"
                        radius="md"
                        style={{
                          textAlign: "center",
                          border: "1px dashed var(--mantine-color-default-border)",
                        }}
                      >
                        <Text size="xs" c="dimmed">
                          No video trailers available for this repack post.
                        </Text>
                      </Paper>
                    )}
                  </Stack>
                </Box>
              )}

              {/* SECTION 1: Download Mirrors (Collapsible) */}
              <Box ref={mirrorsSectionRef}>
                <UnstyledButton
                  onClick={() => setMirrorsOpen((v) => !v)}
                  w="100%"
                  style={{
                    padding: "10px 14px",
                    borderRadius: "var(--mantine-radius-md)",
                    backgroundColor: "var(--mantine-color-default)",
                    border: "1px solid var(--mantine-color-default-border)",
                    cursor: "pointer",
                  }}
                >
                  <Group justify="space-between" align="center" w="100%">
                    <Group gap="xs">
                      <Download size={16} color={`var(--mantine-color-${accentColor}-4)`} />
                      <Title order={5} className="heading-font">
                        Download Mirrors
                      </Title>
                      <Badge size="xs" variant="light" color={accentColor}>
                        {effectiveMirrorGroups.reduce((acc, g) => acc + g.links.length, 0)}
                      </Badge>
                    </Group>
                    <Group gap={6}>
                      <Text size="xs" c="dimmed">
                        {mirrorsOpen ? "Hide" : "Show"}
                      </Text>
                      {mirrorsOpen ? (
                        <ChevronDown size={16} color="var(--mantine-color-dimmed)" />
                      ) : (
                        <ChevronRight size={16} color="var(--mantine-color-dimmed)" />
                      )}
                    </Group>
                  </Group>
                </UnstyledButton>
                <Collapse expanded={mirrorsOpen}>
                  <Stack gap="md" mt="sm">
                    {effectiveMirrorGroups.length > 0 ? (
                      effectiveMirrorGroups.map((group, idx) => {
                        const isMagnetGroup = group.category
                          .toLowerCase()
                          .includes("magnet");

                        if (isMagnetGroup) {
                          // Magnet links — flat display as before
                          return (
                            <Paper
                              key={idx}
                              p="md"
                              bg="var(--mantine-color-default)"
                              radius="md"
                              style={{
                                border: "1px solid var(--mantine-color-blue-6)",
                              }}
                            >
                              <Group justify="space-between" align="center" mb="sm">
                                <Group gap="xs">
                                  <Sparkles size={16} color="var(--mantine-color-blue-4)" />
                                  <Text size="sm" fw={700} c="blue.4" className="heading-font">
                                    {group.category}
                                  </Text>
                                </Group>
                                <Badge size="xs" variant="light" color="blue">
                                  {group.links.length} {group.links.length === 1 ? "Link" : "Torrents"}
                                </Badge>
                              </Group>

                              <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
                                {group.links.map((link, lIdx) => {
                                  const isMagnet = link.url.startsWith("magnet:");
                                  return (
                                    <Group key={lIdx} gap={4} wrap="nowrap">
                                      <Button
                                        onClick={() => openInBrowser(link.url)}
                                        variant={isMagnet ? "filled" : "light"}
                                        color={post.source === "steamrip" ? "cyan" : "blue"}
                                        size="xs"
                                        radius="md"
                                        justify="space-between"
                                        rightSection={<ExternalLink size={12} />}
                                        style={{ flex: 1, cursor: "pointer", minWidth: 0 }}
                                      >
                                        <Text size="xs" truncate style={{ maxWidth: "100%" }}>
                                          {isMagnet ? `⚡ ${link.name || "Launch Magnet"}` : link.name}
                                        </Text>
                                      </Button>

                                      {isMagnet && (
                                        <>
                                          <Tooltip label="Download in-app (Torrent Manager)" withArrow position="top">
                                            <ActionIcon
                                              color={post.source === "steamrip" ? "cyan" : "blue"}
                                              variant="light"
                                              size="md"
                                              onClick={() => {
                                                if (onOpenTorrentDownload) {
                                                  onOpenTorrentDownload(link.url, post.title, post.coverUrl, post.repackSize);
                                                }
                                              }}
                                              radius="md"
                                              aria-label="Download in-app"
                                              style={{ cursor: "pointer" }}
                                            >
                                              <DownloadCloud size={14} />
                                            </ActionIcon>
                                          </Tooltip>

                                          <CopyButton value={link.url} timeout={2000}>
                                            {({ copied, copy }) => (
                                              <Tooltip label={copied ? "Copied Magnet!" : "Copy Magnet URL"} withArrow position="top">
                                                <ActionIcon
                                                  color={copied ? "teal" : "gray"}
                                                  variant="subtle"
                                                  size="md"
                                                  onClick={copy}
                                                  radius="md"
                                                  aria-label="Copy Magnet URL"
                                                  style={{ cursor: "pointer" }}
                                                >
                                                  {copied ? <Check size={14} /> : <Copy size={14} />}
                                                </ActionIcon>
                                              </Tooltip>
                                            )}
                                          </CopyButton>
                                        </>
                                      )}
                                    </Group>
                                  );
                                })}
                              </SimpleGrid>
                            </Paper>
                          );
                        }

                        // Non-magnet group — group links by hoster with collapsible sections
                        const linksByHoster = group.links.reduce<Record<string, typeof group.links>>((acc, link) => {
                          if (isMediaOrBadDownloadUrl(link.url)) {return acc;}
                          const hoster = getHosterName(link.url, link.name);
                          if (!hoster) {return acc;}
                          if (!acc[hoster]) {acc[hoster] = [];}
                          acc[hoster].push(link);
                          return acc;
                        }, {});
                        const hosters = Object.entries(linksByHoster).sort((a, b) => b[1].length - a[1].length);

                        return (
                          <Paper
                            key={idx}
                            p="md"
                            bg="var(--mantine-color-default)"
                            radius="md"
                            style={{ border: "1px solid var(--mantine-color-default-border)" }}
                          >
                            <Group justify="space-between" align="center" mb="sm">
                              <Group gap="xs">
                                <Download size={16} color="var(--mantine-color-blue-4)" />
                                <Text size="sm" fw={700} c="blue.5" className="heading-font">
                                  {group.category}
                                </Text>
                              </Group>
                              <Badge size="xs" variant="light" color="gray">
                                {group.links.length} {group.links.length === 1 ? "Link" : "Links"} · {hosters.length} Hosters
                              </Badge>
                            </Group>

                            <Stack gap={4}>
                              {hosters.map(([hoster, links]) => (
                                <HosterAccordion
                                  key={hoster}
                                  hoster={hoster}
                                  links={links}
                                  onOpenTorrentDownload={onOpenTorrentDownload}
                                  postTitle={post.title}
                                  postCoverUrl={post.coverUrl}
                                  postRepackSize={post.repackSize}
                                  postUrl={post.url}
                                />
                              ))}
                            </Stack>
                          </Paper>
                        );
                      })
                    ) : (
                      <Paper
                        p="xl"
                        bg="var(--mantine-color-default)"
                        radius="md"
                        style={{
                          textAlign: "center",
                          border: "1px dashed var(--mantine-color-default-border)",
                        }}
                      >
                        <Text size="sm" c="dimmed" mb="xs">
                          {post.id.startsWith("igdb-")
                            ? "No catalog download mirrors found for this IGDB game."
                            : "No direct mirror links extracted automatically."}
                        </Text>
                        <Button
                          onClick={() => openInBrowser(post.url)}
                          variant="light"
                          color={
                            post.id.startsWith("igdb-")
                              ? "yellow"
                              : post.source === "steamrip"
                                ? "cyan"
                                : "blue"
                          }
                          size="xs"
                          radius="md"
                          rightSection={<ExternalLink size={13} />}
                          style={{ cursor: "pointer" }}
                        >
                          {post.id.startsWith("igdb-")
                            ? "View Game on IGDB"
                            : post.source === "steamrip"
                              ? "View Mirrors on Official SteamRip Site"
                              : "View Mirrors on Official FitGirl Site"}
                        </Button>
                      </Paper>
                    )}
                  </Stack>
                </Collapse>
              </Box>

              {/* SECTION 2: Game Updates & Patches */}
              {post.gameUpdates.length > 0 && (
                <Box>
                  <Group gap="xs" mb="sm">
                    <FileCode size={16} color="var(--mantine-color-teal-4)" />
                    <Title order={5} className="heading-font">
                      Updates &amp; Patches
                    </Title>
                    <Badge size="xs" variant="light" color="teal">
                      {post.gameUpdates.length}
                    </Badge>
                  </Group>
                  <Stack gap="sm">
                    {post.gameUpdates.length > 0 ? (
                      post.gameUpdates.map((update, idx) => (
                        <Paper
                          key={idx}
                          p="md"
                          bg="var(--mantine-color-default)"
                          radius="md"
                          style={{
                            border: "1px solid var(--mantine-color-teal-6)",
                          }}
                        >
                          <Stack gap="xs">
                            <Group
                              justify="space-between"
                              align="center"
                              wrap="wrap"
                              gap="xs"
                            >
                              <Group gap="xs">
                                <FileCode
                                  size={16}
                                  color="var(--mantine-color-teal-5)"
                                />
                                <Text
                                  size="xs"
                                  fw={700}
                                  c="teal.4"
                                  className="heading-font"
                                >
                                  {update.title}
                                </Text>
                              </Group>

                              <Button
                                onClick={() => openInBrowser(update.url)}
                                size="xs"
                                color="teal"
                                radius="md"
                                variant="filled"
                                rightSection={<ExternalLink size={13} />}
                                style={{ cursor: "pointer" }}
                              >
                                Download Patch / Update
                              </Button>
                            </Group>

                            {update.notes && (
                              <Paper
                                p="xs"
                                bg="var(--mantine-color-body)"
                                radius="sm"
                                style={{
                                  borderLeft:
                                    "3px solid var(--mantine-color-teal-5)",
                                  borderTop: "1px solid var(--mantine-color-default-border)",
                                  borderRight: "1px solid var(--mantine-color-default-border)",
                                  borderBottom: "1px solid var(--mantine-color-default-border)",
                                }}
                              >
                                <Text
                                  size="xs"
                                  c="dimmed"
                                  style={{
                                    whiteSpace: "pre-line",
                                    lineHeight: 1.45,
                                  }}
                                >
                                  {update.notes}
                                </Text>
                              </Paper>
                            )}
                          </Stack>
                        </Paper>
                      ))
                    ) : (
                      <Paper
                        p="xl"
                        bg="var(--mantine-color-default)"
                        radius="md"
                        style={{
                          textAlign: "center",
                          border: "1px dashed var(--mantine-color-default-border)",
                        }}
                      >
                        <Text size="xs" c="dimmed">
                          No separate update patches or standalone converters
                          reported for this repack yet.
                        </Text>
                      </Paper>
                    )}
                  </Stack>
                </Box>
              )}

              {/* SECTION 6: Steam Achievements */}
              {post.achievements && post.achievements.length > 0 && (
                <Box>
                  <Group gap="xs" mb="sm">
                    <Trophy size={16} color="var(--mantine-color-yellow-4)" />
                    <Title order={5} className="heading-font">
                      Achievements
                    </Title>
                    <Badge size="xs" variant="light" color="yellow">
                      {post.achievements.length}
                    </Badge>
                  </Group>
                  <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
                    {post.achievements.map((ach, idx) => (
                      <Paper
                        key={ach.name || idx}
                        p="sm"
                        bg="var(--mantine-color-default)"
                        radius="md"
                        style={{
                          border: "1px solid var(--mantine-color-default-border)",
                        }}
                      >
                        <Group gap="sm" align="flex-start" wrap="nowrap">
                          <AchievementIcon icon={ach.icon} icongray={ach.icongray} />
                          <Stack gap={2} style={{ minWidth: 0, flex: 1 }}>
                            <Group gap={6} justify="space-between" wrap="nowrap">
                              <Text size="xs" fw={700} lineClamp={1}>
                                {ach.displayName}
                              </Text>
                              {ach.hidden && (
                                <Badge size="xs" variant="light" color="gray" style={{ flexShrink: 0 }}>
                                  Hidden
                                </Badge>
                              )}
                            </Group>
                            {ach.description && (
                              <Text size="xs" c="dimmed" style={{ lineHeight: 1.35 }}>
                                {ach.description}
                              </Text>
                            )}
                          </Stack>
                        </Group>
                      </Paper>
                    ))}
                  </SimpleGrid>
                </Box>
              )}

              {/* SECTION 7: Community Ratings & Chat */}
              <Box pb="md">
                <Group gap="xs" mb="sm">
                  <Info size={16} color={`var(--mantine-color-${accentColor}-4)`} />
                  <Title order={5} className="heading-font">
                    Ratings &amp; Comments
                  </Title>
                </Group>
                <GameRatingsChatSection
                  gameKey={`${post.source || "fitgirl"}:${post.id}`}
                  gameTitle={post.title}
                />
              </Box>
            </Stack>
          </Box>
        </Box>
      </Drawer>

      {/* Lightbox Screenshot Modal */}
      <ImageLightboxModal
        opened={isLightboxOpen}
        onClose={() => setIsLightboxOpen(false)}
        images={sortedScreenshots}
        initialIndex={selectedScreenshotIndex}
        title={cleanGameTitle(post.title)}
      />
    </>
  );
};
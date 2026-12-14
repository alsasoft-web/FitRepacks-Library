"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import {
  Drawer,
  Modal,
  Popover,
  Checkbox,
  Divider,
  SimpleGrid,
  Paper,
  Title,
  Text,
  Stack,
  Group,
  Avatar,
  Badge,
  Button,
  TextInput,
  Tabs,
  ScrollArea,
  Select,
  Textarea,
  Center,
  Loader,
  Alert,
  ActionIcon,
  Tooltip,
  Menu,
} from "@mantine/core";
import {
  MessageSquare,
  Users,
  UserPlus,
  Shield,
  Send,
  Search,
  Check,
  X,
  Gamepad2,
  UserMinus,
  LogIn,
  Smile,
  Plus,
  Trash2,
  AtSign,
  ChevronDown,
  Globe,
} from "lucide-react";
import { useAuthStore, type UserProfile, type VisibilityLevel } from "../../lib/authStore";
import {
  fetchChatMessages,
  fetchFriendGroups,
  fetchFriendsBundle,
  createFriendGroup,
  deleteFriendGroup,
  getDmChannelId,
  removeFriend,
  respondFriendRequest,
  searchUsers,
  sendChatMessage,
  sendFriendRequest,
  subscribeToChatChannel,
  type ChatMessage,
  type FriendEntry,
  type FriendGroup,
} from "../../lib/socialApi";
import { AuthModal } from "../auth/AuthModal";
import { AvatarEditorModal } from "../auth/AvatarEditorModal";

const EMOJI_LIST = [
  "😀", "😂", "😍", "😎", "🥳", "😭", "😡", "🤯",
  "🔥", "🎮", "🏆", "💀", "❤️", "👍", "👎", "🎉",
  "🚀", "👀", "🤝", "💯", "⚡", "✨", "💎", "🛡️",
  "⚔️", "🎯", "👑", "🙏", "🤔", "😴", "👾", "🕹️",
];

interface SocialViewProps {
  initialSidePanel?: "friends" | "find" | "privacy" | null;
  sidePanelTrigger?: number;
}

export function SocialView({ initialSidePanel = null, sidePanelTrigger = 0 }: SocialViewProps) {
  const { user, updateProfile } = useAuthStore();
  const [authOpen, setAuthOpen] = useState(false);

  const [friends, setFriends] = useState<FriendEntry[]>([]);
  const [incoming, setIncoming] = useState<FriendEntry[]>([]);
  const [outgoing, setOutgoing] = useState<FriendEntry[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<UserProfile[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [loadingSocial, setLoadingSocial] = useState(false);

  const [activeDmUser, setActiveDmUser] = useState<UserProfile | null>(null);
  const [activeGroup, setActiveGroup] = useState<FriendGroup | null>(null);
  const [groups, setGroups] = useState<FriendGroup[]>([]);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [sending, setSending] = useState(false);

  const [displayName, setDisplayName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [bio, setBio] = useState("");
  const [onlineVis, setOnlineVis] = useState<VisibilityLevel>("friends");
  const [playingVis, setPlayingVis] = useState<VisibilityLevel>("friends");
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [privacySaved, setPrivacySaved] = useState(false);
  const [privacyError, setPrivacyError] = useState<string | null>(null);
  const [avatarEditorOpen, setAvatarEditorOpen] = useState(false);
  const [sidePanel, setSidePanel] = useState<"friends" | "find" | "privacy" | null>(initialSidePanel);

  useEffect(() => {
    setSidePanel(initialSidePanel);
  }, [initialSidePanel, sidePanelTrigger]);

  useEffect(() => {
    if (user) {
      setDisplayName(user.display_name || "");
      setAvatarUrl(user.avatar_url || "");
      setBio(user.bio || "");
      setOnlineVis(user.online_visibility || "friends");
      setPlayingVis(user.playing_visibility || "friends");
    }
  }, [user]);

  const loadFriends = useCallback(async () => {
    if (!user) return;
    setLoadingSocial(true);
    try {
      const [bundle, groupList] = await Promise.all([
        fetchFriendsBundle(),
        fetchFriendGroups().catch(() => []),
      ]);
      setFriends(bundle.friends || []);
      setIncoming(bundle.incoming || []);
      setOutgoing(bundle.outgoing || []);
      setGroups(groupList || []);
    } catch (_) {
    } finally {
      setLoadingSocial(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    loadFriends();
    const interval = setInterval(loadFriends, 20000);
    return () => clearInterval(interval);
  }, [user, loadFriends]);

  const activeChannelId = activeGroup
    ? `group:${activeGroup.id}`
    : activeDmUser && user
      ? getDmChannelId(user.id, activeDmUser.id)
      : "global";

  useEffect(() => {
    if (!user) return;
    let unsub: (() => void) | null = null;
    fetchChatMessages(activeChannelId, 60)
      .then(setMessages)
      .catch(() => setMessages([]));

    subscribeToChatChannel(activeChannelId, (msg) => {
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    })
      .then((fn) => {
        unsub = fn;
      })
      .catch(() => {});

    return () => {
      if (unsub) unsub();
    };
  }, [user, activeChannelId]);

  const handleSearchUsers = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setHasSearched(false);
      return;
    }
    try {
      const items = await searchUsers(q);
      setSearchResults(items.filter((u) => u.id !== user?.id));
      setHasSearched(true);
    } catch (_) {}
  };

  const mentionMatch = chatInput.match(/@([a-zA-Z0-9_]*)$/);
  const mentionQuery = mentionMatch ? mentionMatch[1].toLowerCase() : null;

  const mentionCandidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const map = new Map<string, { username: string; display: string; avatar: string }>();
    for (const f of friends) {
      const uname = f.user.username || f.user.display_name;
      if (uname) {
        map.set(uname.toLowerCase(), {
          username: uname,
          display: f.user.display_name || uname,
          avatar: f.user.avatar_url || "",
        });
      }
    }
    for (const m of messages) {
      if (m.sender !== user?.id && m.sender_name) {
        const key = m.sender_name.replace(/\s+/g, "_").toLowerCase();
        if (!map.has(key)) {
          map.set(key, {
            username: m.sender_name,
            display: m.sender_name,
            avatar: m.sender_avatar || "",
          });
        }
      }
    }
    return Array.from(map.values())
      .filter(
        (c) =>
          c.username.toLowerCase().includes(mentionQuery) ||
          c.display.toLowerCase().includes(mentionQuery),
      )
      .slice(0, 6);
  }, [mentionQuery, friends, messages, user?.id]);

  const handleInsertMention = (username: string) => {
    setChatInput((prev) => prev.replace(/@([a-zA-Z0-9_]*)$/, `@${username} `));
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !newGroupName.trim()) return;
    setCreatingGroup(true);
    try {
      const created = await createFriendGroup(user.id, newGroupName, selectedMemberIds);
      setGroups((prev) => [created, ...prev]);
      setNewGroupName("");
      setSelectedMemberIds([]);
      setCreateGroupOpen(false);
      setActiveDmUser(null);
      setActiveGroup(created);
      setSidePanel(null);
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !chatInput.trim()) return;
    setSending(true);
    try {
      const msg = await sendChatMessage({
        senderId: user.id,
        senderName: user.display_name || user.username,
        senderAvatar: user.avatar_url || "",
        channelType: activeGroup ? "group" : activeDmUser ? "dm" : "global",
        channelId: activeChannelId,
        recipientId: activeDmUser?.id,
        content: chatInput,
      });
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      setChatInput("");
    } finally {
      setSending(false);
    }
  };

  const handleSavePrivacy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingPrivacy(true);
    setPrivacySaved(false);
    setPrivacyError(null);
    try {
      await updateProfile({
        display_name: displayName,
        avatar_url: avatarUrl,
        bio,
        online_visibility: onlineVis,
        playing_visibility: playingVis,
      });
      setPrivacySaved(true);
    } catch (err: any) {
      setPrivacyError(err?.message || "Failed to save privacy & profile settings.");
    } finally {
      setSavingPrivacy(false);
    }
  };

  const renderPresenceBadge = (u: UserProfile) => {
    if (u.online_hidden) {
      return <Badge size="xs" color="gray" variant="dot">Status Hidden</Badge>;
    }
    if (!u.is_online) {
      return <Badge size="xs" color="gray" variant="outline">Offline</Badge>;
    }
    if (!u.playing_hidden && u.current_game_title) {
      return (
        <Badge size="xs" color="teal" variant="light" leftSection={<Gamepad2 size={11} />}>
          Playing {u.current_game_title}
        </Badge>
      );
    }
    return <Badge size="xs" color="teal" variant="dot">Online</Badge>;
  };

  if (!user) {
    return (
      <>
        <Paper p="xl" radius="lg" ta="center" maw={500} mx="auto" mt={60} withBorder>
          <Stack align="center" gap="md">
            <Users size={42} color="#00adb5" />
            <Title order={3}>Friends, Live Status &amp; Community Chat</Title>
            <Text size="sm" c="dimmed">
              Sign in with your FitRepacks account to sync your library with the website, add friends,
              see what they are playing, chat, and manage your online &amp; playing privacy.
            </Text>
            <Button color="brandCyan" leftSection={<LogIn size={16} />} onClick={() => setAuthOpen(true)}>
              Sign In or Create Account
            </Button>
          </Stack>
        </Paper>
        <AuthModal opened={authOpen} onClose={() => setAuthOpen(false)} />
      </>
    );
  }

  return (
    <>
    <Stack gap="sm" style={{ flex: 1, minHeight: 0, height: "100%" }}>
      <Group justify="space-between" wrap="wrap" gap="xs">
        <Group gap="xs">
          <Menu shadow="md" width={280} position="bottom-start" zIndex={350}>
            <Menu.Target>
              <Button
                variant="subtle"
                color="gray"
                size="sm"
                px={8}
                leftSection={
                  activeGroup ? (
                    <Users size={16} color="#00adb5" />
                  ) : activeDmUser ? (
                    <Avatar
                      src={activeDmUser.avatar_url || undefined}
                      size={18}
                      radius="xl"
                      color="brandCyan"
                    >
                      {(activeDmUser.display_name || activeDmUser.username || "P")[0].toUpperCase()}
                    </Avatar>
                  ) : (
                    <Globe size={16} color="#00adb5" />
                  )
                }
                rightSection={<ChevronDown size={14} />}
                styles={{
                  label: {
                    fontWeight: 700,
                    fontSize: 15,
                    color: "var(--mantine-color-text)",
                    maxWidth: 200,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  },
                }}
              >
                {activeGroup
                  ? `Group: ${activeGroup.name}`
                  : activeDmUser
                    ? activeDmUser.display_name || activeDmUser.username
                    : "Global Community Chat"}
              </Button>
            </Menu.Target>

            <Menu.Dropdown>
              <ScrollArea.Autosize mah={360} type="auto">
                <Menu.Label>Public</Menu.Label>
                <Menu.Item
                  leftSection={<Globe size={15} color="#00adb5" />}
                  rightSection={
                    !activeGroup && !activeDmUser ? <Check size={14} color="#00adb5" /> : null
                  }
                  onClick={() => {
                    setActiveDmUser(null);
                    setActiveGroup(null);
                  }}
                >
                  Global Community Chat
                </Menu.Item>

                <Menu.Divider />
                <Menu.Label>Friend Groups ({groups.length})</Menu.Label>
                {groups.map((grp) => (
                  <Menu.Item
                    key={grp.id}
                    leftSection={<Users size={15} />}
                    rightSection={
                      activeGroup?.id === grp.id ? (
                        <Check size={14} color="#00adb5" />
                      ) : (
                        <Text size="xs" c="dimmed">
                          {grp.members.length}
                        </Text>
                      )
                    }
                    onClick={() => {
                      setActiveDmUser(null);
                      setActiveGroup(grp);
                    }}
                  >
                    {grp.name}
                  </Menu.Item>
                ))}
                <Menu.Item
                  leftSection={<Plus size={14} />}
                  color="brandCyan"
                  onClick={() => setCreateGroupOpen(true)}
                >
                  New Group
                </Menu.Item>

                <Menu.Divider />
                <Menu.Label>Direct Messages ({friends.length})</Menu.Label>
                {friends.length === 0 ? (
                  <Menu.Item
                    leftSection={<UserPlus size={14} />}
                    c="dimmed"
                    onClick={() => setSidePanel("find")}
                  >
                    No friends yet — Find players
                  </Menu.Item>
                ) : (
                  friends.map((f) => (
                    <Menu.Item
                      key={f.friendshipId}
                      leftSection={
                        <Avatar
                          src={f.user.avatar_url || undefined}
                          size={20}
                          radius="xl"
                          color="brandCyan"
                        >
                          {(f.user.display_name || f.user.username || "P")[0].toUpperCase()}
                        </Avatar>
                      }
                      rightSection={
                        activeDmUser?.id === f.user.id ? (
                          <Check size={14} color="#00adb5" />
                        ) : f.user.is_online && !f.user.online_hidden ? (
                          <Badge size="xs" color="teal" variant="dot">
                            Online
                          </Badge>
                        ) : null
                      }
                      onClick={() => {
                        setActiveGroup(null);
                        setActiveDmUser(f.user);
                      }}
                    >
                      {f.user.display_name || f.user.username}
                    </Menu.Item>
                  ))
                )}
              </ScrollArea.Autosize>
            </Menu.Dropdown>
          </Menu>

          {(activeDmUser || activeGroup) && (
            <Button
              size="compact-xs"
              variant="subtle"
              color="gray"
              onClick={() => {
                setActiveDmUser(null);
                setActiveGroup(null);
              }}
            >
              Global
            </Button>
          )}
        </Group>

        <Group gap={6}>
          <Button
            size="compact-xs"
            variant="light"
            color="brandCyan"
            leftSection={<Users size={13} />}
            onClick={() => setSidePanel("friends")}
          >
            Friends ({friends.length})
          </Button>
          <Button
            size="compact-xs"
            variant="light"
            color={incoming.length > 0 ? "teal" : "gray"}
            leftSection={<UserPlus size={13} />}
            onClick={() => setSidePanel("find")}
          >
            {incoming.length > 0 ? `Requests (${incoming.length})` : "Find"}
          </Button>
          <Button
            size="compact-xs"
            variant="light"
            color="gray"
            leftSection={<Shield size={13} />}
            onClick={() => setSidePanel("privacy")}
          >
            Privacy
          </Button>
        </Group>
      </Group>

      <ScrollArea p="sm" style={{ flex: 1, minHeight: 0, borderRadius: 8, border: "1px solid rgba(255,255,255,0.08)", backgroundColor: "rgba(15, 16, 20, 0.55)" }}>
              {messages.length === 0 ? (
                <Text size="sm" c="dimmed" ta="center" py="xl">
                  No messages yet. Start the conversation!
                </Text>
              ) : (
                <Stack gap="sm">
                  {messages.map((m) => {
                    const isOwn = m.sender === user.id;
                    return (
                      <Group
                        key={m.id}
                        align="flex-end"
                        justify={isOwn ? "flex-end" : "flex-start"}
                        gap="xs"
                        wrap="nowrap"
                      >
                        {!isOwn && (
                          <Avatar
                            src={m.sender_avatar || undefined}
                            size="sm"
                            radius="xl"
                            color="brandCyan"
                          >
                            {(m.sender_name || "P")[0].toUpperCase()}
                          </Avatar>
                        )}
                        <Stack
                          gap={3}
                          align={isOwn ? "flex-end" : "flex-start"}
                          style={{ maxWidth: "78%" }}
                        >
                          <Group gap={6} px={4}>
                            <Text size="xs" fw={700} c={isOwn ? "teal.4" : "brandCyan"}>
                              {m.sender_name}
                            </Text>
                            <Text size="10px" c="dimmed">
                              {new Date(m.created).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </Text>
                          </Group>
                          <Paper
                            px="sm"
                            py={7}
                            style={{
                              backgroundColor: isOwn
                                ? "rgba(0, 173, 181, 0.16)"
                                : "rgba(255, 255, 255, 0.06)",
                              border: isOwn
                                ? "1px solid rgba(0, 173, 181, 0.35)"
                                : "1px solid rgba(255, 255, 255, 0.09)",
                              borderRadius: isOwn
                                ? "14px 14px 4px 14px"
                                : "14px 14px 14px 4px",
                              wordBreak: "break-word",
                              whiteSpace: "pre-wrap",
                            }}
                          >
                            <Text size="sm">
                              {m.content.split(/(@[a-zA-Z0-9_]+)/g).map((part, i) =>
                                part.startsWith("@") ? (
                                  <Text
                                    key={i}
                                    span
                                    fw={700}
                                    c={
                                      user &&
                                      (part.slice(1).toLowerCase() === user.username.toLowerCase() ||
                                        part.slice(1).toLowerCase() === (user.display_name || "").toLowerCase())
                                        ? "yellow.4"
                                        : "brandCyan"
                                    }
                                    style={{
                                      backgroundColor: "rgba(0, 173, 181, 0.14)",
                                      padding: "1px 4px",
                                      borderRadius: 4,
                                    }}
                                  >
                                    {part}
                                  </Text>
                                ) : (
                                  <React.Fragment key={i}>{part}</React.Fragment>
                                ),
                              )}
                            </Text>
                          </Paper>
                        </Stack>
                        {isOwn && (
                          <Avatar
                            src={m.sender_avatar || undefined}
                            size="sm"
                            radius="xl"
                            color="teal"
                          >
                            {(m.sender_name || "P")[0].toUpperCase()}
                          </Avatar>
                        )}
                      </Group>
                    );
                  })}
                </Stack>
              )}
            </ScrollArea>

            <form onSubmit={handleSendChat} style={{ position: "relative" }}>
              {mentionCandidates.length > 0 && (
                <Paper
                  p={6}
                  radius="md"
                  withBorder
                  shadow="md"
                  style={{
                    position: "absolute",
                    bottom: "calc(100% + 6px)",
                    left: 0,
                    right: 0,
                    zIndex: 50,
                    backgroundColor: "#14161b",
                  }}
                >
                  <Stack gap={4}>
                    <Text size="10px" fw={700} c="dimmed" px={6}>
                      TAG PLAYER (@)
                    </Text>
                    {mentionCandidates.map((c) => (
                      <Button
                        key={c.username}
                        type="button"
                        variant="subtle"
                        color="gray"
                        size="xs"
                        justify="flex-start"
                        leftSection={
                          <Avatar src={c.avatar || undefined} size={18} radius="xl" color="brandCyan">
                            {c.display[0]?.toUpperCase()}
                          </Avatar>
                        }
                        onClick={() => handleInsertMention(c.username)}
                      >
                        {c.display} (@{c.username})
                      </Button>
                    ))}
                  </Stack>
                </Paper>
              )}

              <Group gap="xs" wrap="nowrap">
                <Popover opened={emojiOpen} onChange={setEmojiOpen} position="top-start" withinPortal={false}>
                  <Popover.Target>
                    <Tooltip label="Insert Emoji">
                      <ActionIcon
                        type="button"
                        variant="light"
                        color="gray"
                        size="lg"
                        onClick={() => setEmojiOpen((o) => !o)}
                      >
                        <Smile size={16} />
                      </ActionIcon>
                    </Tooltip>
                  </Popover.Target>
                  <Popover.Dropdown p="xs" style={{ backgroundColor: "#14161b", borderColor: "#23262d" }}>
                    <SimpleGrid cols={8} spacing={4}>
                      {EMOJI_LIST.map((em) => (
                        <ActionIcon
                          key={em}
                          type="button"
                          variant="subtle"
                          size="sm"
                          onClick={() => {
                            setChatInput((prev) => `${prev}${em}`);
                            setEmojiOpen(false);
                          }}
                        >
                          <span style={{ fontSize: 16 }}>{em}</span>
                        </ActionIcon>
                      ))}
                    </SimpleGrid>
                  </Popover.Dropdown>
                </Popover>

                <Tooltip label="Tag someone with @">
                  <ActionIcon
                    type="button"
                    variant="light"
                    color="gray"
                    size="lg"
                    onClick={() => setChatInput((prev) => (prev.endsWith("@") ? prev : `${prev}@`))}
                  >
                    <AtSign size={15} />
                  </ActionIcon>
                </Tooltip>

                <TextInput
                  placeholder={
                    activeGroup
                      ? `Message ${activeGroup.name}... (type @ to tag)`
                      : activeDmUser
                        ? `Message ${activeDmUser.display_name || activeDmUser.username}...`
                        : "Message Global Community... (type @ to tag)"
                  }
                  value={chatInput}
                  onChange={(e) => setChatInput(e.currentTarget.value)}
                  style={{ flex: 1 }}
                />
                <Button type="submit" color="brandCyan" loading={sending} leftSection={<Send size={14} />}>
                  Send
                </Button>
              </Group>
            </form>
          </Stack>

      <Drawer
        opened={Boolean(sidePanel)}
        onClose={() => setSidePanel(null)}
        position="right"
        size="min(420px, 92vw)"
        zIndex={300}
        title={
          <Text fw={700} size="sm">
            {sidePanel === "friends"
              ? `Friends (${friends.length})`
              : sidePanel === "find"
                ? "Find Players & Requests"
                : "Privacy & Profile"}
          </Text>
        }
        overlayProps={{ backgroundOpacity: 0.35, blur: 2 }}
      >
          <Tabs value={sidePanel || "friends"} onChange={(v) => setSidePanel(v as any)}>
            <Tabs.List mb="md" grow>
              <Tabs.Tab value="friends" leftSection={<Users size={14} />}>
                Friends ({friends.length})
              </Tabs.Tab>
              <Tabs.Tab value="find" leftSection={<UserPlus size={14} />}>
                Find ({incoming.length > 0 ? `${incoming.length} req` : "Add"})
              </Tabs.Tab>
              <Tabs.Tab value="privacy" leftSection={<Shield size={14} />}>
                Privacy
              </Tabs.Tab>
            </Tabs.List>

            <Tabs.Panel value="friends">
              <Stack gap="sm">
                <Group justify="space-between">
                  <Text size="xs" fw={700} tt="uppercase" c="brandCyan">
                    Friend Groups ({groups.length})
                  </Text>
                  <Button
                    size="compact-xs"
                    variant="light"
                    color="brandCyan"
                    leftSection={<Plus size={12} />}
                    onClick={() => setCreateGroupOpen(true)}
                  >
                    New Group
                  </Button>
                </Group>

                {groups.length > 0 && (
                  <Stack gap="xs">
                    {groups.map((grp) => (
                      <Paper
                        key={grp.id}
                        p="xs"
                        radius="md"
                        withBorder
                        style={{ cursor: "pointer" }}
                        onClick={() => {
                          setActiveDmUser(null);
                          setActiveGroup(grp);
                          setSidePanel(null);
                        }}
                      >
                        <Group justify="space-between" wrap="nowrap">
                          <div style={{ minWidth: 0 }}>
                            <Text size="sm" fw={600} truncate>
                              {grp.name}
                            </Text>
                            <Text size="xs" c="dimmed">
                              {grp.members.length} members
                            </Text>
                          </div>
                          <Group gap={4} wrap="nowrap">
                            <Tooltip label="Open Group Chat">
                              <ActionIcon
                                variant="light"
                                color="brandCyan"
                                onClick={() => {
                                  setActiveDmUser(null);
                                  setActiveGroup(grp);
                                  setSidePanel(null);
                                }}
                              >
                                <MessageSquare size={14} />
                              </ActionIcon>
                            </Tooltip>
                            {grp.owner === user.id && (
                              <Tooltip label="Delete Group">
                                <ActionIcon
                                  variant="subtle"
                                  color="red"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    deleteFriendGroup(grp.id).then(() => {
                                      if (activeGroup?.id === grp.id) setActiveGroup(null);
                                      loadFriends();
                                    });
                                  }}
                                >
                                  <Trash2 size={14} />
                                </ActionIcon>
                              </Tooltip>
                            )}
                          </Group>
                        </Group>
                      </Paper>
                    ))}
                  </Stack>
                )}

                <Divider label={`Friends (${friends.length})`} labelPosition="left" />

                {loadingSocial && friends.length === 0 ? (
                  <Center py="xl">
                    <Loader size="sm" color="brandCyan" />
                  </Center>
                ) : friends.length === 0 ? (
                  <Text size="sm" c="dimmed" ta="center" py="md">
                    No friends added yet.
                  </Text>
                ) : (
                  <Stack gap="xs">
                    {friends.map((f) => (
                      <Paper
                        key={f.friendshipId}
                        p="xs"
                        radius="md"
                        withBorder
                        style={{ cursor: "pointer" }}
                        onClick={() => {
                          setActiveGroup(null);
                          setActiveDmUser(f.user);
                          setSidePanel(null);
                        }}
                      >
                        <Group justify="space-between" wrap="nowrap">
                          <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
                            <Avatar src={f.user.avatar_url || undefined} radius="xl" color="brandCyan">
                              {(f.user.display_name || f.user.username || "P")[0].toUpperCase()}
                            </Avatar>
                            <div style={{ minWidth: 0 }}>
                              <Text size="sm" fw={600} truncate>
                                {f.user.display_name || f.user.username}
                              </Text>
                              {renderPresenceBadge(f.user)}
                            </div>
                          </Group>
                          <Group gap={4} wrap="nowrap">
                            <Tooltip label="Direct Message">
                              <ActionIcon
                                variant="light"
                                color="brandCyan"
                                onClick={() => {
                                  setActiveGroup(null);
                                  setActiveDmUser(f.user);
                                  setSidePanel(null);
                                }}
                              >
                                <MessageSquare size={14} />
                              </ActionIcon>
                            </Tooltip>
                            <Tooltip label="Remove Friend">
                              <ActionIcon
                                variant="subtle"
                                color="red"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  removeFriend(f.friendshipId).then(loadFriends);
                                }}
                              >
                                <UserMinus size={14} />
                              </ActionIcon>
                            </Tooltip>
                          </Group>
                        </Group>
                      </Paper>
                    ))}
                  </Stack>
                )}
              </Stack>
            </Tabs.Panel>

            <Tabs.Panel value="find">
              <Stack gap="md">
                {incoming.length > 0 && (
                  <Stack gap="xs">
                    <Text size="xs" fw={700} tt="uppercase" c="brandCyan">
                      Incoming Requests
                    </Text>
                    {incoming.map((req) => (
                      <Paper key={req.friendshipId} p="xs" radius="md" withBorder>
                        <Group justify="space-between">
                          <Group gap="xs">
                            <Avatar src={req.user.avatar_url || undefined} size="sm" radius="xl" />
                            <Text size="sm" fw={600}>
                              {req.user.display_name || req.user.username}
                            </Text>
                          </Group>
                          <Group gap={4}>
                            <ActionIcon
                              color="teal"
                              variant="filled"
                              size="sm"
                              onClick={() =>
                                respondFriendRequest(req.friendshipId, "accepted").then(loadFriends)
                              }
                            >
                              <Check size={13} />
                            </ActionIcon>
                            <ActionIcon
                              color="red"
                              variant="subtle"
                              size="sm"
                              onClick={() =>
                                respondFriendRequest(req.friendshipId, "declined").then(loadFriends)
                              }
                            >
                              <X size={13} />
                            </ActionIcon>
                          </Group>
                        </Group>
                      </Paper>
                    ))}
                  </Stack>
                )}

                <form onSubmit={handleSearchUsers}>
                  <Group gap="xs">
                    <TextInput
                      placeholder="Search by username..."
                      leftSection={<Search size={14} />}
                      value={searchQuery}
                      onChange={(e) => {
                        const val = e.currentTarget.value;
                        setSearchQuery(val);
                        if (!val.trim()) {
                          setSearchResults([]);
                          setHasSearched(false);
                        }
                      }}
                      style={{ flex: 1 }}
                    />
                    <Button type="submit" size="sm" color="brandCyan">
                      Search
                    </Button>
                  </Group>
                </form>

                <Stack gap="xs">
                  {!hasSearched ? (
                    <Text size="xs" c="dimmed" ta="center" py="md">
                      Search by username or display name to add a friend.
                    </Text>
                  ) : searchResults.length === 0 ? (
                    <Text size="xs" c="dimmed" ta="center" py="md">
                      No players found matching &quot;{searchQuery.trim()}&quot;.
                    </Text>
                  ) : (
                    searchResults.map((u) => {
                    const isFriend = friends.some((f) => f.user.id === u.id);
                    const isPending = outgoing.some((o) => o.user.id === u.id);
                    return (
                      <Paper key={u.id} p="xs" radius="md" withBorder>
                        <Group justify="space-between" wrap="nowrap">
                          <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
                            <Avatar src={u.avatar_url || undefined} size="sm" radius="xl" color="brandCyan">
                              {(u.display_name || u.username || "P")[0].toUpperCase()}
                            </Avatar>
                            <div style={{ minWidth: 0 }}>
                              <Text size="sm" fw={600} truncate>
                                {u.display_name || u.username}
                              </Text>
                              {renderPresenceBadge(u)}
                            </div>
                          </Group>
                          {isFriend ? (
                            <Badge size="xs" color="teal" variant="light">
                              Friends
                            </Badge>
                          ) : isPending ? (
                            <Badge size="xs" color="gray" variant="outline">
                              Requested
                            </Badge>
                          ) : (
                            <Button
                              size="xs"
                              variant="light"
                              color="brandCyan"
                              leftSection={<UserPlus size={12} />}
                              onClick={() => sendFriendRequest(user.id, u.id).then(loadFriends)}
                            >
                              Add
                            </Button>
                          )}
                        </Group>
                      </Paper>
                    );
                  })
                  )}
                </Stack>
              </Stack>
            </Tabs.Panel>

            <Tabs.Panel value="privacy">
              <form onSubmit={handleSavePrivacy}>
                <Stack gap="sm">
                  <Select
                    label="Who can see my Online Status"
                    description="Synced across Desktop App and Website"
                    value={onlineVis}
                    onChange={(v) => setOnlineVis((v as VisibilityLevel) || "friends")}
                    data={[
                      { value: "public", label: "Public (Everyone)" },
                      { value: "friends", label: "Friends Only" },
                      { value: "nobody", label: "Nobody (Appear Offline)" },
                    ]}
                  />
                  <Select
                    label="Who can see What Game I'm Playing"
                    description="Hide your running game from friends or public"
                    value={playingVis}
                    onChange={(v) => setPlayingVis((v as VisibilityLevel) || "friends")}
                    data={[
                      { value: "public", label: "Public (Everyone)" },
                      { value: "friends", label: "Friends Only" },
                      { value: "nobody", label: "Nobody (Hide Playing Game)" },
                    ]}
                  />
                  <TextInput
                    label="Display Name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.currentTarget.value)}
                  />
                  <Stack gap={6}>
                    <Text size="sm" fw={500}>
                      Avatar
                    </Text>
                    <Group gap="sm" align="center">
                      <Avatar src={avatarUrl || undefined} size={52} radius="xl" color="brandCyan">
                        {(displayName || user.username || "P")[0].toUpperCase()}
                      </Avatar>
                      <Button
                        type="button"
                        size="xs"
                        variant="light"
                        color="brandCyan"
                        onClick={() => setAvatarEditorOpen(true)}
                      >
                        Upload &amp; Adjust Avatar
                      </Button>
                      {avatarUrl && (
                        <Button
                          type="button"
                          size="xs"
                          variant="subtle"
                          color="red"
                          onClick={() => setAvatarUrl("")}
                        >
                          Remove
                        </Button>
                      )}
                    </Group>
                    <TextInput
                      placeholder="Or paste an image URL (https://...)"
                      size="xs"
                      value={avatarUrl.startsWith("data:") ? "" : avatarUrl}
                      onChange={(e) => setAvatarUrl(e.currentTarget.value)}
                    />
                  </Stack>
                  <Textarea
                    label="Bio"
                    value={bio}
                    onChange={(e) => setBio(e.currentTarget.value)}
                    minRows={2}
                  />
                  {privacyError && (
                    <Alert color="red" variant="light">
                      {privacyError}
                    </Alert>
                  )}
                  {privacySaved && (
                    <Alert color="teal" variant="light">
                      Privacy &amp; profile settings saved!
                    </Alert>
                  )}
                  <Button type="submit" color="brandCyan" loading={savingPrivacy}>
                    Save Privacy &amp; Profile
                  </Button>
                </Stack>
              </form>
            </Tabs.Panel>
          </Tabs>
      </Drawer>
    <AvatarEditorModal
      opened={avatarEditorOpen}
      initialImage={avatarUrl}
      onClose={() => setAvatarEditorOpen(false)}
      onSave={(dataUrl) => setAvatarUrl(dataUrl)}
    />
    <Modal
      opened={createGroupOpen}
      onClose={() => setCreateGroupOpen(false)}
      title={<Text fw={700}>Create Friend Group</Text>}
      centered
      size="sm"
      zIndex={400}
    >
      <form onSubmit={handleCreateGroup}>
        <Stack gap="sm">
          <TextInput
            label="Group Name"
            placeholder="e.g. Co-op Squad"
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.currentTarget.value)}
            required
          />
          <Text size="xs" fw={600}>
            Select Friends to Add
          </Text>
          {friends.length === 0 ? (
            <Text size="xs" c="dimmed">
              You can still create a group now and add friends later.
            </Text>
          ) : (
            <Stack gap={6}>
              {friends.map((f) => (
                <Checkbox
                  key={f.user.id}
                  label={f.user.display_name || f.user.username}
                  checked={selectedMemberIds.includes(f.user.id)}
                  onChange={(e) => {
                    const checked = e.currentTarget.checked;
                    setSelectedMemberIds((prev) =>
                      checked ? [...prev, f.user.id] : prev.filter((id) => id !== f.user.id),
                    );
                  }}
                />
              ))}
            </Stack>
          )}
          <Button type="submit" color="brandCyan" loading={creatingGroup} mt="xs">
            Create Group Chat
          </Button>
        </Stack>
      </form>
    </Modal>
    </>
  );
}

import { ab } from "./alsabase";
import type { UserProfile } from "./authStore";

export interface GameRating {
  id: string;
  user: string;
  username: string;
  user_avatar: string;
  game_key: string;
  game_title: string;
  rating: number;
  review: string;
  created: string;
  updated: string;
}

export interface FriendEntry {
  friendshipId: string;
  status: "pending" | "accepted" | "declined" | "blocked";
  user: UserProfile;
  created?: string;
}

export interface ChatMessage {
  id: string;
  sender: string;
  sender_name: string;
  sender_avatar: string;
  channel_type: "global" | "dm" | "game" | "group";
  channel_id: string;
  recipient?: string;
  content: string;
  created: string;
}

export interface FriendGroup {
  id: string;
  name: string;
  owner: string;
  members: string[];
  created?: string;
}

export async function fetchGameRatings(gameKey: string): Promise<GameRating[]> {
  const res = await ab.collection("game_ratings").getFullList({
    filter: ab.filter("game_key = {:key}", { key: gameKey }),
    sort: "-updated",
    requestKey: null,
  });
  return res as unknown as GameRating[];
}

export async function upsertGameRating(payload: {
  userId: string;
  username: string;
  userAvatar: string;
  gameKey: string;
  gameTitle: string;
  rating: number;
  review: string;
}): Promise<GameRating> {
  const existing = await ab.collection("game_ratings").getList(1, 1, {
    filter: ab.filter("user = {:uid} && game_key = {:key}", {
      uid: payload.userId,
      key: payload.gameKey,
    }),
    requestKey: null,
  });

  if (existing.items.length > 0) {
    const updated = await ab.collection("game_ratings").update(existing.items[0].id, {
      rating: payload.rating,
      review: payload.review.trim(),
      username: payload.username,
      user_avatar: payload.userAvatar,
    });
    return updated as unknown as GameRating;
  }

  const created = await ab.collection("game_ratings").create({
    user: payload.userId,
    username: payload.username,
    user_avatar: payload.userAvatar,
    game_key: payload.gameKey,
    game_title: payload.gameTitle,
    rating: payload.rating,
    review: payload.review.trim(),
  });
  return created as unknown as GameRating;
}

export async function searchUsers(query: string): Promise<UserProfile[]> {
  const res = await ab.send<{ items: UserProfile[] }>("/api/custom/social/users", {
    method: "GET",
    query: { q: query, limit: 25 },
  });
  return res.items || [];
}

export async function fetchFriendsBundle(): Promise<{
  friends: FriendEntry[];
  incoming: FriendEntry[];
  outgoing: FriendEntry[];
}> {
  return ab.send("/api/custom/social/friends", { method: "GET" });
}

export async function sendFriendRequest(requesterId: string, recipientId: string): Promise<void> {
  if (requesterId === recipientId) return;
  const existing = await ab.collection("friendships").getList(1, 1, {
    filter: ab.filter(
      "(requester = {:a} && recipient = {:b}) || (requester = {:b} && recipient = {:a})",
      { a: requesterId, b: recipientId },
    ),
    requestKey: null,
  });
  if (existing.items.length > 0) {
    const rec = existing.items[0];
    if (rec.status === "declined") {
      await ab.collection("friendships").update(rec.id, {
        requester: requesterId,
        recipient: recipientId,
        status: "pending",
      });
    }
    return;
  }
  await ab.collection("friendships").create({
    requester: requesterId,
    recipient: recipientId,
    status: "pending",
  });
}

export async function respondFriendRequest(
  friendshipId: string,
  status: "accepted" | "declined",
): Promise<void> {
  await ab.collection("friendships").update(friendshipId, { status });
}

export async function removeFriend(friendshipId: string): Promise<void> {
  await ab.collection("friendships").delete(friendshipId);
}

export function getDmChannelId(userA: string, userB: string): string {
  return `dm:${[userA, userB].sort().join("_")}`;
}

export async function fetchChatMessages(
  channelId: string,
  limit = 60,
): Promise<ChatMessage[]> {
  const res = await ab.collection("chat_messages").getList(1, limit, {
    filter: ab.filter("channel_id = {:cid}", { cid: channelId }),
    sort: "-created",
    requestKey: null,
  });
  return (res.items as unknown as ChatMessage[]).reverse();
}

export async function sendChatMessage(payload: {
  senderId: string;
  senderName: string;
  senderAvatar: string;
  channelType: "global" | "dm" | "game" | "group";
  channelId: string;
  recipientId?: string;
  content: string;
}): Promise<ChatMessage> {
  const created = await ab.collection("chat_messages").create({
    sender: payload.senderId,
    sender_name: payload.senderName,
    sender_avatar: payload.senderAvatar,
    channel_type: payload.channelType,
    channel_id: payload.channelId,
    recipient: payload.recipientId || undefined,
    content: payload.content.trim(),
  });
  return created as unknown as ChatMessage;
}

export async function subscribeToChatChannel(
  channelId: string,
  onMessage: (msg: ChatMessage) => void,
): Promise<() => void> {
  return ab.collection("chat_messages").subscribe("*", (e) => {
    if (e.action === "create" && e.record && e.record.channel_id === channelId) {
      onMessage(e.record as unknown as ChatMessage);
    }
  });
}

// ---- Custom Friend Groups ----

export async function fetchFriendGroups(): Promise<FriendGroup[]> {
  const res = await ab.send<{ items: FriendGroup[] }>("/api/custom/social/groups", {
    method: "GET",
  });
  return res.items || [];
}

export async function createFriendGroup(
  ownerId: string,
  name: string,
  memberIds: string[],
): Promise<FriendGroup> {
  const uniqueMembers = Array.from(new Set([ownerId, ...memberIds]));
  const created = await ab.collection("friend_groups").create({
    name: name.trim(),
    owner: ownerId,
    members: uniqueMembers,
  });
  return {
    id: created.id,
    name: created.name,
    owner: created.owner,
    members: uniqueMembers,
    created: created.created,
  };
}

export async function deleteFriendGroup(groupId: string): Promise<void> {
  await ab.collection("friend_groups").delete(groupId);
}

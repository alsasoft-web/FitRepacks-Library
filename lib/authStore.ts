"use client";

import { create } from "zustand";
import { ab } from "./alsabase";
import { validateDisplayName, validateUsername } from "./usernameFilter";

export type VisibilityLevel = "public" | "friends" | "nobody";

export interface UserProfile {
  id: string;
  username: string;
  email?: string;
  display_name: string;
  avatar_url: string;
  bio: string;
  is_online: boolean;
  online_hidden?: boolean;
  last_seen: string | null;
  current_game_title: string;
  current_game_cover: string;
  current_game_source: string;
  playing_hidden?: boolean;
  online_visibility?: VisibilityLevel;
  playing_visibility?: VisibilityLevel;
}

interface AuthState {
  user: UserProfile | null;
  isLoading: boolean;
  isInitialized: boolean;
  init: () => Promise<void>;
  login: (identity: string, password: string) => Promise<void>;
  register: (
    username: string,
    email: string,
    password: string,
    displayName?: string,
  ) => Promise<void>;
  logout: () => Promise<void>;
  updateProfile: (patch: {
    display_name?: string;
    avatar_url?: string;
    bio?: string;
    online_visibility?: VisibilityLevel;
    playing_visibility?: VisibilityLevel;
  }) => Promise<void>;
  sendHeartbeat: (game?: {
    title: string;
    cover?: string;
    source?: string;
  } | null) => Promise<void>;
}

function mapAuthModel(rec: any): UserProfile | null {
  if (!rec || !rec.id) return null;
  return {
    id: rec.id,
    username: String(rec.username || ""),
    email: rec.email ? String(rec.email) : undefined,
    display_name: String(rec.display_name || rec.username || "Player"),
    avatar_url: String(rec.avatar_url || ""),
    bio: String(rec.bio || ""),
    is_online: Boolean(rec.is_online),
    last_seen: rec.last_seen || null,
    current_game_title: String(rec.current_game_title || ""),
    current_game_cover: String(rec.current_game_cover || ""),
    current_game_source: String(rec.current_game_source || ""),
    online_visibility: (rec.online_visibility as VisibilityLevel) || "friends",
    playing_visibility: (rec.playing_visibility as VisibilityLevel) || "friends",
  };
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isLoading: false,
  isInitialized: false,

  init: async () => {
    if (get().isInitialized) return;
    if (ab.authStore.isValid && ab.authStore.model) {
      set({ user: mapAuthModel(ab.authStore.model), isInitialized: true });
      try {
        const me = await ab.send<{ record: any }>("/api/custom/social/me", { method: "GET" });
        if (me && me.record) {
          ab.authStore.save(ab.authStore.token, me.record);
          set({ user: mapAuthModel(me.record) });
        } else {
          const fresh = await ab.collection("users").authRefresh();
          if (fresh && fresh.record) {
            ab.authStore.save(fresh.token || ab.authStore.token, fresh.record);
            set({ user: mapAuthModel(fresh.record) });
          }
        }
        await get().sendHeartbeat(null);
      } catch (err: any) {
        try {
          const fresh = await ab.collection("users").authRefresh();
          if (fresh && fresh.record) {
            ab.authStore.save(fresh.token || ab.authStore.token, fresh.record);
            set({ user: mapAuthModel(fresh.record) });
            await get().sendHeartbeat(null);
            return;
          }
        } catch (refreshErr: any) {
          const status = refreshErr?.status ?? err?.status;
          if (status === 401) {
            ab.authStore.clear();
            set({ user: null });
          }
        }
      }
    } else {
      set({ user: null, isInitialized: true });
    }
  },

  login: async (identity, password) => {
    set({ isLoading: true });
    try {
      const res = await ab.collection("users").authWithPassword(identity.trim(), password);
      const user = mapAuthModel(res.record);
      set({ user, isLoading: false, isInitialized: true });
      await get().sendHeartbeat(null);
    } catch (err) {
      set({ isLoading: false });
      throw err;
    }
  },

  register: async (username, email, password, displayName) => {
    const uErr = validateUsername(username);
    if (uErr) throw new Error(uErr);
    const dErr = validateDisplayName(displayName || "");
    if (dErr) throw new Error(dErr);
    set({ isLoading: true });
    try {
      const cleanUser = username.trim();
      const res = await ab.send<{ token: string; user?: any; record?: any }>(
        "/api/auth/users/register",
        {
          method: "POST",
          body: {
            username: cleanUser,
            email: email.trim(),
            password,
            passwordConfirm: password,
          },
        },
      );
      const rawUser = res.user || res.record;
      ab.authStore.save(res.token, rawUser);
      set({ user: mapAuthModel(rawUser), isLoading: false, isInitialized: true });
      await get().updateProfile({
        display_name: (displayName || cleanUser).trim(),
        online_visibility: "friends",
        playing_visibility: "friends",
      }).catch(() => {});
      await get().sendHeartbeat(null);
    } catch (err) {
      set({ isLoading: false });
      throw err;
    }
  },

  logout: async () => {
    const current = get().user;
    if (current) {
      try {
        await ab.collection("users").update(current.id, {
          is_online: false,
          current_game_title: "",
          current_game_cover: "",
          current_game_source: "",
        });
      } catch (_) {}
    }
    ab.authStore.clear();
    set({ user: null });
  },

  updateProfile: async (patch) => {
    const current = get().user;
    if (!current) throw new Error("Not authenticated");
    try {
      const res = await ab.send<{ record: any }>("/api/custom/social/profile", {
        method: "POST",
        body: patch,
      });
      if (res && res.record) {
        ab.authStore.save(ab.authStore.token, res.record);
        set({ user: mapAuthModel(res.record) });
        return;
      }
    } catch (err: any) {
      const status = err?.status;
      const msg = String(err?.message || "");
      const isRouteMissing =
        status === 405 ||
        status === 501 ||
        (status === 404 && !/record not found/i.test(msg));
      if (status && !isRouteMissing) {
        throw err;
      }
    }
    const updated = await ab.collection("users").update(current.id, patch);
    ab.authStore.save(ab.authStore.token, updated);
    set({ user: mapAuthModel(updated) });
  },

  sendHeartbeat: async (game) => {
    const current = get().user;
    if (!current || !ab.authStore.isValid) return;
    try {
      await ab.send("/api/custom/social/heartbeat", {
        method: "POST",
        body: {
          is_online: true,
          current_game_title: game?.title || "",
          current_game_cover: game?.cover || "",
          current_game_source: game?.source || "",
        },
      });
    } catch {
      try {
        await ab.collection("users").update(current.id, {
          is_online: true,
          last_seen: new Date().toISOString(),
          current_game_title: game?.title || "",
          current_game_cover: game?.cover || "",
          current_game_source: game?.source || "",
        });
      } catch (_) {}
    }
  },
}));

"use client";

import React, { useState } from "react";
import { Avatar, Button, Menu, Text, Tooltip } from "@mantine/core";
import { LogIn, LogOut, RefreshCw, Shield, Users } from "lucide-react";
import { useAuthStore } from "../../lib/authStore";
import { AuthModal } from "./AuthModal";

interface UserMenuProps {
  onOpenSocial: () => void;
  onOpenPrivacy?: () => void;
  onSyncCloud: () => Promise<void> | void;
  isSyncing?: boolean;
}

export function UserMenu({ onOpenSocial, onOpenPrivacy, onSyncCloud, isSyncing }: UserMenuProps) {
  const { user, logout } = useAuthStore();
  const [authOpen, setAuthOpen] = useState(false);

  if (!user) {
    return (
      <>
        <Tooltip label="Sign in to sync library, chat & see friends" withArrow>
          <Button
            size="compact-xs"
            variant="light"
            color="brandCyan"
            leftSection={<LogIn size={13} />}
            onClick={() => setAuthOpen(true)}
            radius="md"
          >
            Sign In
          </Button>
        </Tooltip>
        <AuthModal opened={authOpen} onClose={() => setAuthOpen(false)} />
      </>
    );
  }

  return (
    <Menu shadow="md" width={230} position="bottom-end">
      <Menu.Target>
        <Button
          variant="subtle"
          color="gray"
          size="compact-xs"
          px={6}
          leftSection={
            <Avatar src={user.avatar_url || undefined} size={20} radius="xl" color="brandCyan">
              {(user.display_name || user.username || "P")[0].toUpperCase()}
            </Avatar>
          }
        >
          <Text size="xs" fw={600} visibleFrom="lg">
            {user.display_name || user.username}
          </Text>
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>@{user.username}</Menu.Label>
        <Menu.Item
          leftSection={<RefreshCw size={14} />}
          disabled={isSyncing}
          onClick={() => onSyncCloud()}
        >
          {isSyncing ? "Syncing Cloud Library..." : "Sync Cloud Library"}
        </Menu.Item>
        <Menu.Item leftSection={<Users size={14} />} onClick={onOpenSocial}>
          Friends &amp; Chat
        </Menu.Item>
        <Menu.Item leftSection={<Shield size={14} />} onClick={() => (onOpenPrivacy || onOpenSocial)()}>
          Privacy Settings
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item color="red" leftSection={<LogOut size={14} />} onClick={() => logout()}>
          Sign Out
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

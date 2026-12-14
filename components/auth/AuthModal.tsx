"use client";

import React, { useState } from "react";
import {
  Modal,
  Tabs,
  TextInput,
  PasswordInput,
  Button,
  Stack,
  Alert,
  Text,
} from "@mantine/core";
import { LogIn, UserPlus, AlertCircle } from "lucide-react";
import { useAuthStore } from "../../lib/authStore";
import { validateDisplayName, validateUsername } from "../../lib/usernameFilter";

interface AuthModalProps {
  opened: boolean;
  onClose: () => void;
}

export function AuthModal({ opened, onClose }: AuthModalProps) {
  const { login, register, isLoading } = useAuthStore();
  const [tab, setTab] = useState<string | null>("login");
  const [identity, setIdentity] = useState("");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await login(identity, password);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Invalid credentials. Please check your email/username and password.");
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const uErr = validateUsername(username);
    if (uErr) {
      setError(uErr);
      return;
    }
    const dErr = validateDisplayName(displayName);
    if (dErr) {
      setError(dErr);
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    try {
      await register(username, email, password, displayName || username);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Could not create account. Username or email may already be taken.");
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={
        <Text fw={700} size="md">
          FitRepacks Account
        </Text>
      }
      centered
    >
      <Tabs value={tab} onChange={(v) => { setTab(v); setError(null); }}>
        <Tabs.List grow mb="md">
          <Tabs.Tab value="login" leftSection={<LogIn size={14} />}>
            Sign In
          </Tabs.Tab>
          <Tabs.Tab value="register" leftSection={<UserPlus size={14} />}>
            Create Account
          </Tabs.Tab>
        </Tabs.List>

        {error && (
          <Alert icon={<AlertCircle size={15} />} color="red" variant="light" mb="md">
            {error}
          </Alert>
        )}

        <Tabs.Panel value="login">
          <form onSubmit={handleLogin}>
            <Stack gap="sm">
              <TextInput
                label="Email or Username"
                placeholder="player@example.com"
                value={identity}
                onChange={(e) => setIdentity(e.currentTarget.value)}
                required
              />
              <PasswordInput
                label="Password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.currentTarget.value)}
                required
              />
              <Button type="submit" loading={isLoading} fullWidth mt="xs" color="brandCyan">
                Sign In
              </Button>
            </Stack>
          </form>
        </Tabs.Panel>

        <Tabs.Panel value="register">
          <form onSubmit={handleRegister}>
            <Stack gap="sm">
              <TextInput
                label="Username"
                placeholder="gamer_tag"
                value={username}
                onChange={(e) => setUsername(e.currentTarget.value)}
                required
              />
              <TextInput
                label="Display Name"
                placeholder="Your public name"
                value={displayName}
                onChange={(e) => setDisplayName(e.currentTarget.value)}
              />
              <TextInput
                label="Email"
                type="email"
                placeholder="player@example.com"
                value={email}
                onChange={(e) => setEmail(e.currentTarget.value)}
                required
              />
              <PasswordInput
                label="Password"
                placeholder="At least 8 characters"
                value={password}
                onChange={(e) => setPassword(e.currentTarget.value)}
                required
              />
              <PasswordInput
                label="Confirm Password"
                placeholder="Re-enter your password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.currentTarget.value)}
                required
              />
              <Button type="submit" loading={isLoading} fullWidth mt="xs" color="brandCyan">
                Create Account
              </Button>
            </Stack>
          </form>
        </Tabs.Panel>
      </Tabs>
    </Modal>
  );
}

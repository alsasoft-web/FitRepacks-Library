"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  Paper,
  Stack,
  Group,
  Text,
  Rating,
  Textarea,
  Button,
  Avatar,
  Badge,
} from "@mantine/core";
import { Star } from "lucide-react";
import { useAuthStore } from "../../lib/authStore";
import {
  fetchGameRatings,
  upsertGameRating,
  type GameRating,
} from "../../lib/socialApi";
import { AuthModal } from "../auth/AuthModal";

interface GameRatingsChatSectionProps {
  gameKey: string;
  gameTitle: string;
}

export function GameRatingsChatSection({ gameKey, gameTitle }: GameRatingsChatSectionProps) {
  const { user } = useAuthStore();
  const [authOpen, setAuthOpen] = useState(false);

  const [ratings, setRatings] = useState<GameRating[]>([]);
  const [myRating, setMyRating] = useState(5);
  const [myReview, setMyReview] = useState("");
  const [savingRating, setSavingRating] = useState(false);

  const load = useCallback(async () => {
    try {
      const rList = await fetchGameRatings(gameKey).catch(() => []);
      setRatings(rList);
      if (user) {
        const mine = rList.find((r) => r.user === user.id);
        if (mine) {
          setMyRating(mine.rating);
          setMyReview(mine.review || "");
        }
      }
    } catch (_) {}
  }, [gameKey, user]);

  useEffect(() => {
    load();
  }, [load]);

  const avg =
    ratings.length > 0
      ? (ratings.reduce((acc, r) => acc + Number(r.rating || 0), 0) / ratings.length).toFixed(1)
      : null;

  const handleSaveRating = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setAuthOpen(true);
      return;
    }
    setSavingRating(true);
    try {
      const saved = await upsertGameRating({
        userId: user.id,
        username: user.display_name || user.username,
        userAvatar: user.avatar_url || "",
        gameKey,
        gameTitle,
        rating: myRating,
        review: myReview,
      });
      setRatings((prev) => [saved, ...prev.filter((r) => r.user !== user.id)]);
    } finally {
      setSavingRating(false);
    }
  };

  return (
    <>
      <Paper p="md" radius="md" withBorder mt="md">
        <Group justify="space-between" mb="sm">
          <Text fw={700} size="sm">
            Ratings &amp; Comments ({ratings.length})
          </Text>
          {avg && (
            <Badge color="yellow" variant="light" leftSection={<Star size={12} />}>
              {avg} / 5 ({ratings.length})
            </Badge>
          )}
        </Group>

        <Stack gap="sm">
          <form onSubmit={handleSaveRating}>
            <Stack gap="xs">
              <Group justify="space-between">
                <Text size="xs" c="dimmed">
                  {user ? "Rate & comment on this game" : "Sign in to rate & comment"}
                </Text>
                <Rating value={myRating} onChange={setMyRating} size="sm" />
              </Group>
              <Textarea
                placeholder="Write a comment or review..."
                value={myReview}
                onChange={(e) => setMyReview(e.currentTarget.value)}
                minRows={2}
                size="xs"
              />
              <Group justify="flex-end">
                <Button type="submit" size="xs" color="brandCyan" loading={savingRating}>
                  {user ? "Save Rating & Comment" : "Sign In to Rate"}
                </Button>
              </Group>
            </Stack>
          </form>

          {ratings.length === 0 ? (
            <Text size="xs" c="dimmed" ta="center" py="sm">
              No comments yet. Be the first to rate and comment!
            </Text>
          ) : (
            ratings.map((r) => (
              <Paper key={r.id} p="xs" radius="sm" withBorder>
                <Group justify="space-between" mb={2}>
                  <Group gap="xs">
                    <Avatar src={r.user_avatar || undefined} size="xs" radius="xl" />
                    <Text size="xs" fw={600}>
                      {r.username}
                    </Text>
                  </Group>
                  <Rating value={r.rating} readOnly size="xs" />
                </Group>
                {r.review && (
                  <Text size="xs" c="dimmed">
                    {r.review}
                  </Text>
                )}
              </Paper>
            ))
          )}
        </Stack>
      </Paper>
      <AuthModal opened={authOpen} onClose={() => setAuthOpen(false)} />
    </>
  );
}

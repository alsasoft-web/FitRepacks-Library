"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Modal,
  Stack,
  Group,
  Button,
  Slider,
  Text,
  FileButton,
  ActionIcon,
  Tooltip,
  Center,
} from "@mantine/core";
import { Upload, RotateCw, ZoomIn, Check } from "lucide-react";

interface AvatarEditorModalProps {
  opened: boolean;
  initialImage?: string;
  onClose: () => void;
  onSave: (dataUrl: string) => void;
}

const PREVIEW_SIZE = 220;
const OUTPUT_SIZE = 256;

export function AvatarEditorModal({
  opened,
  initialImage,
  onClose,
  onSave,
}: AvatarEditorModalProps) {
  const [imageSrc, setImageSrc] = useState<string>(initialImage || "");
  const [zoom, setZoom] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number }>({
    x: 0,
    y: 0,
    ox: 0,
    oy: 0,
  });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (opened) {
      setImageSrc(initialImage || "");
      setZoom(1);
      setRotation(0);
      setOffset({ x: 0, y: 0 });
    }
  }, [opened, initialImage]);

  useEffect(() => {
    if (!imageSrc) {
      imgRef.current = null;
      return;
    }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      imgRef.current = img;
      drawCanvas();
    };
    img.src = imageSrc;
  }, [imageSrc]);

  const drawCanvas = () => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, PREVIEW_SIZE, PREVIEW_SIZE);
    ctx.fillStyle = "#14161b";
    ctx.fillRect(0, 0, PREVIEW_SIZE, PREVIEW_SIZE);

    if (!img) return;

    const baseScale = Math.max(PREVIEW_SIZE / img.width, PREVIEW_SIZE / img.height);
    const scale = baseScale * zoom;

    ctx.save();
    ctx.beginPath();
    ctx.arc(PREVIEW_SIZE / 2, PREVIEW_SIZE / 2, PREVIEW_SIZE / 2, 0, Math.PI * 2);
    ctx.clip();

    ctx.translate(PREVIEW_SIZE / 2 + offset.x, PREVIEW_SIZE / 2 + offset.y);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(scale, scale);
    ctx.drawImage(img, -img.width / 2, -img.height / 2);
    ctx.restore();
  };

  useEffect(() => {
    drawCanvas();
  }, [zoom, rotation, offset, imageSrc]);

  const handleFileChange = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setImageSrc(reader.result);
        setZoom(1);
        setRotation(0);
        setOffset({ x: 0, y: 0 });
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!imgRef.current) return;
    setDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      ox: offset.x,
      oy: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragging) return;
    setOffset({
      x: dragStartRef.current.ox + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.oy + (e.clientY - dragStartRef.current.y),
    });
  };

  const handlePointerUp = () => {
    setDragging(false);
  };

  const handleApply = () => {
    const img = imgRef.current;
    if (!img) return;
    const out = document.createElement("canvas");
    out.width = OUTPUT_SIZE;
    out.height = OUTPUT_SIZE;
    const ctx = out.getContext("2d");
    if (!ctx) return;

    const ratio = OUTPUT_SIZE / PREVIEW_SIZE;
    const baseScale = Math.max(PREVIEW_SIZE / img.width, PREVIEW_SIZE / img.height);
    const scale = baseScale * zoom * ratio;

    ctx.beginPath();
    ctx.arc(OUTPUT_SIZE / 2, OUTPUT_SIZE / 2, OUTPUT_SIZE / 2, 0, Math.PI * 2);
    ctx.clip();

    ctx.translate(OUTPUT_SIZE / 2 + offset.x * ratio, OUTPUT_SIZE / 2 + offset.y * ratio);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(scale, scale);
    ctx.drawImage(img, -img.width / 2, -img.height / 2);

    const dataUrl = out.toDataURL("image/webp", 0.88);
    onSave(dataUrl);
    onClose();
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={<Text fw={700}>Upload &amp; Adjust Avatar</Text>}
      centered
      size="sm"
      zIndex={400}
    >
      <Stack gap="md">
        <Center>
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            style={{
              width: PREVIEW_SIZE,
              height: PREVIEW_SIZE,
              borderRadius: "50%",
              overflow: "hidden",
              border: "2px solid #00adb5",
              cursor: imgRef.current ? (dragging ? "grabbing" : "grab") : "default",
              touchAction: "none",
              position: "relative",
              backgroundColor: "#14161b",
            }}
          >
            <canvas
              ref={canvasRef}
              width={PREVIEW_SIZE}
              height={PREVIEW_SIZE}
              style={{ display: "block", width: "100%", height: "100%" }}
            />
            {!imageSrc && (
              <Center
                style={{
                  position: "absolute",
                  inset: 0,
                  pointerEvents: "none",
                }}
              >
                <Text size="xs" c="dimmed" ta="center" px="md">
                  Choose an image to preview &amp; adjust
                </Text>
              </Center>
            )}
          </div>
        </Center>

        <Group justify="center" gap="sm">
          <FileButton onChange={handleFileChange} accept="image/png,image/jpeg,image/webp,image/gif">
            {(props) => (
              <Button {...props} variant="light" color="brandCyan" leftSection={<Upload size={14} />} size="xs">
                Choose Image
              </Button>
            )}
          </FileButton>
          <Tooltip label="Rotate 90°">
            <ActionIcon
              variant="subtle"
              color="gray"
              onClick={() => setRotation((r) => (r + 90) % 360)}
              disabled={!imageSrc}
            >
              <RotateCw size={16} />
            </ActionIcon>
          </Tooltip>
        </Group>

        <Stack gap={4}>
          <Group justify="space-between">
            <Group gap={6}>
              <ZoomIn size={14} />
              <Text size="xs" fw={600}>
                Zoom
              </Text>
            </Group>
            <Text size="xs" c="dimmed">
              {zoom.toFixed(1)}x
            </Text>
          </Group>
          <Slider
            min={1}
            max={3}
            step={0.05}
            value={zoom}
            onChange={setZoom}
            disabled={!imageSrc}
            color="brandCyan"
          />
          <Text size="xs" c="dimmed" ta="center">
            Drag the circular preview to reposition
          </Text>
        </Stack>

        <Group justify="flex-end" gap="xs">
          <Button variant="subtle" color="gray" onClick={onClose} size="xs">
            Cancel
          </Button>
          <Button
            color="brandCyan"
            leftSection={<Check size={14} />}
            onClick={handleApply}
            disabled={!imageSrc}
            size="xs"
          >
            Apply Avatar
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

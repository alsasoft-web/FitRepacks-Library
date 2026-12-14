"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Box, Group, Stack, Text } from "@mantine/core";
import { Gamepad2 } from "lucide-react";

function OverlayHintContent() {
  const searchParams = useSearchParams();
  const kb = searchParams.get("kb") || "Shift+Tab";
  const padRaw = searchParams.get("pad") || "Select+Start";
  const pad = padRaw === "Select+Start" ? "Select+Options" : padRaw;

  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setVisible(true), 30);
    return () => clearTimeout(t);
  }, []);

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
      <Box
        style={{
          width: "100vw",
          height: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "flex-end",
          padding: "6px 8px",
          background: "transparent",
          pointerEvents: "none",
          userSelect: "none",
        }}
      >
        <Group
          gap={10}
          wrap="nowrap"
          style={{
            width: "100%",
            padding: "10px 14px",
            borderRadius: 10,
            backgroundColor: "rgba(10, 14, 22, 0.88)",
            backdropFilter: "blur(16px)",
            WebkitBackdropFilter: "blur(16px)",
            border: "1px solid rgba(16, 185, 129, 0.38)",
            boxShadow: "0 10px 30px rgba(0, 0, 0, 0.72)",
            transform: visible ? "translateX(0)" : "translateX(18px)",
            opacity: visible ? 1 : 0,
            transition: "transform 220ms cubic-bezier(0.2, 0, 0, 1), opacity 220ms ease",
          }}
        >
          <Box
            style={{
              width: 34,
              height: 34,
              borderRadius: 8,
              background: "linear-gradient(135deg, #10b981 0%, #059669 100%)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              boxShadow: "0 0 12px rgba(16, 185, 129, 0.45)",
            }}
          >
            <Gamepad2 size={18} color="#ffffff" />
          </Box>
          <Stack gap={1} style={{ minWidth: 0, flex: 1 }}>
            <Text size="12px" fw={700} c="white" truncate style={{ lineHeight: 1.25 }}>
              Press <span style={{ color: "#34d399" }}>{kb}</span>
              {pad && pad !== "Disabled" ? (
                <>
                  {" "}or <span style={{ color: "#34d399" }}>{pad}</span>
                </>
              ) : null}
            </Text>
            <Text size="11px" c="#94a3b8" truncate style={{ lineHeight: 1.25 }}>
              to open FitRepacks Overlay
            </Text>
          </Stack>
        </Group>
      </Box>
    </>
  );
}

export default function OverlayHintPage() {
  return (
    <Suspense fallback={null}>
      <OverlayHintContent />
    </Suspense>
  );
}

"use client";

import React from "react";
import { Box } from "@mantine/core";
import { MapCategory } from "./types";
import { getFallbackCategorySvg } from "../../lib/mapIconFallback";

interface CategoryIconProps {
  category: MapCategory;
  spriteMap?: Record<string, any>;
  spriteImgUrl?: string;
  spriteWidth?: number;
  spriteHeight?: number;
  loadedIconNames?: Set<string> | null;
  isVisible?: boolean;
  size?: number;
  className?: string;
}

export function CategoryIcon({
  category,
  loadedIconNames,
  isVisible = true,
  size = 18,
  className = "",
}: CategoryIconProps) {
  const rawIcon =
    category.icon ||
    (category.title
      ? category.title
          .toLowerCase()
          .trim()
          .replace(/['"]/g, "")
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_+|_+$/g, "")
      : "miscellaneous");

  const iconDash = rawIcon.replace(/_/g, "-");
  const iconUnder = rawIcon.replace(/-/g, "_");
  const rawColor = category.color || category.icon_color;
  const trimmedColor = rawColor ? rawColor.trim() : "";
  const color = trimmedColor
    ? /^[0-9a-fA-F]{3,8}$/.test(trimmedColor)
      ? `#${trimmedColor}`
      : trimmedColor
    : "#38bdf8";

  return (
    <Box
      className={className}
      style={{
        width: size,
        height: size,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        opacity: isVisible ? 1 : 0.35,
        fontSize: Math.max(12, size - 2),
        lineHeight: 1,
        color: isVisible ? color : "#64748b",
        transition: "opacity 0.12s ease",
      }}
    >
      {category.wandFont && category.wandGlyph ? (
        <span
          style={{
            fontFamily: `"${category.wandFont}", sans-serif`,
            fontSize: Math.max(13, size - 2),
            lineHeight: 1,
            fontWeight: "normal",
            fontStyle: "normal",
            fontVariantLigatures: "normal",
            fontFeatureSettings: '"liga" 1, "rlig" 1',
            whiteSpace: "nowrap",
            userSelect: "none",
            display: "inline-block",
            textAlign: "center",
          }}
        >
          {category.wandGlyph}
        </span>
      ) : loadedIconNames &&
        (loadedIconNames.has(iconDash) ||
          loadedIconNames.has(iconUnder) ||
          loadedIconNames.has(rawIcon)) ? (
        <span
          className={`icon icon-${iconDash} cat-icon`}
          style={{
            display: "inline-block",
            lineHeight: 1,
            verticalAlign: "middle",
            textAlign: "center",
          }}
        >
          <span className="path1" />
          <span className="path2" />
          <span className="path3" />
          <span className="path4" />
          <span className="path5" />
          <span className="path6" />
          <span className="path7" />
          <span className="path8" />
        </span>
      ) : (
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
          }}
          dangerouslySetInnerHTML={{
            __html: getFallbackCategorySvg(
              rawIcon,
              category.title,
              Math.max(13, size - 3),
              "currentColor",
            ),
          }}
        />
      )}
    </Box>
  );
}

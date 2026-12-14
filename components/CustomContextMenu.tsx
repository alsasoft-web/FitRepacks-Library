"use client";

import React, { useEffect, useState } from "react";
import { Menu, Box } from "@mantine/core";
import { Copy, ClipboardPaste, Scissors } from "lucide-react";

interface ContextMenuState {
  x: number;
  y: number;
  selectedText: string;
  isEditable: boolean;
  targetEl: HTMLInputElement | HTMLTextAreaElement | null;
}

export const CLOSE_CONTEXT_MENUS_EVENT = "fitrepacks-close-context-menus";

export const CustomContextMenu: React.FC = () => {
  const [menuState, setMenuState] = useState<ContextMenuState | null>(null);

  useEffect(() => {
    const handleClose = () => setMenuState(null);

    const handleContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.defaultPrevented || target?.closest("[data-game-card-context]")) {
        return;
      }

      e.preventDefault();

      // Close any component-level context menus (e.g. GameCard) first
      window.dispatchEvent(new Event(CLOSE_CONTEXT_MENUS_EVENT));

      const isInput =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement;
      const isEditable =
        (isInput && !target.readOnly && !target.disabled) ||
        Boolean(target?.isContentEditable);

      const selectedText = window.getSelection()?.toString() || "";

      if (!isEditable && !selectedText) {
        setMenuState(null);
        return;
      }

      setMenuState({
        x: e.clientX,
        y: e.clientY,
        selectedText,
        isEditable,
        targetEl: isInput ? target : null,
      });
    };

    document.addEventListener("contextmenu", handleContextMenu);
    window.addEventListener(CLOSE_CONTEXT_MENUS_EVENT, handleClose);

    return () => {
      document.removeEventListener("contextmenu", handleContextMenu);
      window.removeEventListener(CLOSE_CONTEXT_MENUS_EVENT, handleClose);
    };
  }, []);

  const handleCopy = async () => {
    try {
      if (menuState?.selectedText) {
        await navigator.clipboard.writeText(menuState.selectedText);
      } else if (menuState?.targetEl) {
        const el = menuState.targetEl;
        const start = el.selectionStart ?? 0;
        const end = el.selectionEnd ?? 0;
        const text = el.value.slice(start, end);
        if (text) {
          await navigator.clipboard.writeText(text);
        }
      }
    } catch {}
    setMenuState(null);
  };

  const handleCut = async () => {
    try {
      if (menuState?.targetEl && menuState.isEditable) {
        const el = menuState.targetEl;
        const start = el.selectionStart ?? 0;
        const end = el.selectionEnd ?? 0;
        const text = el.value.slice(start, end);
        if (text) {
          await navigator.clipboard.writeText(text);
          el.setRangeText("", start, end, "end");
          el.dispatchEvent(new Event("input", { bubbles: true }));
        }
      }
    } catch {}
    setMenuState(null);
  };

  const handlePaste = async () => {
    try {
      if (menuState?.targetEl && menuState.isEditable) {
        const text = await navigator.clipboard.readText();
        const el = menuState.targetEl;
        const start = el.selectionStart ?? el.value.length;
        const end = el.selectionEnd ?? el.value.length;
        el.focus();
        el.setRangeText(text, start, end, "end");
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }
    } catch {}
    setMenuState(null);
  };

  return (
    <Menu
      opened={Boolean(menuState)}
      onChange={(opened) => {
        if (!opened) {
          setMenuState(null);
        }
      }}
      withinPortal
      position="bottom-start"
      shadow="md"
      width={200}
    >
      <Menu.Target>
        <Box
          style={{
            position: "fixed",
            top: menuState?.y ?? -9999,
            left: menuState?.x ?? -9999,
            width: 1,
            height: 1,
            pointerEvents: "none",
          }}
        />
      </Menu.Target>

      <Menu.Dropdown>
        {menuState?.isEditable && (
          <Menu.Item leftSection={<Scissors size={14} />} onClick={handleCut}>
            Cut
          </Menu.Item>
        )}
        {(menuState?.selectedText || menuState?.isEditable) && (
          <Menu.Item leftSection={<Copy size={14} />} onClick={handleCopy}>
            Copy
          </Menu.Item>
        )}
        {menuState?.isEditable && (
          <Menu.Item
            leftSection={<ClipboardPaste size={14} />}
            onClick={handlePaste}
          >
            Paste
          </Menu.Item>
        )}
      </Menu.Dropdown>
    </Menu>
  );
};

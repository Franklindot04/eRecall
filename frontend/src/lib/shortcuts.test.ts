import { describe, expect, it } from "vitest";

import {
  type KeyPress,
  SHORTCUTS,
  isMacPlatform,
  isTypingTarget,
  modifierName,
  shortcutFor,
  shortcutKeys,
} from "@/lib/shortcuts";

function press(key: string, keys: Partial<Omit<KeyPress, "key">> = {}): KeyPress {
  return { key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...keys };
}

describe("shortcutFor", () => {
  it("opens the search with Ctrl+K, or Cmd+K on a Mac", () => {
    expect(shortcutFor(press("k", { ctrlKey: true }), false, false)).toBe("search");
    expect(shortcutFor(press("k", { metaKey: true }), true, false)).toBe("search");
    expect(shortcutFor(press("K", { ctrlKey: true }), false, false)).toBe("search");
  });

  it("starts a new conversation with Ctrl+Shift+O, or Cmd+Shift+O on a Mac", () => {
    expect(shortcutFor(press("O", { ctrlKey: true, shiftKey: true }), false, false)).toBe(
      "new-conversation",
    );
    expect(shortcutFor(press("o", { metaKey: true, shiftKey: true }), true, false)).toBe(
      "new-conversation",
    );
  });

  it("does nothing while typing in a field", () => {
    expect(shortcutFor(press("k", { ctrlKey: true }), false, true)).toBeNull();
    expect(shortcutFor(press("o", { ctrlKey: true, shiftKey: true }), false, true)).toBeNull();
  });

  it("uses the platform's own modifier only", () => {
    expect(shortcutFor(press("k", { metaKey: true }), false, false)).toBeNull();
    expect(shortcutFor(press("k", { ctrlKey: true }), true, false)).toBeNull();
    expect(shortcutFor(press("k", { ctrlKey: true, metaKey: true }), false, false)).toBeNull();
  });

  it("ignores other keys and other combinations", () => {
    expect(shortcutFor(press("k"), false, false)).toBeNull();
    expect(shortcutFor(press("k", { ctrlKey: true, shiftKey: true }), false, false)).toBeNull();
    expect(shortcutFor(press("o", { ctrlKey: true }), false, false)).toBeNull();
    expect(shortcutFor(press("k", { ctrlKey: true, altKey: true }), false, false)).toBeNull();
    expect(shortcutFor(press("Escape"), false, false)).toBeNull();
    expect(shortcutFor(press("j", { ctrlKey: true }), false, false)).toBeNull();
  });
});

describe("isTypingTarget", () => {
  it("is true for text fields, text areas, selects and editable content", () => {
    expect(isTypingTarget({ tagName: "TEXTAREA" })).toBe(true);
    expect(isTypingTarget({ tagName: "INPUT", type: "text" })).toBe(true);
    expect(isTypingTarget({ tagName: "INPUT", type: "search" })).toBe(true);
    expect(isTypingTarget({ tagName: "INPUT" })).toBe(true);
    expect(isTypingTarget({ tagName: "SELECT" })).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
  });

  it("is false for buttons, check boxes, other elements and nothing", () => {
    expect(isTypingTarget({ tagName: "BUTTON" })).toBe(false);
    expect(isTypingTarget({ tagName: "INPUT", type: "checkbox" })).toBe(false);
    expect(isTypingTarget({ tagName: "INPUT", type: "radio" })).toBe(false);
    expect(isTypingTarget({ tagName: "MAIN" })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
    expect(isTypingTarget(undefined)).toBe(false);
  });
});

describe("platform names", () => {
  it("knows a Mac from its platform name", () => {
    expect(isMacPlatform("MacIntel")).toBe(true);
    expect(isMacPlatform("iPhone")).toBe(true);
    expect(isMacPlatform("Win32")).toBe(false);
    expect(isMacPlatform("Linux x86_64")).toBe(false);
  });

  it("shows the keys with the right modifier", () => {
    expect(modifierName(true)).toBe("Cmd");
    expect(modifierName(false)).toBe("Ctrl");
    expect(shortcutKeys("K", false)).toBe("Ctrl+K");
    expect(shortcutKeys("Shift+O", true)).toBe("Cmd+Shift+O");
  });

  it("lists both shortcuts for the Help panel, in order", () => {
    expect(SHORTCUTS.map((item) => item.shortcut)).toEqual(["search", "new-conversation"]);
  });
});

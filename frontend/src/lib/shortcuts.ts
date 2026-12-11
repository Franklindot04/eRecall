export type Shortcut = "search" | "new-conversation";

/** The parts of a key press the shortcuts look at. */
export type KeyPress = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
};

/** The shortcuts, for the Help panel. */
export const SHORTCUTS: readonly { shortcut: Shortcut; keys: string; label: string }[] = [
  { shortcut: "search", keys: "K", label: "Search conversations" },
  { shortcut: "new-conversation", keys: "Shift+O", label: "New conversation" },
];

/** True on a Mac, where shortcuts use Cmd instead of Ctrl. */
export function isMacPlatform(platform: string): boolean {
  return /mac|iphone|ipad|ipod/i.test(platform);
}

/** The modifier key's name: "Cmd" on a Mac, "Ctrl" elsewhere. */
export function modifierName(mac: boolean): string {
  return mac ? "Cmd" : "Ctrl";
}

/** The key combination as shown to people, for example "Ctrl+Shift+O". */
export function shortcutKeys(keys: string, mac: boolean): string {
  return `${modifierName(mac)}+${keys}`;
}

/**
 * True when the element takes typed text, so letters pressed there belong to
 * it and not to a shortcut.
 */
export function isTypingTarget(target: unknown): boolean {
  if (typeof target !== "object" || target === null) {
    return false;
  }
  const element = target as { tagName?: unknown; isContentEditable?: unknown; type?: unknown };
  if (element.isContentEditable === true) {
    return true;
  }
  const tag = typeof element.tagName === "string" ? element.tagName.toUpperCase() : "";
  if (tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  if (tag === "INPUT") {
    const type = typeof element.type === "string" ? element.type.toLowerCase() : "text";
    return !["button", "checkbox", "radio", "range", "reset", "submit", "color", "file"].includes(
      type,
    );
  }
  return false;
}

/**
 * The shortcut a key press asks for, or null. Ctrl+K (Cmd+K on a Mac) opens
 * the search, and Ctrl+Shift+O (Cmd+Shift+O) starts a new conversation.
 * Nothing fires while the person is typing in a field.
 */
export function shortcutFor(press: KeyPress, mac: boolean, typing: boolean): Shortcut | null {
  if (typing || press.altKey) {
    return null;
  }
  const modifier = mac ? press.metaKey && !press.ctrlKey : press.ctrlKey && !press.metaKey;
  if (!modifier) {
    return null;
  }
  const key = press.key.toLowerCase();
  if (key === "k" && !press.shiftKey) {
    return "search";
  }
  if (key === "o" && press.shiftKey) {
    return "new-conversation";
  }
  return null;
}

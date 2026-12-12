/**
 * Every item in the Settings panel, in the order it is shown. The main list
 * holds one row per page, and a page can hold pages of its own, such as
 * Storage inside Memory and privacy. The panel is drawn from this list alone.
 *
 * To switch an item on: build what it does (a control in
 * `src/components/settings-controls.tsx` for its id, an action handler, a
 * toggle, or an `href` for a link) and set `available` to true. Nothing else in
 * the panel changes. Items that are not available show a "Soon" tag and
 * cannot be changed; a page whose items are all "Soon" shows the tag too and
 * does not open.
 */

import { docsUrl } from "@/lib/docs";

export type SettingsKind = "page" | "toggle" | "link" | "action";

export type SettingsItem = {
  /** A stable name for the item, used to find its control and in tests. */
  id: string;
  label: string;
  kind: SettingsKind;
  available: boolean;
  /** A short line under the label, such as the current value. */
  hint?: string;
  /** For a page: its title at the top, when it differs from the label. */
  title?: string;
  /** For a page: the items it holds, in order. A page can hold pages. */
  children?: SettingsItem[];
  /** For a link: where it goes. */
  href?: string;
  /** For a link: opens in a new tab, or the mail app for a mail link. */
  external?: boolean;
  /** Shown on its own, with a line above it. */
  apart?: boolean;
  /** Shown only to signed-in accounts, or only to guests. Everyone sees it when unset. */
  audience?: "account" | "guest";
};

export const CONTACT_EMAIL = "ajerofranklin_dev@proton.me";

/** The documentation the "Getting started" link opens. */
export const GETTING_STARTED_URL = docsUrl("docs/development.md");

function page(
  id: string,
  label: string,
  children: SettingsItem[],
  extra: Partial<SettingsItem> = {},
): SettingsItem {
  return {
    id,
    label,
    kind: "page",
    // A page opens when anything on it can be used; otherwise it shows "Soon".
    available: children.some((child) => child.available),
    children,
    ...extra,
  };
}

function soon(id: string, label: string, kind: SettingsKind, hint?: string): SettingsItem {
  return { id, label, kind, available: false, ...(hint ? { hint } : {}) };
}

/** The main list: one row per page. */
export const SETTINGS_ITEMS: readonly SettingsItem[] = [
  page("profile", "Profile", [
    { id: "name", label: "Your name", kind: "action", available: true },
    { id: "email", label: "Email", kind: "action", available: true, audience: "account" },
  ]),
  page("general", "General", [
    { id: "theme", label: "Theme", kind: "action", available: true },
    soon("accent-colour", "Accent colour", "action", "Orange"),
    soon("language", "Language", "action", "English"),
    soon("intelligence-level", "Intelligence level", "action", "Standard"),
    {
      id: "auto-correct",
      label: "Auto-correct spelling",
      kind: "toggle",
      available: true,
      hint: "In the message box and the memory editor",
    },
    soon("haptic-feedback", "Haptic feedback", "toggle"),
  ]),
  page("notifications", "Notifications", [
    soon("reply-ready", "When a reply is ready", "toggle"),
    { ...soon("memory-updates", "When a memory changes", "toggle"), audience: "account" },
  ]),
  page(
    "memory-and-privacy",
    "Memory and privacy",
    [
    soon("memory", "Memory", "toggle", "Keep and use memories in replies"),
    soon("custom-instructions", "Custom instructions", "action"),
    {
      id: "manage-memories",
      label: "Manage memories",
      kind: "link",
      available: true,
      href: "/memories",
    },
    soon("incognito", "Incognito mode", "toggle", "Chats that are not kept or remembered"),
    page("storage", "Storage", [
      { id: "conversation-count", label: "Conversations", kind: "action", available: true },
      {
        id: "memory-count",
        label: "Memories",
        kind: "link",
        available: true,
        href: "/memories",
      },
      { id: "export-memories", label: "Export memories", kind: "action", available: true },
      soon("delete-all-conversations", "Delete all conversations", "action"),
    ]),
    ],
    { audience: "account" },
  ),
  page("account", "Account", [
    page(
      "security",
      "Security and login",
      [
        soon("password", "Password", "action"),
        soon("two-factor", "Two-factor authentication", "toggle"),
        {
          id: "sessions",
          label: "Active sessions",
          kind: "action",
          available: true,
          hint: "Sign out on every device",
        },
      ],
      { audience: "account" },
    ),
    soon("usage", "Usage and limits", "action"),
    soon("credits", "Credits", "action"),
    page("manage-accounts", "Manage accounts", [soon("add-account", "Add account", "action")]),
    {
      id: "sign-in",
      label: "Sign in",
      kind: "action",
      available: true,
      hint: "Keep your conversations and memories",
      apart: true,
      audience: "guest",
    },
    {
      id: "sign-out",
      label: "Sign out",
      kind: "action",
      available: true,
      apart: true,
      audience: "account",
    },
  ]),
  page("help-and-legal", "Help and legal", [
    {
      id: "getting-started",
      label: "Getting started",
      kind: "link",
      available: true,
      href: GETTING_STARTED_URL,
      external: true,
    },
    {
      id: "contact",
      label: "Contact",
      kind: "link",
      available: true,
      href: `mailto:${CONTACT_EMAIL}`,
      external: true,
      hint: CONTACT_EMAIL,
    },
    { ...soon("discord", "Discord", "link"), external: true },
    soon("privacy", "Privacy policy", "link"),
    soon("terms", "Terms and conditions", "link"),
  ]),
];

/** The items a signed-in account or a guest sees, at this level only. */
export function itemsFor(items: readonly SettingsItem[], guest: boolean): SettingsItem[] {
  const audience = guest ? "guest" : "account";
  return items.filter((item) => item.audience === undefined || item.audience === audience);
}

/** Every item, pages first and then what they hold, in order. */
export function allSettingsItems(items: readonly SettingsItem[] = SETTINGS_ITEMS): SettingsItem[] {
  return items.flatMap((item) => [item, ...allSettingsItems(item.children ?? [])]);
}

/** Finds an item, at any depth, by its id. */
export function findSettingsItem(
  id: string,
  items: readonly SettingsItem[] = SETTINGS_ITEMS,
): SettingsItem | undefined {
  return allSettingsItems(items).find((item) => item.id === id);
}

/** The title at the top of a page. */
export function pageTitle(item: SettingsItem): string {
  return item.title ?? item.label;
}

/** The pages that lead to an item, outermost first, or null when it is not in the list. */
export function settingsPath(
  id: string,
  items: readonly SettingsItem[] = SETTINGS_ITEMS,
): SettingsItem[] | null {
  for (const item of items) {
    if (item.id === id) {
      return [];
    }
    const inner = settingsPath(id, item.children ?? []);
    if (inner !== null) {
      return [item, ...inner];
    }
  }
  return null;
}

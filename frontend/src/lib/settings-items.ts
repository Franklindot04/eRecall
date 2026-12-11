/**
 * Every item in the Settings panel, in the order it is shown. The panel is
 * drawn from this list alone.
 *
 * To switch an item on: build what it does (a control in
 * `src/components/settings-controls.tsx` for its id, an action handler, a
 * toggle, or an `href` for a link) and set `available` to true. Nothing else in
 * the panel changes. Items that are not available show a "Soon" tag and
 * cannot be changed.
 */

import { docsUrl } from "@/lib/docs";

export type SettingsKind = "page" | "toggle" | "link" | "action";

/**
 * The groups of the main list. "main" has no heading; "footer" sits at the
 * bottom, with Sign out set apart.
 */
export type SettingsGroup = "profile" | "main" | "account" | "help" | "footer";

export type SettingsItem = {
  /** A stable name for the item, used to find its control and in tests. */
  id: string;
  label: string;
  group: SettingsGroup;
  kind: SettingsKind;
  available: boolean;
  /** A short line under the label, such as the current value. */
  hint?: string;
  /** For a page: its title at the top, when it differs from the label. */
  title?: string;
  /** For a page: the items it holds, in order. */
  children?: SettingsItem[];
  /** For a link: where it goes. */
  href?: string;
  /** For a link: opens in a new tab, or the mail app for a mail link. */
  external?: boolean;
  /** Shown on its own, with space above it. */
  apart?: boolean;
};

export const CONTACT_EMAIL = "ajerofranklin_dev@proton.me";

/** The documentation the "Getting started" link opens. */
export const GETTING_STARTED_URL = docsUrl("docs/development.md");

type Child = Omit<SettingsItem, "group">;

function page(
  id: string,
  label: string,
  group: SettingsGroup,
  children: Child[],
  extra: Partial<SettingsItem> = {},
): SettingsItem {
  const items = children.map((child) => ({ ...child, group }));
  return {
    id,
    label,
    group,
    kind: "page",
    // A page opens when anything on it can be used.
    available: items.some((child) => child.available),
    children: items,
    ...extra,
  };
}

function soon(id: string, label: string, kind: SettingsKind, hint?: string): Child {
  return { id, label, kind, available: false, ...(hint ? { hint } : {}) };
}

export const SETTINGS_ITEMS: readonly SettingsItem[] = [
  page("account", "Account", "profile", [
    { id: "account-name", label: "Your name", kind: "action", available: true },
    soon("email", "Email", "action", "Comes with sign-in"),
  ]),
  page("general", "General", "main", [
    { id: "name", label: "Name", kind: "action", available: true },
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
  page("notifications", "Notifications", "main", [
    soon("reply-ready", "When a reply is ready", "toggle"),
    soon("memory-updates", "When a memory changes", "toggle"),
  ]),
  page("preferences", "Preferences", "main", [
    soon("memory", "Memory", "toggle", "Keep and use memories in replies"),
    soon("custom-instructions", "Custom instructions", "action"),
    {
      id: "manage-memories",
      label: "Manage memories",
      kind: "link",
      available: true,
      href: "/memories",
    },
  ]),
  {
    id: "incognito",
    label: "Incognito mode",
    group: "main",
    kind: "toggle",
    available: false,
    hint: "Chats that are not kept or remembered",
  },
  page("storage", "Storage", "main", [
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
  page("security", "Security and login", "account", [
    soon("password", "Password", "action"),
    soon("two-factor", "Two-factor authentication", "toggle"),
    soon("sessions", "Active sessions", "action"),
  ]),
  page("usage", "Usage and limits", "account", [
    soon("usage-messages", "Messages this month", "action"),
    soon("usage-limits", "Plan limits", "action"),
  ]),
  page("credits", "Credits", "account", [
    soon("credit-balance", "Balance", "action"),
    soon("buy-credits", "Buy credits", "action"),
  ]),
  page("manage-accounts", "Manage accounts", "account", [
    soon("add-account", "Add account", "action"),
  ]),
  {
    id: "getting-started",
    label: "Getting started",
    group: "help",
    kind: "link",
    available: true,
    href: GETTING_STARTED_URL,
    external: true,
  },
  {
    id: "contact",
    label: "Contact",
    group: "help",
    kind: "link",
    available: true,
    href: `mailto:${CONTACT_EMAIL}`,
    external: true,
    hint: CONTACT_EMAIL,
  },
  {
    id: "discord",
    label: "Discord",
    group: "help",
    kind: "link",
    available: false,
    external: true,
  },
  { id: "privacy", label: "Privacy policy", group: "footer", kind: "link", available: false },
  { id: "terms", label: "Terms and conditions", group: "footer", kind: "link", available: false },
  {
    id: "sign-out",
    label: "Sign out",
    group: "footer",
    kind: "action",
    available: false,
    apart: true,
  },
];

/** The headings of the groups that have one. */
export const GROUP_HEADINGS: Partial<Record<SettingsGroup, string>> = {
  account: "Account",
  help: "Help",
};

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

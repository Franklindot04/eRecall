import { describe, expect, it } from "vitest";

import {
  CONTACT_EMAIL,
  GETTING_STARTED_URL,
  SETTINGS_ITEMS,
  type SettingsItem,
  allSettingsItems,
  findSettingsItem,
  itemsFor,
  pageTitle,
  settingsPath,
} from "@/lib/settings-items";

const all = allSettingsItems();
const pages = all.filter((item) => item.kind === "page");

function labels(items: readonly SettingsItem[]): string[] {
  return items.map((item) => item.label);
}

function childLabels(id: string): string[] {
  return labels(findSettingsItem(id)?.children ?? []);
}

describe("the Settings list", () => {
  it("shows one row per page on the main list, in order", () => {
    expect(labels(SETTINGS_ITEMS)).toEqual([
      "Profile",
      "General",
      "Notifications",
      "Memory and privacy",
      "Account",
      "Help and legal",
    ]);
    for (const item of SETTINGS_ITEMS) {
      expect(item.kind, item.id).toBe("page");
    }
  });

  it("lists what each page holds, in order", () => {
    expect(childLabels("profile")).toEqual(["Your name", "Email"]);
    expect(childLabels("general")).toEqual([
      "Theme",
      "Accent colour",
      "Language",
      "Intelligence level",
      "Auto-correct spelling",
      "Haptic feedback",
    ]);
    expect(childLabels("notifications")).toEqual([
      "When a reply is ready",
      "When a memory changes",
    ]);
    expect(childLabels("memory-and-privacy")).toEqual([
      "Memory",
      "Custom instructions",
      "Manage memories",
      "Incognito mode",
      "Storage",
    ]);
    expect(childLabels("account")).toEqual([
      "Security and login",
      "Usage and limits",
      "Credits",
      "Manage accounts",
      "Sign in",
      "Sign out",
    ]);
    expect(childLabels("help-and-legal")).toEqual([
      "Getting started",
      "Contact",
      "Discord",
      "Privacy policy",
      "Terms and conditions",
    ]);
  });

  it("nests Storage in Memory and privacy, and two pages in Account", () => {
    expect(childLabels("storage")).toEqual([
      "Conversations",
      "Memories",
      "Export memories",
      "Delete all conversations",
    ]);
    expect(childLabels("security")).toEqual([
      "Password",
      "Two-factor authentication",
      "Active sessions",
    ]);
    expect(childLabels("manage-accounts")).toEqual(["Add account"]);
    expect(labels(settingsPath("storage") ?? [])).toEqual(["Memory and privacy"]);
    expect(labels(settingsPath("export-memories") ?? [])).toEqual([
      "Memory and privacy",
      "Storage",
    ]);
    expect(labels(settingsPath("security") ?? [])).toEqual(["Account"]);
    expect(labels(settingsPath("manage-accounts") ?? [])).toEqual(["Account"]);
    expect(settingsPath("profile")).toEqual([]);
    expect(settingsPath("nothing-like-this")).toBeNull();
  });

  it("goes at most three levels deep", () => {
    for (const item of all) {
      expect((settingsPath(item.id) ?? []).length, item.id).toBeLessThanOrEqual(2);
    }
  });

  it("gives every page a title and at least one item", () => {
    for (const item of pages) {
      expect(pageTitle(item).length, item.id).toBeGreaterThan(0);
      expect(item.children?.length ?? 0, item.id).toBeGreaterThan(0);
    }
  });

  it("gives children only to pages", () => {
    for (const item of all.filter((entry) => entry.kind !== "page")) {
      expect(item.children, item.id).toBeUndefined();
    }
  });

  it("has no two items with the same id", () => {
    expect(new Set(all.map((item) => item.id)).size).toBe(all.length);
  });

  it("makes only the built items available", () => {
    const available = all
      .filter((item) => item.available && item.kind !== "page")
      .map((item) => item.id);
    expect(available).toEqual([
      "name",
      "email",
      "theme",
      "auto-correct",
      "manage-memories",
      "conversation-count",
      "memory-count",
      "export-memories",
      "sessions",
      "sign-in",
      "sign-out",
      "getting-started",
      "contact",
    ]);
  });

  it("opens a page only when something on it can be used", () => {
    for (const item of pages) {
      expect(item.available, item.id).toBe(item.children?.some((child) => child.available));
    }
    expect(pages.filter((item) => item.available).map((item) => item.id)).toEqual([
      "profile",
      "general",
      "memory-and-privacy",
      "storage",
      "account",
      "security",
      "help-and-legal",
    ]);
    expect(pages.filter((item) => !item.available).map((item) => item.id)).toEqual([
      "notifications",
      "manage-accounts",
    ]);
  });

  it("gives every available link somewhere to go", () => {
    for (const item of all.filter((entry) => entry.kind === "link" && entry.available)) {
      expect(item.href, item.id).toBeTruthy();
    }
    expect(findSettingsItem("contact")?.href).toBe(`mailto:${CONTACT_EMAIL}`);
    expect(findSettingsItem("getting-started")?.href).toBe(GETTING_STARTED_URL);
    expect(GETTING_STARTED_URL).toMatch(/^https:\/\/.*docs\/development\.md$/);
  });

  it("sets Sign in and Sign out apart at the bottom of Account", () => {
    const account = findSettingsItem("account")?.children ?? [];
    expect(account.slice(-2).map((item) => item.id)).toEqual(["sign-in", "sign-out"]);
    expect(all.filter((item) => item.apart).map((item) => item.id)).toEqual([
      "sign-in",
      "sign-out",
    ]);
  });
});

describe("what guests and accounts see in Settings", () => {
  function ids(items: readonly SettingsItem[]): string[] {
    return items.map((item) => item.id);
  }

  it("hides Memory and privacy from guests", () => {
    expect(ids(itemsFor(SETTINGS_ITEMS, true))).toEqual([
      "profile",
      "general",
      "notifications",
      "account",
      "help-and-legal",
    ]);
    expect(ids(itemsFor(SETTINGS_ITEMS, false))).toContain("memory-and-privacy");
  });

  it("gives guests Sign in and accounts Sign out, Email and Security", () => {
    const account = findSettingsItem("account")?.children ?? [];
    const profile = findSettingsItem("profile")?.children ?? [];
    expect(ids(itemsFor(account, true))).toEqual([
      "usage",
      "credits",
      "manage-accounts",
      "sign-in",
    ]);
    expect(ids(itemsFor(account, false))).toEqual([
      "security",
      "usage",
      "credits",
      "manage-accounts",
      "sign-out",
    ]);
    expect(ids(itemsFor(profile, true))).toEqual(["name"]);
    expect(ids(itemsFor(profile, false))).toEqual(["name", "email"]);
  });

  it("never shows a memories item to guests", () => {
    const shown = (items: readonly SettingsItem[]): SettingsItem[] =>
      itemsFor(items, true).flatMap((item) => [item, ...shown(item.children ?? [])]);
    for (const item of shown(SETTINGS_ITEMS)) {
      expect(item.label.toLowerCase(), item.id).not.toContain("memor");
    }
  });
});

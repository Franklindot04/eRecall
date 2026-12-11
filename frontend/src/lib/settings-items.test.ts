import { describe, expect, it } from "vitest";

import {
  CONTACT_EMAIL,
  GETTING_STARTED_URL,
  SETTINGS_ITEMS,
  type SettingsItem,
  allSettingsItems,
  findSettingsItem,
  pageTitle,
} from "@/lib/settings-items";

const all = allSettingsItems();
const pages = all.filter((item) => item.kind === "page");

function labels(items: readonly SettingsItem[]): string[] {
  return items.map((item) => item.label);
}

describe("the Settings list", () => {
  it("shows the groups in order: profile, main, account, help, footer", () => {
    const groups = SETTINGS_ITEMS.map((item) => item.group);
    const order = ["profile", "main", "account", "help", "footer"];
    expect(groups).toEqual([...groups].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
    expect(labels(SETTINGS_ITEMS)).toEqual([
      "Account",
      "General",
      "Notifications",
      "Preferences",
      "Incognito mode",
      "Storage",
      "Security and login",
      "Usage and limits",
      "Credits",
      "Manage accounts",
      "Getting started",
      "Contact",
      "Discord",
      "Privacy policy",
      "Terms and conditions",
      "Sign out",
    ]);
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

  it("has no two items with the same label or id", () => {
    expect(new Set(labels(all)).size).toBe(all.length);
    expect(new Set(all.map((item) => item.id)).size).toBe(all.length);
  });

  it("lists what General, Preferences, Storage and Security and login hold, in order", () => {
    expect(labels(findSettingsItem("general")?.children ?? [])).toEqual([
      "Name",
      "Theme",
      "Accent colour",
      "Language",
      "Intelligence level",
      "Auto-correct spelling",
      "Haptic feedback",
    ]);
    expect(labels(findSettingsItem("preferences")?.children ?? [])).toEqual([
      "Memory",
      "Custom instructions",
      "Manage memories",
    ]);
    expect(labels(findSettingsItem("storage")?.children ?? [])).toEqual([
      "Conversations",
      "Memories",
      "Export memories",
      "Delete all conversations",
    ]);
    expect(labels(findSettingsItem("security")?.children ?? [])).toEqual([
      "Password",
      "Two-factor authentication",
      "Active sessions",
    ]);
    expect(labels(findSettingsItem("manage-accounts")?.children ?? [])).toEqual(["Add account"]);
  });

  it("makes only the built items available", () => {
    const available = all
      .filter((item) => item.available && item.kind !== "page")
      .map((item) => item.id);
    expect(available).toEqual([
      "account-name",
      "name",
      "theme",
      "auto-correct",
      "manage-memories",
      "conversation-count",
      "memory-count",
      "export-memories",
      "getting-started",
      "contact",
    ]);
  });

  it("opens a page only when something on it can be used", () => {
    for (const item of pages) {
      expect(item.available, item.id).toBe(item.children?.some((child) => child.available));
    }
    expect(pages.filter((item) => item.available).map((item) => item.id)).toEqual([
      "account",
      "general",
      "preferences",
      "storage",
    ]);
  });

  it("gives every page's items the page's group", () => {
    for (const item of pages) {
      for (const child of item.children ?? []) {
        expect(child.group, child.id).toBe(item.group);
      }
    }
  });

  it("gives every available link somewhere to go", () => {
    for (const item of all.filter((entry) => entry.kind === "link" && entry.available)) {
      expect(item.href, item.id).toBeTruthy();
    }
    expect(findSettingsItem("contact")?.href).toBe(`mailto:${CONTACT_EMAIL}`);
    expect(findSettingsItem("getting-started")?.href).toBe(GETTING_STARTED_URL);
    expect(GETTING_STARTED_URL).toMatch(/^https:\/\/.*docs\/development\.md$/);
  });

  it("sets Sign out apart at the bottom", () => {
    const last = SETTINGS_ITEMS[SETTINGS_ITEMS.length - 1];
    expect(last.id).toBe("sign-out");
    expect(last.apart).toBe(true);
  });
});

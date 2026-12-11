import { describe, expect, it } from "vitest";

import {
  SIDEBAR_STORAGE_KEY,
  type SidebarStorage,
  readSidebarCollapsed,
  saveSidebarCollapsed,
} from "@/lib/sidebar-state";

function memoryStorage(): SidebarStorage & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
  };
}

const blocked: SidebarStorage = {
  getItem: () => {
    throw new Error("Storage is blocked.");
  },
  setItem: () => {
    throw new Error("Storage is blocked.");
  },
};

describe("the sidebar's collapsed choice", () => {
  it("has no choice when nothing is saved", () => {
    expect(readSidebarCollapsed(memoryStorage())).toBeNull();
    expect(readSidebarCollapsed(null)).toBeNull();
  });

  it("keeps the choice", () => {
    const storage = memoryStorage();
    expect(saveSidebarCollapsed(true, storage)).toBe(true);
    expect(storage.values.get(SIDEBAR_STORAGE_KEY)).toBe("collapsed");
    expect(readSidebarCollapsed(storage)).toBe(true);
    saveSidebarCollapsed(false, storage);
    expect(readSidebarCollapsed(storage)).toBe(false);
  });

  it("reads any other value as no choice", () => {
    const storage = memoryStorage();
    storage.setItem(SIDEBAR_STORAGE_KEY, "sideways");
    expect(readSidebarCollapsed(storage)).toBeNull();
  });

  it("does not fail when storage is blocked", () => {
    expect(readSidebarCollapsed(blocked)).toBeNull();
    expect(saveSidebarCollapsed(true, blocked)).toBe(false);
  });
});

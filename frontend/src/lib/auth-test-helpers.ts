/** A browser stand-in for the auth tests, which run in Node. */

import { vi } from "vitest";

export class MemoryStorage {
  private readonly items = new Map<string, string>();

  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }

  removeItem(key: string): void {
    this.items.delete(key);
  }
}

/** Puts a window with storage and an address in place, and returns the storage. */
export function stubWindow(pathname = "/", search = ""): MemoryStorage {
  const localStorage = new MemoryStorage();
  vi.stubGlobal("window", {
    localStorage,
    location: { origin: "http://127.0.0.1:3000", pathname, search, hash: "", assign: vi.fn() },
    addEventListener: vi.fn(),
  });
  return localStorage;
}

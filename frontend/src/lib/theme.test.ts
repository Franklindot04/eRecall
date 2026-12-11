import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_THEME_CHOICE,
  THEME_CHOICES,
  THEME_STORAGE_KEY,
  isThemeChoice,
  readThemeChoice,
  resolveTheme,
  themeScript,
} from "@/lib/theme";

type Setup = {
  /** What browser storage holds under the theme key; undefined for nothing. */
  saved?: string;
  /** Storage throws, as when the browser blocks it. */
  blocked?: boolean;
  systemDark?: boolean;
};

// A stand-in for the few browser parts the theme code touches.
function fakeBrowser({ saved, blocked = false, systemDark = false }: Setup) {
  const storage = {
    getItem: (key: string) => {
      if (blocked) {
        throw new Error("blocked");
      }
      return key === THEME_STORAGE_KEY ? (saved ?? null) : null;
    },
    setItem: () => {
      if (blocked) {
        throw new Error("blocked");
      }
    },
  };
  const matchMedia = (query: string) => ({
    matches: query === "(prefers-color-scheme: dark)" && systemDark,
  });
  const documentElement = { dataset: {} as Record<string, string> };
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("window", { localStorage: storage, matchMedia });
  vi.stubGlobal("document", { documentElement });
  return documentElement;
}

// Runs the script that sets the theme before the first paint, and returns the theme it set.
function runThemeScript(setup: Setup): string | undefined {
  const root = fakeBrowser(setup);
  new Function(themeScript)();
  return root.dataset.theme;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the theme default", () => {
  it("is dark", () => {
    expect(DEFAULT_THEME_CHOICE).toBe("dark");
  });

  it("lists Dark, Light and System in that order", () => {
    expect(THEME_CHOICES).toEqual(["dark", "light", "system"]);
  });
});

describe("themeScript", () => {
  it("sets dark when nothing is saved, whatever the system asks for", () => {
    expect(runThemeScript({})).toBe("dark");
    expect(runThemeScript({ systemDark: false })).toBe("dark");
  });

  it("sets dark when storage is blocked", () => {
    expect(runThemeScript({ blocked: true })).toBe("dark");
  });

  it("sets dark when the saved value is not a choice", () => {
    expect(runThemeScript({ saved: "purple" })).toBe("dark");
  });

  it("sets the saved choice", () => {
    expect(runThemeScript({ saved: "light" })).toBe("light");
    expect(runThemeScript({ saved: "dark" })).toBe("dark");
  });

  it("follows the system for a saved System choice", () => {
    expect(runThemeScript({ saved: "system", systemDark: false })).toBe("light");
    expect(runThemeScript({ saved: "system", systemDark: true })).toBe("dark");
  });
});

describe("readThemeChoice", () => {
  it("is dark when nothing is saved", () => {
    fakeBrowser({});
    expect(readThemeChoice()).toBe("dark");
  });

  it("is dark when storage is blocked and nothing was chosen on the page", () => {
    fakeBrowser({ blocked: true });
    expect(readThemeChoice()).toBe("dark");
  });

  it("reads a saved choice", () => {
    fakeBrowser({ saved: "system" });
    expect(readThemeChoice()).toBe("system");
  });
});

describe("resolveTheme", () => {
  it("keeps Dark and Light as they are", () => {
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
  });

  it("turns System into the system setting", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });
});

describe("isThemeChoice", () => {
  it("accepts only the three choices", () => {
    expect(["dark", "light", "system"].every(isThemeChoice)).toBe(true);
    expect(isThemeChoice("Dark")).toBe(false);
    expect(isThemeChoice(null)).toBe(false);
  });
});

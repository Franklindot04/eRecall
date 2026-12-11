import { afterEach, describe, expect, it } from "vitest";

import {
  SPELLING_STORAGE_KEY,
  type SpellingStorage,
  readSpelling,
  resetSpellingForTests,
  saveSpelling,
  spellingAttributes,
} from "@/lib/spelling";

function memoryStorage(initial: Record<string, string> = {}): SpellingStorage & {
  values: Record<string, string>;
} {
  const values = { ...initial };
  return {
    values,
    getItem: (key) => values[key] ?? null,
    setItem: (key, value) => {
      values[key] = value;
    },
  };
}

const blocked: SpellingStorage = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
};

afterEach(resetSpellingForTests);

describe("readSpelling", () => {
  it("is on when nothing is saved", () => {
    expect(readSpelling(memoryStorage())).toBe(true);
  });

  it("reads a saved choice", () => {
    expect(readSpelling(memoryStorage({ [SPELLING_STORAGE_KEY]: "off" }))).toBe(false);
    expect(readSpelling(memoryStorage({ [SPELLING_STORAGE_KEY]: "on" }))).toBe(true);
  });

  it("stays on for a value it does not know", () => {
    expect(readSpelling(memoryStorage({ [SPELLING_STORAGE_KEY]: "maybe" }))).toBe(true);
  });

  it("is on when storage is blocked or missing", () => {
    expect(readSpelling(blocked)).toBe(true);
    expect(readSpelling(null)).toBe(true);
  });
});

describe("saveSpelling", () => {
  it("saves the choice so it is read back", () => {
    const storage = memoryStorage();
    saveSpelling(false, storage);
    expect(storage.values[SPELLING_STORAGE_KEY]).toBe("off");
    expect(readSpelling(storage)).toBe(false);
    saveSpelling(true, storage);
    expect(readSpelling(storage)).toBe(true);
  });

  it("keeps the choice for the open page when storage is blocked", () => {
    expect(() => saveSpelling(false, blocked)).not.toThrow();
    expect(readSpelling(blocked)).toBe(false);
  });
});

describe("spellingAttributes", () => {
  it("turns checking and correcting on and off together", () => {
    expect(spellingAttributes(true)).toEqual({ spellCheck: true, autoCorrect: "on" });
    expect(spellingAttributes(false)).toEqual({ spellCheck: false, autoCorrect: "off" });
  });
});

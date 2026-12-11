/**
 * Auto-correct spelling: whether the message box and the memory editor ask the
 * browser to check spelling and correct words as you type. On by default, and
 * saved in browser storage. When storage is blocked the choice still applies to
 * the open page.
 */

export const SPELLING_STORAGE_KEY = "erecall-spelling";

export const DEFAULT_SPELLING = true;

/** The parts of browser storage this setting uses, so tests can pass their own. */
export type SpellingStorage = Pick<Storage, "getItem" | "setItem">;

// The last choice made on this page, for when browser storage is blocked.
let pageChoice: boolean | null = null;

const listeners = new Set<() => void>();

function browserStorage(): SpellingStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Reads the saved choice: "off" turns it off, and anything else leaves it on. */
export function readSpelling(storage: SpellingStorage | null = browserStorage()): boolean {
  try {
    const saved = storage?.getItem(SPELLING_STORAGE_KEY);
    if (saved === "on" || saved === "off") {
      return saved === "on";
    }
  } catch {
    // Storage is blocked; fall back to the choice made on this page.
  }
  return pageChoice ?? DEFAULT_SPELLING;
}

/** Saves the choice and tells every open message box and editor. */
export function saveSpelling(
  on: boolean,
  storage: SpellingStorage | null = browserStorage(),
): void {
  pageChoice = on;
  try {
    storage?.setItem(SPELLING_STORAGE_KEY, on ? "on" : "off");
  } catch {
    // Storage is blocked; the choice still applies to this page.
  }
  listeners.forEach((listener) => listener());
}

export function subscribeSpelling(listener: () => void): () => void {
  // A choice made in another tab arrives as a storage event.
  const fromOtherTab = (event: StorageEvent) => {
    if (event.key === SPELLING_STORAGE_KEY) {
      listener();
    }
  };
  listeners.add(listener);
  window.addEventListener("storage", fromOtherTab);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", fromOtherTab);
  };
}

/** The attributes a text field gets for the choice. */
export function spellingAttributes(on: boolean): {
  spellCheck: boolean;
  autoCorrect: "on" | "off";
} {
  return { spellCheck: on, autoCorrect: on ? "on" : "off" };
}

/** Forgets the choice made on this page. Only the tests use it. */
export function resetSpellingForTests(): void {
  pageChoice = null;
}

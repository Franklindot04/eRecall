export type ThemeChoice = "system" | "light" | "dark";

export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "erecall-theme";

export const THEME_CHOICES: readonly ThemeChoice[] = ["system", "light", "dark"];

function isChoice(value: unknown): value is ThemeChoice {
  return value === "system" || value === "light" || value === "dark";
}

// The last choice made on this page, for when browser storage is blocked.
let unsavedChoice: ThemeChoice | null = null;

/** Reads the saved choice. Storage can be blocked; then the last choice on this page counts. */
export function readThemeChoice(): ThemeChoice {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isChoice(saved) ? saved : (unsavedChoice ?? "system");
  } catch {
    return unsavedChoice ?? "system";
  }
}

export function saveThemeChoice(choice: ThemeChoice): void {
  unsavedChoice = choice;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, choice);
  } catch {
    // The choice still applies to this page; it is just not kept.
  }
}

export function systemTheme(): Theme {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyTheme(choice: ThemeChoice): void {
  const theme = choice === "system" ? systemTheme() : choice;
  document.documentElement.dataset.theme = theme;
}

/**
 * Runs in <head> before the page is painted, so the saved theme is in place on
 * the first frame. It repeats readThemeChoice and applyTheme in plain script.
 */
export const themeScript = `(function(){var c="system";try{var s=localStorage.getItem("${THEME_STORAGE_KEY}");if(s==="light"||s==="dark"||s==="system")c=s}catch(e){}var d=c==="dark"||(c==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=d?"dark":"light"})()`;

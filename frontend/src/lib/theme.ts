export type ThemeChoice = "dark" | "light" | "system";

export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "erecall-theme";

/** The order the Settings panel shows the choices in. */
export const THEME_CHOICES: readonly ThemeChoice[] = ["dark", "light", "system"];

/** Used when nothing is saved, or the saved value is not a choice. */
export const DEFAULT_THEME_CHOICE: ThemeChoice = "dark";

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === "system" || value === "light" || value === "dark";
}

/** The theme a choice comes to, given whether the system asks for dark. */
export function resolveTheme(choice: ThemeChoice, systemPrefersDark: boolean): Theme {
  if (choice === "system") {
    return systemPrefersDark ? "dark" : "light";
  }
  return choice;
}

// The last choice made on this page, for when browser storage is blocked.
let unsavedChoice: ThemeChoice | null = null;

/** Reads the saved choice. Storage can be blocked; then the last choice on this page counts. */
export function readThemeChoice(): ThemeChoice {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeChoice(saved) ? saved : (unsavedChoice ?? DEFAULT_THEME_CHOICE);
  } catch {
    return unsavedChoice ?? DEFAULT_THEME_CHOICE;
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

export function systemPrefersDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/** The colour browsers on phones give their bars in each theme: the app's background colour. */
export const THEME_COLORS: Record<Theme, string> = { dark: "#040404", light: "#f8f0e4" };

/**
 * Sets every theme-color tag to the theme in use. The tags start out following
 * the system setting; a theme chosen in Settings takes over from it.
 */
export function syncThemeColor(theme: Theme): void {
  document.querySelectorAll('meta[name="theme-color"]').forEach((tag) => {
    tag.setAttribute("content", THEME_COLORS[theme]);
  });
}

export function applyTheme(choice: ThemeChoice): void {
  const theme = resolveTheme(choice, systemPrefersDark());
  document.documentElement.dataset.theme = theme;
  syncThemeColor(theme);
}

/**
 * Runs in <head> before the page is painted, so the saved theme is in place on
 * the first frame. It repeats readThemeChoice and applyTheme in plain script:
 * dark when nothing is saved.
 */
export const themeScript = `(function(){var c="${DEFAULT_THEME_CHOICE}";try{var s=localStorage.getItem("${THEME_STORAGE_KEY}");if(s==="light"||s==="dark"||s==="system")c=s}catch(e){}var d=c==="dark"||(c==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=d?"dark":"light"})()`;

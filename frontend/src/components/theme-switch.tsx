"use client";

import { type KeyboardEvent, useEffect, useRef, useSyncExternalStore } from "react";

import { MonitorIcon, MoonIcon, SunIcon } from "@/components/icons";
import { nextIndex } from "@/lib/menu-keys";
import {
  DEFAULT_THEME_CHOICE,
  THEME_CHOICES,
  THEME_STORAGE_KEY,
  type ThemeChoice,
  applyTheme,
  readThemeChoice,
  saveThemeChoice,
} from "@/lib/theme";

const options: Record<ThemeChoice, { label: string; hint: string; Icon: typeof SunIcon }> = {
  dark: { label: "Dark", hint: "The default", Icon: MoonIcon },
  light: { label: "Light", hint: "Warm and bright", Icon: SunIcon },
  system: { label: "System", hint: "Follows your device", Icon: MonitorIcon },
};

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  // A choice made in another tab arrives as a storage event.
  const fromOtherTab = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY) {
      applyTheme(readThemeChoice());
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

/** Keeps the page in step with the system setting while "System" is chosen. */
export function useFollowSystemTheme() {
  const choice = useSyncExternalStore(subscribe, readThemeChoice, () => DEFAULT_THEME_CHOICE);
  useEffect(() => {
    if (choice !== "system") {
      return;
    }
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = () => applyTheme("system");
    query.addEventListener("change", follow);
    return () => query.removeEventListener("change", follow);
  }, [choice]);
}

/** Dark, Light and System as a radio group. Arrow keys move between them. */
export function ThemeSwitch() {
  // The server does not know the saved choice and renders the default; the
  // script in <head> has already applied the theme, and the switch catches up
  // after hydration.
  const choice = useSyncExternalStore(subscribe, readThemeChoice, () => DEFAULT_THEME_CHOICE);
  const buttons = useRef<Record<ThemeChoice, HTMLButtonElement | null>>({
    dark: null,
    light: null,
    system: null,
  });

  function choose(next: ThemeChoice, focus = false) {
    saveThemeChoice(next);
    applyTheme(next);
    listeners.forEach((listener) => listener());
    if (focus) {
      buttons.current[next]?.focus();
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const next = nextIndex(event.key, THEME_CHOICES.indexOf(choice), THEME_CHOICES.length, "both");
    if (next !== null) {
      event.preventDefault();
      choose(THEME_CHOICES[next], true);
    }
  }

  return (
    <div
      role="radiogroup"
      aria-labelledby="theme-label"
      onKeyDown={onKeyDown}
      className="flex flex-col gap-1"
    >
      {THEME_CHOICES.map((value) => {
        const { label, hint, Icon } = options[value];
        const checked = value === choice;
        return (
          <button
            key={value}
            ref={(element) => {
              buttons.current[value] = element;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            onClick={() => choose(value)}
            className={`flex items-center gap-3 rounded-[12px] border px-3 py-2 text-left transition-colors ${
              checked
                ? "border-accent-line bg-accent-soft text-fg"
                : "border-transparent text-fg-muted hover:bg-surface-hover hover:text-fg"
            }`}
          >
            <Icon size={17} className={checked ? "text-accent-text" : ""} />
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="text-sm font-medium">{label}</span>
              <span className="text-xs text-fg-faint">{hint}</span>
            </span>
            <span
              aria-hidden="true"
              className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                checked ? "border-accent-text" : "border-line-strong"
              }`}
            >
              {checked && <span className="h-2 w-2 rounded-full bg-accent-text" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

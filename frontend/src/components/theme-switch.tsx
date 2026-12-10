"use client";

import { type KeyboardEvent, useEffect, useRef, useSyncExternalStore } from "react";

import { MonitorIcon, MoonIcon, SunIcon } from "@/components/icons";
import {
  THEME_CHOICES,
  THEME_STORAGE_KEY,
  type ThemeChoice,
  applyTheme,
  readThemeChoice,
  saveThemeChoice,
} from "@/lib/theme";

const options: Record<ThemeChoice, { label: string; Icon: typeof SunIcon }> = {
  system: { label: "System", Icon: MonitorIcon },
  light: { label: "Light", Icon: SunIcon },
  dark: { label: "Dark", Icon: MoonIcon },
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

/** System, Light and Dark as a radio group. Arrow keys move between them. */
export function ThemeSwitch() {
  // The server does not know the saved choice and renders "System"; the script
  // in <head> has already applied the theme, and the switch catches up after
  // hydration.
  const choice = useSyncExternalStore(subscribe, readThemeChoice, () => "system" as const);
  const buttons = useRef<Record<ThemeChoice, HTMLButtonElement | null>>({
    system: null,
    light: null,
    dark: null,
  });

  // While "System" is chosen, follow the system setting as it changes.
  useEffect(() => {
    if (choice !== "system") {
      return;
    }
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = () => applyTheme("system");
    query.addEventListener("change", follow);
    return () => query.removeEventListener("change", follow);
  }, [choice]);

  function choose(next: ThemeChoice, focus = false) {
    saveThemeChoice(next);
    applyTheme(next);
    listeners.forEach((listener) => listener());
    if (focus) {
      buttons.current[next]?.focus();
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = THEME_CHOICES.indexOf(choice);
    let next: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      next = (index + 1) % THEME_CHOICES.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      next = (index - 1 + THEME_CHOICES.length) % THEME_CHOICES.length;
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = THEME_CHOICES.length - 1;
    }
    if (next !== null) {
      event.preventDefault();
      choose(THEME_CHOICES[next], true);
    }
  }

  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      onKeyDown={onKeyDown}
      className="flex items-center rounded-lg border border-line bg-bg-subtle p-0.5"
    >
      {THEME_CHOICES.map((value) => {
        const { label, Icon } = options[value];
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
            aria-label={`${label} theme`}
            title={`${label} theme`}
            tabIndex={checked ? 0 : -1}
            onClick={() => choose(value)}
            className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
              checked ? "bg-surface text-fg shadow-soft" : "text-fg-faint hover:text-fg"
            }`}
          >
            <Icon size={15} />
          </button>
        );
      })}
    </div>
  );
}

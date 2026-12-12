"use client";

import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { ChevronLeftIcon, CloseIcon } from "@/components/icons";
import { type SettingsContext, SettingsEntry } from "@/components/settings-controls";
import { useProfile } from "@/components/profile-context";
import { useShell } from "@/components/shell-context";
import { iconButton } from "@/components/ui";
import {
  SETTINGS_ITEMS,
  type SettingsItem,
  findSettingsItem,
  itemsFor,
  pageTitle,
  settingsPath,
} from "@/lib/settings-items";

export const SETTINGS_PANEL_ID = "settings-panel";

const FOCUSABLE =
  'a[href], button, input, textarea, select, label, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea, select, [tabindex]:not([tabindex="-1"])';

/** A list of items. Items set apart, such as Sign out, follow under a line. */
function ItemList({ items, context }: { items: SettingsItem[]; context: SettingsContext }) {
  const together = items.filter((item) => !item.apart);
  const apart = items.filter((item) => item.apart);
  return (
    <>
      <ul className="flex flex-col gap-0.5">
        {together.map((item) => (
          <li key={item.id}>
            <SettingsEntry item={item} context={context} />
          </li>
        ))}
      </ul>
      {apart.length > 0 && (
        <ul className="mt-2 flex flex-col gap-0.5 border-t border-line pt-2">
          {apart.map((item) => (
            <li key={item.id}>
              <SettingsEntry item={item} context={context} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * The Settings panel, drawn from the list in `src/lib/settings-items.ts`. From
 * 768 px up it sits just above the account row, takes at most a quarter of the
 * sidebar's height and scrolls inside when its content is taller. The main
 * list has no header of its own: it is one short row per page. Below 768 px it
 * covers the whole screen, with its title and a close button.
 *
 * A row with ">" opens its page inside the panel, which slides in with a back
 * button and the page title; a page can open a page of its own. Back or Escape
 * goes up one page, with focus on the row that opened it. On the main list,
 * Escape, the account row or a click outside closes the panel, and focus goes
 * back to the account row.
 */
export function SettingsPanel({
  narrow,
  maxHeight,
  onChoose,
  onViewAll,
}: {
  narrow: boolean;
  /** In the sidebar, the most the panel may take: a quarter of the sidebar. */
  maxHeight: number | string;
  onChoose: () => void;
  onViewAll: (opener: HTMLElement) => void;
}) {
  const { closeSettings, settingsFocus } = useShell();
  const { isGuest } = useProfile();
  const box = useRef<HTMLDivElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const openedForName = settingsFocus === "name";
  // The open pages, deepest last. Settings opened for the name starts on the
  // page that holds the name field.
  const [stack, setStack] = useState<string[]>(() =>
    openedForName ? (settingsPath("name") ?? []).map((item) => item.id) : [],
  );
  const [autoFocusName, setAutoFocusName] = useState(openedForName);
  const [direction, setDirection] = useState<"in" | "back">("in");
  // Where focus goes once the next view is drawn.
  const focusNext = useRef<string | null>(null);
  const current = stack.length > 0 ? findSettingsItem(stack[stack.length - 1]) : undefined;

  useEffect(() => {
    // The name field takes focus itself when Settings opened for it.
    if (!openedForName) {
      box.current?.focus({ preventScroll: true });
    }
    function onPointerDown(event: PointerEvent) {
      const target = event.target as HTMLElement;
      // The account row closes the panel itself.
      if (box.current?.contains(target) || target.closest("[data-settings-button]")) {
        return;
      }
      // A click on something that takes focus keeps it there; any other click
      // sends focus back to the account row.
      if (target.closest(FOCUSABLE) === null) {
        event.preventDefault();
        closeSettings(true);
      } else {
        closeSettings(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [closeSettings, openedForName]);

  useEffect(() => {
    const target = focusNext.current;
    focusNext.current = null;
    if (target === null) {
      return;
    }
    box.current?.scrollTo({ top: 0 });
    if (target === "back") {
      backButton.current?.focus({ preventScroll: true });
      return;
    }
    const row = box.current?.querySelector<HTMLElement>(`[data-settings-row="${target}"]`);
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  }, [stack]);

  function openPage(item: SettingsItem) {
    focusNext.current = "back";
    setAutoFocusName(false);
    setDirection("in");
    setStack((pages) => [...pages, item.id]);
  }

  function goBack() {
    focusNext.current = stack[stack.length - 1] ?? null;
    setAutoFocusName(false);
    setDirection("back");
    setStack((pages) => pages.slice(0, -1));
  }

  const context: SettingsContext = {
    autoFocusName,
    oneLine: false,
    onChoose,
    onViewAll,
    onOpenPage: openPage,
  };

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (stack.length > 0) {
        goBack();
      } else {
        closeSettings(true);
      }
      return;
    }
    // Full screen on phones, Tab stays inside the panel.
    if (narrow && event.key === "Tab" && box.current) {
      event.stopPropagation();
      const items = Array.from(box.current.querySelectorAll<HTMLElement>(TABBABLE)).filter(
        (element) => element.offsetParent !== null && element.tabIndex >= 0,
      );
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        return;
      }
      if (
        event.shiftKey &&
        (document.activeElement === first || document.activeElement === box.current)
      ) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  const parent = stack.length > 1 ? findSettingsItem(stack[stack.length - 2]) : undefined;
  const place = narrow
    ? "panel-sheet fixed inset-0 z-[60] pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]"
    : "settings-rise relative z-20 mx-2 mb-2 min-h-0 shrink-0 rounded-[14px] border border-line shadow-[0_-12px_30px_rgb(0_0_0/0.45)]";
  // On phones the panel keeps its title and close button on every view; from
  // 768 px up only a page has a header, with the back button and its title.
  const header = narrow || current !== undefined;

  const panel = (
    <div
      id={SETTINGS_PANEL_ID}
      ref={box}
      role="dialog"
      aria-modal={narrow ? true : undefined}
      aria-labelledby={header ? "settings-heading" : undefined}
      aria-label={header ? undefined : "Settings"}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      style={narrow ? undefined : { maxHeight }}
      className={`thin-scrollbar overflow-y-auto overscroll-contain bg-surface focus:outline-none ${place}`}
    >
      {header && (
        <div
          className={`sticky top-0 z-10 flex items-center gap-1 bg-surface ${
            narrow ? "px-2.5 pt-2.5 pb-2" : "px-1.5 pt-1.5 pb-1"
          }`}
        >
          {current && (
            <button
              ref={backButton}
              type="button"
              onClick={goBack}
              aria-label={`Back to ${parent ? pageTitle(parent) : "Settings"}`}
              title="Back"
              className={`${iconButton} !h-8 !w-8 touch:!h-11 touch:!w-11`}
            >
              <ChevronLeftIcon size={17} />
            </button>
          )}
          <h2
            id="settings-heading"
            className={`min-w-0 flex-1 truncate leading-tight font-normal ${
              narrow ? "text-[18.5px]" : "text-[14.5px]"
            } ${current ? "" : "pl-1.5"}`}
          >
            {current ? pageTitle(current) : "Settings"}
          </h2>
          {narrow && (
            <button
              type="button"
              onClick={() => closeSettings(true)}
              aria-label="Close Settings"
              title="Close"
              className={`${iconButton} !h-8 !w-8 touch:!h-11 touch:!w-11`}
            >
              <CloseIcon size={16} />
            </button>
          )}
        </div>
      )}
      <div
        key={current?.id ?? "list"}
        className={`${narrow ? "px-2.5 pb-3" : current ? "px-1 pb-1.5" : "px-1 py-1"} ${
          stack.length === 0 && direction === "in"
            ? ""
            : direction === "in"
              ? "settings-page-in"
              : "settings-page-back"
        }`}
      >
        <ItemList
          items={itemsFor(current ? (current.children ?? []) : SETTINGS_ITEMS, isGuest)}
          context={current ? context : { ...context, oneLine: !narrow }}
        />
      </div>
    </div>
  );

  return narrow ? createPortal(panel, document.body) : panel;
}

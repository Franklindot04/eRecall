"use client";

import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { ChevronLeftIcon, ChevronRightIcon, CloseIcon, UserIcon } from "@/components/icons";
import { useProfile } from "@/components/profile-context";
import { type SettingsContext, SettingsEntry } from "@/components/settings-controls";
import { useShell } from "@/components/shell-context";
import { iconButton } from "@/components/ui";
import {
  GROUP_HEADINGS,
  SETTINGS_ITEMS,
  type SettingsGroup,
  type SettingsItem,
  findSettingsItem,
  pageTitle,
} from "@/lib/settings-items";

export const SETTINGS_PANEL_ID = "settings-panel";

const FOCUSABLE =
  'a[href], button, input, textarea, select, label, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea, select, [tabindex]:not([tabindex="-1"])';

const GROUP_ORDER: readonly SettingsGroup[] = ["main", "account", "help", "footer"];

/** The top row of the list: who you are, and the way into the Account page. */
function ProfileRow({
  item,
  onOpen,
}: {
  item: SettingsItem;
  onOpen: (item: SettingsItem) => void;
}) {
  const { name, initials } = useProfile();
  return (
    <button
      type="button"
      data-settings-row={item.id}
      onClick={() => onOpen(item)}
      className="flex w-full items-center gap-3 rounded-[14px] border border-line px-3 py-2.5 text-left transition-colors hover:bg-surface-hover"
    >
      <span
        aria-hidden="true"
        className="avatar flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-[var(--avatar-line)] text-[14px] font-semibold text-avatar-fg"
      >
        {initials ?? <UserIcon size={18} />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[15px] text-fg">{name ?? "Add your name"}</span>
        <span className="text-[12.5px] leading-4 text-fg-faint">Local mode</span>
      </span>
      <span className="sr-only">, open {item.label}</span>
      <ChevronRightIcon size={16} className="shrink-0 text-fg-faint" />
    </button>
  );
}

function ItemList({ items, context }: { items: SettingsItem[]; context: SettingsContext }) {
  return (
    <ul className="flex flex-col gap-0.5">
      {items.map((item) => (
        <li key={item.id}>
          <SettingsEntry item={item} context={context} />
        </li>
      ))}
    </ul>
  );
}

/** The main list, drawn from the Settings items in their groups. */
function MainList({ context }: { context: SettingsContext }) {
  const profile = SETTINGS_ITEMS.filter((item) => item.group === "profile");
  return (
    <div className="flex flex-col gap-3">
      {profile.map((item) => (
        <ProfileRow key={item.id} item={item} onOpen={context.onOpenPage} />
      ))}
      {GROUP_ORDER.map((group) => {
        const items = SETTINGS_ITEMS.filter((item) => item.group === group);
        const heading = GROUP_HEADINGS[group];
        const together = items.filter((item) => !item.apart);
        const apart = items.filter((item) => item.apart);
        return (
          <section
            key={group}
            aria-labelledby={heading ? `settings-group-${group}` : undefined}
            className={group === "footer" ? "border-t border-line pt-2" : ""}
          >
            {heading && (
              <h3
                id={`settings-group-${group}`}
                className="px-3 pb-1 text-[12.5px] tracking-[0.4px] text-label-fg uppercase"
              >
                {heading}
              </h3>
            )}
            <ItemList items={together} context={context} />
            {apart.length > 0 && (
              <div className="mt-3 border-t border-line pt-2">
                <ItemList items={apart} context={context} />
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

/**
 * The Settings panel, drawn from the list in `src/lib/settings-items.ts`. From
 * 768 px up it sits in the lower part of the sidebar, between View all and the
 * card, the same width as the card. It takes at most about half of the
 * sidebar, never covers View all or the recent list, and scrolls inside when
 * its content is taller, and the rows of the main list keep to one line each.
 * Below 768 px it covers the whole screen, as before.
 *
 * A row with ">" opens its page inside the panel, which slides in with a back
 * button and the page title. Back or Escape returns to the list with focus on
 * the row that opened the page. On the list, Escape, the close button, the
 * card's Settings button or a click outside closes the panel, and focus goes
 * back to the Settings button.
 */
export function SettingsPanel({
  narrow,
  maxHeight,
  onChoose,
  onViewAll,
}: {
  narrow: boolean;
  /** In the sidebar, the most the panel may take: about half of the sidebar. */
  maxHeight: number | string;
  onChoose: () => void;
  onViewAll: (opener: HTMLElement) => void;
}) {
  const { closeSettings, settingsFocus } = useShell();
  const box = useRef<HTMLDivElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const openedForName = settingsFocus === "name";
  // The open pages, deepest last. Settings opened for the name starts on Account.
  const [stack, setStack] = useState<string[]>(() => (openedForName ? ["account"] : []));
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
      // The Settings button closes the panel itself.
      if (box.current?.contains(target) || target.closest("[data-settings-button]")) {
        return;
      }
      // A click on something that takes focus keeps it there; any other click
      // sends focus back to the Settings button.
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
    : "settings-rise relative z-20 mx-[12px] mt-1 mb-2 min-h-0 shrink rounded-[18px] border border-line shadow-soft";

  const panel = (
    <div
      id={SETTINGS_PANEL_ID}
      ref={box}
      role="dialog"
      aria-modal={narrow ? true : undefined}
      aria-labelledby="settings-heading"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      style={narrow ? undefined : { maxHeight }}
      className={`thin-scrollbar overflow-y-auto overscroll-contain bg-surface focus:outline-none ${place}`}
    >
      <div className="sticky top-0 z-10 flex items-center gap-1 bg-surface px-2.5 pt-2.5 pb-2">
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
          className={`min-w-0 flex-1 truncate text-[18.5px] leading-tight font-normal ${current ? "" : "pl-1.5"}`}
        >
          {current ? pageTitle(current) : "Settings"}
        </h2>
        <button
          type="button"
          onClick={() => closeSettings(true)}
          aria-label="Close Settings"
          title="Close"
          className={`${iconButton} !h-8 !w-8 touch:!h-11 touch:!w-11`}
        >
          <CloseIcon size={16} />
        </button>
      </div>
      <div
        key={current?.id ?? "list"}
        className={`px-2.5 pb-3 ${stack.length === 0 && direction === "in" ? "" : direction === "in" ? "settings-page-in" : "settings-page-back"}`}
      >
        {current ? (
          <ItemList items={current.children ?? []} context={context} />
        ) : (
          <MainList context={{ ...context, oneLine: !narrow }} />
        )}
      </div>
    </div>
  );

  return narrow ? createPortal(panel, document.body) : panel;
}

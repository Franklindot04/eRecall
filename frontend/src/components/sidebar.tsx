"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type KeyboardEvent, type Ref, useEffect, useLayoutEffect, useRef, useState } from "react";

import { ConversationItem } from "@/components/conversation-item";
import { useConversations } from "@/components/conversations-context";
import { AccountRow } from "@/components/account-row";
import {
  ChatIcon,
  ChevronRightIcon,
  CloseIcon,
  LibraryIcon,
  NewChatIcon,
  SearchIcon,
  SidebarIcon,
} from "@/components/icons";
import { LogoTile } from "@/components/logo-mark";
import { SettingsPanel } from "@/components/settings-panel";
import { useProfile } from "@/components/profile-context";
import { useShell } from "@/components/shell-context";
import {
  type HistorySpace,
  MIN_HISTORY_ROWS_WITH_SETTINGS,
  SETTINGS_GAP,
  historyRowsThatFit,
  recentConversations,
  settingsPanelLimit,
} from "@/lib/history";

type SidebarProps = {
  narrow: boolean;
  /** Shown: the drawer is open, or the column is not collapsed to its strip. */
  open: boolean;
  collapseButtonRef: Ref<HTMLButtonElement>;
  onClose: () => void;
  onChoose: () => void;
  /** Opens the dialog with every conversation; focus goes back to `opener`. */
  onViewAll: (opener: HTMLElement) => void;
};

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const headerButton =
  "flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-md text-sidebar-icon transition-colors hover:text-fg touch:h-11 touch:w-11";

// The heading above the recent list. The row height and the room the View more
// button takes come from CSS variables on the list's column, so they follow
// the taller rows of touch screens.
const HEADING_HEIGHT = 23;

const sectionLabel = "px-[11px] text-[12.5px] leading-4 tracking-[0.4px] uppercase";

/** Rows the size of real ones, shown while the conversation list loads. */
function ConversationPlaceholders() {
  const widths = ["78%", "64%", "85%", "58%", "72%"];
  // Same heights as the real heading and rows.
  return (
    <div role="status">
      <span className="sr-only">Loading conversations</span>
      <div aria-hidden="true">
        <div className="flex h-[23px] items-start px-[11px] pt-0.5">
          <div className="placeholder-line h-3 w-16" />
        </div>
        {widths.map((width) => (
          <div key={width} className="flex h-[34px] items-center px-[11px] touch:h-11">
            <div className="placeholder-line h-3.5" style={{ width }} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function Sidebar({
  narrow,
  open,
  collapseButtonRef,
  onClose,
  onChoose,
  onViewAll,
}: SidebarProps) {
  const { conversations, loaded, loadError, selectedId, sending, select, remove } =
    useConversations();
  const { settingsOpen } = useShell();
  const { isGuest } = useProfile();
  const router = useRouter();
  const pathname = usePathname();
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [space, setSpace] = useState<HistorySpace | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const middle = useRef<HTMLDivElement>(null);
  const features = useRef<HTMLElement>(null);
  const historyColumn = useRef<HTMLDivElement>(null);
  const newButton = useRef<HTMLButtonElement>(null);

  const drawer = narrow && open;
  // From 768 px up Settings opens just above the account row; on phones it
  // covers the whole screen instead.
  const settingsShown = settingsOpen && open;
  const settingsInSidebar = settingsShown && !narrow;

  // How many recent conversations fit follows the sidebar's height.
  const shown =
    space === null
      ? Math.min(conversations.length, 5)
      : historyRowsThatFit(space, conversations.length);
  const recent = recentConversations(conversations, shown);

  // Measures the sidebar and the room between New chat and the account row, or
  // the Settings panel while it is open, whenever one changes size. It also
  // measures once before the first paint, so the list has the right number of
  // rows as soon as Settings opens or closes.
  useLayoutEffect(() => {
    const sidebar = panel.current;
    const region = middle.current;
    const column = historyColumn.current;
    if (sidebar === null || region === null || column === null) {
      return;
    }
    function measure() {
      if (sidebar === null || region === null || column === null) {
        return;
      }
      const style = getComputedStyle(column);
      const featuresHeight = features.current?.offsetHeight ?? 0;
      const listSpace =
        region.clientHeight -
        featuresHeight -
        parseFloat(style.paddingTop) -
        parseFloat(style.paddingBottom) -
        parseFloat(style.getPropertyValue("--view-more-space"));
      setSpace({
        sidebarHeight: sidebar.clientHeight,
        listSpace,
        rowHeight: parseFloat(style.getPropertyValue("--row-height")),
        headingHeight: HEADING_HEIGHT,
        settingsOpen: settingsInSidebar,
      });
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(sidebar);
    observer.observe(region);
    observer.observe(column);
    return () => observer.disconnect();
  }, [settingsInSidebar]);

  // Escape closes the drawer from anywhere in it.
  useEffect(() => {
    if (!drawer) {
      return;
    }
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) {
        onClose();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawer, onClose]);

  function goToChat() {
    if (pathname !== "/") {
      router.push("/");
    }
    onChoose();
  }

  function openConversation(id: string) {
    select(id);
    goToChat();
  }

  function openDraft() {
    select(null);
    goToChat();
  }

  async function deleteOne(id: string): Promise<boolean> {
    setDeleteError(null);
    const failed = await remove(id);
    if (failed !== null) {
      setDeleteError(failed);
      return false;
    }
    newButton.current?.focus();
    return true;
  }

  // Keeps Tab inside the drawer while it is open.
  function trapFocus(event: KeyboardEvent<HTMLDivElement>) {
    if (!drawer || event.key !== "Tab" || panel.current === null) {
      return;
    }
    const items = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (element) => element.offsetParent !== null,
    );
    if (items.length === 0) {
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  // Guests have no memories, so they get no link to them.
  const featureLinks = [
    { href: "/", label: "Chat", Icon: ChatIcon, current: pathname === "/" },
    { href: "/memories", label: "Memories", Icon: LibraryIcon, current: pathname === "/memories" },
  ].filter((link) => !isGuest || link.href !== "/memories");

  // On phones a drawer over the page; from 768 px up a column flush with the
  // left edge, which the stylesheet swaps for the icon strip while collapsed.
  const position = narrow
    ? `fixed inset-y-0 left-0 z-40 w-[min(280px,85vw)] rounded-r-[28px] border-y pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] shadow-soft transition-transform duration-200 ${
        open ? "translate-x-0" : "invisible -translate-x-full"
      }`
    : "relative z-10 h-full w-[280px] md:sidebar-collapsed:hidden";

  return (
    <div
      id="sidebar"
      ref={panel}
      onKeyDown={trapFocus}
      role={drawer ? "dialog" : undefined}
      aria-modal={drawer ? true : undefined}
      aria-label={drawer ? "Sidebar" : undefined}
      inert={narrow && !open}
      // Before hydration every screen gets the column; narrow screens hide it until then.
      className={`flex shrink-0 flex-col border-r border-sidebar-line bg-sidebar ${position} ${
        narrow ? "" : "max-md:hidden"
      }`}
    >
      <aside aria-label="Conversations" className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center gap-2.5 px-4 pt-4">
          <LogoTile size="sidebar" />
          <span className="text-[20px] leading-7 font-normal tracking-[0.1px]">eRecall</span>
          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              onClick={(event) => onViewAll(event.currentTarget)}
              aria-haspopup="dialog"
              aria-label="Search conversations"
              title="Search conversations"
              className={headerButton}
            >
              <SearchIcon size={17} />
            </button>
            <button
              type="button"
              ref={collapseButtonRef}
              onClick={onClose}
              aria-controls="sidebar"
              aria-expanded={open}
              aria-label={narrow ? "Close sidebar" : "Collapse sidebar"}
              title={narrow ? "Close sidebar" : "Collapse sidebar"}
              className={headerButton}
            >
              {narrow ? <CloseIcon size={17} /> : <SidebarIcon size={17} />}
            </button>
          </div>
        </div>

        <div className="shrink-0 px-[12px] pt-4">
          <button
            type="button"
            ref={newButton}
            onClick={openDraft}
            disabled={sending}
            className="new-chat-button flex h-10 w-full items-center gap-[9px] rounded-[10px] border border-[var(--new-chat-line)] pl-[11px] text-[15px] text-[var(--new-chat-fg)] transition-colors hover:text-[var(--new-chat-fg-hover)] disabled:opacity-50 touch:h-11"
          >
            <NewChatIcon size={16} />
            New chat
          </button>
        </div>

        {/* Everything between New chat and the account row. While Settings is
            open above the row, the Features links step aside and the recent
            list may take their room. */}
        <div ref={middle} className="relative flex min-h-0 flex-1 flex-col">
          <nav
            ref={features}
            aria-labelledby="features-label"
            className={`shrink-0 px-[12px] pt-[22px] shorter:pt-4 short:hidden touch-shorter:hidden ${
              settingsInSidebar ? "!hidden" : ""
            }`}
          >
            <h2 id="features-label" className={`${sectionLabel} text-label-fg`}>
              Features
            </h2>
            <ul className="mt-3 flex flex-col gap-0.5">
              {featureLinks.map(({ href, label, Icon, current }) => (
                <li key={href}>
                  <Link
                    href={href}
                    onClick={onChoose}
                    aria-current={current ? "page" : undefined}
                    className={`flex h-9 items-center gap-2.5 rounded-[9px] pl-[11px] text-[15px] transition-colors touch:h-11 ${
                      current
                        ? "bg-surface-active text-fg [--icon-hole:var(--surface-active)]"
                        : "text-fg-muted hover:bg-surface-hover hover:text-fg [--icon-hole:var(--sidebar)] hover:[--icon-hole:var(--surface-hover)]"
                    }`}
                  >
                    <Icon size={15} />
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div
            ref={historyColumn}
            // While Settings is open the column keeps room for at least three
            // rows, View more and the gap above the panel; past that, the panel
            // is the one that shrinks.
            style={
              settingsInSidebar
                ? {
                    minHeight: `calc(${HEADING_HEIGHT}px + ${Math.min(
                      MIN_HISTORY_ROWS_WITH_SETTINGS,
                      conversations.length,
                    )} * var(--row-height) + var(--view-more-space) + var(--column-padding))`,
                    paddingBottom: SETTINGS_GAP,
                  }
                : undefined
            }
            className="flex min-h-0 flex-1 flex-col px-[12px] pt-[22px] pb-3 [--column-padding:34px] [--row-height:34px] [--view-more-space:40px] shorter:pt-4 shorter:[--column-padding:28px] touch:[--row-height:44px] touch:[--view-more-space:50px]"
          >
            {(loadError || deleteError) && (
              <p
                role="alert"
                className="mb-2 shrink-0 rounded-[10px] bg-danger-soft px-3 py-2 text-[13px] text-danger-text"
              >
                {deleteError ?? loadError}
              </p>
            )}
            <nav aria-labelledby="recent-label" className="thin-scrollbar min-h-0 overflow-y-auto">
              {!loaded ? (
                <ConversationPlaceholders />
              ) : conversations.length === 0 ? (
                loadError ? null : (
                  <p className="px-[11px] py-1 text-[13px] text-fg-faint">No conversations yet.</p>
                )
              ) : (
                <>
                  <h2 id="recent-label" className={`${sectionLabel} pt-0.5 pb-[7px] text-group-fg`}>
                    Recent
                  </h2>
                  <ul className="flex flex-col">
                    {recent.map((conversation) => (
                      <li key={conversation.id}>
                        <ConversationItem
                          conversation={conversation}
                          isSelected={pathname === "/" && conversation.id === selectedId}
                          disabled={sending}
                          onOpen={openConversation}
                          onDelete={deleteOne}
                        />
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </nav>
            {loaded && conversations.length > 0 && (
              <div className="shrink-0 pt-1.5">
                <button
                  type="button"
                  onClick={(event) => onViewAll(event.currentTarget)}
                  aria-haspopup="dialog"
                  className="flex h-[34px] w-full items-center justify-between gap-2 rounded-[9px] border border-line px-[11px] text-[14px] text-fg-soft transition-colors hover:bg-surface-hover hover:text-fg touch:h-11"
                >
                  <span>
                    View more<span className="sr-only"> conversations</span>
                  </span>
                  <ChevronRightIcon size={14} />
                </button>
              </div>
            )}
          </div>

        </div>
      </aside>
      {/* From 768 px up the panel sits just above the account row and takes at
          most a quarter of the sidebar's height; on phones it covers the screen. */}
      {settingsShown && (
        <SettingsPanel
          narrow={narrow}
          maxHeight={space === null ? "25vh" : settingsPanelLimit(space.sidebarHeight)}
          onChoose={onChoose}
          onViewAll={onViewAll}
        />
      )}
      <AccountRow />
    </div>
  );
}

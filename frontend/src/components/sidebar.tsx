"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type KeyboardEvent, type Ref, useEffect, useLayoutEffect, useRef, useState } from "react";

import { ConversationItem } from "@/components/conversation-item";
import { useConversations } from "@/components/conversations-context";
import {
  ChatIcon,
  CloseIcon,
  LibraryIcon,
  NewChatIcon,
  SearchIcon,
  SidebarIcon,
} from "@/components/icons";
import { LogoTile } from "@/components/logo-mark";
import { SETTINGS_PANEL_ID, SettingsPanel } from "@/components/settings-panel";
import { useShell } from "@/components/shell-context";
import { SidebarCard } from "@/components/sidebar-card";
import {
  type HistorySpace,
  MIN_HISTORY_ROWS_WITH_SETTINGS,
  historyRowsThatFit,
  recentConversations,
} from "@/lib/history";

type SidebarProps = {
  narrow: boolean;
  /** Shown: the drawer is open, or the column is not collapsed. */
  open: boolean;
  /** True or false once the user has chosen; null follows the screen width. */
  collapsed: boolean | null;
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

// The heading above the recent list. The row height and the room the View all
// button takes come from CSS variables on the list's column, so they follow
// the taller rows of touch screens.
const HEADING_HEIGHT = 25;

const sectionLabel = "px-[11px] text-[12.5px] leading-4 tracking-[0.4px] uppercase";

/** Rows the size of real ones, shown while the conversation list loads. */
function ConversationPlaceholders() {
  const widths = ["78%", "64%", "85%", "58%", "72%"];
  // Same heights as the real heading and rows.
  return (
    <div role="status">
      <span className="sr-only">Loading conversations</span>
      <div aria-hidden="true">
        <div className="flex h-[25px] items-start px-[11px] pt-0.5">
          <div className="placeholder-line h-3 w-16" />
        </div>
        {widths.map((width) => (
          <div key={width} className="flex h-[35.5px] items-center px-[11px] touch:h-11">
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
  collapsed,
  collapseButtonRef,
  onClose,
  onChoose,
  onViewAll,
}: SidebarProps) {
  const { conversations, loaded, loadError, selectedId, sending, select, remove } =
    useConversations();
  const { settingsOpen } = useShell();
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
  // From 768 px up Settings opens in the lower part of the sidebar, below View
  // all; on phones it covers the whole screen instead.
  const settingsShown = settingsOpen && open;
  const settingsInSidebar = settingsShown && !narrow;

  // How many recent conversations fit follows the sidebar's height.
  const shown =
    space === null
      ? Math.min(conversations.length, 5)
      : historyRowsThatFit(space, conversations.length);
  const recent = recentConversations(conversations, shown);

  // Measures the sidebar, the room between New Chat and the card, and the
  // Settings panel while it is open in the sidebar, whenever one changes size.
  // It also measures once before the first paint, so the list has the right
  // number of rows as soon as Settings opens or closes.
  useLayoutEffect(() => {
    const sidebar = panel.current;
    const region = middle.current;
    const column = historyColumn.current;
    if (sidebar === null || region === null || column === null) {
      return;
    }
    const settings = settingsInSidebar
      ? region.querySelector<HTMLElement>(`#${SETTINGS_PANEL_ID}`)
      : null;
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
        parseFloat(style.getPropertyValue("--view-all-space"));
      let panelSpace = 0;
      if (settings !== null) {
        const box = getComputedStyle(settings);
        panelSpace =
          settings.offsetHeight + parseFloat(box.marginTop) + parseFloat(box.marginBottom);
      }
      setSpace({
        sidebarHeight: sidebar.clientHeight,
        listSpace,
        rowHeight: parseFloat(style.getPropertyValue("--row-height")),
        headingHeight: HEADING_HEIGHT,
        panelSpace,
      });
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(sidebar);
    observer.observe(region);
    observer.observe(column);
    if (settings !== null) {
      observer.observe(settings);
    }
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

  const featureLinks = [
    { href: "/", label: "Chat", Icon: ChatIcon, current: pathname === "/" },
    { href: "/memories", label: "Memories", Icon: LibraryIcon, current: pathname === "/memories" },
  ];

  const position = narrow
    ? `fixed inset-y-0 left-0 z-40 w-[min(280px,85vw)] rounded-r-[28px] border-l-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] shadow-soft transition-transform duration-200 ${
        open ? "translate-x-0" : "invisible -translate-x-full"
      }`
    : `relative z-10 m-[15px] mr-0 w-[280px] rounded-[28px] ${
        // Between 768 and 1024 px the sidebar starts collapsed.
        collapsed === true ? "hidden" : collapsed === null ? "md:max-lg:hidden" : ""
      }`;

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
      className={`flex shrink-0 flex-col border border-sidebar-line bg-sidebar ${position} ${
        narrow ? "" : "max-md:hidden"
      }`}
    >
      <aside aria-label="Conversations" className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center gap-2.5 px-[12px] pt-4">
          <LogoTile size="sidebar" />
          <span className="text-[21px] leading-7 font-normal tracking-[0.1px]">eRecall</span>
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

        <div className="shrink-0 px-[12px] pt-[31px] shorter:pt-5">
          <button
            type="button"
            ref={newButton}
            onClick={openDraft}
            disabled={sending}
            className="new-chat-button flex h-10 w-full items-center gap-[9px] rounded-[10px] border border-[var(--new-chat-line)] pl-[11px] text-[15px] text-[var(--new-chat-fg)] transition-colors hover:text-[var(--new-chat-fg-hover)] disabled:opacity-50 touch:h-11"
          >
            <NewChatIcon size={16} />
            New Chat
          </button>
        </div>

        {/* Everything between New Chat and the card. From 768 px up, Settings
            opens at the bottom of it, below View all, and the Features links
            step aside while it is open. */}
        <div ref={middle} className="relative flex min-h-0 flex-1 flex-col">
          <nav
            ref={features}
            aria-labelledby="features-label"
            className={`shrink-0 px-[12px] pt-[31px] shorter:pt-5 short:hidden touch-shorter:hidden ${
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
                    className={`flex h-[37px] items-center gap-2.5 rounded-[9px] pl-[11px] text-[15px] transition-colors touch:h-11 ${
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
            // rows and View all; past that, the panel is the one that shrinks.
            style={
              settingsInSidebar
                ? {
                    minHeight: `calc(${HEADING_HEIGHT}px + ${Math.min(
                      MIN_HISTORY_ROWS_WITH_SETTINGS,
                      conversations.length,
                    )} * var(--row-height) + var(--view-all-space) + var(--column-padding))`,
                  }
                : undefined
            }
            className="flex min-h-0 flex-1 flex-col px-[12px] pt-[17px] pb-3 [--column-padding:29px] [--row-height:35.5px] [--view-all-space:52px] shorter:pt-3 shorter:[--column-padding:24px] touch:[--row-height:44px] touch:[--view-all-space:60px]"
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
              <div className="shrink-0 pt-4">
                <button
                  type="button"
                  onClick={(event) => onViewAll(event.currentTarget)}
                  aria-haspopup="dialog"
                  className="flex h-9 w-full items-center justify-between gap-2 rounded-[9px] border border-sidebar-line px-[11px] text-[14px] text-fg-soft transition-colors hover:bg-surface-hover hover:text-fg touch:h-11"
                >
                  <span>
                    View all<span className="sr-only"> conversations,</span>
                  </span>
                  <span className="rounded-full bg-surface-active px-2 text-[12.5px] leading-5 text-fg-muted">
                    {conversations.length}
                  </span>
                </button>
              </div>
            )}
          </div>

          {settingsShown && (
            <SettingsPanel
              narrow={narrow}
              maxHeight={space === null ? "50vh" : space.sidebarHeight / 2}
              onChoose={onChoose}
              onViewAll={onViewAll}
            />
          )}
        </div>
      </aside>
      <SidebarCard compact={settingsInSidebar} />
    </div>
  );
}

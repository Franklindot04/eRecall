"use client";

import Link from "next/link";
import type { ReactNode, Ref } from "react";

import { LibraryIcon, NewChatIcon, SearchIcon, SidebarIcon, UserIcon } from "@/components/icons";
import { LogoTile } from "@/components/logo-mark";
import { useProfile } from "@/components/profile-context";

type SidebarStripProps = {
  openButtonRef: Ref<HTMLButtonElement>;
  /** True while a reply is on its way; New chat waits. */
  sending: boolean;
  onOpen: () => void;
  onNewChat: () => void;
  onSearch: (opener: HTMLElement) => void;
  onOpenSettings: () => void;
};

const stripButton =
  "flex h-10 w-10 items-center justify-center rounded-[10px] text-sidebar-icon transition-colors hover:bg-surface-hover hover:text-fg";

/** A strip control with a tooltip that shows on hover, and on focus from the keyboard. */
function Tip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="group relative flex">
      {children}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-full z-50 ml-2 -translate-y-1/2 rounded-[8px] border border-line bg-surface px-2 py-1 text-[12.5px] leading-4 whitespace-nowrap text-fg opacity-0 shadow-soft transition-opacity group-hover:opacity-100 in-data-[input=keyboard]:group-focus-within:opacity-100"
      >
        {label}
      </span>
    </span>
  );
}

/**
 * The collapsed sidebar, from 768 px up: a 64 px strip with the logo, a button
 * that opens the sidebar again, New chat, search, Memories (not for guests), and the avatar at
 * the bottom, which opens the sidebar with Settings open. Every button has a
 * label for screen readers and a tooltip. The stylesheet shows the strip only
 * while <html> has data-sidebar="collapsed", so it is right on the first frame.
 */
export function SidebarStrip({
  openButtonRef,
  sending,
  onOpen,
  onNewChat,
  onSearch,
  onOpenSettings,
}: SidebarStripProps) {
  const { initials, isGuest } = useProfile();
  return (
    <nav
      aria-label="Sidebar"
      className="relative z-20 hidden h-full w-16 shrink-0 flex-col items-center border-r border-sidebar-line bg-sidebar pt-4 pb-3 md:sidebar-collapsed:flex"
    >
      <LogoTile size="sidebar" />
      <ul className="mt-3.5 flex flex-col items-center gap-1.5">
        <li>
          <Tip label="Open sidebar">
            <button
              type="button"
              ref={openButtonRef}
              data-strip-opener
              onClick={onOpen}
              aria-controls="sidebar"
              aria-expanded={false}
              aria-label="Open sidebar"
              className={stripButton}
            >
              <SidebarIcon size={18} />
            </button>
          </Tip>
        </li>
        <li>
          <Tip label="New chat">
            <button
              type="button"
              onClick={onNewChat}
              disabled={sending}
              aria-label="New chat"
              className="new-chat-button flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--new-chat-line)] text-[var(--new-chat-fg)] transition-colors hover:text-[var(--new-chat-fg-hover)] disabled:opacity-50"
            >
              <NewChatIcon size={17} />
            </button>
          </Tip>
        </li>
        <li>
          <Tip label="Search conversations">
            <button
              type="button"
              onClick={(event) => onSearch(event.currentTarget)}
              aria-haspopup="dialog"
              aria-label="Search conversations"
              className={stripButton}
            >
              <SearchIcon size={17} />
            </button>
          </Tip>
        </li>
        {/* Guests have no memories, so they get no link to them. */}
        {!isGuest && (
          <li>
            <Tip label="Memories">
              <Link href="/memories" aria-label="Memories" className={stripButton}>
                <LibraryIcon size={17} />
              </Link>
            </Tip>
          </li>
        )}
      </ul>
      <div className="mt-auto">
        <Tip label="Settings and account">
          <button
            type="button"
            onClick={onOpenSettings}
            aria-haspopup="dialog"
            aria-label="Settings and account"
            className="avatar flex h-10 w-10 items-center justify-center rounded-full text-[13px] font-semibold text-avatar-fg"
          >
            {initials === null ? <UserIcon size={16} /> : <span aria-hidden="true">{initials}</span>}
          </button>
        </Tip>
      </div>
    </nav>
  );
}

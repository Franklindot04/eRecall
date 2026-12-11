"use client";

import { usePathname } from "next/navigation";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";

import { ConversationItem } from "@/components/conversation-item";
import { useConversations } from "@/components/conversations-context";
import { CloseIcon, SearchIcon } from "@/components/icons";
import { iconButton } from "@/components/ui";
import { allConversationGroups } from "@/lib/history";

type AllConversationsProps = {
  /** Closes the dialog; focus goes back to the button that opened it. */
  onClose: () => void;
  /** Opens a conversation and closes the dialog. */
  onOpenConversation: (id: string) => void;
};

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const sectionLabel = "px-[11px] text-[12.5px] leading-4 tracking-[0.4px] uppercase";

/**
 * Every conversation, grouped Today, Yesterday, Previous 7 days and Older,
 * with a search box. A dialog in the middle of the window, and a full-screen
 * sheet below 768 px. Arrow keys move between conversations, Enter opens one,
 * Escape closes the dialog, and Tab stays inside it.
 */
export function AllConversations({ onClose, onOpenConversation }: AllConversationsProps) {
  const { conversations, selectedId, sending, remove } = useConversations();
  const pathname = usePathname();
  const [query, setQuery] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);

  // Grouping needs the current time, so it is worked out in the browser only.
  const groups = useMemo(
    () => allConversationGroups(conversations, query, new Date()),
    [conversations, query],
  );
  const matchCount = groups.reduce((count, group) => count + group.conversations.length, 0);

  useEffect(() => {
    searchBox.current?.focus({ preventScroll: true });
  }, []);

  async function deleteOne(id: string): Promise<boolean> {
    setDeleteError(null);
    const failed = await remove(id);
    if (failed !== null) {
      setDeleteError(failed);
      return false;
    }
    searchBox.current?.focus();
    return true;
  }

  function rows(): HTMLElement[] {
    return Array.from(
      box.current?.querySelectorAll<HTMLElement>("[data-conversation-open]:not(:disabled)") ?? [],
    );
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.defaultPrevented) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "Tab" && box.current !== null) {
      const items = Array.from(box.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (element) => element.offsetParent !== null,
      );
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
      return;
    }
    // From the search box, Down goes to the first conversation; between
    // conversations, Up and Down move one at a time.
    const list = rows();
    const target = event.target as HTMLElement;
    const index = list.indexOf(target);
    if (target === searchBox.current) {
      if (event.key === "ArrowDown" && list.length > 0) {
        event.preventDefault();
        list[0].focus();
      }
    } else if (index >= 0) {
      event.preventDefault();
      if (event.key === "ArrowDown") {
        list[Math.min(index + 1, list.length - 1)].focus();
      } else if (index === 0) {
        searchBox.current?.focus();
      } else {
        list[index - 1].focus();
      }
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4 max-md:p-0"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="all-conversations-heading"
        onKeyDown={onKeyDown}
        className="panel-sheet dialog-height flex w-full max-w-[34rem] flex-col rounded-[22px] border border-line bg-surface shadow-soft max-md:h-full max-md:max-h-none max-md:max-w-none max-md:rounded-none max-md:border-0 max-md:pt-[env(safe-area-inset-top)] max-md:pr-[env(safe-area-inset-right)] max-md:pb-[env(safe-area-inset-bottom)] max-md:pl-[env(safe-area-inset-left)]"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-4">
          <h2 id="all-conversations-heading" className="text-[18.5px] leading-tight font-normal">
            All conversations{" "}
            <span className="text-[15px] text-fg-faint">({conversations.length})</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close all conversations"
            title="Close"
            className={`${iconButton} -mr-1.5 !h-8 !w-8 touch:!h-11 touch:!w-11`}
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="shrink-0 px-4 pt-3 pb-2">
          <label htmlFor="all-conversations-search" className="sr-only">
            Search conversations
          </label>
          <div className="relative">
            <SearchIcon
              size={15}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-fg-faint"
            />
            <input
              id="all-conversations-search"
              ref={searchBox}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                // Escape first empties the search, then closes the dialog.
                if (event.key === "Escape" && query) {
                  event.preventDefault();
                  setQuery("");
                }
              }}
              placeholder="Search conversations"
              autoComplete="off"
              aria-controls="all-conversations-list"
              className="h-10 w-full rounded-[10px] border border-line bg-bg-subtle pr-3 pl-9 text-sm text-fg placeholder:text-fg-faint touch:h-11"
            />
          </div>
          <p className="sr-only" role="status">
            {query.trim()
              ? `${matchCount} ${matchCount === 1 ? "conversation matches" : "conversations match"}`
              : ""}
          </p>
        </div>

        <div
          id="all-conversations-list"
          className="thin-scrollbar min-h-0 flex-1 overflow-y-auto px-3 pt-1 pb-4"
        >
          {deleteError && (
            <p
              role="alert"
              className="mb-2 rounded-[10px] bg-danger-soft px-3 py-2 text-[13px] text-danger-text"
            >
              {deleteError}
            </p>
          )}
          {conversations.length === 0 ? (
            <p className="px-[11px] py-1 text-[13px] text-fg-faint">No conversations yet.</p>
          ) : groups.length === 0 ? (
            <p className="px-[11px] py-1 text-[13px] text-fg-faint">
              No conversations match &ldquo;{query.trim()}&rdquo;.
            </p>
          ) : (
            groups.map((group) => {
              const headingId = `all-${group.label.toLowerCase().replace(/\s+/g, "-")}`;
              return (
                <section key={group.label} aria-labelledby={headingId} className="mb-2.5">
                  <h3 id={headingId} className={`${sectionLabel} pt-2 pb-[7px] text-group-fg`}>
                    {group.label}
                  </h3>
                  <ul className="flex flex-col">
                    {group.conversations.map((conversation) => (
                      <li key={conversation.id}>
                        <ConversationItem
                          conversation={conversation}
                          isSelected={pathname === "/" && conversation.id === selectedId}
                          disabled={sending}
                          onOpen={onOpenConversation}
                          onDelete={deleteOne}
                        />
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

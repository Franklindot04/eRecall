"use client";

import { usePathname, useRouter } from "next/navigation";
import { type KeyboardEvent, type Ref, useEffect, useMemo, useRef, useState } from "react";

import { ConversationItem } from "@/components/conversation-item";
import { useConversations } from "@/components/conversations-context";
import { CloseIcon, PlusIcon, SearchIcon, SidebarIcon } from "@/components/icons";
import { LogoMark } from "@/components/logo-mark";
import { iconButton } from "@/components/ui";
import { groupConversations, searchConversations } from "@/lib/conversations";

type SidebarProps = {
  narrow: boolean;
  /** Shown: the drawer is open, or the column is not collapsed. */
  open: boolean;
  collapsed: boolean;
  collapseButtonRef: Ref<HTMLButtonElement>;
  onClose: () => void;
  onChoose: () => void;
};

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Sidebar({
  narrow,
  open,
  collapsed,
  collapseButtonRef,
  onClose,
  onChoose,
}: SidebarProps) {
  const { conversations, loaded, loadError, selectedId, sending, select, remove } =
    useConversations();
  const router = useRouter();
  const pathname = usePathname();
  const [query, setQuery] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const newButton = useRef<HTMLButtonElement>(null);

  const drawer = narrow && open;

  const matches = useMemo(() => searchConversations(conversations, query), [conversations, query]);
  // Grouping needs the current time, so it waits until there is something to group.
  const groups = useMemo(
    () => (matches.length > 0 ? groupConversations(matches, new Date()) : []),
    [matches],
  );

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

  const position = narrow
    ? `fixed inset-y-0 left-0 z-40 w-[min(20rem,85vw)] shadow-soft transition-transform duration-200 ${
        open ? "translate-x-0" : "invisible -translate-x-full"
      }`
    : `w-72 ${collapsed ? "hidden" : ""}`;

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
      className={`flex shrink-0 flex-col border-r border-line bg-bg-subtle ${position} ${
        narrow ? "" : "max-md:hidden"
      }`}
    >
      <aside aria-label="Conversations" className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-14 shrink-0 items-center gap-2 px-3">
          <LogoMark size={26} />
          <span className="text-[15px] font-semibold tracking-tight">eRecall</span>
          <button
            type="button"
            ref={collapseButtonRef}
            onClick={onClose}
            aria-controls="sidebar"
            aria-expanded={open}
            aria-label={narrow ? "Close sidebar" : "Collapse sidebar"}
            title={narrow ? "Close sidebar" : "Collapse sidebar"}
            className={`${iconButton} ml-auto`}
          >
            {narrow ? <CloseIcon /> : <SidebarIcon />}
          </button>
        </div>

        <div className="flex flex-col gap-2 px-3 pb-3">
          <button
            type="button"
            ref={newButton}
            onClick={openDraft}
            disabled={sending}
            className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-fg shadow-xs transition-colors hover:bg-surface-hover disabled:opacity-50"
          >
            <PlusIcon />
            New conversation
          </button>
          <div className="relative">
            <label htmlFor="conversation-search" className="sr-only">
              Search conversations
            </label>
            <SearchIcon
              size={15}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-fg-faint"
            />
            <input
              id="conversation-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && query) {
                  event.preventDefault();
                  setQuery("");
                }
              }}
              placeholder="Search"
              autoComplete="off"
              className="w-full rounded-lg border border-transparent bg-surface-hover py-1.5 pr-3 pl-9 text-sm text-fg placeholder:text-fg-faint focus-visible:border-accent-line"
            />
          </div>
        </div>

        <nav aria-label="Conversation list" className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
          {(loadError || deleteError) && (
            <p
              role="alert"
              className="mx-1 mb-2 rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger-text"
            >
              {deleteError ?? loadError}
            </p>
          )}
          {!loaded ? (
            <p className="px-3 py-1 text-[13px] text-fg-faint">Loading...</p>
          ) : conversations.length === 0 ? (
            loadError ? null : (
              <p className="px-3 py-1 text-[13px] text-fg-faint">No conversations yet.</p>
            )
          ) : groups.length === 0 ? (
            <p className="px-3 py-1 text-[13px] text-fg-faint" role="status">
              No conversations match &ldquo;{query.trim()}&rdquo;.
            </p>
          ) : (
            groups.map((group) => {
              const headingId = `group-${group.label.toLowerCase().replace(/\s+/g, "-")}`;
              return (
                <section key={group.label} aria-labelledby={headingId} className="mb-3">
                  <h2 id={headingId} className="px-3 pt-2 pb-1 text-xs font-medium text-fg-faint">
                    {group.label}
                  </h2>
                  <ul className="flex flex-col gap-px">
                    {group.conversations.map((conversation) => (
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
                </section>
              );
            })
          )}
        </nav>
      </aside>
    </div>
  );
}

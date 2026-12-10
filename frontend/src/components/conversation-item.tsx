"use client";

import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";

import { MoreIcon, TrashIcon } from "@/components/icons";
import { dangerButton, secondaryButton } from "@/components/ui";
import type { ConversationSummary } from "@/lib/api";
import { titleOf } from "@/lib/conversations";

type ConversationItemProps = {
  conversation: ConversationSummary;
  isSelected: boolean;
  disabled: boolean;
  onOpen: (id: string) => void;
  onDelete: (id: string) => Promise<boolean>;
};

type MenuPlace = { top: number; right: number };

/** One conversation in the sidebar, with a small menu that holds Delete. */
export function ConversationItem({
  conversation,
  isSelected,
  disabled,
  onOpen,
  onDelete,
}: ConversationItemProps) {
  const [menu, setMenu] = useState<MenuPlace | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menuList = useRef<HTMLDivElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);
  const menuId = useId();
  const title = titleOf(conversation);

  useEffect(() => {
    if (confirming) {
      cancelButton.current?.focus();
    } else if (wasConfirming.current) {
      menuButton.current?.focus();
    }
    wasConfirming.current = confirming;
  }, [confirming]);

  // An open menu moves focus to its first item, and closes on a click
  // outside it or when the list scrolls or the window changes size.
  useEffect(() => {
    if (menu === null) {
      return;
    }
    menuList.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (!menuList.current?.contains(target) && !menuButton.current?.contains(target)) {
        setMenu(null);
      }
    }
    function close() {
      setMenu(null);
    }
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [menu]);

  function openMenu() {
    const box = menuButton.current?.getBoundingClientRect();
    if (box) {
      setMenu({ top: box.bottom + 4, right: window.innerWidth - box.right });
    }
  }

  function closeMenu() {
    setMenu(null);
    menuButton.current?.focus();
  }

  function onMenuButtonKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      openMenu();
    }
  }

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      menuList.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    );
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
    } else if (event.key === "Tab") {
      setMenu(null);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      items[(index + step + items.length) % items.length]?.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      items[event.key === "Home" ? 0 : items.length - 1]?.focus();
    }
  }

  function chooseDelete() {
    setMenu(null);
    setConfirming(true);
  }

  async function confirmDelete() {
    setDeleting(true);
    const deleted = await onDelete(conversation.id);
    if (!deleted) {
      setDeleting(false);
    }
  }

  if (confirming) {
    return (
      <div
        role="group"
        aria-label={`Confirm delete: ${title}`}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !deleting) {
            event.preventDefault();
            setConfirming(false);
          }
        }}
        className="my-1 flex flex-col gap-2 rounded-lg border border-danger-line bg-danger-soft p-3"
      >
        <p className="text-[13px] leading-snug text-danger-text">
          Delete &ldquo;{title}&rdquo;? The memories from it will be deleted too.
        </p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            ref={cancelButton}
            onClick={() => setConfirming(false)}
            disabled={deleting}
            className={`${secondaryButton} !py-1 !text-[13px]`}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void confirmDelete()}
            disabled={deleting}
            className={`${dangerButton} !py-1 !text-[13px]`}
          >
            {deleting ? "Deleting..." : "Delete"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`group relative flex items-center rounded-lg transition-colors ${
        isSelected ? "bg-accent-soft" : "hover:bg-surface-hover"
      }`}
    >
      {isSelected && (
        <span
          aria-hidden="true"
          className="absolute top-2 bottom-2 left-0 w-[3px] rounded-full bg-accent"
        />
      )}
      <button
        type="button"
        onClick={() => onOpen(conversation.id)}
        disabled={disabled}
        aria-current={isSelected ? "true" : undefined}
        className={`min-w-0 flex-1 truncate rounded-lg py-2 pr-1 pl-3 text-left text-sm disabled:opacity-50 ${
          isSelected ? "font-medium text-fg" : "text-fg-muted group-hover:text-fg"
        }`}
      >
        {title}
      </button>
      <button
        type="button"
        ref={menuButton}
        onClick={() => (menu ? setMenu(null) : openMenu())}
        onKeyDown={onMenuButtonKeyDown}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        aria-controls={menu ? menuId : undefined}
        aria-label={`Options for ${title}`}
        title="Options"
        className={`mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-fg-faint transition-opacity hover:bg-surface-active hover:text-fg focus-visible:opacity-100 disabled:opacity-50 [@media(hover:none)]:opacity-100 ${
          menu || isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
        }`}
      >
        <MoreIcon />
      </button>
      {menu && (
        <div
          id={menuId}
          ref={menuList}
          role="menu"
          aria-label={`Options for ${title}`}
          onKeyDown={onMenuKeyDown}
          style={{ top: menu.top, right: menu.right }}
          className="fixed z-50 min-w-40 rounded-lg border border-line bg-surface p-1 shadow-soft"
        >
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={chooseDelete}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-danger-text hover:bg-danger-soft focus-visible:bg-danger-soft"
          >
            <TrashIcon size={15} />
            Delete
          </button>
        </div>
      )}
    </div>
  );
}

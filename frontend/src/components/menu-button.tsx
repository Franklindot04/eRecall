"use client";

import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";

import { nextIndex } from "@/lib/menu-keys";

export type MenuItem = {
  label: string;
  onSelect: () => void;
  icon?: ReactNode;
};

type MenuButtonProps = {
  /** The button's name for screen readers. */
  label: string;
  /** What the button shows. */
  children: ReactNode;
  items: readonly MenuItem[];
  /** An optional line shown above the items. */
  heading?: string;
  buttonClassName: string;
  /** Which edge of the button the menu lines up with. */
  align?: "left" | "right";
  /** Opens below the button, or above it near the bottom of the page. */
  placement?: "below" | "above";
  menuClassName?: string;
  disabled?: boolean;
  title?: string;
};

/**
 * A button that opens a small menu. Arrow keys, Home and End move between the
 * items; Escape closes it and returns focus to the button; Tab or a click
 * outside closes it.
 */
export function MenuButton({
  label,
  children,
  items,
  heading,
  buttonClassName,
  align = "right",
  placement = "below",
  menuClassName = "",
  disabled = false,
  title,
}: MenuButtonProps) {
  // Which item takes focus when the menu opens: the first or the last.
  const [open, setOpen] = useState<"first" | "last" | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();

  function menuItems(): HTMLElement[] {
    return Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
  }

  useEffect(() => {
    if (open === null) {
      return;
    }
    const all = menuItems();
    (open === "first" ? all[0] : all[all.length - 1])?.focus();
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !button.current?.contains(target)) {
        setOpen(null);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function close(focusButton: boolean) {
    setOpen(null);
    if (focusButton) {
      button.current?.focus();
    }
  }

  function onButtonKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(event.key === "ArrowDown" ? "first" : "last");
    }
  }

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key === "Tab") {
      setOpen(null);
      return;
    }
    const all = menuItems();
    const next = nextIndex(
      event.key,
      all.indexOf(document.activeElement as HTMLElement),
      all.length,
    );
    if (next !== null) {
      event.preventDefault();
      all[next]?.focus();
    }
  }

  function choose(item: MenuItem) {
    close(true);
    item.onSelect();
  }

  return (
    <div className="relative">
      <button
        type="button"
        ref={button}
        onClick={() => setOpen((value) => (value ? null : "first"))}
        onKeyDown={onButtonKeyDown}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open !== null}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        title={title ?? label}
        className={buttonClassName}
      >
        {children}
      </button>
      {open && (
        <div
          id={menuId}
          ref={menu}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKeyDown}
          className={`absolute z-50 min-w-48 rounded-[14px] border border-line bg-surface p-1 shadow-soft ${
            align === "right" ? "right-0" : "left-0"
          } ${placement === "below" ? "top-full mt-2" : "bottom-full mb-2"} ${menuClassName}`}
        >
          {heading && (
            <p aria-hidden="true" className="px-2.5 pt-1.5 pb-1 text-xs font-medium text-fg-faint">
              {heading}
            </p>
          )}
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => choose(item)}
              className="flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-sm text-fg hover:bg-surface-hover focus-visible:bg-surface-hover touch:min-h-11"
            >
              {item.icon}
              <span className="min-w-0 flex-1">{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

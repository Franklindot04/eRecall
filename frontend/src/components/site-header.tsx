"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Ref } from "react";

import { BackendStatus } from "@/components/backend-status";
import { MenuIcon, SidebarIcon } from "@/components/icons";
import { LogoMark } from "@/components/logo-mark";
import { ThemeSwitch } from "@/components/theme-switch";
import { iconButton } from "@/components/ui";

const links = [
  { href: "/", label: "Chat" },
  { href: "/memories", label: "Memories" },
];

type SiteHeaderProps = {
  /** True when the sidebar is collapsed on a wide screen. */
  collapsed: boolean;
  drawerOpen: boolean;
  onOpenSidebar: () => void;
  menuButtonRef: Ref<HTMLButtonElement>;
};

export function SiteHeader({
  collapsed,
  drawerOpen,
  onOpenSidebar,
  menuButtonRef,
}: SiteHeaderProps) {
  const pathname = usePathname();

  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-3 sm:px-4">
      {/* Opens the drawer on narrow screens, and the collapsed sidebar on wide ones. */}
      <button
        type="button"
        ref={menuButtonRef}
        onClick={onOpenSidebar}
        aria-controls="sidebar"
        aria-expanded={drawerOpen}
        aria-label="Open sidebar"
        title="Open sidebar"
        className={`${iconButton} ${collapsed ? "" : "md:hidden"}`}
      >
        <MenuIcon className="md:hidden" />
        <SidebarIcon className="hidden md:block" />
      </button>
      <span className={`items-center gap-2 pr-2 ${collapsed ? "hidden sm:flex" : "hidden"}`}>
        <LogoMark size={22} />
        <span className="text-[15px] font-semibold tracking-tight">eRecall</span>
      </span>

      <nav aria-label="Main">
        <ul className="flex gap-1">
          {links.map((link) => {
            const current = pathname === link.href;
            return (
              <li key={link.href}>
                <Link
                  href={link.href}
                  aria-current={current ? "page" : undefined}
                  className={`block rounded-lg px-3 py-1.5 text-sm transition-colors ${
                    current
                      ? "bg-surface-active font-medium text-fg"
                      : "text-fg-muted hover:bg-surface-hover hover:text-fg"
                  }`}
                >
                  {link.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="ml-auto flex items-center gap-1">
        <BackendStatus />
        <ThemeSwitch />
      </div>
    </header>
  );
}

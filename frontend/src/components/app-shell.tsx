"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

import { ConversationsProvider } from "@/components/conversations-context";
import { Sidebar } from "@/components/sidebar";
import { SiteHeader } from "@/components/site-header";
import { useNarrowScreen } from "@/components/use-narrow-screen";

/**
 * The page frame: the sidebar, the header and the page itself. On wide screens
 * the sidebar is a column that can be collapsed. Below 768 px it is a drawer
 * over the page.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const narrow = useNarrowScreen();
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const collapseButton = useRef<HTMLButtonElement>(null);
  // Where focus goes after the sidebar opens or closes.
  const focusAfter = useRef<"menu" | "sidebar" | null>(null);

  const drawer = narrow && drawerOpen;

  useEffect(() => {
    if (focusAfter.current === "menu") {
      menuButton.current?.focus();
    } else if (focusAfter.current === "sidebar") {
      collapseButton.current?.focus();
    }
    focusAfter.current = null;
  }, [collapsed, drawerOpen]);

  function openSidebar() {
    focusAfter.current = "sidebar";
    if (narrow) {
      setDrawerOpen(true);
    } else {
      setCollapsed(false);
    }
  }

  function closeSidebar() {
    focusAfter.current = "menu";
    if (narrow) {
      setDrawerOpen(false);
    } else {
      setCollapsed(true);
    }
  }

  // Choosing a conversation or a new one closes the drawer.
  function afterChoice() {
    if (narrow && drawerOpen) {
      focusAfter.current = "menu";
      setDrawerOpen(false);
    }
  }

  return (
    <ConversationsProvider>
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-surface px-3 py-2 text-sm shadow-soft focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <div className="flex h-dvh overflow-hidden">
        {drawer && (
          <div
            aria-hidden="true"
            onClick={closeSidebar}
            className="fixed inset-0 z-30 bg-black/40 md:hidden"
          />
        )}
        <Sidebar
          narrow={narrow}
          open={narrow ? drawerOpen : !collapsed}
          collapsed={collapsed}
          collapseButtonRef={collapseButton}
          onClose={closeSidebar}
          onChoose={afterChoice}
        />
        <div className="flex min-w-0 flex-1 flex-col" inert={drawer}>
          <SiteHeader
            collapsed={collapsed}
            drawerOpen={drawerOpen}
            onOpenSidebar={openSidebar}
            menuButtonRef={menuButton}
          />
          <main id="main" tabIndex={-1} className="flex min-h-0 flex-1 flex-col focus:outline-none">
            {children}
          </main>
        </div>
      </div>
    </ConversationsProvider>
  );
}

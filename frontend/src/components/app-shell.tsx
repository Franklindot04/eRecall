"use client";

import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { AllConversations } from "@/components/all-conversations";
import { ConversationsProvider, useConversations } from "@/components/conversations-context";
import { ProfileProvider } from "@/components/profile-context";
import { type SettingsFocus, ShellProvider, useShell } from "@/components/shell-context";
import { Sidebar } from "@/components/sidebar";
import { SiteHeader } from "@/components/site-header";
import { useFollowSystemTheme } from "@/components/theme-switch";
import { TopBarPanels } from "@/components/top-bar-panels";
import { useNarrowScreen } from "@/components/use-narrow-screen";
import { isMacPlatform, isTypingTarget, shortcutFor } from "@/lib/shortcuts";
import { syncThemeColor } from "@/lib/theme";

const TOUCH_QUERY = "(hover: none), (pointer: coarse)";

/**
 * The page frame: a rounded app frame on the page, with the glow, the sidebar,
 * the top bar and the page itself. On wide screens the sidebar is a column that
 * can be collapsed, and it starts collapsed below 1024 px. Below 768 px it is a
 * drawer over the page. Below 1024 px the frame fills the window, inside the
 * screen's safe areas.
 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <ShellProvider>
      <ProfileProvider>
        <ConversationsProvider>
          <Frame>{children}</Frame>
        </ConversationsProvider>
      </ProfileProvider>
    </ShellProvider>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const narrow = useNarrowScreen();
  const pathname = usePathname();
  const { chatSurface, openSettings, closeSettings, setSidebarSettingsOpener } = useShell();
  const router = useRouter();
  const { select, sending } = useConversations();
  // Null until the person opens or collapses the sidebar: CSS then decides from the width.
  const [collapsed, setCollapsed] = useState<boolean | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // The dialog with every conversation, and the element focus goes back to.
  const [viewAllOpen, setViewAllOpen] = useState(false);
  const viewAllOpener = useRef<HTMLElement | null>(null);
  const [keyboardUp, setKeyboardUp] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const collapseButton = useRef<HTMLButtonElement>(null);
  // Where focus goes after the sidebar opens or closes.
  const focusAfter = useRef<"menu" | "sidebar" | null>(null);

  useFollowSystemTheme();

  const drawer = narrow && drawerOpen;
  // The glow: full on the home screen, a faint hint over the reading surface,
  // and softer everywhere else.
  const glow =
    pathname !== "/" || chatSurface === "plain"
      ? "soft"
      : chatSurface === "reading"
        ? "reading"
        : "full";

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

  const closeSidebar = useCallback(() => {
    focusAfter.current = "menu";
    closeSettings();
    if (narrow) {
      setDrawerOpen(false);
    } else {
      setCollapsed(true);
    }
  }, [narrow, closeSettings]);

  // From the account menu and the home screen's "Add your name", Settings opens
  // the sidebar or drawer with the panel already open, so it always appears in
  // the same place. The panel, or its name field, takes focus.
  const openSettingsInSidebar = useCallback(
    (focus: SettingsFocus = "panel") => {
      focusAfter.current = null;
      if (narrow) {
        setDrawerOpen(true);
      } else {
        setCollapsed(false);
      }
      openSettings(focus);
    },
    [narrow, openSettings],
  );

  useEffect(() => {
    setSidebarSettingsOpener(openSettingsInSidebar);
    return () => setSidebarSettingsOpener(null);
  }, [openSettingsInSidebar, setSidebarSettingsOpener]);

  const openViewAll = useCallback(
    (opener: HTMLElement | null) => {
      viewAllOpener.current = opener;
      closeSettings();
      setViewAllOpen(true);
    },
    [closeSettings],
  );

  function closeViewAll() {
    setViewAllOpen(false);
    const opener = viewAllOpener.current;
    viewAllOpener.current = null;
    // The frame is inert until the dialog has gone, so focus moves after that.
    requestAnimationFrame(() => {
      if (opener?.isConnected && opener.closest("[inert]") === null) {
        opener.focus();
      } else {
        menuButton.current?.focus();
      }
    });
  }

  function openFromViewAll(id: string) {
    select(id);
    if (pathname !== "/") {
      router.push("/");
    }
    setViewAllOpen(false);
    viewAllOpener.current = null;
    if (narrow && drawerOpen) {
      focusAfter.current = "menu";
      setDrawerOpen(false);
    }
  }

  // On touch screens, while the on-screen keyboard covers part of the window,
  // the app shrinks to the part still visible, so the message box stays above
  // the keyboard.
  useEffect(() => {
    const view = window.visualViewport;
    if (!view || !window.matchMedia(TOUCH_QUERY).matches) {
      return;
    }
    const root = document.documentElement;
    function onViewChange() {
      if (!view) {
        return;
      }
      const up = window.innerHeight - view.height > 120;
      root.style.setProperty("--visible-height", `${view.height}px`);
      setKeyboardUp(up);
      if (up) {
        window.scrollTo(0, 0);
      }
    }
    view.addEventListener("resize", onViewChange);
    return () => view.removeEventListener("resize", onViewChange);
  }, []);

  // The bar colour on phones follows the theme chosen in Settings.
  useEffect(() => {
    syncThemeColor(document.documentElement.dataset.theme === "light" ? "light" : "dark");
  }, []);

  // Notes whether the last input was a pointer or a key, so focus rings show
  // for keyboard focus only.
  useEffect(() => {
    const root = document.documentElement;
    function onPointer() {
      root.dataset.input = "pointer";
    }
    function onKey(event: globalThis.KeyboardEvent) {
      if (!["Shift", "Control", "Alt", "Meta"].includes(event.key)) {
        root.dataset.input = "keyboard";
      }
    }
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, []);

  // Keyboard shortcuts: Ctrl+K (Cmd+K) opens every conversation with the
  // search box ready, and Ctrl+Shift+O
  // (Cmd+Shift+O) starts a new conversation. They wait while someone types.
  useEffect(() => {
    const mac = isMacPlatform(navigator.platform);
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.defaultPrevented || event.repeat) {
        return;
      }
      const shortcut = shortcutFor(event, mac, isTypingTarget(event.target));
      if (shortcut === null) {
        return;
      }
      event.preventDefault();
      if (shortcut === "search") {
        if (!viewAllOpen) {
          openViewAll(
            document.activeElement instanceof HTMLElement ? document.activeElement : null,
          );
        }
        return;
      }
      if (sending) {
        return;
      }
      select(null);
      if (pathname !== "/") {
        router.push("/");
      }
      if (narrow && drawerOpen) {
        focusAfter.current = null;
        setDrawerOpen(false);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [narrow, sending, select, pathname, router, drawerOpen, viewAllOpen, openViewAll]);

  // Choosing a conversation or a new one closes the drawer.
  function afterChoice() {
    closeSettings();
    if (narrow && drawerOpen) {
      focusAfter.current = "menu";
      setDrawerOpen(false);
    }
  }

  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded-[10px] bg-surface px-3 py-2 text-sm text-fg shadow-soft focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      {/* From 1024 px the frame floats on the page; below that it fills the window. */}
      <div
        inert={viewAllOpen}
        data-keyboard={keyboardUp ? "" : undefined}
        className="app-height flex lg:px-[clamp(12px,5.5vw,79px)] lg:py-[clamp(12px,6.5vh,72px)]"
      >
        <div className="frame-clip relative flex min-h-0 min-w-0 flex-1 bg-frame max-lg:pt-[env(safe-area-inset-top)] max-lg:pr-[env(safe-area-inset-right)] max-lg:pb-[env(safe-area-inset-bottom)] max-lg:pl-[env(safe-area-inset-left)] lg:rounded-[44px] lg:shadow-frame">
          <div aria-hidden="true" data-glow={glow} className="app-glow-layer absolute inset-0">
            <div className="app-reading" />
            <div className="app-glow" />
            <div className="app-glow-fade" />
          </div>
          {drawer && (
            <div
              aria-hidden="true"
              onClick={closeSidebar}
              className="fixed inset-0 z-30 bg-scrim md:hidden"
            />
          )}
          <Sidebar
            narrow={narrow}
            open={narrow ? drawerOpen : !collapsed}
            collapsed={collapsed}
            collapseButtonRef={collapseButton}
            onClose={closeSidebar}
            onChoose={afterChoice}
            onViewAll={openViewAll}
          />
          <div className="relative flex min-w-0 flex-1 flex-col" inert={drawer}>
            <SiteHeader
              collapsed={collapsed}
              drawerOpen={drawerOpen}
              onOpenSidebar={openSidebar}
              onOpenSettings={() => openSettingsInSidebar()}
              menuButtonRef={menuButton}
            />
            <TopBarPanels />
            <main
              id="main"
              tabIndex={-1}
              className="relative flex min-h-0 flex-1 flex-col focus:outline-none"
            >
              {children}
            </main>
          </div>
        </div>
      </div>
      {viewAllOpen && (
        <AllConversations onClose={closeViewAll} onOpenConversation={openFromViewAll} />
      )}
    </>
  );
}

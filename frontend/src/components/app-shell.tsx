"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { AllConversations } from "@/components/all-conversations";
import { ConversationsProvider, useConversations } from "@/components/conversations-context";
import { ProfileProvider } from "@/components/profile-context";
import { type SettingsFocus, ShellProvider, useShell } from "@/components/shell-context";
import { Sidebar } from "@/components/sidebar";
import { SidebarStrip } from "@/components/sidebar-strip";
import { SiteHeader } from "@/components/site-header";
import { useFollowSystemTheme } from "@/components/theme-switch";
import { TopBarPanels } from "@/components/top-bar-panels";
import { useAuth } from "@/components/use-auth";
import { useNarrowScreen } from "@/components/use-narrow-screen";
import { SIGN_IN_PATH, signInPath } from "@/lib/auth";
import { isMacPlatform, isTypingTarget, shortcutFor } from "@/lib/shortcuts";
import {
  applySidebarCollapsed,
  readSidebarCollapsed,
  saveSidebarCollapsed,
} from "@/lib/sidebar-state";
import { syncThemeColor } from "@/lib/theme";

const TOUCH_QUERY = "(hover: none), (pointer: coarse)";

/**
 * The app fills the window at every width, inside the screen's safe areas:
 * the sidebar flush on the left, and the main area with the glow, the top bar
 * and the page itself. From 768 px up the sidebar is a column that collapses
 * to a 64 px icon strip; the choice is kept in browser storage, and until one
 * is made it starts as the strip below 1024 px. Below 768 px it is a drawer
 * over the page.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  // The sign-in page stands on its own, without the sidebar or the top bar.
  if (pathname === SIGN_IN_PATH) {
    return <>{children}</>;
  }
  return <SignedIn>{children}</SignedIn>;
}

/**
 * Shows the app once someone is signed in, as an account or a guest. Until the
 * session is read the frame stays empty; with nobody signed in, the sign-in
 * page opens and brings the user back here afterwards. Everything below is
 * drawn again for a different account, so nothing of one account is kept for
 * the next.
 */
function SignedIn({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (auth.status === "signed-out") {
      router.replace(signInPath(`${window.location.pathname}${window.location.search}`));
    }
  }, [auth.status, router]);

  if (auth.status !== "user" && auth.status !== "guest") {
    return <div className="app-height bg-frame" aria-busy="true" />;
  }
  return (
    <ShellProvider key={auth.status === "user" ? auth.subject : "guest"}>
      <ProfileProvider>
        <ConversationsProvider>
          <Frame>{children}</Frame>
        </ConversationsProvider>
      </ProfileProvider>
    </ShellProvider>
  );
}

// The saved choice changes only through this page, which keeps its own copy.
function noChanges(): () => void {
  return () => {};
}

function Frame({ children }: { children: ReactNode }) {
  const narrow = useNarrowScreen();
  const pathname = usePathname();
  const { chatSurface, openSettings, closeSettings, setSidebarSettingsOpener } = useShell();
  const router = useRouter();
  const { select, sending } = useConversations();
  // The choice made on this page, else the saved one, which the script in
  // <head> has already drawn the sidebar from. Null while there is neither:
  // the stylesheet then decides from the width.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const saved = useSyncExternalStore(noChanges, readSidebarCollapsed, () => null);
  const collapsed = chosen ?? saved;
  const [drawerOpen, setDrawerOpen] = useState(false);
  // The dialog with every conversation, and the element focus goes back to.
  const [viewAllOpen, setViewAllOpen] = useState(false);
  const viewAllOpener = useRef<HTMLElement | null>(null);
  const [keyboardUp, setKeyboardUp] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const collapseButton = useRef<HTMLButtonElement>(null);
  const stripButton = useRef<HTMLButtonElement>(null);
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
      (narrow ? menuButton : stripButton).current?.focus();
    } else if (focusAfter.current === "sidebar") {
      collapseButton.current?.focus();
    }
    focusAfter.current = null;
  }, [collapsed, drawerOpen, narrow]);

  const chooseCollapsed = useCallback((value: boolean) => {
    setChosen(value);
    applySidebarCollapsed(value);
    saveSidebarCollapsed(value);
  }, []);

  function openSidebar() {
    focusAfter.current = "sidebar";
    if (narrow) {
      setDrawerOpen(true);
    } else {
      chooseCollapsed(false);
    }
  }

  const closeSidebar = useCallback(() => {
    focusAfter.current = "menu";
    closeSettings();
    if (narrow) {
      setDrawerOpen(false);
    } else {
      chooseCollapsed(true);
    }
  }, [narrow, closeSettings, chooseCollapsed]);

  // From the strip's avatar, the account menu and the home screen's "Add your
  // name", Settings opens the sidebar or drawer with the panel already open, so
  // it always appears in the same place. The panel, or its name field, takes focus.
  const openSettingsInSidebar = useCallback(
    (focus: SettingsFocus = "panel") => {
      focusAfter.current = null;
      if (narrow) {
        setDrawerOpen(true);
      } else if (collapsed !== false) {
        chooseCollapsed(false);
      }
      openSettings(focus);
    },
    [narrow, collapsed, openSettings, chooseCollapsed],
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

  function newChatFromStrip() {
    if (sending) {
      return;
    }
    select(null);
    if (pathname !== "/") {
      router.push("/");
    }
  }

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
      <div inert={viewAllOpen} data-keyboard={keyboardUp ? "" : undefined} className="app-height flex">
        <div className="frame-clip relative flex min-h-0 min-w-0 flex-1 bg-frame pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]">
          {drawer && (
            <div
              aria-hidden="true"
              onClick={closeSidebar}
              className="fixed inset-0 z-30 bg-scrim md:hidden"
            />
          )}
          {!narrow && (
            <SidebarStrip
              openButtonRef={stripButton}
              sending={sending}
              onOpen={openSidebar}
              onNewChat={newChatFromStrip}
              onSearch={openViewAll}
              onOpenSettings={() => openSettingsInSidebar()}
            />
          )}
          <Sidebar
            narrow={narrow}
            open={narrow ? drawerOpen : collapsed !== true}
            collapseButtonRef={collapseButton}
            onClose={closeSidebar}
            onChoose={afterChoice}
            onViewAll={openViewAll}
          />
          <div className="relative flex min-w-0 flex-1 flex-col" inert={drawer}>
            {/* The glow is placed from the main area's own right edge. */}
            <div
              aria-hidden="true"
              data-glow={glow}
              className="app-glow-layer pointer-events-none absolute inset-0 overflow-hidden"
            >
              <div className="app-reading" />
              <div className="app-glow" />
              <div className="app-glow-fade" />
            </div>
            <SiteHeader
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

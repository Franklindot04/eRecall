"use client";

import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";

/** The small panels under the top bar. Settings has its own place in the sidebar. */
export type PanelName = "help" | "account";

export type PromptRequest = { text: string; key: number };

/** What takes focus when Settings opens: the panel itself, or the name field. */
export type SettingsFocus = "panel" | "name";

/**
 * What the chat page shows behind its content: the home screen with the full
 * glow, an open conversation on the calmer reading surface, or neither (a
 * conversation that is still starting) with the softer glow.
 */
export type ChatSurface = "home" | "reading" | "plain";

type ShellState = {
  chatSurface: ChatSurface;
  setChatSurface: (surface: ChatSurface) => void;
  /** The open panel under the top bar, if any. */
  panel: PanelName | null;
  /** Opens a panel. Focus goes back to `opener` when it closes with Escape. */
  openPanel: (name: PanelName, opener: HTMLElement | null) => void;
  closePanel: (returnFocus?: boolean) => void;
  /** Whether the Settings panel is open in the sidebar. */
  settingsOpen: boolean;
  settingsFocus: SettingsFocus;
  openSettings: (focus?: SettingsFocus) => void;
  /**
   * Opens the sidebar, or the drawer on phones, with Settings already open.
   * The frame provides how; until it does, Settings just opens.
   */
  openSettingsInSidebar: (focus?: SettingsFocus) => void;
  /** Lets the frame say how to open the sidebar with Settings in it. */
  setSidebarSettingsOpener: (open: ((focus: SettingsFocus) => void) | null) => void;
  /** Closes Settings; with `returnFocus`, focus goes to the card's Settings button. */
  closeSettings: (returnFocus?: boolean) => void;
  /** A suggested prompt picked from Tips, waiting for the message box. */
  promptRequest: PromptRequest | null;
  requestPrompt: (text: string) => void;
  clearPrompt: () => void;
};

const ShellContext = createContext<ShellState | null>(null);

export function ShellProvider({ children }: { children: ReactNode }) {
  const [chatSurface, setChatSurface] = useState<ChatSurface>("home");
  const [panel, setPanel] = useState<PanelName | null>(null);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsFocus, setSettingsFocus] = useState<SettingsFocus>("panel");
  const sidebarSettingsOpener = useRef<((focus: SettingsFocus) => void) | null>(null);
  const [promptRequest, setPromptRequest] = useState<PromptRequest | null>(null);

  const openPanel = useCallback((name: PanelName, from: HTMLElement | null) => {
    setOpener(from);
    setSettingsOpen(false);
    setPanel(name);
  }, []);

  const openSettings = useCallback((focus: SettingsFocus = "panel") => {
    setPanel(null);
    setSettingsFocus(focus);
    setSettingsOpen(true);
  }, []);

  const openSettingsInSidebar = useCallback(
    (focus: SettingsFocus = "panel") => {
      if (sidebarSettingsOpener.current) {
        sidebarSettingsOpener.current(focus);
      } else {
        openSettings(focus);
      }
    },
    [openSettings],
  );

  const setSidebarSettingsOpener = useCallback((open: ((focus: SettingsFocus) => void) | null) => {
    sidebarSettingsOpener.current = open;
  }, []);

  const closeSettings = useCallback((returnFocus = false) => {
    setSettingsOpen(false);
    if (returnFocus) {
      document.querySelector<HTMLElement>("[data-settings-button]")?.focus();
    }
  }, []);

  const closePanel = useCallback(
    (returnFocus = false) => {
      setPanel(null);
      if (!returnFocus) {
        return;
      }
      // A button in a closed drawer cannot take focus back; the button that
      // opens the drawer takes it instead.
      if (opener?.isConnected && opener.closest("[inert]") === null) {
        opener.focus();
      } else {
        document.querySelector<HTMLElement>("[data-sidebar-opener]")?.focus();
      }
    },
    [opener],
  );

  // Every request gets a new key, so picking the same prompt twice still counts.
  const promptCount = useRef(0);
  const requestPrompt = useCallback((text: string) => {
    promptCount.current += 1;
    setPromptRequest({ text, key: promptCount.current });
  }, []);

  const clearPrompt = useCallback(() => setPromptRequest(null), []);

  const value = useMemo(
    () => ({
      chatSurface,
      setChatSurface,
      panel,
      openPanel,
      closePanel,
      settingsOpen,
      settingsFocus,
      openSettings,
      openSettingsInSidebar,
      setSidebarSettingsOpener,
      closeSettings,
      promptRequest,
      requestPrompt,
      clearPrompt,
    }),
    [
      chatSurface,
      panel,
      openPanel,
      closePanel,
      settingsOpen,
      settingsFocus,
      openSettings,
      openSettingsInSidebar,
      setSidebarSettingsOpener,
      closeSettings,
      promptRequest,
      requestPrompt,
      clearPrompt,
    ],
  );

  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}

export function useShell(): ShellState {
  const state = useContext(ShellContext);
  if (state === null) {
    throw new Error("useShell must be used inside ShellProvider");
  }
  return state;
}

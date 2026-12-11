/**
 * Whether the sidebar is collapsed to its icon strip, from 768 px up. The
 * choice is kept in browser storage; when storage is blocked it still applies
 * to the open page. It is shown on <html> as data-sidebar, which the
 * stylesheet reads, so the right sidebar is drawn on the first frame. Until a
 * choice is made the attribute is left off, and the sidebar starts collapsed
 * between 768 and 1024 px and open from 1024 px up.
 */

export const SIDEBAR_STORAGE_KEY = "erecall-sidebar";

/** The parts of browser storage this setting uses, so tests can pass their own. */
export type SidebarStorage = Pick<Storage, "getItem" | "setItem">;

function browserStorage(): SidebarStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Reads the saved choice, or null when none is saved or storage is blocked. */
export function readSidebarCollapsed(
  storage: SidebarStorage | null = browserStorage(),
): boolean | null {
  try {
    const saved = storage?.getItem(SIDEBAR_STORAGE_KEY);
    return saved === "collapsed" ? true : saved === "open" ? false : null;
  } catch {
    return null;
  }
}

/** Saves the choice. Returns false when storage is blocked. */
export function saveSidebarCollapsed(
  collapsed: boolean,
  storage: SidebarStorage | null = browserStorage(),
): boolean {
  try {
    if (storage === null) {
      return false;
    }
    storage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? "collapsed" : "open");
    return true;
  } catch {
    return false;
  }
}

/** Shows the choice on <html>, where the stylesheet reads it; null leaves it to the width. */
export function applySidebarCollapsed(collapsed: boolean | null): void {
  const root = document.documentElement;
  if (collapsed === null) {
    delete root.dataset.sidebar;
  } else {
    root.dataset.sidebar = collapsed ? "collapsed" : "open";
  }
}

/** Runs in <head> before the page is painted. It repeats readSidebarCollapsed in plain script. */
export const sidebarScript = `(function(){try{var s=localStorage.getItem("${SIDEBAR_STORAGE_KEY}");if(s==="collapsed"||s==="open")document.documentElement.dataset.sidebar=s}catch(e){}})()`;

"use client";

import { useSyncExternalStore } from "react";

/** Below this width the sidebar is a drawer. Matches Tailwind's md breakpoint. */
export const NARROW_QUERY = "(max-width: 767.98px)";

function subscribe(listener: () => void): () => void {
  const query = window.matchMedia(NARROW_QUERY);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/** True on screens narrower than 768 px. The server renders the wide layout. */
export function useNarrowScreen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(NARROW_QUERY).matches,
    () => false,
  );
}

export function isNarrowScreen(): boolean {
  return window.matchMedia(NARROW_QUERY).matches;
}

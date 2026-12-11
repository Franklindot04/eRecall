"use client";

import { useSyncExternalStore } from "react";

import { DEFAULT_SPELLING, readSpelling, subscribeSpelling } from "@/lib/spelling";

/** Whether auto-correct spelling is on. The page is built with the default, on. */
export function useSpelling(): boolean {
  return useSyncExternalStore(
    subscribeSpelling,
    () => readSpelling(),
    () => DEFAULT_SPELLING,
  );
}

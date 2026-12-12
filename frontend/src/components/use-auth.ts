"use client";

import { useSyncExternalStore } from "react";

import { type AuthState, getAuthState, subscribeAuth } from "@/lib/auth";

const LOADING: AuthState = { status: "loading" };

function serverState(): AuthState {
  return LOADING;
}

/** The sign-in state. "loading" while the page is built and until the session is read. */
export function useAuth(): AuthState {
  return useSyncExternalStore(subscribeAuth, getAuthState, serverState);
}

/** True for a guest. */
export function useIsGuest(): boolean {
  return useAuth().status === "guest";
}

/**
 * Signing in, for the two providers the app can use:
 *
 * - "supabase": accounts in a Supabase project, through @supabase/supabase-js.
 *   The session is kept by the library and refreshed before it expires.
 * - "fake": for local work and tests. It signs in with any made-up email and
 *   keeps a token of the form fake:<subject>:<email>, which the backend
 *   accepts only when its own provider is "fake".
 *
 * Supabase is used only when NEXT_PUBLIC_AUTH_PROVIDER is "supabase" and its
 * URL and publishable key are set; otherwise the fake provider is used, so the
 * app builds and runs without them.
 *
 * Guests work with either provider: the backend gives a guest token, kept in
 * browser storage, and sent as "Authorization: Guest <token>".
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { apiUrl, authSettings } from "@/lib/config";

export type AuthProviderName = "fake" | "supabase";
export type OAuthProvider = "github" | "google";

export type AuthState =
  | { status: "loading" }
  | { status: "signed-out" }
  | {
      status: "user";
      /** The provider's id for the account. */
      subject: string;
      email: string | null;
      /** The name the account came with, such as the GitHub name. */
      displayName: string | null;
    }
  | { status: "guest"; expiresAt: string };

/** What a sign-in attempt led to. */
export type AuthResult =
  | { kind: "signed-in" }
  | { kind: "check-email"; message: string }
  | { kind: "redirecting" }
  | {
      kind: "error";
      message: string;
      /** True when an account with this email already exists, so the form can offer Sign in. */
      accountExists?: boolean;
    };

/** Where the fake account or the guest token is kept. Supabase keeps its own. */
export const AUTH_STORAGE_KEY = "erecall-auth";
export const SIGN_IN_PATH = "/sign-in";
export const MIN_PASSWORD_LENGTH = 8;

type Stored =
  | { kind: "fake"; token: string; email: string }
  | { kind: "guest"; token: string; expiresAt: string };

/** Picks the provider: Supabase only when it is chosen and its URL and key are set. */
export function pickAuthProvider(
  name: string | undefined,
  url: string | undefined,
  key: string | undefined,
): AuthProviderName {
  return name === "supabase" && url && key ? "supabase" : "fake";
}

export const authProvider: AuthProviderName = pickAuthProvider(
  authSettings.provider,
  authSettings.supabaseUrl,
  authSettings.supabaseKey,
);

/** Whether "Continue with Google" is shown. */
export const googleEnabled = authSettings.google;

// State shared by every component, read with useAuth().

let state: AuthState = { status: "loading" };
const listeners = new Set<() => void>();
let started: Promise<void> | null = null;
let supabase: SupabaseClient | null = null;

function setState(next: AuthState) {
  state = next;
  for (const listener of listeners) {
    listener();
  }
}

export function getAuthState(): AuthState {
  return state;
}

/** Listens for changes and starts reading the session the first time. */
export function subscribeAuth(listener: () => void): () => void {
  listeners.add(listener);
  void startAuth();
  return () => listeners.delete(listener);
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readStored(): Stored | null {
  const raw = storage()?.getItem(AUTH_STORAGE_KEY);
  if (!raw) {
    return null;
  }
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null || !("kind" in value)) {
      return null;
    }
    const stored = value as Stored;
    if (stored.kind === "fake" && typeof stored.token === "string") {
      return stored;
    }
    if (
      stored.kind === "guest" &&
      typeof stored.token === "string" &&
      typeof stored.expiresAt === "string"
    ) {
      return stored;
    }
  } catch {
    // Unreadable values are dropped.
  }
  return null;
}

function writeStored(value: Stored | null) {
  const store = storage();
  if (value === null) {
    store?.removeItem(AUTH_STORAGE_KEY);
  } else {
    store?.setItem(AUTH_STORAGE_KEY, JSON.stringify(value));
  }
}

function guestExpired(stored: Stored, now = Date.now()): boolean {
  return stored.kind === "guest" && Date.parse(stored.expiresAt) <= now;
}

/** The state that the stored fake account or guest token gives, if any. */
function storedState(): AuthState | null {
  const stored = readStored();
  if (stored === null) {
    return null;
  }
  if (guestExpired(stored)) {
    writeStored(null);
    return null;
  }
  if (stored.kind === "guest") {
    return { status: "guest", expiresAt: stored.expiresAt };
  }
  if (authProvider !== "fake") {
    return null;
  }
  return { status: "user", subject: fakeSubject(stored.email), email: stored.email, displayName: null };
}

type SupabaseUser = { id: string; email?: string | null; user_metadata?: Record<string, unknown> };

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function userState(user: SupabaseUser): AuthState {
  const metadata = user.user_metadata ?? {};
  return {
    status: "user",
    subject: user.id,
    email: user.email ?? null,
    displayName: text(metadata.full_name) ?? text(metadata.name),
  };
}

async function supabaseClient(): Promise<SupabaseClient> {
  if (supabase === null) {
    const { createClient } = await import("@supabase/supabase-js");
    supabase = createClient(authSettings.supabaseUrl ?? "", authSettings.supabaseKey ?? "", {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: "pkce",
      },
    });
  }
  return supabase;
}

/** Reads the session once, in the browser, and follows later changes. */
function startAuth(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.resolve();
  }
  started ??= (async () => {
    window.addEventListener("storage", (event) => {
      if (event.key === AUTH_STORAGE_KEY) {
        void refreshFromStorage();
      }
    });
    if (authProvider === "fake") {
      setState(storedState() ?? { status: "signed-out" });
      return;
    }
    try {
      const client = await supabaseClient();
      client.auth.onAuthStateChange((_event, session) => {
        if (session?.user) {
          // A signed-in account replaces any guest token.
          writeStored(null);
          setState(userState(session.user));
        } else {
          setState(storedState() ?? { status: "signed-out" });
        }
      });
      const { data } = await client.auth.getSession();
      if (data.session?.user) {
        writeStored(null);
        setState(userState(data.session.user));
      } else {
        setState(storedState() ?? { status: "signed-out" });
      }
    } catch {
      setState(storedState() ?? { status: "signed-out" });
    }
  })();
  return started;
}

async function refreshFromStorage() {
  if (authProvider === "fake" || state.status !== "user") {
    setState(storedState() ?? { status: "signed-out" });
  }
}

/** A stable made-up subject for an email, used by the fake provider. */
export function fakeSubject(email: string): string {
  return `fake-${email
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}`;
}

export function fakeToken(email: string): string {
  return `fake:${fakeSubject(email)}:${email.toLowerCase()}`;
}

/**
 * The Authorization header for API requests: the account's access token, or
 * the guest token, or null when nobody is signed in. Supabase gives a fresh
 * token when the old one is about to expire.
 */
export async function authorizationHeader(): Promise<string | null> {
  await startAuth();
  const stored = readStored();
  if (stored?.kind === "guest" && !guestExpired(stored) && state.status === "guest") {
    return `Guest ${stored.token}`;
  }
  if (state.status !== "user") {
    return null;
  }
  if (authProvider === "fake") {
    return stored?.kind === "fake" ? `Bearer ${stored.token}` : null;
  }
  const client = await supabaseClient();
  const { data } = await client.auth.getSession();
  return data.session ? `Bearer ${data.session.access_token}` : null;
}

// Errors

type ErrorLike = { code?: string; message?: string; status?: number; name?: string };

export const ACCOUNT_EXISTS_TEXT = "An account with this email already exists. Sign in instead.";

const ACCOUNT_EXISTS_CODES = new Set(["user_already_exists", "email_exists"]);

/** True when creating an account failed because the email is already registered. */
export function isAccountExistsError(error: unknown): boolean {
  if (typeof error === "string") {
    return ACCOUNT_EXISTS_CODES.has(error);
  }
  if (typeof error === "object" && error !== null) {
    const { code, message } = error as ErrorLike;
    return (
      (code !== undefined && ACCOUNT_EXISTS_CODES.has(code)) ||
      (message !== undefined && /user already registered/i.test(message))
    );
  }
  return false;
}

const ERROR_TEXT: Record<string, string> = {
  email_not_confirmed: "Confirm your email first: open the link we sent you, then sign in.",
  invalid_credentials:
    "That email and password don't match an account. Check them, or create an account if you're new.",
  user_already_exists: ACCOUNT_EXISTS_TEXT,
  email_exists: ACCOUNT_EXISTS_TEXT,
  weak_password: `Choose a longer password, at least ${MIN_PASSWORD_LENGTH} characters.`,
  email_address_invalid: "Enter a valid email address.",
  validation_failed: "Check the email and password and try again.",
  over_email_send_rate_limit: "Too many emails sent. Wait a minute and try again.",
  over_request_rate_limit: "Too many attempts. Wait a minute and try again.",
  signup_disabled: "New accounts are turned off for now.",
  email_provider_disabled: "Email sign-in is turned off for now.",
  provider_disabled: "This sign-in method is turned off for now.",
  otp_expired: "That link has expired or was already used. Ask for a new one.",
  access_denied: "Sign-in was cancelled or refused. Please try again.",
};

/** The text to show for a failed sign-in, from an error or its code. */
export function authErrorText(error: unknown): string {
  if (typeof error === "string") {
    return ERROR_TEXT[error] ?? "Sign-in failed. Please try again.";
  }
  if (typeof error === "object" && error !== null) {
    const { code, message, status, name } = error as ErrorLike;
    if (code && ERROR_TEXT[code]) {
      return ERROR_TEXT[code];
    }
    if (message && /email not confirmed/i.test(message)) {
      return ERROR_TEXT.email_not_confirmed;
    }
    if (message && /invalid login credentials/i.test(message)) {
      return ERROR_TEXT.invalid_credentials;
    }
    if (isAccountExistsError(error)) {
      return ACCOUNT_EXISTS_TEXT;
    }
    if (name === "AuthRetryableFetchError" || status === 0) {
      return "The sign-in service could not be reached. Check your connection and try again.";
    }
  }
  return "Sign-in failed. Please try again.";
}

/** The result for a failed sign-in, marking an email that already has an account. */
export function errorResult(error: unknown): AuthResult {
  return isAccountExistsError(error)
    ? { kind: "error", message: ACCOUNT_EXISTS_TEXT, accountExists: true }
    : { kind: "error", message: authErrorText(error) };
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A problem with the email or password before anything is sent, or null. */
export function checkCredentials(email: string, password?: string): string | null {
  if (!EMAIL_PATTERN.test(email.trim())) {
    return "Enter a valid email address.";
  }
  if (password !== undefined && password.length < MIN_PASSWORD_LENGTH) {
    return `Enter a password of at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  return null;
}

// Where to go after signing in

/** A path inside the app to go back to, or "/" for anything else. */
export function safeNext(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) {
    return "/";
  }
  if (raw === SIGN_IN_PATH || raw.startsWith(`${SIGN_IN_PATH}?`) || raw.startsWith(`${SIGN_IN_PATH}/`)) {
    return "/";
  }
  return raw;
}

/** The sign-in page, remembering the page to go back to. */
export function signInPath(next: string): string {
  const back = safeNext(next);
  return back === "/" ? SIGN_IN_PATH : `${SIGN_IN_PATH}?next=${encodeURIComponent(back)}`;
}

function callbackUrl(next: string): string {
  return `${window.location.origin}${signInPath(next)}`;
}

// Signing in and out

function signInFake(email: string): AuthResult {
  const clean = email.trim().toLowerCase();
  writeStored({ kind: "fake", token: fakeToken(clean), email: clean });
  setState({ status: "user", subject: fakeSubject(clean), email: clean, displayName: null });
  return { kind: "signed-in" };
}

export async function signInWithPassword(email: string, password: string): Promise<AuthResult> {
  const problem = checkCredentials(email, password);
  if (problem) {
    return { kind: "error", message: problem };
  }
  if (authProvider === "fake") {
    return signInFake(email);
  }
  const client = await supabaseClient();
  const { data, error } = await client.auth.signInWithPassword({ email: email.trim(), password });
  if (error) {
    return errorResult(error);
  }
  if (data.user) {
    writeStored(null);
    setState(userState(data.user));
  }
  return { kind: "signed-in" };
}

export async function signUpWithPassword(
  email: string,
  password: string,
  next: string,
): Promise<AuthResult> {
  const problem = checkCredentials(email, password);
  if (problem) {
    return { kind: "error", message: problem };
  }
  if (authProvider === "fake") {
    return signInFake(email);
  }
  const client = await supabaseClient();
  const { data, error } = await client.auth.signUp({
    email: email.trim(),
    password,
    options: { emailRedirectTo: callbackUrl(next) },
  });
  if (error) {
    return errorResult(error);
  }
  if (!data.session) {
    return {
      kind: "check-email",
      message: "Check your email and open the link to confirm your account, then sign in.",
    };
  }
  writeStored(null);
  setState(userState(data.session.user));
  return { kind: "signed-in" };
}

export async function sendSignInLink(email: string, next: string): Promise<AuthResult> {
  const problem = checkCredentials(email);
  if (problem) {
    return { kind: "error", message: problem };
  }
  if (authProvider === "fake") {
    // No email is sent locally: the fake provider signs in at once.
    return signInFake(email);
  }
  const client = await supabaseClient();
  const { error } = await client.auth.signInWithOtp({
    email: email.trim(),
    options: { emailRedirectTo: callbackUrl(next) },
  });
  if (error) {
    return errorResult(error);
  }
  return {
    kind: "check-email",
    message: "We emailed you a sign-in link. Open it on this device to continue.",
  };
}

export async function signInWithProvider(
  provider: OAuthProvider,
  next: string,
): Promise<AuthResult> {
  if (authProvider === "fake") {
    return signInFake(`${provider}.user@example.com`);
  }
  const client = await supabaseClient();
  const { error } = await client.auth.signInWithOAuth({
    provider,
    options: { redirectTo: callbackUrl(next) },
  });
  if (error) {
    return errorResult(error);
  }
  return { kind: "redirecting" };
}

/** Starts a guest session with a token from the backend. */
export async function continueAsGuest(): Promise<AuthResult> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/auth/guest`, { method: "POST", cache: "no-store" });
  } catch {
    return { kind: "error", message: "The backend could not be reached." };
  }
  if (!response.ok) {
    return { kind: "error", message: "A guest session could not be started. Please try again." };
  }
  const body = (await response.json().catch(() => null)) as {
    token?: unknown;
    expires_at?: unknown;
  } | null;
  if (typeof body?.token !== "string" || typeof body.expires_at !== "string") {
    return { kind: "error", message: "A guest session could not be started. Please try again." };
  }
  writeStored({ kind: "guest", token: body.token, expiresAt: body.expires_at });
  setState({ status: "guest", expiresAt: body.expires_at });
  return { kind: "signed-in" };
}

/**
 * Signs out. "everywhere" also ends the account's sessions on other devices,
 * with Supabase; the fake provider and guests only sign out here.
 */
export async function signOut(scope: "here" | "everywhere" = "here"): Promise<void> {
  writeStored(null);
  if (authProvider === "supabase" && supabase !== null) {
    await supabase.auth.signOut({ scope: scope === "everywhere" ? "global" : "local" }).catch(() => {
      // The local session is dropped either way.
    });
  }
  setState({ status: "signed-out" });
}

// What a 401 does

let navigate: (path: string) => void = (path) => window.location.assign(path);

/** Lets the tests see where a 401 sends the user. */
export function setNavigateForTests(next: (path: string) => void): void {
  navigate = next;
}

function currentPath(): string {
  return typeof window === "undefined" ? "/" : `${window.location.pathname}${window.location.search}`;
}

/**
 * Called when the backend answers 401: the session is dropped here and the
 * user goes to the sign-in page, which brings them back afterwards.
 */
export async function handleUnauthorized(): Promise<void> {
  const here = currentPath();
  await signOut("here");
  if (!here.startsWith(SIGN_IN_PATH)) {
    navigate(signInPath(here));
  }
}

/** Puts everything back as on a fresh page load. Only the tests use it. */
export function resetAuthForTests(): void {
  state = { status: "loading" };
  started = null;
  supabase = null;
  listeners.clear();
  navigate = (path) => window.location.assign(path);
}

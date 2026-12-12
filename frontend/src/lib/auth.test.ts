import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ACCOUNT_EXISTS_TEXT,
  AUTH_STORAGE_KEY,
  authErrorText,
  authProvider,
  authorizationHeader,
  checkCredentials,
  continueAsGuest,
  errorResult,
  fakeSubject,
  fakeToken,
  getAuthState,
  isAccountExistsError,
  pickAuthProvider,
  resetAuthForTests,
  safeNext,
  sendSignInLink,
  signInPath,
  signInWithPassword,
  signInWithProvider,
  signOut,
  signUpWithPassword,
  subscribeAuth,
} from "@/lib/auth";
import { type MemoryStorage, stubWindow } from "@/lib/auth-test-helpers";
import { apiUrl } from "@/lib/config";

let storage: MemoryStorage;

async function started(): Promise<void> {
  const stop = subscribeAuth(() => {});
  await authorizationHeader();
  stop();
}

beforeEach(() => {
  storage = stubWindow();
  resetAuthForTests();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("choosing the provider", () => {
  it("uses Supabase only when it is chosen and its URL and key are set", () => {
    expect(pickAuthProvider("supabase", "https://project.example.test", "publishable")).toBe(
      "supabase",
    );
    expect(pickAuthProvider("supabase", undefined, "publishable")).toBe("fake");
    expect(pickAuthProvider("supabase", "https://project.example.test", "")).toBe("fake");
    expect(pickAuthProvider("fake", "https://project.example.test", "publishable")).toBe("fake");
    expect(pickAuthProvider(undefined, undefined, undefined)).toBe("fake");
  });

  it("falls back to the fake provider when nothing is set", () => {
    expect(authProvider).toBe("fake");
  });
});

describe("the auth state", () => {
  it("starts loading, then is signed out when nothing is stored", async () => {
    expect(getAuthState()).toEqual({ status: "loading" });
    await started();
    expect(getAuthState()).toEqual({ status: "signed-out" });
    expect(await authorizationHeader()).toBeNull();
  });

  it("signs in with a made-up email and keeps a fake token", async () => {
    const seen: string[] = [];
    const stop = subscribeAuth(() => seen.push(getAuthState().status));

    const result = await signInWithPassword(" Sam@Example.com ", "long enough");

    expect(result).toEqual({ kind: "signed-in" });
    expect(getAuthState()).toEqual({
      status: "user",
      subject: "fake-sam-example-com",
      email: "sam@example.com",
      displayName: null,
    });
    expect(seen).toContain("user");
    expect(await authorizationHeader()).toBe("Bearer fake:fake-sam-example-com:sam@example.com");
    expect(JSON.parse(storage.getItem(AUTH_STORAGE_KEY) ?? "{}")).toMatchObject({
      kind: "fake",
      email: "sam@example.com",
    });
    stop();
  });

  it("reads a stored fake account on the next page load", async () => {
    storage.setItem(
      AUTH_STORAGE_KEY,
      JSON.stringify({ kind: "fake", token: fakeToken("robin@example.com"), email: "robin@example.com" }),
    );
    await started();
    expect(getAuthState()).toMatchObject({ status: "user", email: "robin@example.com" });
  });

  it("refuses a bad email or a short password before anything is stored", async () => {
    expect(await signInWithPassword("not an email", "long enough")).toEqual({
      kind: "error",
      message: "Enter a valid email address.",
    });
    expect(await signUpWithPassword("sam@example.com", "short", "/")).toMatchObject({
      kind: "error",
    });
    expect(storage.getItem(AUTH_STORAGE_KEY)).toBeNull();
    expect(checkCredentials("sam@example.com", "long enough")).toBeNull();
    expect(checkCredentials("sam@example.com")).toBeNull();
  });

  it("signs in at once for an email link or a provider with the fake provider", async () => {
    expect(await sendSignInLink("alex@example.com", "/")).toEqual({ kind: "signed-in" });
    expect(getAuthState()).toMatchObject({ email: "alex@example.com" });
    expect(await signInWithProvider("github", "/")).toEqual({ kind: "signed-in" });
    expect(getAuthState()).toMatchObject({ email: "github.user@example.com" });
  });

  it("starts a guest session and sends the guest token", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ token: "guest-token", expires_at: "2999-01-01T00:00:00Z", daily_messages: 20 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    expect(await continueAsGuest()).toEqual({ kind: "signed-in" });

    expect(fetchMock).toHaveBeenCalledWith(`${apiUrl}/auth/guest`, {
      method: "POST",
      cache: "no-store",
    });
    expect(getAuthState()).toEqual({ status: "guest", expiresAt: "2999-01-01T00:00:00Z" });
    expect(await authorizationHeader()).toBe("Guest guest-token");
  });

  it("drops a guest token that has expired", async () => {
    storage.setItem(
      AUTH_STORAGE_KEY,
      JSON.stringify({ kind: "guest", token: "old", expiresAt: "2000-01-01T00:00:00Z" }),
    );
    await started();
    expect(getAuthState()).toEqual({ status: "signed-out" });
    expect(storage.getItem(AUTH_STORAGE_KEY)).toBeNull();
  });

  it("says why a guest session could not start", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 500 })));
    expect(await continueAsGuest()).toMatchObject({ kind: "error" });
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    expect(await continueAsGuest()).toEqual({
      kind: "error",
      message: "The backend could not be reached.",
    });
  });

  it("signs out and forgets the token", async () => {
    await signInWithPassword("sam@example.com", "long enough");
    await signOut();
    expect(getAuthState()).toEqual({ status: "signed-out" });
    expect(storage.getItem(AUTH_STORAGE_KEY)).toBeNull();
    expect(await authorizationHeader()).toBeNull();
  });

  it("makes a stable subject from an email", () => {
    expect(fakeSubject("Sam.Example+1@example.com")).toBe("fake-sam-example-1-example-com");
    expect(fakeToken("Sam@Example.com")).toBe("fake:fake-sam-example-com:sam@example.com");
  });
});

describe("where to go after signing in", () => {
  it("keeps paths inside the app and drops the rest", () => {
    expect(safeNext("/memories")).toBe("/memories");
    expect(safeNext("/?c=1")).toBe("/?c=1");
    expect(safeNext(null)).toBe("/");
    expect(safeNext("https://elsewhere.example.com")).toBe("/");
    expect(safeNext("//elsewhere.example.com")).toBe("/");
    expect(safeNext("/\\elsewhere.example.com")).toBe("/");
    expect(safeNext("/sign-in?next=/memories")).toBe("/");
  });

  it("builds the sign-in path with the page to come back to", () => {
    expect(signInPath("/memories")).toBe("/sign-in?next=%2Fmemories");
    expect(signInPath("/")).toBe("/sign-in");
    expect(signInPath("/sign-in")).toBe("/sign-in");
  });
});

describe("sign-in errors", () => {
  it("asks the user to confirm their email", () => {
    expect(authErrorText({ code: "email_not_confirmed", message: "Email not confirmed" })).toMatch(
      /^Confirm your email/,
    );
    expect(authErrorText({ message: "Email not confirmed" })).toMatch(/^Confirm your email/);
  });

  it("explains other common errors and falls back to a plain message", () => {
    expect(authErrorText("otp_expired")).toMatch(/expired/);
    expect(authErrorText({ name: "AuthRetryableFetchError", status: 0 })).toMatch(
      /could not be reached/,
    );
    expect(authErrorText(new Error("odd"))).toBe("Sign-in failed. Please try again.");
  });

  it("says when the email and password don't match an account", () => {
    const text =
      "That email and password don't match an account. Check them, or create an account if you're new.";
    expect(authErrorText({ code: "invalid_credentials" })).toBe(text);
    expect(authErrorText("invalid_credentials")).toBe(text);
    expect(authErrorText({ message: "Invalid login credentials" })).toBe(text);
    expect(authErrorText({ status: 400, message: "INVALID LOGIN CREDENTIALS" })).toBe(text);
  });

  it("says when an account with the email already exists", () => {
    for (const error of [
      { code: "user_already_exists" },
      { code: "email_exists", message: "Email address already registered" },
      "user_already_exists",
      "email_exists",
      { message: "User already registered" },
      { status: 422, message: "user ALREADY registered" },
    ]) {
      expect(isAccountExistsError(error)).toBe(true);
      expect(authErrorText(error)).toBe(ACCOUNT_EXISTS_TEXT);
      expect(errorResult(error)).toEqual({
        kind: "error",
        message: ACCOUNT_EXISTS_TEXT,
        accountExists: true,
      });
    }
    expect(ACCOUNT_EXISTS_TEXT).toBe("An account with this email already exists. Sign in instead.");
  });

  it("does not mark other errors as an existing account", () => {
    for (const error of [
      { code: "invalid_credentials" },
      { message: "Invalid login credentials" },
      "otp_expired",
      new Error("odd"),
      null,
    ]) {
      expect(isAccountExistsError(error)).toBe(false);
      expect(errorResult(error)).not.toHaveProperty("accountExists");
    }
  });
});

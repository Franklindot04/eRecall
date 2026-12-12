"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";

import { GitHubIcon, GoogleIcon, MailIcon } from "@/components/icons";
import { LogoTile } from "@/components/logo-mark";
import { useAuth } from "@/components/use-auth";
import { field, primaryButton, secondaryButton } from "@/components/ui";
import {
  type AuthResult,
  MIN_PASSWORD_LENGTH,
  type OAuthProvider,
  authErrorText,
  authProvider,
  errorResult,
  continueAsGuest,
  googleEnabled,
  safeNext,
  sendSignInLink,
  signInWithPassword,
  signInWithProvider,
  signUpWithPassword,
} from "@/lib/auth";

type Mode = "sign-in" | "sign-up";
type Busy = null | "password" | "link" | "guest" | OAuthProvider;

const wideButton = "w-full !gap-2.5 !py-2.5 !text-[14.5px]";

/** An error the sign-in service put in the address after a redirect, if any. */
function errorFromAddress(): string | null {
  const params = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const code = params.get("error_code") ?? hash.get("error_code") ?? params.get("error") ?? hash.get("error");
  return code ? authErrorText(code) : null;
}

function Divider({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 text-[12.5px] text-fg-faint" aria-hidden="true">
      <span className="h-px flex-1 bg-line" />
      {children}
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}

/**
 * The sign-in page: GitHub (and Google when switched on), email and password
 * to sign in or create an account, a sign-in link by email, and guest use.
 * After signing in it goes back to the page in ?next=, or home.
 */
export function SignInForm() {
  const router = useRouter();
  const auth = useAuth();
  const next = safeNext(useSearchParams().get("next"));
  const [mode, setMode] = useState<Mode>("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Signed in, here or after coming back from GitHub, Google or an email link.
  useEffect(() => {
    if (auth.status === "user") {
      router.replace(next);
    }
  }, [auth.status, next, router]);

  useEffect(() => {
    const fromAddress = errorFromAddress();
    if (fromAddress) {
      // Shown once, after the page has been drawn.
      queueMicrotask(() => setError(fromAddress));
    }
  }, []);

  async function run(kind: Busy, action: () => Promise<AuthResult>) {
    setBusy(kind);
    setError(null);
    setNotice(null);
    const result = await action().catch(
      (caught: unknown): AuthResult => errorResult(caught),
    );
    if (result.kind === "error") {
      if (result.accountExists) {
        // The email stays filled in, ready to sign in.
        setMode("sign-in");
      }
      setError(result.message);
    } else if (result.kind === "check-email") {
      setNotice(result.message);
    } else if (result.kind === "signed-in") {
      router.replace(next);
      return;
    } else {
      // Leaving for the provider's page; the button stays busy.
      return;
    }
    setBusy(null);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run("password", () =>
      mode === "sign-in"
        ? signInWithPassword(email, password)
        : signUpWithPassword(email, password, next),
    );
  }

  const disabled = busy !== null;
  const local = authProvider === "fake";

  return (
    <div className="app-height thin-scrollbar overflow-y-auto bg-frame pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]">
      <div className="relative mx-auto flex min-h-full w-full max-w-[1040px] flex-col md:flex-row md:items-center md:gap-14 md:px-10">
        <div
          aria-hidden="true"
          data-glow="soft"
          className="app-glow-layer pointer-events-none absolute inset-0 overflow-hidden"
        >
          <div className="app-glow" />
          <div className="app-glow-fade" />
        </div>

        <section className="relative flex flex-col items-center px-6 pt-10 pb-6 text-center md:flex-1 md:items-start md:p-0 md:text-left">
          <LogoTile size="home" />
          <p className="mt-4 text-[22px] leading-8 font-normal tracking-[0.1px]">eRecall</p>
          <h1 className="mt-2 max-w-[420px] text-[clamp(24px,calc(18px+1.6vw),36px)] leading-[1.3] font-normal tracking-[-0.2px]">
            A chat that remembers what matters to you.
          </h1>
          <p className="mt-3 hidden max-w-[400px] text-[15px] leading-6 text-fg-muted md:block">
            Sign in to keep your conversations and the memories eRecall builds from them, on any
            device. You can see, edit and delete every memory.
          </p>
        </section>

        <main className="relative w-full px-4 pb-10 md:w-[420px] md:shrink-0 md:p-0">
          <div className="rounded-[22px] border border-card-line bg-surface p-5 shadow-soft md:p-7">
            <h2 className="text-[19px] leading-7 font-normal">
              {mode === "sign-in" ? "Sign in" : "Create your account"}
            </h2>

            <div className="mt-4 flex flex-col gap-2.5">
              <button
                type="button"
                disabled={disabled}
                onClick={() => void run("github", () => signInWithProvider("github", next))}
                className={`${secondaryButton} ${wideButton}`}
              >
                <GitHubIcon size={17} />
                {busy === "github" ? "Opening GitHub…" : "Continue with GitHub"}
              </button>
              {googleEnabled && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => void run("google", () => signInWithProvider("google", next))}
                  className={`${secondaryButton} ${wideButton}`}
                >
                  <GoogleIcon size={17} />
                  {busy === "google" ? "Opening Google…" : "Continue with Google"}
                </button>
              )}
            </div>

            <div className="my-5">
              <Divider>or with email</Divider>
            </div>

            <div
              role="group"
              aria-label="Sign in or create an account"
              className="mb-4 grid grid-cols-2 rounded-[12px] border border-line bg-bg-subtle p-1 text-[13.5px]"
            >
              {(
                [
                  ["sign-in", "Sign in"],
                  ["sign-up", "Create account"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={mode === value}
                  onClick={() => {
                    setMode(value);
                    setError(null);
                    setNotice(null);
                  }}
                  className={`rounded-[9px] px-3 py-1.5 transition-colors touch:min-h-11 ${
                    mode === value
                      ? "bg-surface-active text-fg"
                      : "text-fg-muted hover:text-fg"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <form onSubmit={submit} noValidate className="flex flex-col gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-[12.5px] tracking-[0.4px] text-label-fg uppercase">Email</span>
                <input
                  type="email"
                  name="email"
                  autoComplete="email"
                  inputMode="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="sam@example.com"
                  className={field}
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[12.5px] tracking-[0.4px] text-label-fg uppercase">
                  Password
                </span>
                <input
                  type="password"
                  name="password"
                  autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  aria-describedby={mode === "sign-up" ? "password-hint" : undefined}
                  className={field}
                />
                {mode === "sign-up" && (
                  <span id="password-hint" className="text-[12.5px] leading-4 text-fg-faint">
                    At least {MIN_PASSWORD_LENGTH} characters.
                  </span>
                )}
              </label>

              {error && (
                <p
                  role="alert"
                  className="rounded-[12px] border border-danger-line bg-danger-soft px-3 py-2 text-[13.5px] leading-5 text-danger-text"
                >
                  {error}
                </p>
              )}
              {notice && (
                <p
                  role="status"
                  className="rounded-[12px] border border-accent-line bg-accent-soft px-3 py-2 text-[13.5px] leading-5 text-fg"
                >
                  {notice}
                </p>
              )}

              <button type="submit" disabled={disabled} className={`${primaryButton} ${wideButton} mt-1`}>
                {busy === "password"
                  ? "Please wait…"
                  : mode === "sign-in"
                    ? "Sign in"
                    : "Create account"}
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => void run("link", () => sendSignInLink(email, next))}
                className={`${secondaryButton} ${wideButton}`}
              >
                <MailIcon size={16} />
                {busy === "link" ? "Sending…" : "Email me a link"}
              </button>
            </form>

            {local && (
              <p className="mt-4 text-[12.5px] leading-5 text-fg-faint">
                Local sign-in: any made-up email and a password of {MIN_PASSWORD_LENGTH} or more
                characters work, and no email is sent.
              </p>
            )}
          </div>

          <div className="mt-5 flex flex-col items-center gap-1 text-center">
            <button
              type="button"
              disabled={disabled}
              onClick={() => void run("guest", continueAsGuest)}
              className="rounded px-2 text-[14.5px] text-fg underline decoration-line underline-offset-4 hover:text-accent-text disabled:opacity-50 touch:min-h-11"
            >
              {busy === "guest" ? "Starting…" : "Continue as guest"}
            </button>
            <p className="text-[12.5px] leading-5 text-fg-faint">
              No memories, a daily message limit, and chats removed after a day.
            </p>
          </div>
        </main>
      </div>
    </div>
  );
}

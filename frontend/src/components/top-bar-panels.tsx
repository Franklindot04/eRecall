"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef } from "react";

import { CloseIcon, ExternalIcon } from "@/components/icons";
import { LogoTile } from "@/components/logo-mark";
import { useProfile } from "@/components/profile-context";
import { type PanelName, useShell } from "@/components/shell-context";
import { iconButton, primaryButton, secondaryButton } from "@/components/ui";
import { accountLines } from "@/lib/account";
import { signInPath, signOut } from "@/lib/auth";
import { docsUrl } from "@/lib/docs";
import { SHORTCUTS, isMacPlatform, shortcutKeys } from "@/lib/shortcuts";

const titles: Record<PanelName, string> = {
  help: "Help",
  account: "Account",
};

/** The id of each panel, for the buttons that open them. */
export function panelId(name: PanelName): string {
  return `${name}-panel`;
}

function HelpBody({ onLeave }: { onLeave: () => void }) {
  // The panel only exists in the browser, after someone opens it.
  const mac = isMacPlatform(navigator.platform);
  const { isGuest } = useProfile();
  return (
    <div className="flex flex-col gap-3 text-sm text-fg-muted">
      <ol className="flex list-decimal flex-col gap-1.5 pl-5 marker:text-fg-faint">
        {isGuest ? (
          <li>
            Chat as usual. As a guest nothing is remembered;{" "}
            <Link href="/sign-in" onClick={onLeave} className="text-accent-text underline">
              sign in
            </Link>{" "}
            to keep memories.
          </li>
        ) : (
          <>
            <li>Chat as usual. eRecall keeps facts, preferences, events and goals you share.</li>
            <li>
              Open{" "}
              <Link href="/memories" onClick={onLeave} className="text-accent-text underline">
                Memories
              </Link>{" "}
              to edit, archive, delete or export what it keeps.
            </li>
            <li>Turn on &ldquo;Use in every reply&rdquo; for how you want answers written.</li>
          </>
        )}
        <li>Enter sends a message. Shift+Enter adds a new line.</li>
      </ol>
      <section aria-labelledby="shortcuts-label">
        <h3 id="shortcuts-label" className="text-[12.5px] tracking-[0.4px] text-label-fg uppercase">
          Keyboard shortcuts
        </h3>
        <dl className="mt-1.5 flex flex-col gap-1">
          {SHORTCUTS.map(({ shortcut, keys, label }) => (
            <div key={shortcut} className="flex items-center justify-between gap-3">
              <dt>{label}</dt>
              <dd>
                <kbd className="rounded-[6px] border border-line bg-surface-hover px-1.5 py-0.5 font-sans text-[12.5px] text-fg">
                  {shortcutKeys(keys, mac)}
                </kbd>
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <a
        href={docsUrl("docs/development.md")}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 self-start rounded text-[13px] font-medium text-accent-text hover:underline"
      >
        Read the docs
        <ExternalIcon size={13} />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    </div>
  );
}

function AccountBody({ onLeave }: { onLeave: () => void }) {
  const profile = useProfile();
  const router = useRouter();
  const pathname = usePathname();
  const lines = accountLines(profile);
  async function leave() {
    onLeave();
    await signOut("here");
    router.replace("/sign-in");
  }
  if (profile.isGuest) {
    return (
      <div className="flex items-start gap-3 text-sm text-fg-muted">
        <LogoTile size="sidebar" />
        <div className="flex min-w-0 flex-col gap-2">
          <p className="truncate text-[15px] text-fg">Guest</p>
          <p>
            You are chatting as a guest. Memories are off, there is a daily message limit, and
            your conversations are removed after a day. Sign in to keep them.
          </p>
          <Link href={signInPath(pathname)} onClick={onLeave} className={`${primaryButton} self-start`}>
            Sign in
          </Link>
        </div>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-3 text-sm text-fg-muted">
      <LogoTile size="sidebar" />
      <div className="flex min-w-0 flex-col gap-2">
        <p className="truncate text-[15px] text-fg">{lines.first}</p>
        <p className="truncate">{lines.second}</p>
        <p>Your conversations and memories belong to this account. Change your name in Settings.</p>
        <button type="button" onClick={() => void leave()} className={`${secondaryButton} self-start`}>
          Sign out
        </button>
      </div>
    </div>
  );
}

/**
 * The small panels under the top bar: Help and the account. Each is a dialog
 * that leaves the page usable: Escape closes it and returns focus, and so does
 * its close button; a click outside it closes it too.
 */
export function TopBarPanels() {
  const { panel, closePanel } = useShell();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (panel === null) {
      return;
    }
    box.current?.focus({ preventScroll: true });
    function onPointerDown(event: PointerEvent) {
      const target = event.target as HTMLElement;
      // A click on a button that opens a panel is handled by that button.
      if (!box.current?.contains(target) && !target.closest("[data-panel-opener]")) {
        closePanel();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [panel, closePanel]);

  if (panel === null) {
    return null;
  }

  const headingId = `${panelId(panel)}-heading`;
  let body: ReactNode;
  if (panel === "help") {
    body = <HelpBody onLeave={() => closePanel()} />;
  } else {
    body = <AccountBody onLeave={() => closePanel()} />;
  }

  return (
    <div
      id={panelId(panel)}
      ref={box}
      role="dialog"
      aria-labelledby={headingId}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          closePanel(true);
        }
      }}
      className="thin-scrollbar absolute top-[68px] right-[max(0.75rem,env(safe-area-inset-right))] z-40 max-h-[calc(100%-5rem)] w-[min(22rem,calc(100%-1.5rem))] overflow-y-auto rounded-[22px] border border-line bg-surface p-4 shadow-soft focus:outline-none md:right-[37px]"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id={headingId} className="text-[18.5px] leading-tight font-normal">
          {titles[panel]}
        </h2>
        <button
          type="button"
          onClick={() => closePanel(true)}
          aria-label={`Close ${titles[panel]}`}
          title="Close"
          className={`${iconButton} -mr-1.5 !h-8 !w-8 touch:!h-11 touch:!w-11`}
        >
          <CloseIcon size={16} />
        </button>
      </div>
      {body}
    </div>
  );
}

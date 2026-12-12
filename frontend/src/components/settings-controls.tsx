"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect, useId, useState } from "react";

import { useConversations } from "@/components/conversations-context";
import { ChevronRightIcon, ExternalIcon, MailIcon } from "@/components/icons";
import { NameField } from "@/components/name-field";
import { useProfile } from "@/components/profile-context";
import { ThemeSwitch } from "@/components/theme-switch";
import { useSpelling } from "@/components/use-spelling";
import { listMemories } from "@/lib/api";
import { authProvider, signInPath, signOut } from "@/lib/auth";
import { errorText } from "@/lib/errors";
import { downloadMemoriesExport } from "@/lib/export-memories";
import type { SettingsItem } from "@/lib/settings-items";
import { saveSpelling } from "@/lib/spelling";

/** What the panel gives each row and control. */
export type SettingsContext = {
  /** True when Settings opened for the name, so the name field takes focus. */
  autoFocusName: boolean;
  /**
   * True on the main list from 768 px up, where each row is a short single
   * line: a row's description is not shown there, but is still read out as
   * its description.
   */
  oneLine: boolean;
  /** Closes Settings, and the drawer on phones, after following a link. */
  onChoose: () => void;
  /** Opens the dialog with every conversation. */
  onViewAll: (opener: HTMLElement) => void;
  onOpenPage: (item: SettingsItem) => void;
};

type ControlProps = { item: SettingsItem; context: SettingsContext };

const rowBase =
  "flex w-full min-h-10 items-center gap-3 rounded-[12px] px-3 py-2 text-left text-[14px] leading-5 transition-colors touch:min-h-11";
const rowReady = `${rowBase} text-fg hover:bg-surface-hover`;
// Soon rows sit their tag and switch closer, so the label keeps its room on one line.
const rowSoon = `${rowBase} cursor-not-allowed !gap-2 text-fg-faint`;
// The shorter rows of the main list from 768 px up.
const rowShort = "!min-h-8 !rounded-[9px] !px-2.5 !py-1 !text-[13.5px] touch:!min-h-11";

function hasHint(hint: ReactNode): boolean {
  return hint !== undefined && hint !== null && hint !== "" && hint !== false;
}

/**
 * A row's label and description. On one line the description is hidden and
 * given the id `hintId`, which the row names as its description.
 */
function RowText({
  label,
  hint,
  oneLine = false,
  hintId,
  dim = false,
}: {
  label: string;
  hint?: ReactNode;
  oneLine?: boolean;
  hintId?: string;
  dim?: boolean;
}) {
  return (
    <span className={`flex min-w-0 flex-1 flex-col ${dim ? "opacity-70" : ""}`}>
      <span className={oneLine ? "truncate" : "[overflow-wrap:anywhere]"}>{label}</span>
      {hasHint(hint) &&
        (oneLine ? (
          <span id={hintId} hidden>
            {hint}
          </span>
        ) : (
          <span
            className={`text-[12.5px] leading-4 [overflow-wrap:anywhere] ${dim ? "" : "text-fg-faint"}`}
          >
            {hint}
          </span>
        ))}
    </span>
  );
}

/** The description id a row names, when its description is hidden on one line. */
function useHintId(oneLine: boolean, hint: ReactNode): string | undefined {
  const id = useId();
  return oneLine && hasHint(hint) ? id : undefined;
}

/** The on and off look of a toggle. */
function Switch({ on, dim = false }: { on: boolean; dim?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
        on ? "border-accent-line bg-accent-soft" : "border-line bg-surface-hover"
      } ${dim ? "opacity-60" : ""}`}
    >
      <span
        className={`absolute h-3.5 w-3.5 rounded-full transition-transform ${
          on ? "translate-x-[18px] bg-accent-text" : "translate-x-[2px] bg-fg-faint"
        }`}
      />
    </span>
  );
}

/**
 * An item that is not built yet: dimmed, with a "Soon" tag. It can still be
 * reached with the keyboard, says that it is not available yet, and does
 * nothing when pressed.
 */
function SoonRow({ item, oneLine }: { item: SettingsItem; oneLine: boolean }) {
  const toggle = item.kind === "toggle";
  const hintId = useHintId(oneLine, item.hint);
  return (
    <button
      type="button"
      role={toggle ? "switch" : undefined}
      aria-checked={toggle ? false : undefined}
      aria-disabled="true"
      data-settings-row={item.id}
      data-soon=""
      aria-describedby={hintId}
      onClick={(event) => event.preventDefault()}
      className={`${rowSoon} ${oneLine ? rowShort : ""}`}
    >
      <RowText label={item.label} hint={item.hint} oneLine={oneLine} hintId={hintId} dim />
      <span className="sr-only">, coming soon, not available yet</span>
      <span
        aria-hidden="true"
        className="shrink-0 rounded-full border border-line px-2 py-px text-[11px] tracking-[0.2px] text-fg-faint"
      >
        Soon
      </span>
      {toggle && <Switch on={false} dim />}
    </button>
  );
}

/** A row drawn only from its item: a page, a link, or something not built yet. */
export function SettingsRow({ item, context }: ControlProps) {
  const { oneLine } = context;
  const hintId = useHintId(oneLine, item.hint);
  const text = <RowText label={item.label} hint={item.hint} oneLine={oneLine} hintId={hintId} />;
  if (!item.available) {
    return <SoonRow item={item} oneLine={oneLine} />;
  }
  if (item.kind === "page") {
    return (
      <button
        type="button"
        data-settings-row={item.id}
        aria-describedby={hintId}
        onClick={() => context.onOpenPage(item)}
        className={`${rowReady} ${oneLine ? rowShort : ""}`}
      >
        {text}
        <ChevronRightIcon size={16} className="shrink-0 text-fg-faint" />
      </button>
    );
  }
  if (item.kind === "link" && item.href) {
    if (item.external) {
      const mail = item.href.startsWith("mailto:");
      return (
        <a
          href={item.href}
          data-settings-row={item.id}
          aria-describedby={hintId}
          {...(mail ? {} : { target: "_blank", rel: "noopener noreferrer" })}
          className={rowReady}
        >
          {text}
          <span className="sr-only">{mail ? "(opens your mail app)" : "(opens in a new tab)"}</span>
          {mail ? (
            <MailIcon size={15} className="shrink-0 text-fg-faint" />
          ) : (
            <ExternalIcon size={14} className="shrink-0 text-fg-faint" />
          )}
        </a>
      );
    }
    return (
      <Link
        href={item.href}
        data-settings-row={item.id}
        aria-describedby={hintId}
        onClick={context.onChoose}
        className={rowReady}
      >
        {text}
        <ChevronRightIcon size={16} className="shrink-0 text-fg-faint" />
      </Link>
    );
  }
  // A toggle or action marked available without a control is shown as not built.
  return <SoonRow item={item} oneLine={oneLine} />;
}

function Name({ context }: ControlProps) {
  return (
    <div className="px-3 pt-1 pb-0.5">
      <NameField autoFocus={context.autoFocusName} />
    </div>
  );
}

function Theme() {
  return (
    <div className="flex flex-col gap-2 px-3 pb-2">
      <p id="theme-label" className="text-[12.5px] tracking-[0.4px] text-label-fg uppercase">
        Theme
      </p>
      <ThemeSwitch />
    </div>
  );
}

function AutoCorrect({ item }: ControlProps) {
  const on = useSpelling();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      data-settings-row={item.id}
      onClick={() => saveSpelling(!on)}
      className={rowReady}
    >
      <RowText label={item.label} hint={item.hint} />
      <Switch on={on} />
    </button>
  );
}

function ConversationCount({ item, context }: ControlProps) {
  const { conversations, loaded, loadError } = useConversations();
  const count = loadError ? "Could not be counted" : loaded ? `${conversations.length}` : "…";
  return (
    <button
      type="button"
      data-settings-row={item.id}
      onClick={(event) => context.onViewAll(event.currentTarget)}
      className={rowReady}
    >
      <RowText label={item.label} hint="Show every conversation" />
      <span className="shrink-0 tabular-nums text-fg-muted">{count}</span>
      <span className="sr-only">{loaded ? " conversations" : ""}</span>
    </button>
  );
}

function MemoryCount({ item, context }: ControlProps) {
  const [count, setCount] = useState<string>("…");
  useEffect(() => {
    let active = true;
    listMemories("all")
      .then((memories) => active && setCount(`${memories.length}`))
      .catch(() => active && setCount("Could not be counted"));
    return () => {
      active = false;
    };
  }, []);
  return (
    <Link
      href={item.href ?? "/memories"}
      data-settings-row={item.id}
      onClick={context.onChoose}
      className={rowReady}
    >
      <RowText label={item.label} hint="Active and archived" />
      <span className="shrink-0 tabular-nums text-fg-muted">{count}</span>
    </Link>
  );
}

function ExportMemories({ item }: ControlProps) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  async function run() {
    setBusy(true);
    setNote(null);
    try {
      await downloadMemoriesExport();
      setNote({ text: "Export downloaded.", error: false });
    } catch (caught) {
      setNote({ text: errorText(caught), error: true });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <button
        type="button"
        data-settings-row={item.id}
        aria-disabled={busy || undefined}
        onClick={() => !busy && void run()}
        className={rowReady}
      >
        <RowText label={item.label} hint={busy ? "Preparing the file…" : "One JSON file"} />
      </button>
      <p
        role="status"
        className={`px-3 text-[12.5px] leading-4 ${note?.error ? "text-danger-text" : "text-fg-faint"}`}
      >
        {note?.text ?? ""}
      </p>
    </div>
  );
}

function Email({ item }: ControlProps) {
  const { email } = useProfile();
  return (
    <div data-settings-row={item.id} className={`${rowBase} text-fg`}>
      <RowText label={item.label} hint={email ?? "Not set"} />
    </div>
  );
}

/** A row that signs out, here or on every device, then opens the sign-in page. */
function SignOutRow({ item, everywhere }: ControlProps & { everywhere: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    await signOut(everywhere ? "everywhere" : "here");
    router.replace("/sign-in");
  }
  const hint = everywhere
    ? authProvider === "supabase"
      ? item.hint
      : "Sign out here. Local sign-in has no other devices."
    : item.hint;
  return (
    <button
      type="button"
      data-settings-row={item.id}
      aria-disabled={busy || undefined}
      onClick={() => !busy && void run()}
      className={rowReady}
    >
      <RowText label={busy ? "Signing out…" : item.label} hint={hint} />
    </button>
  );
}

function SignOut(props: ControlProps) {
  return <SignOutRow {...props} everywhere={false} />;
}

function Sessions(props: ControlProps) {
  return <SignOutRow {...props} everywhere />;
}

function SignIn({ item, context }: ControlProps) {
  const pathname = usePathname();
  return (
    <Link
      href={signInPath(pathname)}
      data-settings-row={item.id}
      onClick={context.onChoose}
      className={rowReady}
    >
      <RowText label={item.label} hint={item.hint} />
      <ChevronRightIcon size={16} className="shrink-0 text-fg-faint" />
    </Link>
  );
}

/**
 * The controls of the items that do something of their own, by item id. An
 * item is drawn with its control only while it is available.
 */
export const SETTINGS_CONTROLS: Record<string, (props: ControlProps) => ReactNode> = {
  name: Name,
  theme: Theme,
  "auto-correct": AutoCorrect,
  "conversation-count": ConversationCount,
  "memory-count": MemoryCount,
  "export-memories": ExportMemories,
  email: Email,
  sessions: Sessions,
  "sign-out": SignOut,
  "sign-in": SignIn,
};

/** Draws one item: its control when it has one and is available, otherwise its row. */
export function SettingsEntry({ item, context }: ControlProps) {
  const Control = item.available ? SETTINGS_CONTROLS[item.id] : undefined;
  return Control ? (
    <Control item={item} context={context} />
  ) : (
    <SettingsRow item={item} context={context} />
  );
}

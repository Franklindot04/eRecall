"use client";

import { useEffect, useRef, useState } from "react";

type CopyStatus = "idle" | "copied" | "failed";

const STATUS_TIME_MS = 2000;

const labels: Record<CopyStatus, string> = {
  idle: "Copy",
  copied: "Copied",
  failed: "Copy failed",
};

async function writeWithClipboardApi(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard) {
      return false;
    }
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// For browsers that block the clipboard API: select the text in a hidden
// text area and copy the selection.
function writeWithSelection(text: string): boolean {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "0";
  area.style.left = "0";
  area.style.opacity = "0";
  document.body.appendChild(area);
  try {
    area.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

// A small button that copies `text`. It sits in a parent with the "group" class
// and shows on hover and keyboard focus, and always on touch screens.
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [status, setStatus] = useState<CopyStatus>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) {
        clearTimeout(timer.current);
      }
    },
    [],
  );

  async function copy() {
    const button = document.activeElement;
    let copied = await writeWithClipboardApi(text);
    if (!copied) {
      copied = writeWithSelection(text);
    }
    if (button instanceof HTMLElement) {
      button.focus();
    }
    const next: CopyStatus = copied ? "copied" : "failed";
    setStatus(next);
    if (timer.current !== null) {
      clearTimeout(timer.current);
    }
    timer.current = setTimeout(() => {
      timer.current = null;
      setStatus("idle");
    }, STATUS_TIME_MS);
  }

  const shown =
    status === "idle"
      ? "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
      : "opacity-100";

  return (
    <>
      <button
        type="button"
        aria-label={label}
        onClick={() => void copy()}
        className={`rounded border border-zinc-300 bg-white px-2 py-0.5 font-sans text-xs text-zinc-700 transition-opacity hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 ${shown}`}
      >
        {labels[status]}
      </button>
      <span className="sr-only" aria-live="polite">
        {status === "idle" ? "" : labels[status]}
      </span>
    </>
  );
}

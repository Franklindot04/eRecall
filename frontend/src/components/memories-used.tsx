"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";

import { EveryReplyMark } from "@/components/every-reply-mark";
import { ArrowRightIcon, ChevronDownIcon, MemoryIcon } from "@/components/icons";
import type { MemoryUsed } from "@/lib/api";

const typeLabels: Record<MemoryUsed["type"], string> = {
  fact: "Fact",
  preference: "Preference",
  event: "Event",
  goal: "Goal",
};

/** A chip under a reply that opens a panel listing the memories sent with it. */
export function MemoriesUsed({ memories }: { memories: MemoryUsed[] }) {
  const [open, setOpen] = useState(false);
  const chip = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const label = `Used ${memories.length} ${memories.length === 1 ? "memory" : "memories"}`;

  return (
    <div className="mt-2">
      <button
        type="button"
        ref={chip}
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={panelId}
        className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs text-fg-muted transition-colors hover:bg-surface-hover hover:text-fg"
      >
        <MemoryIcon size={13} />
        {label}
        <ChevronDownIcon size={13} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <div
        id={panelId}
        hidden={!open}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            setOpen(false);
            chip.current?.focus();
          }
        }}
        className="mt-2 max-w-xl rounded-[18px] border border-card-line bg-surface p-4 shadow-soft"
      >
        <p className="mb-2 text-[12.5px] tracking-[0.4px] text-fg-faint uppercase">
          Sent with this reply
        </p>
        <ol className="flex flex-col gap-2">
          {memories.map((memory) => (
            <li key={memory.id} className="flex flex-col gap-1 text-sm">
              <span className="flex flex-wrap items-center gap-1.5 text-xs text-fg-faint">
                {typeLabels[memory.type]}
                {memory.applies_to_every_reply && <EveryReplyMark />}
              </span>
              <span className="text-fg">{memory.content}</span>
            </li>
          ))}
        </ol>
        <Link
          href="/memories"
          className="mt-3 inline-flex items-center gap-1 text-[13px] font-medium text-accent-text hover:underline"
        >
          Open the Memories page
          <ArrowRightIcon size={13} />
        </Link>
      </div>
    </div>
  );
}

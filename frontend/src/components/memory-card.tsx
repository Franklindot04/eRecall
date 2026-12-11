"use client";

import Link from "next/link";
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";

import { EveryReplyMark } from "@/components/every-reply-mark";
import { ArchiveIcon, PencilIcon, RestoreIcon, TrashIcon } from "@/components/icons";
import { dangerButton, field, primaryButton, secondaryButton, smallButton } from "@/components/ui";
import { useSpelling } from "@/components/use-spelling";
import {
  MAX_MEMORY_LENGTH,
  MEMORY_TYPES,
  type Memory,
  type MemoryChanges,
  type MemoryType,
} from "@/lib/api";
import { spellingAttributes } from "@/lib/spelling";

export const typeLabels: Record<MemoryType, string> = {
  fact: "Fact",
  preference: "Preference",
  event: "Event",
  goal: "Goal",
};

type Mode = "view" | "edit" | "confirm-delete";

type MemoryCardProps = {
  memory: Memory;
  busy: boolean;
  onChange: (memory: Memory, changes: MemoryChanges, done: string) => Promise<boolean>;
  onDelete: (memory: Memory) => Promise<boolean>;
};

/** One memory: its marks, its text, where it came from, and what can be done with it. */
export function MemoryCard({ memory, busy, onChange, onDelete }: MemoryCardProps) {
  const spelling = useSpelling();
  const [mode, setMode] = useState<Mode>("view");
  const [content, setContent] = useState(memory.content);
  const [type, setType] = useState<MemoryType>(memory.type);
  const editButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const contentBox = useRef<HTMLTextAreaElement>(null);
  const cancelDelete = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);

  const contentId = `memory-${memory.id}-content`;
  const typeId = `memory-${memory.id}-type`;
  const archived = memory.status === "archived";

  useEffect(() => {
    if (mode === "edit") {
      contentBox.current?.focus();
    } else if (mode === "confirm-delete") {
      cancelDelete.current?.focus();
    } else if (returnFocus.current) {
      returnFocus.current.focus();
      returnFocus.current = null;
    }
  }, [mode]);

  function startEdit() {
    setContent(memory.content);
    setType(memory.type);
    setMode("edit");
  }

  function leave(button: HTMLButtonElement | null) {
    returnFocus.current = button;
    setMode("view");
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const text = content.trim();
    if (!text) {
      return;
    }
    const changes: MemoryChanges = {};
    if (text !== memory.content) {
      changes.content = text;
    }
    if (type !== memory.type) {
      changes.type = type;
    }
    if (Object.keys(changes).length === 0) {
      leave(editButton.current);
      return;
    }
    if (await onChange(memory, changes, "Memory saved.")) {
      leave(editButton.current);
    }
  }

  function onEditKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      leave(editButton.current);
    }
  }

  function toggleEveryReply() {
    if (busy) {
      return;
    }
    void onChange(
      memory,
      { applies_to_every_reply: !memory.applies_to_every_reply },
      memory.applies_to_every_reply
        ? "Memory no longer used in every reply."
        : "Memory used in every reply.",
    );
  }

  const marks = (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="rounded-[8px] bg-surface-active px-2 py-0.5 font-medium text-fg-muted">
        {typeLabels[memory.type]}
      </span>
      {memory.applies_to_every_reply && <EveryReplyMark />}
      {memory.edited && (
        <span className="rounded-full border border-line px-2 py-0.5 text-fg-faint">Edited</span>
      )}
      {archived && (
        <span className="rounded-full border border-note-line px-2 py-0.5 text-note-text">
          Archived
        </span>
      )}
    </div>
  );

  if (mode === "edit") {
    return (
      <form
        onSubmit={(event) => void save(event)}
        onKeyDown={onEditKeyDown}
        aria-label="Edit memory"
        className="flex flex-col gap-3"
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor={contentId} className="text-xs font-medium text-fg-muted">
            Memory text
          </label>
          <textarea
            id={contentId}
            ref={contentBox}
            value={content}
            onChange={(event) => setContent(event.target.value)}
            maxLength={MAX_MEMORY_LENGTH}
            {...spellingAttributes(spelling)}
            rows={3}
            required
            disabled={busy}
            className={`${field} resize-y text-[15px]`}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={typeId} className="text-xs font-medium text-fg-muted">
            Type
          </label>
          <select
            id={typeId}
            value={type}
            onChange={(event) => setType(event.target.value as MemoryType)}
            disabled={busy}
            className="rounded-[10px] border border-line bg-surface px-2 py-1.5 text-sm text-fg touch:min-h-11"
          >
            {MEMORY_TYPES.map((value) => (
              <option key={value} value={value}>
                {typeLabels[value]}
              </option>
            ))}
          </select>
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => leave(editButton.current)}
            disabled={busy}
            className={secondaryButton}
          >
            Cancel
          </button>
          <button type="submit" disabled={busy || !content.trim()} className={primaryButton}>
            Save
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        {marks}
        {/* aria-disabled instead of disabled, so the switch keeps keyboard
            focus while the change is saved and can be toggled again. */}
        <button
          type="button"
          role="switch"
          aria-checked={memory.applies_to_every_reply}
          aria-disabled={busy}
          onClick={toggleEveryReply}
          aria-label={`Use in every reply: ${memory.content}`}
          className="inline-flex items-center gap-2 rounded-[10px] px-1.5 py-0.5 text-[13px] text-fg-muted hover:text-fg aria-disabled:opacity-50 touch:min-h-11"
        >
          <span
            aria-hidden="true"
            className={`relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full border transition-colors ${
              memory.applies_to_every_reply
                ? "border-accent bg-accent"
                : "border-line-strong bg-surface-active"
            }`}
          >
            <span
              className={`absolute h-3 w-3 rounded-full transition-transform ${
                memory.applies_to_every_reply
                  ? "translate-x-[15px] bg-accent-fg"
                  : "translate-x-[2px] bg-fg-faint"
              }`}
            />
          </span>
          Use in every reply
        </button>
      </div>

      <p
        className={`text-base leading-relaxed break-words ${archived ? "text-fg-muted" : "text-fg"}`}
      >
        {memory.content}
      </p>

      {mode === "confirm-delete" ? (
        <div
          role="group"
          aria-label="Confirm delete"
          onKeyDown={(event) => {
            if (event.key === "Escape" && !busy) {
              event.preventDefault();
              leave(deleteButton.current);
            }
          }}
          className="flex flex-wrap items-center gap-2 rounded-[12px] border border-danger-line bg-danger-soft px-3 py-2"
        >
          <p className="flex-1 text-[13px] text-danger-text">
            Delete this memory? This cannot be undone.
          </p>
          <button
            type="button"
            ref={cancelDelete}
            onClick={() => leave(deleteButton.current)}
            disabled={busy}
            className={`${secondaryButton} !py-1 !text-[13px]`}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void onDelete(memory)}
            disabled={busy}
            className={`${dangerButton} !py-1 !text-[13px]`}
          >
            Delete
          </button>
        </div>
      ) : (
        <div className="-mx-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-line px-2 pt-3">
          <p className="min-w-0 truncate text-[13px] text-fg-faint">
            From{" "}
            <Link
              href={`/?conversation=${encodeURIComponent(memory.conversation_id)}`}
              className="rounded text-fg-muted underline decoration-line-strong underline-offset-2 hover:text-fg hover:decoration-current touch:py-[14px]"
            >
              {memory.conversation_title ?? "Untitled conversation"}
            </Link>
          </p>
          <div className="-mr-1.5 flex flex-wrap items-center gap-0.5">
            <button
              type="button"
              ref={editButton}
              onClick={startEdit}
              disabled={busy}
              aria-label={`Edit memory: ${memory.content}`}
              className={smallButton}
            >
              <PencilIcon size={14} />
              Edit
            </button>
            <button
              type="button"
              onClick={() =>
                void onChange(
                  memory,
                  { status: archived ? "active" : "archived" },
                  archived ? "Memory restored." : "Memory archived.",
                )
              }
              disabled={busy}
              aria-label={`${archived ? "Restore" : "Archive"} memory: ${memory.content}`}
              className={smallButton}
            >
              {archived ? <RestoreIcon size={14} /> : <ArchiveIcon size={14} />}
              {archived ? "Restore" : "Archive"}
            </button>
            <button
              type="button"
              ref={deleteButton}
              onClick={() => setMode("confirm-delete")}
              disabled={busy}
              aria-label={`Delete memory: ${memory.content}`}
              className={`${smallButton} hover:!bg-danger-soft hover:!text-danger-text`}
            >
              <TrashIcon size={14} />
              Delete
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

import Link from "next/link";
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";

import {
  ApiError,
  MAX_MEMORY_LENGTH,
  MEMORY_TYPES,
  type Memory,
  type MemoryChanges,
  type MemoryFilter,
  type MemoryType,
  deleteMemory,
  exportMemories,
  listMemories,
  updateMemory,
} from "@/lib/api";
import { EveryReplyMark } from "@/components/every-reply-mark";

const filters: { value: MemoryFilter; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "archived", label: "Archived" },
  { value: "all", label: "All" },
];

const typeLabels: Record<MemoryType, string> = {
  fact: "Fact",
  preference: "Preference",
  event: "Event",
  goal: "Goal",
};

const emptyText: Record<MemoryFilter, string> = {
  active: "No active memories.",
  archived: "No archived memories.",
  all: "No memories yet.",
};

const buttonBase =
  "rounded-md px-2.5 py-1 text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 disabled:opacity-50";
const quietButton = `${buttonBase} border border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900`;
const strongButton = `${buttonBase} bg-zinc-900 text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300`;
const dangerButton = `${buttonBase} bg-red-700 text-white hover:bg-red-600 dark:bg-red-600 dark:hover:bg-red-500`;

function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message;
  }
  return "Something went wrong. Please try again.";
}

function shown(memory: Memory, filter: MemoryFilter): boolean {
  return filter === "all" || memory.status === filter;
}

type Mode = "view" | "edit" | "confirm-delete";

type MemoryItemProps = {
  memory: Memory;
  busy: boolean;
  onChange: (memory: Memory, changes: MemoryChanges, done: string) => Promise<boolean>;
  onDelete: (memory: Memory) => Promise<boolean>;
};

function MemoryItem({ memory, busy, onChange, onDelete }: MemoryItemProps) {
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

  if (mode === "edit") {
    return (
      <form
        onSubmit={(event) => void save(event)}
        onKeyDown={onEditKeyDown}
        aria-label="Edit memory"
        className="flex flex-col gap-2"
      >
        <label htmlFor={contentId} className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
          Memory text
        </label>
        <textarea
          id={contentId}
          ref={contentBox}
          value={content}
          onChange={(event) => setContent(event.target.value)}
          maxLength={MAX_MEMORY_LENGTH}
          rows={2}
          required
          disabled={busy}
          className="resize-y rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-zinc-400 disabled:opacity-50 dark:border-zinc-700"
        />
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={typeId} className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
            Type
          </label>
          <select
            id={typeId}
            value={type}
            onChange={(event) => setType(event.target.value as MemoryType)}
            disabled={busy}
            className="rounded-md border border-zinc-300 bg-transparent px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-zinc-400 dark:border-zinc-700 dark:bg-zinc-950"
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
            className={quietButton}
          >
            Cancel
          </button>
          <button type="submit" disabled={busy || !content.trim()} className={strongButton}>
            Save
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-full bg-zinc-100 px-2 py-0.5 font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
          {typeLabels[memory.type]}
        </span>
        {memory.applies_to_every_reply && <EveryReplyMark />}
        {memory.edited && (
          <span className="rounded-full border border-zinc-300 px-2 py-0.5 text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
            Edited
          </span>
        )}
        {archived && (
          <span className="rounded-full border border-amber-300 px-2 py-0.5 text-amber-800 dark:border-amber-700 dark:text-amber-300">
            Archived
          </span>
        )}
      </div>
      <p className={`text-sm ${archived ? "text-zinc-500" : ""}`}>{memory.content}</p>
      <p className="text-xs text-zinc-500">
        From{" "}
        <Link
          href={`/?conversation=${encodeURIComponent(memory.conversation_id)}`}
          className="underline underline-offset-2 hover:text-zinc-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:hover:text-zinc-200"
        >
          {memory.conversation_title ?? "Untitled conversation"}
        </Link>
      </p>

      {mode === "confirm-delete" ? (
        <div
          role="group"
          aria-label="Confirm delete"
          className="flex flex-wrap items-center gap-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 dark:border-red-800 dark:bg-red-950"
        >
          <p className="flex-1 text-xs text-red-800 dark:text-red-200">
            Delete this memory? This cannot be undone.
          </p>
          <button
            type="button"
            ref={cancelDelete}
            onClick={() => leave(deleteButton.current)}
            disabled={busy}
            className={quietButton}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void onDelete(memory)}
            disabled={busy}
            className={dangerButton}
          >
            Delete
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            ref={editButton}
            onClick={startEdit}
            disabled={busy}
            aria-label={`Edit memory: ${memory.content}`}
            className={quietButton}
          >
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
            className={quietButton}
          >
            {archived ? "Restore" : "Archive"}
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={memory.applies_to_every_reply}
            // aria-disabled instead of disabled, so the switch keeps keyboard
            // focus while the change is saved and can be toggled again.
            aria-disabled={busy}
            onClick={() => {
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
            }}
            aria-label={`Use in every reply: ${memory.content}`}
            className={`${quietButton} inline-flex items-center gap-2 aria-disabled:opacity-50`}
          >
            <span
              aria-hidden="true"
              className={`inline-block h-3 w-3 rounded-full border ${
                memory.applies_to_every_reply
                  ? "border-sky-600 bg-sky-600 dark:border-sky-400 dark:bg-sky-400"
                  : "border-zinc-400"
              }`}
            />
            Use in every reply
          </button>
          <button
            type="button"
            ref={deleteButton}
            onClick={() => setMode("confirm-delete")}
            disabled={busy}
            aria-label={`Delete memory: ${memory.content}`}
            className={quietButton}
          >
            Delete
          </button>
        </div>
      )}
    </div>
  );
}

export function MemoryList() {
  const [filter, setFilter] = useState<MemoryFilter>("active");
  const [memories, setMemories] = useState<Memory[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let active = true;
    listMemories(filter)
      .then((items) => {
        if (active) {
          setMemories(items);
          setError(null);
          setNotice("");
        }
      })
      .catch((caught: unknown) => {
        if (active) {
          setError(errorText(caught));
        }
      })
      .finally(() => {
        if (active) {
          setLoaded(true);
        }
      });
    return () => {
      active = false;
    };
  }, [filter]);

  function choose(next: MemoryFilter) {
    if (next !== filter) {
      setNotice("");
      setLoaded(false);
      setFilter(next);
    }
  }

  async function change(memory: Memory, changes: MemoryChanges, done: string): Promise<boolean> {
    setBusyId(memory.id);
    setError(null);
    try {
      const updated = await updateMemory(memory.id, changes);
      setMemories((items) =>
        shown(updated, filter)
          ? items.map((item) => (item.id === updated.id ? updated : item))
          : items.filter((item) => item.id !== updated.id),
      );
      setNotice(done);
      if (!shown(updated, filter)) {
        heading.current?.focus();
      }
      return true;
    } catch (caught) {
      setError(errorText(caught));
      return false;
    } finally {
      setBusyId(null);
    }
  }

  async function remove(memory: Memory): Promise<boolean> {
    setBusyId(memory.id);
    setError(null);
    try {
      await deleteMemory(memory.id);
      setMemories((items) => items.filter((item) => item.id !== memory.id));
      setNotice("Memory deleted.");
      heading.current?.focus();
      return true;
    } catch (caught) {
      setError(errorText(caught));
      return false;
    } finally {
      setBusyId(null);
    }
  }

  async function download() {
    setExporting(true);
    setError(null);
    try {
      const { blob, fileName } = await exportMemories();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNotice("Export downloaded.");
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 ref={heading} tabIndex={-1} className="text-base font-semibold focus:outline-none">
          Memories
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Show memories" className="flex gap-1">
            {filters.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={filter === option.value}
                onClick={() => choose(option.value)}
                className={`rounded-md px-3 py-1.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
                  filter === option.value
                    ? "bg-zinc-200 font-medium dark:bg-zinc-800"
                    : "hover:bg-zinc-100 dark:hover:bg-zinc-900"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void download()}
            disabled={exporting}
            className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
          >
            {exporting ? "Exporting..." : "Export"}
          </button>
        </div>
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {notice}
      </p>

      {error && (
        <p
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200"
        >
          {error}
        </p>
      )}

      {!loaded ? (
        <p className="text-sm text-zinc-500">Loading...</p>
      ) : memories.length === 0 ? (
        <p className="text-sm text-zinc-500">{emptyText[filter]}</p>
      ) : (
        <ol aria-label="Memory list" className="flex flex-col gap-3">
          {memories.map((memory) => (
            <li
              key={memory.id}
              className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800"
            >
              <MemoryItem
                memory={memory}
                busy={busyId === memory.id}
                onChange={change}
                onDelete={remove}
              />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

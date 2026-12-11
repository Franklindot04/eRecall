"use client";

import Link from "next/link";
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { DownloadIcon, MemoryIcon, SearchIcon } from "@/components/icons";
import { MemoryCard, typeLabels } from "@/components/memory-card";
import { secondaryButton } from "@/components/ui";
import {
  MEMORY_TYPES,
  type Memory,
  type MemoryChanges,
  type MemoryFilter,
  type MemoryType,
  deleteMemory,
  listMemories,
  updateMemory,
} from "@/lib/api";
import { errorText } from "@/lib/errors";
import { downloadMemoriesExport } from "@/lib/export-memories";
import { countByTab, filterMemories, inTab, toggleType } from "@/lib/memory-filters";

const tabs: { value: MemoryFilter; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "archived", label: "Archived" },
  { value: "all", label: "All" },
];

function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-[22px] border border-dashed border-line-strong bg-surface/60 px-6 py-12 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-[12px] border border-[var(--tile-line)] bg-[var(--tile-bg)] text-accent-text">
        <MemoryIcon size={20} />
      </span>
      <p className="mt-3 text-[18.5px] leading-tight text-fg">{title}</p>
      <div className="mt-1.5 max-w-sm text-sm text-fg-faint">{children}</div>
    </div>
  );
}

export function MemoryList() {
  const [tab, setTab] = useState<MemoryFilter>("active");
  const [search, setSearch] = useState("");
  const [types, setTypes] = useState<MemoryType[]>([]);
  // Every memory, active and archived. Tabs, counts, search and types are worked out here.
  const [memories, setMemories] = useState<Memory[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const tabButtons = useRef<Record<MemoryFilter, HTMLButtonElement | null>>({
    active: null,
    archived: null,
    all: null,
  });

  useEffect(() => {
    let active = true;
    listMemories("all")
      .then((items) => {
        if (active) {
          setMemories(items);
          setError(null);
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
  }, []);

  const counts = useMemo(() => countByTab(memories), [memories]);
  const visible = useMemo(
    () => filterMemories(memories, { tab, text: search, types }),
    [memories, tab, search, types],
  );
  const filtering = search.trim() !== "" || types.length > 0;

  function chooseTab(next: MemoryFilter, focus = false) {
    setNotice("");
    setTab(next);
    if (focus) {
      tabButtons.current[next]?.focus();
    }
  }

  // Arrow keys, Home and End move between the tabs, which follow focus.
  function onTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = tabs.findIndex((item) => item.value === tab);
    let next: number | null = null;
    if (event.key === "ArrowRight") {
      next = (index + 1) % tabs.length;
    } else if (event.key === "ArrowLeft") {
      next = (index - 1 + tabs.length) % tabs.length;
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = tabs.length - 1;
    }
    if (next !== null) {
      event.preventDefault();
      chooseTab(tabs[next].value, true);
    }
  }

  function clearFilters() {
    setSearch("");
    setTypes([]);
  }

  async function change(memory: Memory, changes: MemoryChanges, done: string): Promise<boolean> {
    setBusyId(memory.id);
    setError(null);
    try {
      const updated = await updateMemory(memory.id, changes);
      setMemories((items) => items.map((item) => (item.id === updated.id ? updated : item)));
      setNotice(done);
      // A memory that leaves the tab takes focus with it; the heading gets it.
      if (!inTab(updated, tab)) {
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
      await downloadMemoriesExport();
      setNotice("Export downloaded.");
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setExporting(false);
    }
  }

  function emptyState() {
    if (counts.all === 0) {
      return (
        <EmptyState title="No memories yet">
          As you chat, eRecall keeps facts, preferences, events and goals you share. They show up
          here, where you can edit or delete them.{" "}
          <Link href="/" className="font-medium text-accent-text hover:underline">
            Start a conversation
          </Link>
        </EmptyState>
      );
    }
    if (filtering) {
      return (
        <EmptyState title="No memories match">
          {tab === "all" ? "No memory" : `No ${tab} memory`} matches this search and these types.{" "}
          <button
            type="button"
            onClick={clearFilters}
            className="rounded font-medium text-accent-text hover:underline"
          >
            Clear search and filters
          </button>
        </EmptyState>
      );
    }
    if (tab === "archived") {
      return (
        <EmptyState title="No archived memories">
          Archive a memory to stop using it in replies without deleting it. Archived memories wait
          here until you restore them.
        </EmptyState>
      );
    }
    return (
      <EmptyState title="No active memories">
        Every memory is archived. Restore one from the Archived tab to use it in replies again.
      </EmptyState>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[761px] flex-col gap-5 px-4 pt-4 pb-10 sm:px-6 md:pt-[clamp(8px,4vh,40px)]">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1
            ref={heading}
            tabIndex={-1}
            className="rounded text-[clamp(28px,calc(24px+0.9vw),35px)] leading-[1.37] font-normal tracking-[-0.2px] focus:outline-none"
          >
            Memories
          </h1>
          <p className="mt-1 text-[15px] text-fg-muted">
            What eRecall remembers from your conversations.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void download()}
          disabled={exporting}
          className={secondaryButton}
        >
          <DownloadIcon size={15} />
          {exporting ? "Exporting..." : "Export"}
        </button>
      </div>

      <div className="flex flex-col gap-3">
        <div
          role="tablist"
          aria-label="Memory status"
          onKeyDown={onTabKeyDown}
          className="flex gap-1 border-b border-line"
        >
          {tabs.map((option) => {
            const selected = tab === option.value;
            return (
              <button
                key={option.value}
                ref={(element) => {
                  tabButtons.current[option.value] = element;
                }}
                type="button"
                role="tab"
                id={`tab-${option.value}`}
                aria-selected={selected}
                aria-controls="memory-panel"
                tabIndex={selected ? 0 : -1}
                onClick={() => chooseTab(option.value)}
                className={`relative -mb-px flex items-center gap-2 rounded-t-[10px] border-b-2 px-3 py-2 text-[15px] transition-colors touch:min-h-11 ${
                  selected
                    ? "border-accent text-fg"
                    : "border-transparent text-fg-muted hover:text-fg"
                }`}
              >
                {option.label}
                <span
                  className={`rounded-full px-1.5 py-px text-xs tabular-nums ${
                    selected
                      ? "border border-accent-line bg-accent-soft text-accent-text"
                      : "border border-transparent bg-surface-active text-fg-muted"
                  }`}
                >
                  {loaded ? counts[option.value] : "-"}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <label htmlFor="memory-search" className="sr-only">
              Search memories
            </label>
            <SearchIcon
              size={15}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-fg-faint"
            />
            <input
              id="memory-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search memories"
              autoComplete="off"
              className="h-10 w-full rounded-[12px] border border-line bg-surface pr-3 pl-9 text-sm text-fg placeholder:text-fg-faint touch:h-11"
            />
          </div>
          <div role="group" aria-label="Filter by type" className="flex flex-wrap gap-1.5">
            {MEMORY_TYPES.map((value) => {
              const on = types.includes(value);
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setTypes((chosen) => toggleType(chosen, value, MEMORY_TYPES))}
                  className={`rounded-full border px-3 py-1 text-[13px] transition-colors touch:min-h-11 touch:min-w-11 ${
                    on
                      ? "border-accent-line bg-accent-soft text-accent-text"
                      : "border-line bg-surface text-fg-muted hover:border-line-strong hover:text-fg"
                  }`}
                >
                  {typeLabels[value]}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {notice}
      </p>

      {error && (
        <p
          role="alert"
          className="rounded-[14px] border border-danger-line bg-danger-soft px-4 py-2.5 text-sm text-danger-text"
        >
          {error}
        </p>
      )}

      <div id="memory-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {!loaded ? (
          <p className="text-sm text-fg-faint">Loading...</p>
        ) : visible.length === 0 ? (
          emptyState()
        ) : (
          <>
            {filtering && (
              <p className="mb-3 text-[13px] text-fg-faint" role="status">
                {visible.length} {visible.length === 1 ? "memory matches" : "memories match"}.
              </p>
            )}
            <ol aria-label="Memory list" className="flex flex-col gap-3">
              {visible.map((memory) => (
                <li
                  key={memory.id}
                  className="rounded-[22px] border border-card-line bg-surface p-4 sm:px-6 sm:py-5"
                >
                  <MemoryCard
                    memory={memory}
                    busy={busyId === memory.id}
                    onChange={change}
                    onDelete={remove}
                  />
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </div>
  );
}

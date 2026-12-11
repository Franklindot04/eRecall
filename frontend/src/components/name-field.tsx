"use client";

import { useEffect, useRef, useState } from "react";

import { useProfile } from "@/components/profile-context";
import { field } from "@/components/ui";
import { MAX_NAME_LENGTH } from "@/lib/api";

const NOTE_MS = 2000;

type Note = { text: string; error: boolean } | null;

/**
 * "Your name" in Settings. The name is saved on Enter, when the field loses
 * focus, and when Settings closes with a change still in the field. A short
 * note says it was saved, and is read out to screen readers.
 */
export function NameField({ autoFocus }: { autoFocus: boolean }) {
  const { name, saveName } = useProfile();
  // Null until edited, so a name that arrives after Settings opened still shows.
  const [draft, setDraft] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The name being saved, so one change is sent once.
  const pending = useRef<string | null>(null);
  const latest = useRef({ draft, name, saveName });
  const value = draft ?? name ?? "";

  useEffect(() => {
    latest.current = { draft, name, saveName };
  });

  function show(next: Note) {
    setNote(next);
    if (timer.current) {
      clearTimeout(timer.current);
    }
    timer.current = setTimeout(() => setNote(null), NOTE_MS);
  }

  async function save() {
    if (draft === null) {
      return;
    }
    const trimmed = draft.trim();
    if (trimmed === "") {
      setDraft(null);
      show({ text: `A name needs 1 to ${MAX_NAME_LENGTH} characters.`, error: true });
      return;
    }
    if (trimmed === name || trimmed === pending.current) {
      setDraft(trimmed === name ? null : draft);
      return;
    }
    pending.current = trimmed;
    try {
      await saveName(trimmed);
      setDraft(null);
      show({ text: "Saved", error: false });
    } catch {
      show({ text: "Your name could not be saved.", error: true });
    } finally {
      pending.current = null;
    }
  }

  useEffect(() => {
    if (autoFocus) {
      input.current?.focus({ preventScroll: true });
    }
  }, [autoFocus]);

  // Settings can close with a click outside or Escape before the field loses
  // focus; a change still in the field is saved then.
  useEffect(() => {
    const notes = timer;
    const sending = pending;
    const last = latest;
    return () => {
      if (notes.current) {
        clearTimeout(notes.current);
      }
      const { draft: left, name: savedName, saveName: send } = last.current;
      const trimmed = left?.trim() ?? "";
      if (trimmed !== "" && trimmed !== savedName && trimmed !== sending.current) {
        void send(trimmed).catch(() => {});
      }
    };
  }, []);

  return (
    <div className="flex flex-col gap-2">
      <label
        htmlFor="profile-name"
        className="text-[12.5px] tracking-[0.4px] text-label-fg uppercase"
      >
        Your name
      </label>
      <input
        ref={input}
        id="profile-name"
        type="text"
        autoComplete="given-name"
        maxLength={MAX_NAME_LENGTH}
        value={value}
        placeholder="For example, Sam"
        aria-describedby="profile-name-note"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => void save()}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void save();
          }
        }}
        className={field}
      />
      <p
        id="profile-name-note"
        role="status"
        className={`min-h-4 text-[12.5px] leading-4 ${note?.error ? "text-danger-text" : "text-fg-faint"}`}
      >
        {note?.text ?? ""}
      </p>
    </div>
  );
}

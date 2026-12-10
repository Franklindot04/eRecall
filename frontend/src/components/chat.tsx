"use client";

import { type FormEvent, type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";

import {
  ApiError,
  type ConversationDetail,
  type ConversationSummary,
  type MemoryUsed,
  createConversation,
  getConversation,
  listConversations,
  sendMessage,
} from "@/lib/api";

const MAX_MESSAGE_LENGTH = 8000;

function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message;
  }
  return "Something went wrong. Please try again.";
}

function titleOf(conversation: ConversationSummary): string {
  return conversation.title ?? "New conversation";
}

function MemoriesUsed({ memories }: { memories: MemoryUsed[] }) {
  const label = `Used ${memories.length} ${memories.length === 1 ? "memory" : "memories"}`;
  return (
    <details className="text-xs text-zinc-500">
      <summary className="cursor-pointer select-none">{label}</summary>
      <ol className="mt-1 list-decimal pl-5">
        {memories.map((memory) => (
          <li key={memory.id}>{memory.content}</li>
        ))}
      </ol>
    </details>
  );
}

export function Chat() {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [selected, setSelected] = useState<ConversationDetail | null>(null);
  const [draft, setDraft] = useState("");
  const [pendingText, setPendingText] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Memories sent with each reply, by assistant message id. Not stored by the backend.
  const [memoriesUsed, setMemoriesUsed] = useState<Record<string, MemoryUsed[]>>({});
  const messagesEnd = useRef<HTMLDivElement>(null);
  const creating = useRef<Promise<ConversationDetail | null> | null>(null);

  const openConversation = useCallback(async (id: string) => {
    try {
      setSelected(await getConversation(id));
      setError(null);
    } catch (caught) {
      setError(errorText(caught));
    }
  }, []);

  useEffect(() => {
    let active = true;
    listConversations()
      .then(async (items) => {
        if (!active) {
          return;
        }
        setConversations(items);
        if (items.length > 0) {
          await openConversation(items[0].id);
        }
      })
      .catch((caught: unknown) => {
        if (active) {
          setError(errorText(caught));
        }
      });
    return () => {
      active = false;
    };
  }, [openConversation]);

  useEffect(() => {
    messagesEnd.current?.scrollIntoView({ block: "end" });
  }, [selected, pendingText]);

  async function createAndSelect(): Promise<ConversationDetail | null> {
    try {
      const created = await createConversation();
      setConversations((items) => [created, ...items]);
      const detail: ConversationDetail = { ...created, messages: [] };
      setSelected(detail);
      setError(null);
      return detail;
    } catch (caught) {
      setError(errorText(caught));
      return null;
    }
  }

  // Shares one request when "New conversation" and "Send" overlap.
  function startConversation(): Promise<ConversationDetail | null> {
    if (creating.current === null) {
      creating.current = createAndSelect().finally(() => {
        creating.current = null;
      });
    }
    return creating.current;
  }

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const content = draft.trim();
    if (!content || sending) {
      return;
    }

    setSending(true);
    setError(null);
    setPendingText(content);
    setDraft("");

    const conversation =
      (creating.current ? await creating.current : selected) ?? (await startConversation());
    if (!conversation) {
      setSending(false);
      setPendingText(null);
      setDraft(content);
      return;
    }

    try {
      const exchange = await sendMessage(conversation.id, content);
      if (exchange.memories_used.length > 0) {
        setMemoriesUsed((used) => ({
          ...used,
          [exchange.assistant_message.id]: exchange.memories_used,
        }));
      }
    } catch (caught) {
      setError(errorText(caught));
    }

    // Reload in both cases: the user message is stored even when the reply fails.
    try {
      const fresh = await getConversation(conversation.id);
      setSelected(fresh);
      setConversations((items) =>
        items.map((item) => (item.id === fresh.id ? { ...item, title: fresh.title } : item)),
      );
    } catch (caught) {
      setError(errorText(caught));
    }
    setPendingText(null);
    setSending(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  }

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-64 shrink-0 flex-col gap-2 border-r border-zinc-200 p-3 dark:border-zinc-800">
        <button
          type="button"
          onClick={() => void startConversation()}
          disabled={sending}
          className="rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
        >
          New conversation
        </button>
        <nav aria-label="Conversations" className="flex-1 overflow-y-auto">
          {conversations.length === 0 ? (
            <p className="px-2 py-1 text-sm text-zinc-500">No conversations yet.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {conversations.map((conversation) => {
                const isSelected = conversation.id === selected?.id;
                return (
                  <li key={conversation.id}>
                    <button
                      type="button"
                      onClick={() => void openConversation(conversation.id)}
                      disabled={sending}
                      aria-current={isSelected ? "true" : undefined}
                      className={`w-full truncate rounded-md px-2 py-1.5 text-left text-sm disabled:opacity-50 ${
                        isSelected
                          ? "bg-zinc-200 font-medium dark:bg-zinc-800"
                          : "hover:bg-zinc-100 dark:hover:bg-zinc-900"
                      }`}
                    >
                      {titleOf(conversation)}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </nav>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex-1 overflow-y-auto p-4" aria-live="polite">
          {selected === null && pendingText === null ? (
            <p className="text-sm text-zinc-500">
              Start a new conversation or type a message below.
            </p>
          ) : (
            <ol className="mx-auto flex max-w-3xl flex-col gap-3">
              {selected?.messages.map((message) => {
                const used = memoriesUsed[message.id];
                return (
                  <li
                    key={message.id}
                    className={`flex max-w-[85%] flex-col gap-1 ${
                      message.role === "user" ? "self-end" : "self-start"
                    }`}
                  >
                    <div
                      className={`whitespace-pre-wrap rounded-lg px-3 py-2 text-sm ${
                        message.role === "user"
                          ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                          : "bg-zinc-100 dark:bg-zinc-900"
                      }`}
                    >
                      {message.content}
                    </div>
                    {message.role === "assistant" && used && <MemoriesUsed memories={used} />}
                  </li>
                );
              })}
              {pendingText !== null && (
                <li className="max-w-[85%] self-end whitespace-pre-wrap rounded-lg bg-zinc-900 px-3 py-2 text-sm text-white opacity-60 dark:bg-zinc-100 dark:text-zinc-900">
                  {pendingText}
                </li>
              )}
              {sending && (
                <li className="self-start text-sm text-zinc-500" role="status">
                  Waiting for a reply...
                </li>
              )}
            </ol>
          )}
          <div ref={messagesEnd} />
        </div>

        {error && (
          <p
            role="alert"
            className="mx-4 mb-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200"
          >
            {error}
          </p>
        )}

        <form
          onSubmit={(event) => void submit(event)}
          className="flex gap-2 border-t border-zinc-200 p-3 dark:border-zinc-800"
        >
          <label htmlFor="message" className="sr-only">
            Message
          </label>
          <textarea
            id="message"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            maxLength={MAX_MESSAGE_LENGTH}
            rows={2}
            placeholder="Type a message"
            disabled={sending}
            className="flex-1 resize-none rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-zinc-400 disabled:opacity-50 dark:border-zinc-700"
          />
          <button
            type="submit"
            disabled={sending || draft.trim().length === 0}
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
          >
            {sending ? "Sending..." : "Send"}
          </button>
        </form>
      </section>
    </div>
  );
}

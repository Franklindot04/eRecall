"use client";

import { useSearchParams } from "next/navigation";
import { type FormEvent, type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";

import {
  ApiError,
  type ConversationDetail,
  type ConversationSummary,
  type MemoryUsed,
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  sendMessage,
} from "@/lib/api";
import { EveryReplyMark } from "@/components/every-reply-mark";
import { MessageMarkdown } from "@/components/message-markdown";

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
          <li key={memory.id}>
            {memory.content}
            {memory.applies_to_every_reply && (
              <>
                {" "}
                <EveryReplyMark />
              </>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}

const smallButton =
  "rounded-md px-2 py-1 text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 disabled:opacity-50";

type ConversationItemProps = {
  conversation: ConversationSummary;
  isSelected: boolean;
  disabled: boolean;
  onOpen: (id: string) => void;
  onDelete: (id: string) => Promise<boolean>;
};

function ConversationItem({
  conversation,
  isSelected,
  disabled,
  onOpen,
  onDelete,
}: ConversationItemProps) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);
  const title = titleOf(conversation);

  useEffect(() => {
    if (confirming) {
      cancelButton.current?.focus();
    } else if (wasConfirming.current) {
      deleteButton.current?.focus();
    }
    wasConfirming.current = confirming;
  }, [confirming]);

  async function confirmDelete() {
    setDeleting(true);
    const deleted = await onDelete(conversation.id);
    if (!deleted) {
      setDeleting(false);
    }
  }

  if (confirming) {
    return (
      <div
        role="group"
        aria-label={`Confirm delete: ${title}`}
        className="flex flex-col gap-2 rounded-md border border-red-300 bg-red-50 p-2 dark:border-red-800 dark:bg-red-950"
      >
        <p className="text-xs text-red-800 dark:text-red-200">
          Delete &ldquo;{title}&rdquo;? The memories from it will be deleted too.
        </p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            ref={cancelButton}
            onClick={() => setConfirming(false)}
            disabled={deleting}
            className={`${smallButton} border border-zinc-300 bg-white hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-950 dark:hover:bg-zinc-900`}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void confirmDelete()}
            disabled={deleting}
            className={`${smallButton} bg-red-700 text-white hover:bg-red-600 dark:bg-red-600 dark:hover:bg-red-500`}
          >
            {deleting ? "Deleting..." : "Delete"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="group flex items-center gap-1">
      <button
        type="button"
        onClick={() => onOpen(conversation.id)}
        disabled={disabled}
        aria-current={isSelected ? "true" : undefined}
        className={`min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-left text-sm disabled:opacity-50 ${
          isSelected
            ? "bg-zinc-200 font-medium dark:bg-zinc-800"
            : "hover:bg-zinc-100 dark:hover:bg-zinc-900"
        }`}
      >
        {title}
      </button>
      <button
        type="button"
        ref={deleteButton}
        onClick={() => setConfirming(true)}
        disabled={disabled}
        aria-label={`Delete conversation: ${title}`}
        title="Delete conversation"
        className={`${smallButton} text-zinc-500 hover:bg-zinc-100 hover:text-red-700 dark:hover:bg-zinc-900 dark:hover:text-red-400`}
      >
        Delete
      </button>
    </div>
  );
}

export function Chat() {
  const searchParams = useSearchParams();
  const requestedId = useRef(searchParams.get("conversation"));
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  // null means the local draft is selected: a new conversation that is not saved yet.
  const [selected, setSelected] = useState<ConversationDetail | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [messageText, setMessageText] = useState("");
  const [pendingText, setPendingText] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Memories sent with each reply, by assistant message id. Not stored by the backend.
  const [memoriesUsed, setMemoriesUsed] = useState<Record<string, MemoryUsed[]>>({});
  const messagesEnd = useRef<HTMLDivElement>(null);
  const messageBox = useRef<HTMLTextAreaElement>(null);
  const creating = useRef<Promise<ConversationSummary | null> | null>(null);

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
        // A link such as /?conversation=<id> opens that conversation.
        const wanted = requestedId.current;
        if (wanted && items.some((item) => item.id === wanted)) {
          await openConversation(wanted);
        } else if (items.length > 0) {
          await openConversation(items[0].id);
          if (wanted) {
            setError("That conversation was not found.");
          }
        } else {
          messageBox.current?.focus();
          if (wanted) {
            setError("That conversation was not found.");
          }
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
  }, [openConversation]);

  useEffect(() => {
    messagesEnd.current?.scrollIntoView({ block: "end" });
  }, [selected, pendingText]);

  // Selecting the draft only changes local state. There is one draft at a time,
  // so clicking again while it is selected just focuses the message box.
  function openDraft() {
    if (selected !== null) {
      setSelected(null);
      setError(null);
    }
    messageBox.current?.focus();
  }

  // Shares one request if a second send starts while the draft is being saved.
  function createOnce(): Promise<ConversationSummary | null> {
    if (creating.current === null) {
      creating.current = createConversation()
        .catch((caught: unknown) => {
          setError(errorText(caught));
          return null;
        })
        .finally(() => {
          creating.current = null;
        });
    }
    return creating.current;
  }

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const content = messageText.trim();
    if (!content || sending || !loaded) {
      return;
    }

    setSending(true);
    setError(null);
    setPendingText(content);
    setMessageText("");

    // The draft is saved only now, when its first message is sent.
    const isDraft = selected === null;
    const conversation = isDraft ? await createOnce() : selected;
    if (!conversation) {
      setSending(false);
      setPendingText(null);
      setMessageText(content);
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
    let summary: ConversationSummary = conversation;
    try {
      const fresh = await getConversation(conversation.id);
      setSelected(fresh);
      summary = fresh;
    } catch (caught) {
      setError(errorText(caught));
      if (isDraft) {
        setSelected({ ...conversation, messages: [] });
      }
    }
    const { id, title, created_at, updated_at } = summary;
    setConversations((items) =>
      isDraft
        ? [{ id, title, created_at, updated_at }, ...items.filter((item) => item.id !== id)]
        : items.map((item) => (item.id === id ? { ...item, title } : item)),
    );
    setPendingText(null);
    setSending(false);
  }

  // Deleting the open conversation goes back to the draft.
  async function removeConversation(id: string): Promise<boolean> {
    setError(null);
    try {
      await deleteConversation(id);
    } catch (caught) {
      setError(errorText(caught));
      return false;
    }
    setConversations((items) => items.filter((item) => item.id !== id));
    if (selected?.id === id) {
      setSelected(null);
    }
    messageBox.current?.focus();
    return true;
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
          onClick={openDraft}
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
              {conversations.map((conversation) => (
                <li key={conversation.id}>
                  <ConversationItem
                    conversation={conversation}
                    isSelected={conversation.id === selected?.id}
                    disabled={sending}
                    onOpen={(id) => void openConversation(id)}
                    onDelete={removeConversation}
                  />
                </li>
              ))}
            </ul>
          )}
        </nav>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex-1 overflow-y-auto p-4" aria-live="polite">
          {(selected !== null || pendingText !== null) && (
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
                    {message.role === "user" ? (
                      <div className="whitespace-pre-wrap rounded-lg bg-zinc-900 px-3 py-2 text-sm text-white dark:bg-zinc-100 dark:text-zinc-900">
                        {message.content}
                      </div>
                    ) : (
                      <div className="min-w-0 rounded-lg bg-zinc-100 px-3 py-2 text-sm dark:bg-zinc-900">
                        <MessageMarkdown content={message.content} />
                      </div>
                    )}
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
            ref={messageBox}
            value={messageText}
            onChange={(event) => setMessageText(event.target.value)}
            onKeyDown={onKeyDown}
            maxLength={MAX_MESSAGE_LENGTH}
            rows={2}
            placeholder="Type a message"
            disabled={sending}
            className="flex-1 resize-none rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-zinc-400 disabled:opacity-50 dark:border-zinc-700"
          />
          <button
            type="submit"
            disabled={sending || !loaded || messageText.trim().length === 0}
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
          >
            {sending ? "Sending..." : "Send"}
          </button>
        </form>
      </section>
    </div>
  );
}

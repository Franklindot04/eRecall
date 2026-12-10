"use client";

import { useSearchParams } from "next/navigation";
import {
  type FormEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { useConversations } from "@/components/conversations-context";
import { ArrowUpIcon, RetryIcon } from "@/components/icons";
import { LogoMark } from "@/components/logo-mark";
import { MemoriesUsed } from "@/components/memories-used";
import { MessageMarkdown } from "@/components/message-markdown";
import { ThinkingIndicator } from "@/components/thinking-indicator";
import { secondaryButton } from "@/components/ui";
import { isNarrowScreen } from "@/components/use-narrow-screen";
import { Welcome } from "@/components/welcome";
import {
  ApiError,
  type ConversationDetail,
  type ConversationSummary,
  type MemoryUsed,
  createConversation,
  getConversation,
  requestReply,
  sendMessage,
} from "@/lib/api";
import { titleOf } from "@/lib/conversations";
import { errorText } from "@/lib/errors";

const MAX_MESSAGE_LENGTH = 8000;
// The message box grows with its text up to this height, then scrolls.
const MAX_BOX_HEIGHT = 200;
// Within this distance of the bottom, the view follows new messages.
const FOLLOW_DISTANCE = 80;

type FailedSend = {
  content: string;
  message: string;
  /**
   * True when the backend kept the message and only the reply failed; Retry
   * then asks for the reply alone. False when the message never reached the
   * backend: it is shown from here, and Retry sends it.
   */
  stored: boolean;
  /** The conversation it belongs to, or null for a draft that was never saved. */
  conversationId: string | null;
};

const readingWidth = "mx-auto w-full max-w-[46rem] px-4 sm:px-6";

function UserMessage({ content, faded = false }: { content: string; faded?: boolean }) {
  return (
    <li className="flex justify-end">
      <div
        className={`max-w-[85%] rounded-2xl rounded-br-md bg-accent-soft px-4 py-2.5 text-[15px] whitespace-pre-wrap text-fg ${
          faded ? "opacity-70" : ""
        }`}
      >
        <span className="sr-only">You said: </span>
        {content}
      </div>
    </li>
  );
}

function AssistantMessage({ content, used }: { content: string; used?: MemoryUsed[] }) {
  return (
    <li className="flex gap-3">
      <LogoMark size={26} className="mt-0.5" />
      <div className="min-w-0 flex-1 text-[15px] leading-relaxed">
        <span className="sr-only">eRecall replied: </span>
        <MessageMarkdown content={content} />
        {used && used.length > 0 && <MemoriesUsed memories={used} />}
      </div>
    </li>
  );
}

export function Chat() {
  const { conversations, loaded, loadError, selectedId, sending, select, setSending, upsert } =
    useConversations();
  const searchParams = useSearchParams();
  const requestedId = useRef(searchParams.get("conversation"));
  const decided = useRef(false);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [messageText, setMessageText] = useState("");
  const [pendingText, setPendingText] = useState<string | null>(null);
  const [failed, setFailed] = useState<FailedSend | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Memories sent with each reply, by reply id. The backend does not store them.
  const [memoriesUsed, setMemoriesUsed] = useState<Record<string, MemoryUsed[]>>({});
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const messageBox = useRef<HTMLTextAreaElement>(null);

  // The open conversation, once its messages are here.
  const shown = detail !== null && detail.id === selectedId ? detail : null;
  // A failed send shows only with the conversation it belongs to.
  const failedHere =
    failed !== null && failed.conversationId === (selectedId ?? null) ? failed : null;
  const isDraft = selectedId === null;

  // Once the list is here, open the conversation in the link, or keep the one
  // open before, or open the newest, or the draft when there is none.
  useEffect(() => {
    if (!loaded || decided.current) {
      return;
    }
    decided.current = true;
    const wanted = requestedId.current;
    if (wanted && conversations.some((item) => item.id === wanted)) {
      select(wanted);
      return;
    }
    // When the list could not be loaded, the conversation may well exist.
    if (wanted && !loadError) {
      setError("That conversation was not found.");
    }
    if (selectedId === undefined) {
      select(conversations[0]?.id ?? null);
    }
  }, [loaded, loadError, conversations, selectedId, select]);

  // Load the open conversation's messages.
  useEffect(() => {
    if (typeof selectedId !== "string" || detail?.id === selectedId) {
      return;
    }
    let active = true;
    getConversation(selectedId)
      .then((loadedDetail) => {
        if (active) {
          setDetail(loadedDetail);
          setError(null);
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
  }, [selectedId, detail?.id]);

  // Keep the address in step with the open conversation, so a reload opens it again.
  useEffect(() => {
    if (selectedId === undefined || loadError) {
      return;
    }
    const url = selectedId ? `/?conversation=${encodeURIComponent(selectedId)}` : "/";
    if (window.location.pathname + window.location.search !== url) {
      window.history.replaceState(null, "", url);
    }
  }, [selectedId, loadError]);

  // A new draft starts with the message box ready, on screens with a keyboard.
  useEffect(() => {
    if (selectedId === null && !isNarrowScreen()) {
      messageBox.current?.focus();
    }
  }, [selectedId]);

  const scrollToEnd = useCallback(() => {
    const element = scroller.current;
    if (element) {
      element.scrollTop = element.scrollHeight;
    }
  }, []);

  useLayoutEffect(() => {
    following.current = true;
    scrollToEnd();
  }, [shown?.id, scrollToEnd]);

  // New content keeps the view at the bottom, unless the reader scrolled up.
  useLayoutEffect(() => {
    if (following.current) {
      scrollToEnd();
    }
  }, [shown?.messages.length, pendingText, sending, failedHere, scrollToEnd]);

  function onScroll() {
    const element = scroller.current;
    if (element) {
      following.current =
        element.scrollHeight - element.scrollTop - element.clientHeight < FOLLOW_DISTANCE;
    }
  }

  // The message box grows with its text, up to a limit.
  useLayoutEffect(() => {
    const box = messageBox.current;
    if (box) {
      box.style.height = "auto";
      box.style.height = `${Math.min(box.scrollHeight, MAX_BOX_HEIGHT)}px`;
      box.style.overflowY = box.scrollHeight > MAX_BOX_HEIGHT ? "auto" : "hidden";
    }
  }, [messageText]);

  // Sends a message and waits for its reply. With `replyOnly`, the message is
  // already stored after a failed reply, and only the reply is asked for again.
  async function send(content: string, replyOnly = false): Promise<boolean> {
    if (!content || sending || !loaded || selectedId === undefined) {
      return false;
    }
    setSending(true);
    setFailed(null);
    setError(null);
    if (!replyOnly) {
      setPendingText(content);
    }
    following.current = true;

    // The draft is saved only now, when its first message is sent.
    let conversation: ConversationSummary | null = shown;
    if (isDraft && !replyOnly) {
      try {
        conversation = await createConversation();
      } catch (caught) {
        setFailed({ content, message: errorText(caught), stored: false, conversationId: null });
        setPendingText(null);
        setSending(false);
        return true;
      }
    }
    if (conversation === null) {
      setPendingText(null);
      setSending(false);
      return false;
    }

    let failure: unknown = null;
    try {
      const exchange = replyOnly
        ? await requestReply(conversation.id)
        : await sendMessage(conversation.id, content);
      if (exchange.memories_used.length > 0) {
        setMemoriesUsed((used) => ({
          ...used,
          [exchange.assistant_message.id]: exchange.memories_used,
        }));
      }
    } catch (caught) {
      failure = caught;
    }

    let fresh: ConversationDetail | null = null;
    try {
      fresh = await getConversation(conversation.id);
      setDetail(fresh);
      select(fresh.id);
      upsert(fresh);
    } catch (caught) {
      // Keep what is shown; a failed send already says what went wrong.
      if (failure === null) {
        setError(errorText(caught));
      }
      if (isDraft) {
        setDetail({ ...conversation, messages: [] });
        select(conversation.id);
        upsert(conversation);
      }
    }

    if (failure !== null) {
      // The message counts as stored when the conversation now ends with it,
      // unanswered. Without a fresh copy, a 502 means the backend kept it.
      const last = fresh?.messages.at(-1);
      const stored =
        fresh !== null
          ? last?.role === "user" && last.content === content
          : replyOnly || (failure instanceof ApiError && failure.status === 502);
      setFailed({ content, message: errorText(failure), stored, conversationId: conversation.id });
    }
    setPendingText(null);
    setSending(false);
    return true;
  }

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const content = messageText.trim();
    if (!content || sending) {
      return;
    }
    setMessageText("");
    const started = await send(content);
    if (!started) {
      setMessageText(content);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
  }

  function pickPrompt(prompt: string) {
    setMessageText(prompt);
    messageBox.current?.focus();
  }

  // A conversation that ends with a user message has no reply yet, for example
  // after a failed reply and a reload. Retry then asks for the reply alone.
  const lastMessage = shown?.messages.at(-1);
  const unansweredText =
    !sending && pendingText === null && lastMessage?.role === "user" ? lastMessage.content : null;
  const showWelcome = isDraft && pendingText === null && failedHere === null;
  const canSend = loaded && selectedId !== undefined && !sending && messageText.trim().length > 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
        {showWelcome ? (
          <div className="flex min-h-full flex-col">
            <Welcome onPick={pickPrompt} />
          </div>
        ) : (
          <div className={`${readingWidth} py-6`}>
            <h1 className="sr-only">{shown ? titleOf(shown) : "New conversation"}</h1>
            <ol role="log" aria-label="Messages" className="flex flex-col gap-6">
              {shown?.messages.map((message) =>
                message.role === "user" ? (
                  <UserMessage key={message.id} content={message.content} />
                ) : (
                  <AssistantMessage
                    key={message.id}
                    content={message.content}
                    used={memoriesUsed[message.id]}
                  />
                ),
              )}
              {pendingText !== null && <UserMessage content={pendingText} faded />}
              {failedHere !== null && !failedHere.stored && (
                <UserMessage content={failedHere.content} faded />
              )}
              {sending && (
                <li className="flex items-center gap-3">
                  <LogoMark size={26} />
                  <ThinkingIndicator />
                </li>
              )}
            </ol>
            {failedHere !== null && (
              <div
                role="alert"
                className="mt-4 ml-[38px] flex flex-wrap items-center gap-3 rounded-xl border border-danger-line bg-danger-soft px-4 py-3"
              >
                <p className="min-w-0 flex-1 text-sm text-danger-text">
                  The reply failed. {failedHere.message}
                </p>
                <button
                  type="button"
                  onClick={() => void send(failedHere.content, failedHere.stored)}
                  disabled={sending}
                  className={secondaryButton}
                >
                  <RetryIcon size={15} />
                  Retry
                </button>
              </div>
            )}
            {failedHere === null && unansweredText !== null && (
              <div className="mt-4 ml-[38px] flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
                <p className="min-w-0 flex-1 text-sm text-fg-muted">
                  This message has no reply yet.
                </p>
                <button
                  type="button"
                  onClick={() => void send(unansweredText, true)}
                  disabled={sending}
                  className={secondaryButton}
                >
                  <RetryIcon size={15} />
                  Retry
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className={`${readingWidth} shrink-0 pb-4`}>
        {(error || loadError) && (
          <p
            role="alert"
            className="mb-2 rounded-xl border border-danger-line bg-danger-soft px-4 py-2.5 text-sm text-danger-text"
          >
            {error ?? loadError}
          </p>
        )}
        <form
          onSubmit={(event) => void submit(event)}
          className="flex items-end gap-2 rounded-2xl border border-line bg-surface p-2 shadow-soft focus-within:border-transparent focus-within:ring-2 focus-within:ring-ring"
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
            rows={1}
            placeholder="Message eRecall"
            aria-describedby="message-hint"
            className="min-h-10 flex-1 resize-none bg-transparent px-2 py-2 text-[15px] leading-6 text-fg placeholder:text-fg-faint focus-visible:outline-none"
          />
          <button
            type="submit"
            disabled={!canSend}
            aria-label={sending ? "Sending" : "Send message"}
            title="Send"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-fg transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:bg-surface-active disabled:text-fg-faint"
          >
            <ArrowUpIcon size={18} />
          </button>
        </form>
        <p id="message-hint" className="mt-1.5 text-center text-xs text-fg-faint">
          Enter to send, Shift+Enter for a new line.
        </p>
      </div>
    </div>
  );
}

"use client";

import { useRouter, useSearchParams } from "next/navigation";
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
import { ArrowUpIcon, LibraryIcon, MoreIcon, NewChatIcon, RetryIcon } from "@/components/icons";
import { LogoTile } from "@/components/logo-mark";
import { MemoriesUsed } from "@/components/memories-used";
import { MenuButton } from "@/components/menu-button";
import { MessageMarkdown } from "@/components/message-markdown";
import { useShell } from "@/components/shell-context";
import { ThinkingIndicator } from "@/components/thinking-indicator";
import { secondaryButton } from "@/components/ui";
import { isNarrowScreen } from "@/components/use-narrow-screen";
import { useSpelling } from "@/components/use-spelling";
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
import { conversationCache, sameConversation } from "@/lib/conversation-cache";
import { titleOf } from "@/lib/conversations";
import { errorText } from "@/lib/errors";
import { spellingAttributes } from "@/lib/spelling";

const MAX_MESSAGE_LENGTH = 8000;
// The message box grows with its text up to this height, then scrolls.
const MAX_BOX_HEIGHT = 220;
// Within this distance of the bottom, the view follows new messages.
const FOLLOW_DISTANCE = 80;
// A conversation that takes longer than this to open shows placeholder lines;
// until then the previous view stays on screen.
const PLACEHOLDER_DELAY = 150;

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
        className={`max-w-[85%] rounded-[20px] rounded-br-[6px] border border-accent-line bg-accent-soft px-4 py-2.5 text-[15px] whitespace-pre-wrap text-fg ${
          faded ? "opacity-70" : ""
        }`}
      >
        <span className="sr-only">You said: </span>
        {content}
      </div>
    </li>
  );
}

/** Placeholder lines shown while a conversation takes a while to open. */
function MessagePlaceholders() {
  return (
    <div role="status" className="flex flex-col gap-6">
      <span className="sr-only">Loading the conversation</span>
      <div aria-hidden="true" className="flex justify-end">
        <div className="placeholder-line h-10 w-[55%] rounded-[20px]" />
      </div>
      <div aria-hidden="true" className="flex gap-3">
        <div className="placeholder-line h-7 w-7 shrink-0 rounded-[8px]" />
        <div className="flex flex-1 flex-col gap-2.5 pt-1">
          <div className="placeholder-line h-3.5 w-[92%]" />
          <div className="placeholder-line h-3.5 w-[84%]" />
          <div className="placeholder-line h-3.5 w-[60%]" />
        </div>
      </div>
      <div aria-hidden="true" className="flex justify-end">
        <div className="placeholder-line h-10 w-[40%] rounded-[20px]" />
      </div>
      <div aria-hidden="true" className="flex gap-3">
        <div className="placeholder-line h-7 w-7 shrink-0 rounded-[8px]" />
        <div className="flex flex-1 flex-col gap-2.5 pt-1">
          <div className="placeholder-line h-3.5 w-[88%]" />
          <div className="placeholder-line h-3.5 w-[70%]" />
        </div>
      </div>
    </div>
  );
}

function AssistantMessage({ content, used }: { content: string; used?: MemoryUsed[] }) {
  return (
    <li className="flex gap-3">
      <LogoTile size="small" className="mt-0.5" />
      <div className="min-w-0 flex-1 text-[15px] leading-relaxed">
        <span className="sr-only">eRecall replied: </span>
        <MessageMarkdown content={content} />
        {used && used.length > 0 && <MemoriesUsed memories={used} />}
      </div>
    </li>
  );
}

export function Chat() {
  const spelling = useSpelling();
  const { conversations, loaded, loadError, selectedId, sending, select, setSending, upsert } =
    useConversations();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { setChatSurface, promptRequest, clearPrompt } = useShell();
  // The conversation named in the link when the page opened, if any.
  const [linkId] = useState(() => searchParams.get("conversation"));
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
  // Set when a message is sent from the box, so it keeps focus when it moves.
  const refocusBox = useRef(false);
  // True while the box has focus because the user clicked or tabbed into it.
  // Focus the page gives it, on load or after sending, shows no border change.
  const [userFocused, setUserFocused] = useState(false);
  const focusByPage = useRef(false);

  const focusBox = useCallback(() => {
    const box = messageBox.current;
    if (box && document.activeElement !== box) {
      focusByPage.current = true;
      box.focus();
      focusByPage.current = false;
    }
  }, []);

  const sendingNow = useRef(false);
  useEffect(() => {
    sendingNow.current = sending;
  }, [sending]);

  // The open conversation, once its messages are here: the copy loaded last,
  // or one kept in memory from an earlier visit.
  const shown =
    typeof selectedId !== "string"
      ? null
      : detail !== null && detail.id === selectedId
        ? detail
        : (conversationCache.peek(selectedId) ?? null);

  // Keeps a copy in memory as well as on screen.
  const remember = useCallback((fresh: ConversationDetail) => {
    conversationCache.set(fresh);
    setDetail(fresh);
  }, []);
  // A failed send shows only with the conversation it belongs to.
  const failedHere =
    failed !== null && failed.conversationId === (selectedId ?? null) ? failed : null;
  const isDraft = selectedId === null;
  // Before the list arrives, a page opened without a link already shows the home screen.
  const draftView = isDraft || (selectedId === undefined && linkId === null);
  // The conversation being opened, while its messages are not here yet.
  const loadingId =
    selectedId === undefined
      ? linkId
      : typeof selectedId === "string" && !shown
        ? selectedId
        : null;

  // A link to a conversation that is not in the list says so, once. When the
  // list could not be loaded, the conversation may well exist.
  const [linkChecked, setLinkChecked] = useState(false);
  if (loaded && !linkChecked) {
    setLinkChecked(true);
    if (linkId !== null && !loadError && !conversations.some((item) => item.id === linkId)) {
      setError("That conversation was not found.");
    }
  }

  // A conversation named in the link starts loading at once, next to the list.
  useEffect(() => {
    if (linkId === null) {
      return;
    }
    getConversation(linkId)
      .then((loadedDetail) => conversationCache.set(loadedDetail))
      .catch(() => {
        // The normal load below reports any error.
      });
  }, [linkId]);

  // Once the list is here, open the conversation in the link, or keep the one
  // open before, or start on the home screen.
  useEffect(() => {
    if (!loaded || decided.current) {
      return;
    }
    decided.current = true;
    const wanted = linkId;
    if (wanted && conversations.some((item) => item.id === wanted)) {
      select(wanted);
      return;
    }
    if (selectedId === undefined) {
      select(null);
    }
  }, [loaded, loadError, conversations, selectedId, select, linkId]);

  // Load the open conversation's messages. A copy kept in memory is already on
  // screen; the fresh copy then replaces it quietly if anything changed.
  useEffect(() => {
    if (typeof selectedId !== "string") {
      return;
    }
    const kept = conversationCache.get(selectedId);
    let active = true;
    getConversation(selectedId)
      .then((loadedDetail) => {
        // A message on its way brings its own fresh copy when it is done.
        if (!active || sendingNow.current) {
          return;
        }
        const current = conversationCache.peek(selectedId) ?? kept;
        if (current === undefined || !sameConversation(current, loadedDetail)) {
          remember(loadedDetail);
        }
        setError(null);
      })
      .catch((caught: unknown) => {
        if (active && kept === undefined) {
          setError(errorText(caught));
        }
      });
    return () => {
      active = false;
    };
  }, [selectedId, remember]);

  // Opening a conversation that takes a while shows placeholder lines.
  const [slowId, setSlowId] = useState<string | null>(null);
  useEffect(() => {
    if (loadingId === null) {
      return;
    }
    const timer = window.setTimeout(() => setSlowId(loadingId), PLACEHOLDER_DELAY);
    return () => window.clearTimeout(timer);
  }, [loadingId]);
  const slow = loadingId !== null && slowId === loadingId;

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
      focusBox();
    }
  }, [selectedId, focusBox]);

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
      remember(fresh);
      select(fresh.id);
      upsert(fresh);
    } catch (caught) {
      // Keep what is shown; a failed send already says what went wrong.
      if (failure === null) {
        setError(errorText(caught));
      }
      if (isDraft) {
        remember({ ...conversation, messages: [] });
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
    refocusBox.current = document.activeElement === messageBox.current;
    // After sending, the box is quiet again until the user clicks or tabs into it.
    setUserFocused(false);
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

  // A conversation that ends with a user message has no reply yet, for example
  // after a failed reply and a reload. Retry then asks for the reply alone.
  const lastMessage = shown?.messages.at(-1);
  const unansweredText =
    !sending && pendingText === null && lastMessage?.role === "user" ? lastMessage.content : null;
  const showWelcome = draftView && pendingText === null && failedHere === null;
  const canSend =
    loaded &&
    selectedId !== undefined &&
    loadingId === null &&
    !sending &&
    messageText.trim().length > 0;

  // While a conversation opens, the previous view stays on screen, until the
  // placeholder lines take over.
  const [held, setHeld] = useState<{ welcome: boolean; detail: ConversationDetail | null }>(() => ({
    welcome: linkId === null,
    detail: null,
  }));
  if (loadingId === null && (held.welcome !== showWelcome || held.detail !== shown)) {
    setHeld({ welcome: showWelcome, detail: shown });
  }
  const holding = loadingId !== null && !slow;
  const viewWelcome = holding ? held.welcome : showWelcome;
  const viewDetail = holding ? held.detail : shown;

  // Home shows the full glow; an open conversation sits on the reading surface.
  const surface = viewWelcome
    ? "home"
    : slow || pendingText !== null || (viewDetail?.messages.length ?? 0) > 0
      ? "reading"
      : "plain";
  useEffect(() => {
    setChatSurface(surface);
  }, [surface, setChatSurface]);

  // A prompt picked from Tips fills the message box, once.
  const [usedPromptKey, setUsedPromptKey] = useState<number | null>(null);
  if (promptRequest !== null && promptRequest.key !== usedPromptKey) {
    setUsedPromptKey(promptRequest.key);
    setMessageText(promptRequest.text);
  }
  useEffect(() => {
    if (promptRequest !== null) {
      clearPrompt();
      focusBox();
    }
  }, [promptRequest, clearPrompt, focusBox]);

  // The message box moves from the home screen to the bottom when the first
  // message is sent; keep it focused across the move.
  useLayoutEffect(() => {
    // The home screen always starts at the top.
    if (viewWelcome && scroller.current) {
      scroller.current.scrollTop = 0;
    }
    if (refocusBox.current) {
      refocusBox.current = false;
      if (document.activeElement !== messageBox.current) {
        focusBox();
      }
    }
  }, [viewWelcome, focusBox]);

  const composer = (
    <form
      onSubmit={(event) => void submit(event)}
      data-user-focus={userFocused ? "" : undefined}
      className="relative rounded-[26px] border border-composer-line bg-composer shadow-composer transition-colors data-[user-focus]:border-[var(--composer-focus-line)]"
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
        onFocus={() => setUserFocused(!focusByPage.current)}
        onBlur={() => setUserFocused(false)}
        onPointerDown={() => setUserFocused(true)}
        maxLength={MAX_MESSAGE_LENGTH}
        {...spellingAttributes(spelling)}
        rows={1}
        placeholder="Ask anything ..."
        aria-describedby="message-hint"
        className="block min-h-[41px] w-full resize-none touch:min-h-11 bg-transparent px-[21px] pt-[17px] text-[15.5px] leading-6 text-fg placeholder:text-fg-faint focus-visible:outline-none"
      />
      <p id="message-hint" className="sr-only">
        Enter to send, Shift+Enter for a new line.
      </p>
      <div className="flex items-center justify-between px-[13px] pt-[33px] pb-[13px]">
        <MenuButton
          label="More options"
          align="left"
          placement={viewWelcome ? "below" : "above"}
          items={[
            {
              label: "New conversation",
              icon: <NewChatIcon size={15} />,
              onSelect: () => select(null),
            },
            {
              label: "Open Memories",
              icon: <LibraryIcon size={15} />,
              onSelect: () => router.push("/memories"),
            },
          ]}
          disabled={sending}
          buttonClassName="flex h-[37px] w-[39px] items-center justify-center rounded-[12px] touch:h-11 touch:w-11 border border-composer-button-line bg-composer-button text-fg transition-colors hover:bg-surface-active disabled:opacity-50"
        >
          <MoreIcon />
        </MenuButton>
        <button
          type="submit"
          disabled={!canSend}
          aria-label={sending ? "Sending" : "Send message"}
          title="Send"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full touch:h-11 touch:w-11 bg-send text-send-fg transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ArrowUpIcon size={17} strokeWidth={2.2} />
        </button>
      </div>
    </form>
  );

  const alerts = (error || loadError) && (
    <p
      role="alert"
      className="mb-2 rounded-[14px] border border-danger-line bg-danger-soft px-4 py-2.5 text-sm text-danger-text"
    >
      {error ?? loadError}
    </p>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={scroller}
        onScroll={onScroll}
        className="thin-scrollbar min-h-0 flex-1 overflow-y-auto"
      >
        {viewWelcome ? (
          <div className="flex min-h-full flex-col">
            <Welcome
              composer={
                <>
                  {alerts}
                  {composer}
                </>
              }
            />
          </div>
        ) : (
          <div className={`${readingWidth} py-6`}>
            <h1 className="sr-only">
              {viewDetail
                ? titleOf(viewDetail)
                : slow
                  ? "Opening conversation"
                  : "New conversation"}
            </h1>
            {slow && <MessagePlaceholders />}
            <ol role="log" aria-label="Messages" className="flex flex-col gap-6">
              {viewDetail?.messages.map((message) =>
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
                  <LogoTile size="small" />
                  <ThinkingIndicator />
                </li>
              )}
            </ol>
            {failedHere !== null && (
              <div
                role="alert"
                className="mt-4 ml-10 flex flex-wrap items-center gap-3 rounded-[18px] border border-danger-line bg-danger-soft px-4 py-3"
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
              <div className="mt-4 ml-10 flex flex-wrap items-center gap-3 rounded-[18px] border border-card-line bg-surface px-4 py-3">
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

      {!viewWelcome && (
        <div className={`${readingWidth} shrink-0 pb-4`}>
          {alerts}
          {composer}
        </div>
      )}
    </div>
  );
}

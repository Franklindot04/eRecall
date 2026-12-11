"use client";

import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { type ConversationSummary, deleteConversation, listConversations } from "@/lib/api";
import { conversationCache } from "@/lib/conversation-cache";
import { sortByActivity } from "@/lib/conversations";
import { errorText } from "@/lib/errors";

type ConversationsState = {
  conversations: ConversationSummary[];
  loaded: boolean;
  loadError: string | null;
  /** The open conversation's id, null for the draft, undefined before the chat has chosen. */
  selectedId: string | null | undefined;
  /** True while a message is on its way; the list is locked meanwhile. */
  sending: boolean;
  select: (id: string | null) => void;
  setSending: (sending: boolean) => void;
  /** Adds a conversation or replaces it, then keeps the list in activity order. */
  upsert: (conversation: ConversationSummary) => void;
  /** Deletes a conversation. Returns null when it worked, or the error text. */
  remove: (id: string) => Promise<string | null>;
};

const ConversationsContext = createContext<ConversationsState | null>(null);

export function ConversationsProvider({ children }: { children: ReactNode }) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null | undefined>(undefined);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let active = true;
    listConversations()
      .then((items) => {
        if (active) {
          setConversations(sortByActivity(items));
          setLoadError(null);
        }
      })
      .catch((caught: unknown) => {
        if (active) {
          setLoadError(errorText(caught));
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

  const upsert = useCallback((conversation: ConversationSummary) => {
    const { id, title, created_at, updated_at } = conversation;
    setConversations((items) =>
      sortByActivity([
        { id, title, created_at, updated_at },
        ...items.filter((item) => item.id !== id),
      ]),
    );
  }, []);

  const remove = useCallback(async (id: string): Promise<string | null> => {
    try {
      await deleteConversation(id);
    } catch (caught) {
      return errorText(caught);
    }
    conversationCache.delete(id);
    setConversations((items) => items.filter((item) => item.id !== id));
    setSelectedId((current) => (current === id ? null : current));
    return null;
  }, []);

  const value = useMemo<ConversationsState>(
    () => ({
      conversations,
      loaded,
      loadError,
      selectedId,
      sending,
      select: setSelectedId,
      setSending,
      upsert,
      remove,
    }),
    [conversations, loaded, loadError, selectedId, sending, upsert, remove],
  );

  return <ConversationsContext value={value}>{children}</ConversationsContext>;
}

export function useConversations(): ConversationsState {
  const state = useContext(ConversationsContext);
  if (state === null) {
    throw new Error("useConversations is used outside ConversationsProvider.");
  }
  return state;
}

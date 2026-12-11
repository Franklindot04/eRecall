import type { ConversationDetail } from "@/lib/api";

/** How many opened conversations are kept in memory. */
export const CACHE_LIMIT = 30;

/**
 * Conversations already opened in this tab, kept in memory so that going back
 * to one shows it at once while a fresh copy loads. The least recently used
 * conversation is dropped when the cache is full.
 */
export class ConversationCache {
  private readonly items = new Map<string, ConversationDetail>();

  constructor(private readonly limit: number = CACHE_LIMIT) {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new Error("The cache limit must be a whole number of at least 1.");
    }
  }

  get size(): number {
    return this.items.size;
  }

  has(id: string): boolean {
    return this.items.has(id);
  }

  /** Returns the stored copy without changing its place in the order. */
  peek(id: string): ConversationDetail | undefined {
    return this.items.get(id);
  }

  /** Returns the stored copy and marks it as the most recently used. */
  get(id: string): ConversationDetail | undefined {
    const detail = this.items.get(id);
    if (detail !== undefined) {
      this.items.delete(id);
      this.items.set(id, detail);
    }
    return detail;
  }

  /** Stores a copy, replacing any older one, and drops the oldest past the limit. */
  set(detail: ConversationDetail): void {
    this.items.delete(detail.id);
    this.items.set(detail.id, detail);
    while (this.items.size > this.limit) {
      const oldest = this.items.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.items.delete(oldest);
    }
  }

  delete(id: string): void {
    this.items.delete(id);
  }

  clear(): void {
    this.items.clear();
  }
}

/**
 * True when two copies of a conversation show the same thing, so a fresh copy
 * that matches the one on screen need not be drawn again.
 */
export function sameConversation(a: ConversationDetail, b: ConversationDetail): boolean {
  if (a.id !== b.id || a.title !== b.title || a.updated_at !== b.updated_at) {
    return false;
  }
  if (a.messages.length !== b.messages.length) {
    return false;
  }
  return a.messages.every((message, index) => {
    const other = b.messages[index];
    return message.id === other.id && message.content === other.content;
  });
}

/** The one cache the app uses. */
export const conversationCache = new ConversationCache();

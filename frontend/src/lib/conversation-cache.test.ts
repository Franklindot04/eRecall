import { describe, expect, it } from "vitest";

import type { ConversationDetail, Message } from "@/lib/api";
import { CACHE_LIMIT, ConversationCache, sameConversation } from "@/lib/conversation-cache";

function message(id: string, content = `Message ${id}`): Message {
  return {
    id,
    role: "user",
    content,
    model_name: null,
    stopped: false,
    created_at: "earlier",
  };
}

function conversation(id: string, messages: Message[] = []): ConversationDetail {
  return {
    id,
    title: `Conversation ${id}`,
    created_at: "earlier",
    updated_at: "earlier",
    messages,
  };
}

describe("ConversationCache", () => {
  it("keeps a conversation and gives it back", () => {
    const cache = new ConversationCache();
    const item = conversation("a", [message("1")]);
    cache.set(item);
    expect(cache.has("a")).toBe(true);
    expect(cache.get("a")).toBe(item);
    expect(cache.peek("a")).toBe(item);
    expect(cache.size).toBe(1);
  });

  it("returns nothing for a conversation it does not hold", () => {
    const cache = new ConversationCache();
    expect(cache.get("missing")).toBeUndefined();
    expect(cache.peek("missing")).toBeUndefined();
    expect(cache.has("missing")).toBe(false);
  });

  it("replaces an older copy of the same conversation", () => {
    const cache = new ConversationCache();
    cache.set(conversation("a"));
    const fresh = conversation("a", [message("1")]);
    cache.set(fresh);
    expect(cache.get("a")).toBe(fresh);
    expect(cache.size).toBe(1);
  });

  it("drops the least recently used conversation when full", () => {
    const cache = new ConversationCache(2);
    cache.set(conversation("a"));
    cache.set(conversation("b"));
    // Opening "a" again makes "b" the oldest.
    cache.get("a");
    cache.set(conversation("c"));
    expect(cache.has("a")).toBe(true);
    expect(cache.has("b")).toBe(false);
    expect(cache.has("c")).toBe(true);
    expect(cache.size).toBe(2);
  });

  it("does not change the order when peeking", () => {
    const cache = new ConversationCache(2);
    cache.set(conversation("a"));
    cache.set(conversation("b"));
    cache.peek("a");
    cache.set(conversation("c"));
    expect(cache.has("a")).toBe(false);
    expect(cache.has("b")).toBe(true);
  });

  it("forgets a deleted conversation and can be emptied", () => {
    const cache = new ConversationCache();
    cache.set(conversation("a"));
    cache.set(conversation("b"));
    cache.delete("a");
    expect(cache.has("a")).toBe(false);
    cache.clear();
    expect(cache.size).toBe(0);
  });

  it("holds up to the default limit", () => {
    const cache = new ConversationCache();
    for (let index = 1; index <= CACHE_LIMIT + 5; index += 1) {
      cache.set(conversation(String(index)));
    }
    expect(cache.size).toBe(CACHE_LIMIT);
    expect(cache.has("1")).toBe(false);
    expect(cache.has(String(CACHE_LIMIT + 5))).toBe(true);
  });

  it("refuses a limit below 1", () => {
    expect(() => new ConversationCache(0)).toThrow();
    expect(() => new ConversationCache(1.5)).toThrow();
  });
});

describe("sameConversation", () => {
  it("is true for two copies that show the same thing", () => {
    const a = conversation("a", [message("1"), message("2")]);
    const b = conversation("a", [message("1"), message("2")]);
    expect(sameConversation(a, b)).toBe(true);
  });

  it("notices a new message, a changed message, a new title or a newer update", () => {
    const base = conversation("a", [message("1")]);
    expect(sameConversation(base, conversation("a", [message("1"), message("2")]))).toBe(false);
    expect(sameConversation(base, conversation("a", [message("1", "Changed")]))).toBe(false);
    expect(sameConversation(base, { ...base, title: "Renamed" })).toBe(false);
    expect(sameConversation(base, { ...base, updated_at: "later" })).toBe(false);
    expect(sameConversation(base, conversation("b", [message("1")]))).toBe(false);
  });
});

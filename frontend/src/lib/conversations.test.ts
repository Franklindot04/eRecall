import { describe, expect, it } from "vitest";

import type { ConversationSummary } from "@/lib/api";
import {
  groupConversations,
  groupLabel,
  searchConversations,
  sortByActivity,
  titleOf,
} from "@/lib/conversations";

// "Now" is today at 14:30 in local time.
const now = new Date();
now.setHours(14, 30, 0, 0);

function at(daysBack: number, hours: number, minutes = 0): string {
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - daysBack,
    hours,
    minutes,
  ).toISOString();
}

function conversation(
  id: string,
  title: string | null,
  updatedAt: string,
  createdAt = updatedAt,
): ConversationSummary {
  return { id, title, created_at: createdAt, updated_at: updatedAt };
}

describe("groupLabel", () => {
  it("puts anything since midnight in Today", () => {
    expect(groupLabel(at(0, 0, 0), now)).toBe("Today");
    expect(groupLabel(at(0, 14, 0), now)).toBe("Today");
  });

  it("puts the calendar day before in Yesterday", () => {
    expect(groupLabel(at(1, 23, 59), now)).toBe("Yesterday");
    expect(groupLabel(at(1, 0, 0), now)).toBe("Yesterday");
  });

  it("puts two to seven days back in Previous 7 days", () => {
    expect(groupLabel(at(2, 12), now)).toBe("Previous 7 days");
    expect(groupLabel(at(7, 0), now)).toBe("Previous 7 days");
  });

  it("puts anything before that in Older", () => {
    expect(groupLabel(at(8, 23, 59), now)).toBe("Older");
    expect(groupLabel(at(400, 12), now)).toBe("Older");
  });

  it("treats a time later than now as Today", () => {
    expect(groupLabel(at(0, 18), now)).toBe("Today");
  });

  it("treats an unreadable time as Older", () => {
    expect(groupLabel("not a time", now)).toBe("Older");
  });
});

describe("groupConversations", () => {
  it("groups in a fixed order, newest activity first, without empty groups", () => {
    const items = [
      conversation("1", "Old one", at(30, 9)),
      conversation("2", "This morning", at(0, 9)),
      conversation("3", "Just now", at(0, 14)),
      conversation("4", "Last week", at(3, 9)),
    ];

    const groups = groupConversations(items, now);

    expect(groups.map((group) => group.label)).toEqual(["Today", "Previous 7 days", "Older"]);
    expect(groups[0].conversations.map((item) => item.id)).toEqual(["3", "2"]);
    expect(groups[1].conversations.map((item) => item.id)).toEqual(["4"]);
    expect(groups[2].conversations.map((item) => item.id)).toEqual(["1"]);
  });

  it("returns no groups for no conversations", () => {
    expect(groupConversations([], now)).toEqual([]);
  });
});

describe("sortByActivity", () => {
  it("sorts by last activity, then by creation", () => {
    const items = [
      conversation("1", null, at(0, 9), at(5, 9)),
      conversation("2", null, at(0, 10), at(9, 9)),
      conversation("3", null, at(0, 9), at(2, 9)),
    ];

    expect(sortByActivity(items).map((item) => item.id)).toEqual(["2", "3", "1"]);
  });

  it("does not change the list it was given", () => {
    const items = [conversation("1", null, at(1, 9)), conversation("2", null, at(0, 9))];

    sortByActivity(items);

    expect(items.map((item) => item.id)).toEqual(["1", "2"]);
  });
});

describe("searchConversations", () => {
  const items = [
    conversation("1", "Trip plans for Lisbon", at(0, 9)),
    conversation("2", "Weekly shopping list", at(0, 9)),
    conversation("3", null, at(0, 9)),
    conversation("4", "Café opening hours", at(0, 9)),
  ];

  it("keeps everything for an empty or blank query", () => {
    expect(searchConversations(items, "")).toHaveLength(4);
    expect(searchConversations(items, "   ")).toHaveLength(4);
  });

  it("matches part of a title in any case", () => {
    expect(searchConversations(items, "LISB").map((item) => item.id)).toEqual(["1"]);
  });

  it("needs every word, in any order", () => {
    expect(searchConversations(items, "plans trip").map((item) => item.id)).toEqual(["1"]);
    expect(searchConversations(items, "trip shopping")).toEqual([]);
  });

  it("ignores accents", () => {
    expect(searchConversations(items, "cafe").map((item) => item.id)).toEqual(["4"]);
  });

  it("matches untitled conversations by the name shown for them", () => {
    expect(searchConversations(items, "new conv").map((item) => item.id)).toEqual(["3"]);
    expect(titleOf({ title: null })).toBe("New conversation");
  });
});

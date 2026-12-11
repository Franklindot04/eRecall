import { describe, expect, it } from "vitest";

import type { ConversationSummary } from "@/lib/api";
import {
  MIN_HISTORY_ROWS,
  MIN_HISTORY_ROWS_WITH_SETTINGS,
  allConversationGroups,
  historyRowsThatFit,
  recentConversations,
} from "@/lib/history";

const now = new Date();
now.setHours(14, 30, 0, 0);

function at(daysBack: number, hours = 10): string {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysBack, hours).toISOString();
}

function conversation(
  id: string,
  title: string | null,
  daysBack: number,
  hours = 10,
): ConversationSummary {
  return { id, title, created_at: at(daysBack, hours), updated_at: at(daysBack, hours) };
}

const rows = { rowHeight: 35.5, headingHeight: 23, panelSpace: 0 };

describe("historyRowsThatFit", () => {
  it("fills at most half of the sidebar", () => {
    // Half of 1000 is 500; 500 - 23 leaves room for 13 rows.
    expect(historyRowsThatFit({ ...rows, sidebarHeight: 1000, listSpace: 900 }, 40)).toBe(13);
  });

  it("never takes more than the room it has", () => {
    // 260 - 23 leaves room for 6 rows, less than half of the sidebar would allow.
    expect(historyRowsThatFit({ ...rows, sidebarHeight: 1000, listSpace: 260 }, 40)).toBe(6);
  });

  it("follows the sidebar's height", () => {
    const short = historyRowsThatFit({ ...rows, sidebarHeight: 700, listSpace: 700 }, 40);
    const tall = historyRowsThatFit({ ...rows, sidebarHeight: 1100, listSpace: 1100 }, 40);
    expect(tall).toBeGreaterThan(short);
  });

  it("shows at least five rows when there are that many", () => {
    expect(historyRowsThatFit({ ...rows, sidebarHeight: 300, listSpace: 40 }, 40)).toBe(
      MIN_HISTORY_ROWS,
    );
    expect(historyRowsThatFit({ ...rows, sidebarHeight: 300, listSpace: -20 }, 40)).toBe(5);
  });

  it("never shows more rows than there are conversations", () => {
    expect(historyRowsThatFit({ ...rows, sidebarHeight: 1000, listSpace: 900 }, 3)).toBe(3);
    expect(historyRowsThatFit({ ...rows, sidebarHeight: 1000, listSpace: 900 }, 0)).toBe(0);
  });

  it("works with the taller rows of touch screens", () => {
    // 500 - 23 leaves room for 10 rows of 44 px.
    const touch = {
      rowHeight: 44,
      headingHeight: 23,
      panelSpace: 0,
      sidebarHeight: 1000,
      listSpace: 900,
    };
    expect(historyRowsThatFit(touch, 40)).toBe(10);
  });

  describe("with Settings open in the sidebar", () => {
    it("takes the panel's room off the list first", () => {
      // 600 - 300 leaves 300; 300 - 23 leaves room for 7 rows instead of 13.
      const open = { ...rows, sidebarHeight: 1000, listSpace: 600, panelSpace: 300 };
      expect(historyRowsThatFit({ ...open, panelSpace: 0 }, 40)).toBe(13);
      expect(historyRowsThatFit(open, 40)).toBe(7);
    });

    it("gives up rows down to three, not five", () => {
      // 400 - 300 leaves 100, room for 2 rows; the list still keeps 3.
      const open = { ...rows, sidebarHeight: 800, listSpace: 400, panelSpace: 300 };
      expect(historyRowsThatFit(open, 40)).toBe(MIN_HISTORY_ROWS_WITH_SETTINGS);
      expect(historyRowsThatFit({ ...open, listSpace: 100 }, 40)).toBe(3);
    });

    it("keeps the five-row minimum once the panel closes", () => {
      const closed = { ...rows, sidebarHeight: 800, listSpace: 100, panelSpace: 0 };
      expect(historyRowsThatFit(closed, 40)).toBe(MIN_HISTORY_ROWS);
    });

    it("still fills at most half of the sidebar", () => {
      // Half of 1200 is 600, less than the 900 left beside the panel.
      const open = { ...rows, sidebarHeight: 1200, listSpace: 1200, panelSpace: 300 };
      expect(historyRowsThatFit(open, 40)).toBe(16);
    });

    it("never shows more rows than there are conversations", () => {
      const open = { ...rows, sidebarHeight: 800, listSpace: 100, panelSpace: 300 };
      expect(historyRowsThatFit(open, 2)).toBe(2);
    });
  });
});

describe("recentConversations", () => {
  it("keeps the newest ones, newest first", () => {
    const list = [
      conversation("old", "Old", 9),
      conversation("new", "New", 0, 12),
      conversation("mid", "Mid", 1),
    ];
    expect(recentConversations(list, 2).map((item) => item.id)).toEqual(["new", "mid"]);
  });
});

describe("allConversationGroups", () => {
  const list = [
    conversation("1", "Plan a trip to Lisbon", 0, 9),
    conversation("2", "Café opening hours", 1),
    conversation("3", "Trip budget", 3),
    conversation("4", null, 20),
    conversation("5", "Learning Go", 40),
  ];

  it("groups every conversation when the search is empty", () => {
    const groups = allConversationGroups(list, "  ", now);
    expect(groups.map((group) => group.label)).toEqual([
      "Today",
      "Yesterday",
      "Previous 7 days",
      "Older",
    ]);
    expect(groups.flatMap((group) => group.conversations).length).toBe(5);
    expect(groups[3].conversations.map((item) => item.id)).toEqual(["4", "5"]);
  });

  it("keeps only the titles that hold every word, in any case", () => {
    const groups = allConversationGroups(list, "TRIP", now);
    expect(groups.map((group) => group.label)).toEqual(["Today", "Previous 7 days"]);
    expect(allConversationGroups(list, "trip lisbon", now)[0].conversations[0].id).toBe("1");
  });

  it("ignores accents", () => {
    expect(allConversationGroups(list, "cafe", now)[0].conversations[0].id).toBe("2");
  });

  it("matches untitled conversations by the title they are shown with", () => {
    expect(allConversationGroups(list, "new conversation", now)[0].conversations[0].id).toBe("4");
  });

  it("returns no groups when nothing matches", () => {
    expect(allConversationGroups(list, "nothing like this", now)).toEqual([]);
  });
});

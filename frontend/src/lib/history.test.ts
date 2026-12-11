import { describe, expect, it } from "vitest";

import type { ConversationSummary } from "@/lib/api";
import {
  MAX_HISTORY_ROWS,
  MAX_HISTORY_ROWS_WITH_SETTINGS,
  MIN_HISTORY_ROWS,
  MIN_HISTORY_ROWS_WITH_SETTINGS,
  SETTINGS_GAP,
  SETTINGS_SHARE,
  allConversationGroups,
  historyRowsThatFit,
  recentConversations,
  settingsPanelLimit,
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

const rows = { rowHeight: 34, headingHeight: 23, settingsOpen: false };

describe("historyRowsThatFit", () => {
  it("fills at most half of the sidebar", () => {
    // Half of 600 is 300; 300 - 23 leaves room for 8 rows of 34 px.
    expect(historyRowsThatFit({ ...rows, sidebarHeight: 600, listSpace: 500 }, 40)).toBe(8);
  });

  it("never takes more than the room it has", () => {
    // 250 - 23 leaves room for 6 rows, less than half of the sidebar would allow.
    expect(historyRowsThatFit({ ...rows, sidebarHeight: 1000, listSpace: 250 }, 40)).toBe(6);
  });

  it("lists at most eight, and View more shows the rest", () => {
    expect(historyRowsThatFit({ ...rows, sidebarHeight: 1080, listSpace: 900 }, 40)).toBe(
      MAX_HISTORY_ROWS,
    );
    expect(MAX_HISTORY_ROWS).toBe(8);
  });

  it("follows the sidebar's height", () => {
    const short = historyRowsThatFit({ ...rows, sidebarHeight: 400, listSpace: 400 }, 40);
    const tall = historyRowsThatFit({ ...rows, sidebarHeight: 600, listSpace: 600 }, 40);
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
    // Half of 600 is 300; 300 - 23 leaves room for 6 rows of 44 px.
    const touch = { ...rows, rowHeight: 44, sidebarHeight: 600, listSpace: 500 };
    expect(historyRowsThatFit(touch, 40)).toBe(6);
  });

  describe("with Settings open above the account row", () => {
    const open = { ...rows, settingsOpen: true };

    it("may use all the room above the panel, past half of the sidebar", () => {
      // 900 tall: the room above the panel and its gap is 436; 436 - 23 leaves
      // room for 12 rows, more than half of the sidebar would allow.
      expect(historyRowsThatFit({ ...open, sidebarHeight: 900, listSpace: 436 }, 40)).toBe(12);
      expect(historyRowsThatFit({ ...rows, sidebarHeight: 900, listSpace: 436 }, 40)).toBe(8);
    });

    it("lists at most twelve", () => {
      expect(historyRowsThatFit({ ...open, sidebarHeight: 1080, listSpace: 700 }, 40)).toBe(
        MAX_HISTORY_ROWS_WITH_SETTINGS,
      );
      expect(MAX_HISTORY_ROWS_WITH_SETTINGS).toBe(12);
    });

    it("never runs into the gap above the panel", () => {
      // 200 - 23 leaves room for 5 rows; a sixth would reach the gap.
      expect(historyRowsThatFit({ ...open, sidebarHeight: 768, listSpace: 200 }, 40)).toBe(5);
    });

    it("gives up rows down to three, not five", () => {
      expect(historyRowsThatFit({ ...open, sidebarHeight: 600, listSpace: 60 }, 40)).toBe(
        MIN_HISTORY_ROWS_WITH_SETTINGS,
      );
      expect(historyRowsThatFit({ ...open, sidebarHeight: 600, listSpace: -10 }, 40)).toBe(3);
    });

    it("keeps the five-row minimum once the panel closes", () => {
      expect(historyRowsThatFit({ ...rows, sidebarHeight: 600, listSpace: 60 }, 40)).toBe(
        MIN_HISTORY_ROWS,
      );
    });

    it("never shows more rows than there are conversations", () => {
      expect(historyRowsThatFit({ ...open, sidebarHeight: 900, listSpace: 436 }, 2)).toBe(2);
    });
  });
});

describe("settingsPanelLimit", () => {
  it("gives the panel at most a quarter of the sidebar's height", () => {
    expect(SETTINGS_SHARE).toBe(0.25);
    expect(settingsPanelLimit(900)).toBe(225);
    expect(settingsPanelLimit(1080)).toBe(270);
    expect(settingsPanelLimit(767)).toBe(191);
  });

  it("keeps a gap of at least 16 px above the panel", () => {
    expect(SETTINGS_GAP).toBeGreaterThanOrEqual(16);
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

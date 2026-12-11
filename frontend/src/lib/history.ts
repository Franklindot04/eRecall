import type { ConversationSummary } from "@/lib/api";
import {
  type ConversationGroup,
  groupConversations,
  searchConversations,
  sortByActivity,
} from "@/lib/conversations";

/** The sidebar always shows at least this many recent conversations, when there are that many. */
export const MIN_HISTORY_ROWS = 5;

/** While Settings is open in the sidebar, the list gives up rows down to this many. */
export const MIN_HISTORY_ROWS_WITH_SETTINGS = 3;

/** The most recent conversations the sidebar lists; "View more" shows the rest. */
export const MAX_HISTORY_ROWS = 8;

/**
 * The most it lists while Settings is open: the Features links step aside,
 * and the list may take their room.
 */
export const MAX_HISTORY_ROWS_WITH_SETTINGS = 12;

/** The most of the sidebar's height the Settings panel takes. */
export const SETTINGS_SHARE = 0.25;

/** The least room kept between "View more" and the Settings panel, in px. */
export const SETTINGS_GAP = 16;

export type HistorySpace = {
  /** The height of the whole sidebar. */
  sidebarHeight: number;
  /**
   * The room the list has between New chat, or the Features links when they
   * show, and the room kept for "View more". While Settings is open this is
   * already above the panel and the gap over it.
   */
  listSpace: number;
  /** The height of one conversation row. */
  rowHeight: number;
  /** The height of the "Recent" heading above the rows. */
  headingHeight: number;
  /** Whether the Settings panel is open in the sidebar. */
  settingsOpen: boolean;
};

/**
 * How many recent conversations the sidebar lists. With Settings closed the
 * list fills at most half of the sidebar, never more than the room it has, and
 * at most MAX_HISTORY_ROWS, but shows at least MIN_HISTORY_ROWS when there are
 * that many. With Settings open the panel and the gap above it are already
 * taken off `listSpace`; the list may then use all of that room, up to
 * MAX_HISTORY_ROWS_WITH_SETTINGS, and keeps at least
 * MIN_HISTORY_ROWS_WITH_SETTINGS rows.
 */
export function historyRowsThatFit(space: HistorySpace, total: number): number {
  const room = space.settingsOpen
    ? space.listSpace
    : Math.min(space.sidebarHeight / 2, space.listSpace);
  const budget = room - space.headingHeight;
  const fit = space.rowHeight > 0 ? Math.floor(Math.max(0, budget) / space.rowHeight) : 0;
  const most = space.settingsOpen ? MAX_HISTORY_ROWS_WITH_SETTINGS : MAX_HISTORY_ROWS;
  const least = space.settingsOpen ? MIN_HISTORY_ROWS_WITH_SETTINGS : MIN_HISTORY_ROWS;
  return Math.min(total, most, Math.max(fit, least));
}

/** The most height the Settings panel may take in a sidebar of this height. */
export function settingsPanelLimit(sidebarHeight: number): number {
  return Math.floor(sidebarHeight * SETTINGS_SHARE);
}

/** The newest conversations, as many as the sidebar lists. */
export function recentConversations(
  conversations: readonly ConversationSummary[],
  count: number,
): ConversationSummary[] {
  return sortByActivity(conversations).slice(0, count);
}

/**
 * Every conversation that matches the search, grouped as Today, Yesterday,
 * Previous 7 days and Older, newest first. An empty search keeps them all.
 */
export function allConversationGroups(
  conversations: readonly ConversationSummary[],
  query: string,
  now: Date,
): ConversationGroup[] {
  return groupConversations(searchConversations(conversations, query), now);
}

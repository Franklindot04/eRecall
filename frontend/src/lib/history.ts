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

export type HistorySpace = {
  /** The height of the whole sidebar. */
  sidebarHeight: number;
  /**
   * The room the list has between New Chat and the card, without the room the
   * View all button takes and without the Settings panel.
   */
  listSpace: number;
  /** The height of one conversation row. */
  rowHeight: number;
  /** The height of the "Recent" heading above the rows. */
  headingHeight: number;
  /**
   * The room the Settings panel takes below View all, with the gap above it.
   * Zero while the panel is closed or opens full screen.
   */
  panelSpace: number;
};

/**
 * How many recent conversations the sidebar lists. The list fills at most half
 * of the sidebar and never more than the room it has, but shows at least
 * MIN_HISTORY_ROWS when there are that many. While Settings is open in the
 * sidebar, the panel's room comes off first and the list keeps at least
 * MIN_HISTORY_ROWS_WITH_SETTINGS rows; below that the panel is the one that
 * gets shorter.
 */
export function historyRowsThatFit(space: HistorySpace, total: number): number {
  const panelOpen = space.panelSpace > 0;
  const room = space.listSpace - space.panelSpace;
  const budget = Math.min(space.sidebarHeight / 2, room) - space.headingHeight;
  const fit = space.rowHeight > 0 ? Math.floor(Math.max(0, budget) / space.rowHeight) : 0;
  const least = panelOpen ? MIN_HISTORY_ROWS_WITH_SETTINGS : MIN_HISTORY_ROWS;
  return Math.min(total, Math.max(fit, least));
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

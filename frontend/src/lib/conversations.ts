import type { ConversationSummary } from "@/lib/api";

export const UNTITLED_CONVERSATION = "New conversation";

export type GroupLabel = "Today" | "Yesterday" | "Previous 7 days" | "Older";

export type ConversationGroup = {
  label: GroupLabel;
  conversations: ConversationSummary[];
};

const GROUP_ORDER: readonly GroupLabel[] = ["Today", "Yesterday", "Previous 7 days", "Older"];

export function titleOf(conversation: Pick<ConversationSummary, "title">): string {
  return conversation.title ?? UNTITLED_CONVERSATION;
}

function startOfDay(date: Date, daysBack = 0): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysBack).getTime();
}

/** Which group a last-activity time falls in, by calendar day in local time. */
export function groupLabel(updatedAt: string, now: Date): GroupLabel {
  const time = new Date(updatedAt).getTime();
  if (Number.isNaN(time)) {
    return "Older";
  }
  if (time >= startOfDay(now)) {
    return "Today";
  }
  if (time >= startOfDay(now, 1)) {
    return "Yesterday";
  }
  if (time >= startOfDay(now, 7)) {
    return "Previous 7 days";
  }
  return "Older";
}

/** Newest activity first. Ties keep the newer conversation first. */
export function sortByActivity(
  conversations: readonly ConversationSummary[],
): ConversationSummary[] {
  return [...conversations].sort(
    (a, b) =>
      new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime() ||
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
}

/** Groups conversations as Today, Yesterday, Previous 7 days and Older. Empty groups are left out. */
export function groupConversations(
  conversations: readonly ConversationSummary[],
  now: Date,
): ConversationGroup[] {
  const groups = new Map<GroupLabel, ConversationSummary[]>();
  for (const conversation of sortByActivity(conversations)) {
    const label = groupLabel(conversation.updated_at, now);
    groups.set(label, [...(groups.get(label) ?? []), conversation]);
  }
  return GROUP_ORDER.filter((label) => groups.has(label)).map((label) => ({
    label,
    conversations: groups.get(label) ?? [],
  }));
}

/** Lower case without accents, for matching search words. */
export function normaliseForSearch(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
}

/** Keeps the conversations whose title holds every word of the query, in any case. */
export function searchConversations(
  conversations: readonly ConversationSummary[],
  query: string,
): ConversationSummary[] {
  const words = normaliseForSearch(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return [...conversations];
  }
  return conversations.filter((conversation) => {
    const title = normaliseForSearch(titleOf(conversation));
    return words.every((word) => title.includes(word));
  });
}

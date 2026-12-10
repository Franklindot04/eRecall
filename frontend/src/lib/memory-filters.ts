import type { Memory, MemoryFilter, MemoryType } from "@/lib/api";
import { normaliseForSearch } from "@/lib/conversations";

export type MemoryCounts = Record<MemoryFilter, number>;

export type MemoryQuery = {
  tab: MemoryFilter;
  text: string;
  types: readonly MemoryType[];
};

export function inTab(memory: Pick<Memory, "status">, tab: MemoryFilter): boolean {
  return tab === "all" || memory.status === tab;
}

export function countByTab(memories: readonly Pick<Memory, "status">[]): MemoryCounts {
  const active = memories.filter((memory) => memory.status === "active").length;
  return { active, archived: memories.length - active, all: memories.length };
}

/**
 * Keeps the memories in the tab whose text holds every word of the search, in
 * any case, and whose type is one of the chosen types. No chosen type means
 * every type.
 */
export function filterMemories<T extends Pick<Memory, "status" | "content" | "type">>(
  memories: readonly T[],
  query: MemoryQuery,
): T[] {
  const words = normaliseForSearch(query.text).split(/\s+/).filter(Boolean);
  return memories.filter((memory) => {
    if (!inTab(memory, query.tab)) {
      return false;
    }
    if (query.types.length > 0 && !query.types.includes(memory.type)) {
      return false;
    }
    const content = normaliseForSearch(memory.content);
    return words.every((word) => content.includes(word));
  });
}

/** Adds the type if it is not chosen, removes it if it is. Keeps the fixed order of types. */
export function toggleType(
  chosen: readonly MemoryType[],
  type: MemoryType,
  order: readonly MemoryType[],
): MemoryType[] {
  const next = chosen.includes(type) ? chosen.filter((item) => item !== type) : [...chosen, type];
  return order.filter((item) => next.includes(item));
}

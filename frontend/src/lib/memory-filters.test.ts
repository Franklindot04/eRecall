import { describe, expect, it } from "vitest";

import { MEMORY_TYPES, type Memory } from "@/lib/api";
import { countByTab, filterMemories, inTab, toggleType } from "@/lib/memory-filters";

type Item = Pick<Memory, "status" | "content" | "type"> & { id: string };

const memories: Item[] = [
  { id: "1", status: "active", type: "fact", content: "Lives in Porto" },
  { id: "2", status: "active", type: "preference", content: "Prefers short answers" },
  { id: "3", status: "archived", type: "event", content: "Moved to Porto last spring" },
  { id: "4", status: "active", type: "goal", content: "Wants to run a half marathon" },
  { id: "5", status: "archived", type: "preference", content: "Likes green tea" },
];

function ids(items: Item[]): string[] {
  return items.map((item) => item.id);
}

describe("countByTab", () => {
  it("counts active, archived and all", () => {
    expect(countByTab(memories)).toEqual({ active: 3, archived: 2, all: 5 });
  });

  it("counts nothing as zero", () => {
    expect(countByTab([])).toEqual({ active: 0, archived: 0, all: 0 });
  });
});

describe("inTab", () => {
  it("puts every memory in All and each in its own status", () => {
    expect(inTab({ status: "archived" }, "all")).toBe(true);
    expect(inTab({ status: "archived" }, "active")).toBe(false);
    expect(inTab({ status: "active" }, "active")).toBe(true);
  });
});

describe("filterMemories", () => {
  it("keeps the tab's memories when there is no search and no type", () => {
    expect(ids(filterMemories(memories, { tab: "active", text: "", types: [] }))).toEqual([
      "1",
      "2",
      "4",
    ]);
    expect(ids(filterMemories(memories, { tab: "archived", text: "", types: [] }))).toEqual([
      "3",
      "5",
    ]);
    expect(filterMemories(memories, { tab: "all", text: "", types: [] })).toHaveLength(5);
  });

  it("searches the text in any case, needing every word", () => {
    expect(ids(filterMemories(memories, { tab: "all", text: "porto", types: [] }))).toEqual([
      "1",
      "3",
    ]);
    expect(ids(filterMemories(memories, { tab: "all", text: "PORTO moved", types: [] }))).toEqual([
      "3",
    ]);
  });

  it("keeps only the chosen types", () => {
    expect(
      ids(filterMemories(memories, { tab: "all", text: "", types: ["preference", "goal"] })),
    ).toEqual(["2", "4", "5"]);
  });

  it("combines tab, search and types", () => {
    expect(
      ids(filterMemories(memories, { tab: "active", text: "porto", types: ["event"] })),
    ).toEqual([]);
    expect(
      ids(filterMemories(memories, { tab: "archived", text: "tea", types: ["preference"] })),
    ).toEqual(["5"]);
  });
});

describe("toggleType", () => {
  it("adds and removes a type, keeping the fixed order", () => {
    const one = toggleType([], "goal", MEMORY_TYPES);
    const two = toggleType(one, "fact", MEMORY_TYPES);

    expect(two).toEqual(["fact", "goal"]);
    expect(toggleType(two, "goal", MEMORY_TYPES)).toEqual(["fact"]);
  });
});

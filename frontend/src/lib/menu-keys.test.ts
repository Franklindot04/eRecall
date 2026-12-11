import { describe, expect, it } from "vitest";

import { nextIndex } from "@/lib/menu-keys";

describe("nextIndex", () => {
  it("moves down and up, wrapping at the ends", () => {
    expect(nextIndex("ArrowDown", 0, 3)).toBe(1);
    expect(nextIndex("ArrowDown", 2, 3)).toBe(0);
    expect(nextIndex("ArrowUp", 0, 3)).toBe(2);
    expect(nextIndex("ArrowUp", 2, 3)).toBe(1);
  });

  it("goes to the first and last item with Home and End", () => {
    expect(nextIndex("Home", 2, 3)).toBe(0);
    expect(nextIndex("End", 0, 3)).toBe(2);
  });

  it("starts at the first or last item when nothing has focus", () => {
    expect(nextIndex("ArrowDown", -1, 3)).toBe(0);
    expect(nextIndex("ArrowUp", -1, 3)).toBe(2);
  });

  it("uses only the keys for its direction", () => {
    expect(nextIndex("ArrowRight", 0, 3)).toBeNull();
    expect(nextIndex("ArrowRight", 0, 3, "horizontal")).toBe(1);
    expect(nextIndex("ArrowDown", 0, 3, "horizontal")).toBeNull();
    expect(nextIndex("ArrowLeft", 0, 3, "both")).toBe(2);
    expect(nextIndex("ArrowDown", 0, 3, "both")).toBe(1);
  });

  it("ignores other keys and empty lists", () => {
    expect(nextIndex("Enter", 0, 3)).toBeNull();
    expect(nextIndex("ArrowDown", 0, 0)).toBeNull();
    expect(nextIndex("Home", 0, 0)).toBeNull();
  });
});

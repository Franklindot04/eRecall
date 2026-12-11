/** Keys that move between the items of a menu, a radio group or a tab list. */
export type Direction = "vertical" | "horizontal" | "both";

const forward: Record<Direction, readonly string[]> = {
  vertical: ["ArrowDown"],
  horizontal: ["ArrowRight"],
  both: ["ArrowDown", "ArrowRight"],
};

const backward: Record<Direction, readonly string[]> = {
  vertical: ["ArrowUp"],
  horizontal: ["ArrowLeft"],
  both: ["ArrowUp", "ArrowLeft"],
};

/**
 * The item a key moves to, from `index` in a list of `count` items. The arrow
 * keys wrap around; Home and End go to the first and last item. Returns null
 * for any other key, or when there are no items. An index of -1 (nothing
 * focused yet) moves to the first item going forward and the last going back.
 */
export function nextIndex(
  key: string,
  index: number,
  count: number,
  direction: Direction = "vertical",
): number | null {
  if (count <= 0) {
    return null;
  }
  if (key === "Home") {
    return 0;
  }
  if (key === "End") {
    return count - 1;
  }
  if (forward[direction].includes(key)) {
    return index < 0 ? 0 : (index + 1) % count;
  }
  if (backward[direction].includes(key)) {
    return index < 0 ? count - 1 : (index - 1 + count) % count;
  }
  return null;
}

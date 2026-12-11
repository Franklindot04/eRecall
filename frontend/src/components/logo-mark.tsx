/**
 * The eRecall mark: an "e" whose curve loops back into an arrow. Decorative
 * unless given a label.
 */
export function LogoMark({
  size = 24,
  strokeWidth = 1.9,
  label,
  className = "",
}: {
  size?: number;
  strokeWidth?: number;
  label?: string;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--logo-stroke)"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
      className={`shrink-0 ${className}`}
    >
      <path d="M5.2 12h13.8" />
      <path d="M19 12a7 7 0 1 0-2.05 4.95" />
      <path d="M13.8 17.5l3.15-.55-.55 3.15" />
    </svg>
  );
}

type TileSize = "small" | "sidebar" | "card" | "home";

const tiles: Record<TileSize, { box: string; mark: number; stroke: number; large: boolean }> = {
  // Next to replies in the chat.
  small: { box: "h-7 w-7 rounded-[8px]", mark: 17, stroke: 1.9, large: false },
  sidebar: { box: "h-10 w-10 rounded-[11px]", mark: 24, stroke: 1.9, large: false },
  card: { box: "h-11 w-11 rounded-[12px]", mark: 26, stroke: 1.9, large: true },
  home: { box: "h-14 w-14 rounded-[15px]", mark: 32, stroke: 1.8, large: true },
};

/** The mark on its rounded tile, in the sizes the app uses. */
export function LogoTile({
  size = "sidebar",
  label,
  className = "",
}: {
  size?: TileSize;
  label?: string;
  className?: string;
}) {
  const tile = tiles[size];
  return (
    <span
      className={`flex shrink-0 items-center justify-center border ${tile.box} ${
        tile.large
          ? "border-[var(--tile-large-line)] bg-[var(--tile-large-bg)]"
          : "border-[var(--tile-line)] bg-[var(--tile-bg)]"
      } ${className}`}
    >
      <LogoMark size={tile.mark} strokeWidth={tile.stroke} label={label} />
    </span>
  );
}

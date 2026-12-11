import { ImageResponse } from "next/og";

// The dark theme's logo tile, as in the tab icon drawing.
const TILE = "#0d0d0d";
const TILE_LINE = "rgba(244, 151, 74, 0.28)";
const MARK = "#f4974a";

/**
 * The logo mark as a PNG, for browsers and home screens that do not use the
 * drawn tab icon. `rounded` gives the tile its rounded corners; home screen
 * icons are square, as phones round them themselves.
 */
export function logoImage(size: number, rounded: boolean): ImageResponse {
  const mark = Math.round(size * 0.62);
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: TILE,
        borderRadius: rounded ? size * 0.27 : 0,
        border: rounded ? `${Math.max(1, size / 32)}px solid ${TILE_LINE}` : "none",
      }}
    >
      <svg
        width={mark}
        height={mark}
        viewBox="0 0 24 24"
        fill="none"
        stroke={MARK}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M5.2 12h13.8" />
        <path d="M19 12a7 7 0 1 0-2.05 4.95" />
        <path d="M13.8 17.5l3.15-.55-.55 3.15" />
      </svg>
    </div>,
    { width: size, height: size },
  );
}

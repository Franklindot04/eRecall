// Shared class lists, so buttons and fields look the same everywhere.

const base =
  "inline-flex items-center justify-center gap-1.5 rounded-[10px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 touch:min-h-11";

// The main button is white in the dark theme and near-black in the light one.
export const primaryButton = `${base} bg-send px-3.5 py-2 text-sm text-send-fg hover:opacity-90`;

export const secondaryButton = `${base} border border-line bg-surface-hover px-3 py-1.5 text-sm text-fg hover:bg-surface-active`;

export const ghostButton = `${base} px-2.5 py-1.5 text-sm text-fg-muted hover:bg-surface-hover hover:text-fg`;

export const smallButton = `${base} px-2.5 py-1 text-[13px] text-fg-muted hover:bg-surface-hover hover:text-fg`;

export const dangerButton = `${base} bg-danger-solid px-3 py-1.5 text-sm text-white hover:bg-danger-solid-hover`;

export const iconButton = `${base} h-9 w-9 shrink-0 touch:h-11 touch:w-11 text-fg-muted hover:bg-surface-hover hover:text-fg`;

export const field =
  "w-full rounded-[12px] touch:min-h-11 border border-line bg-surface px-3 py-2 text-sm text-fg placeholder:text-fg-faint focus-visible:border-accent-line disabled:opacity-50";

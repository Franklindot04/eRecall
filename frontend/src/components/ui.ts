// Shared class lists, so buttons and fields look the same everywhere.

const base =
  "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50";

export const primaryButton = `${base} bg-accent px-3.5 py-2 text-sm text-accent-fg hover:bg-accent-hover`;

export const secondaryButton = `${base} border border-line bg-surface px-3 py-1.5 text-sm text-fg hover:bg-surface-hover`;

export const ghostButton = `${base} px-2.5 py-1.5 text-sm text-fg-muted hover:bg-surface-hover hover:text-fg`;

export const smallButton = `${base} px-2.5 py-1 text-[13px] text-fg-muted hover:bg-surface-hover hover:text-fg`;

export const dangerButton = `${base} bg-danger-solid px-3 py-1.5 text-sm text-white hover:bg-danger-solid-hover`;

export const iconButton = `${base} h-9 w-9 shrink-0 text-fg-muted hover:bg-surface-hover hover:text-fg`;

export const field =
  "w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg placeholder:text-fg-faint focus-visible:border-accent-line disabled:opacity-50";

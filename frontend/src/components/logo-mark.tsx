/** The eRecall mark: a ring closing on a dot, in the accent colour. Decorative. */
export function LogoMark({ size = 24, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 ${className}`}
    >
      <rect width="32" height="32" rx="9" fill="var(--accent)" />
      <path
        d="M22.5 16a6.5 6.5 0 1 1-2.2-4.9"
        fill="none"
        stroke="var(--accent-fg)"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <circle cx="22.4" cy="10.6" r="1.9" fill="var(--accent-fg)" />
    </svg>
  );
}

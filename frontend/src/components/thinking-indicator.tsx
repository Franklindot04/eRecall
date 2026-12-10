/** Three soft dots while a reply is on its way. They hold still when motion is reduced. */
export function ThinkingIndicator() {
  return (
    <span role="status" className="inline-flex h-6 items-center gap-1">
      <span className="sr-only">eRecall is thinking</span>
      <span aria-hidden="true" className="thinking-dot h-1.5 w-1.5 rounded-full bg-fg-faint" />
      <span aria-hidden="true" className="thinking-dot h-1.5 w-1.5 rounded-full bg-fg-faint" />
      <span aria-hidden="true" className="thinking-dot h-1.5 w-1.5 rounded-full bg-fg-faint" />
    </span>
  );
}

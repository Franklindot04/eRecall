import { LogoMark } from "@/components/logo-mark";

export const SUGGESTED_PROMPTS: readonly string[] = [
  "Remember that I prefer short, direct answers.",
  "Help me plan my week around my current goals.",
  "Draft a short email to move a meeting to Friday.",
  "What do you remember about me?",
];

/** Shown in an empty draft: what eRecall does and four prompts to start from. */
export function Welcome({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center px-4 py-10 text-center">
      <LogoMark size={40} />
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">How can I help?</h1>
      <p className="mt-2 max-w-md text-[15px] text-fg-muted">
        eRecall remembers what you share across conversations. You can see, edit or delete every
        memory on the Memories page.
      </p>
      <ul aria-label="Suggested prompts" className="mt-8 grid w-full gap-2 sm:grid-cols-2">
        {SUGGESTED_PROMPTS.map((prompt) => (
          <li key={prompt}>
            <button
              type="button"
              onClick={() => onPick(prompt)}
              className="h-full w-full rounded-xl border border-line bg-surface px-4 py-3 text-left text-sm text-fg-muted transition-colors hover:border-line-strong hover:bg-surface-hover hover:text-fg"
            >
              {prompt}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

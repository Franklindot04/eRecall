"use client";

import Link from "next/link";
import { type ReactNode, useSyncExternalStore } from "react";

import { ArrowRightIcon, SparkleIcon } from "@/components/icons";
import { LogoTile } from "@/components/logo-mark";
import { useProfile } from "@/components/profile-context";
import { useShell } from "@/components/shell-context";
import { docsUrl } from "@/lib/docs";
import { type GreetingKind, greetingForVisit, greetingParts } from "@/lib/greeting";

export const SUGGESTED_PROMPTS: readonly string[] = [
  "Remember that I prefer short, direct answers.",
  "Help me plan my week around my current goals.",
  "Draft a short email to move a meeting to Friday.",
  "What do you remember about me?",
];

type HomeCard = {
  title: string;
  text: string;
  href: string;
  /** True for a page of the docs, which opens in a new tab. */
  external?: boolean;
};

export const HOME_CARDS: readonly HomeCard[] = [
  {
    title: "Memories you control",
    text: "See, edit, archive or delete anything eRecall keeps from your conversations.",
    href: "/memories",
  },
  {
    title: "Every-reply preferences",
    text: "Mark a memory, like how short you want answers, to send it with every reply.",
    href: docsUrl("docs/development.md", "memory-retrieval"),
    external: true,
  },
  {
    title: "Drafts ready to copy",
    text: "Ask for an email or a note and get it in a card with its own Copy button.",
    href: docsUrl("frontend/README.md", "draft-cards-and-copy-buttons"),
    external: true,
  },
  {
    title: "Export your memories",
    text: "Download every memory as one JSON file from the Memories page, whenever you like.",
    href: "/memories",
  },
];

function CardLink({ card }: { card: HomeCard }) {
  const content = (
    <>
      Learn more
      <span className="sr-only">
        {" "}
        about {card.title}
        {card.external ? " (opens in a new tab)" : ""}
      </span>
      <ArrowRightIcon size={12} strokeWidth={2.2} />
    </>
  );
  const className =
    "inline-flex items-center gap-[5px] rounded text-[12.5px] leading-4 text-fg hover:text-accent-text touch:min-h-11";
  if (card.external) {
    return (
      <a href={card.href} target="_blank" rel="noopener noreferrer" className={className}>
        {content}
      </a>
    );
  }
  return (
    <Link href={card.href} className={className}>
      {content}
    </Link>
  );
}

function noChange() {
  return () => {};
}

/**
 * The greeting for this visit. It is null while the page is built and before
 * it runs in the browser, since only the browser knows the time of day.
 */
function useVisitGreeting(): GreetingKind | null {
  return useSyncExternalStore<GreetingKind | null>(noChange, greetingForVisit, () => null);
}

/**
 * The first line of the home screen, with the sparkle after it. It fades in
 * once the profile has arrived; until then its line is kept, so nothing moves.
 */
function Greeting() {
  const { name, settled } = useProfile();
  const kind = useVisitGreeting();
  const shown = settled && kind !== null;
  const parts = greetingParts(kind ?? "welcome", shown ? name : null);
  return (
    <span className="home-heading-line greeting" data-shown={shown ? "" : undefined}>
      {parts.before}
      {parts.name !== null && (
        <span className="greeting-name" title={parts.name}>
          {parts.name}
        </span>
      )}
      {parts.after}{" "}
      <SparkleIcon
        size={34}
        className="inline-block h-[0.97em] w-[0.97em] align-[-3px] text-sparkle"
      />
    </span>
  );
}

/** "Add your name", shown under the heading while no name is set. Its line is always kept. */
function AddName() {
  const { name, settled } = useProfile();
  const { openSettingsInSidebar } = useShell();
  return (
    <div className="mt-1.5 flex h-6 items-center tiny:mt-0">
      {settled && name === null && (
        <button
          type="button"
          onClick={() => openSettingsInSidebar("name")}
          className="rounded text-[13px] leading-6 text-fg-faint underline decoration-line underline-offset-4 hover:text-accent-text touch:min-h-11"
        >
          Add your name
        </button>
      )}
    </div>
  );
}

/**
 * The home screen, shown in a new conversation: the logo, the greeting, the
 * message box and four cards about what eRecall does.
 */
export function Welcome({ composer }: { composer: ReactNode }) {
  return (
    // On wide screens the column sits a little left of centre, as in the design.
    <div className="w-full px-4 md:px-6 xl:pr-[69px]">
      <div className="@container mx-auto flex w-full max-w-[761px] flex-col items-center pt-[clamp(8px,7vh,74px)] pb-10">
        <LogoTile size="home" className="tiny:hidden" />
        {/* Two lines from 768 px up: each line keeps together and the size follows the column. */}
        <h1 className="home-heading mt-[19px] text-center tiny:mt-0 leading-[1.37] font-normal tracking-[-0.2px]">
          <Greeting />
          <br />
          <span className="home-heading-line">What should I remember today?</span>
        </h1>
        <AddName />
        <div className="mt-[32px] w-full tiny:mt-2">{composer}</div>
        <h2 className="mt-[50px] self-start px-[18px] text-[clamp(24px,calc(20px+0.85vw),28.5px)] leading-9 font-normal tracking-[-0.1px] text-heading-soft">
          Get to know eRecall
        </h2>
        <ul className="mt-[21px] grid w-full grid-cols-1 gap-x-[15px] gap-y-3 sm:grid-cols-2">
          {HOME_CARDS.map((card) => (
            <li
              key={card.title}
              className="flex min-h-[150px] flex-col rounded-[22px] border border-card-line bg-surface pt-5"
            >
              <div className="px-7">
                <h3 className="text-[18.5px] leading-[22px] font-normal">{card.title}</h3>
                <p className="mt-[7px] text-[14px] leading-5 text-fg-faint">{card.text}</p>
              </div>
              <div className="mx-[14px] mt-auto h-px shrink-0 bg-line" aria-hidden="true" />
              <div className="px-7 pt-3 pb-[14px]">
                <CardLink card={card} />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

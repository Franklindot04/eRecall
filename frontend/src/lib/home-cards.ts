import { signInPath } from "@/lib/auth";
import { docsUrl } from "@/lib/docs";

export type HomeCard = {
  title: string;
  text: string;
  href: string;
  /** True for a page of the docs, which opens in a new tab. */
  external?: boolean;
};

/** The "Get to know eRecall" cards on the home screen. */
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

export type CardLink = { label: string; href: string; external: boolean };

/**
 * The link under a card: "Learn more" for a signed-in user, and for a guest a
 * sign-in link that comes back to home, since these features need an account.
 */
export function cardLink(card: HomeCard, isGuest: boolean): CardLink {
  if (isGuest) {
    return { label: "Sign in to use this", href: signInPath("/"), external: false };
  }
  return { label: "Learn more", href: card.href, external: card.external === true };
}

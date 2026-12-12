import { describe, expect, it } from "vitest";

import { HOME_CARDS, cardLink } from "@/lib/home-cards";

describe("home card links", () => {
  it("keeps Learn more and each card's own link for signed-in users", () => {
    for (const card of HOME_CARDS) {
      expect(cardLink(card, false)).toEqual({
        label: "Learn more",
        href: card.href,
        external: card.external === true,
      });
    }
  });

  it("sends guests to sign in and back home from every card", () => {
    for (const card of HOME_CARDS) {
      expect(cardLink(card, true)).toEqual({
        label: "Sign in to use this",
        href: "/sign-in",
        external: false,
      });
    }
  });

  it("keeps the same four cards for everyone", () => {
    expect(HOME_CARDS.map((card) => card.title)).toEqual([
      "Memories you control",
      "Every-reply preferences",
      "Drafts ready to copy",
      "Export your memories",
    ]);
  });
});

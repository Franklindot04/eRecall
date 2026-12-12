import { afterEach, describe, expect, it } from "vitest";

import {
  FIRST_NAME_MAX,
  firstName,
  greetingForVisit,
  greetingParts,
  greetingText,
  partOfDay,
  pickGreeting,
  resetVisitGreeting,
  showAddName,
} from "@/lib/greeting";

function at(hour: number): () => Date {
  return () => {
    const time = new Date();
    time.setHours(hour, 30, 0, 0);
    return time;
  };
}

describe("partOfDay", () => {
  it("splits the day into morning, afternoon, evening and the small hours", () => {
    expect([4, 5, 11, 12, 17, 18, 23, 0].map(partOfDay)).toEqual([
      null,
      "morning",
      "morning",
      "afternoon",
      "afternoon",
      "evening",
      "evening",
      null,
    ]);
  });
});

describe("pickGreeting", () => {
  it("follows the part of the day most of the time", () => {
    expect(pickGreeting(8, 0)).toBe("morning");
    expect(pickGreeting(14, 0.3)).toBe("afternoon");
    expect(pickGreeting(20, 0.59)).toBe("evening");
  });

  it("otherwise says welcome back or asks where to start", () => {
    expect(pickGreeting(8, 0.7)).toBe("welcome");
    expect(pickGreeting(14, 0.9)).toBe("start");
  });

  it("never wishes a good evening in the small hours", () => {
    expect(pickGreeting(2, 0)).toBe("welcome");
    expect(pickGreeting(2, 0.99)).toBe("start");
  });
});

describe("greetingText", () => {
  it("puts the name in each greeting", () => {
    expect(greetingText("morning", "Sam")).toBe("Good morning, Sam");
    expect(greetingText("afternoon", "Sam")).toBe("Good afternoon, Sam");
    expect(greetingText("evening", "Sam")).toBe("Good evening, Sam");
    expect(greetingText("welcome", "Sam")).toBe("Welcome back, Sam");
    expect(greetingText("start", "Sam")).toBe("Where shall we start, Sam?");
  });

  it("keeps the name apart, so a long one can be shortened on its own", () => {
    expect(greetingParts("start", "Sam")).toEqual({
      before: "Where shall we start, ",
      name: "Sam",
      after: "?",
    });
    expect(greetingParts("evening", null)).toEqual({
      before: "Welcome back",
      name: null,
      after: "",
    });
  });

  it("says welcome back when no name is set", () => {
    expect(greetingText("morning", null)).toBe("Welcome back");
    expect(greetingText("start", null)).toBe("Welcome back");
  });
});

describe("greetingForVisit", () => {
  afterEach(resetVisitGreeting);

  it("reads the clock once and keeps the greeting for the visit", () => {
    const first = greetingForVisit(at(3));
    expect(["welcome", "start"]).toContain(first);
    expect(greetingForVisit(at(9))).toBe(first);
    expect(greetingForVisit(at(15))).toBe(first);
  });

  it("follows the clock on a new visit", () => {
    const morning = greetingForVisit(at(9));
    expect(["morning", "welcome", "start"]).toContain(morning);
    resetVisitGreeting();
    const evening = greetingForVisit(at(21));
    expect(["evening", "welcome", "start"]).toContain(evening);
  });
});

describe("firstName", () => {
  it("keeps a one-word name as it is", () => {
    expect(firstName("Sam")).toBe("Sam");
  });

  it("uses only the first word of several", () => {
    expect(firstName("Sam Example")).toBe("Sam");
    expect(firstName("Robin Lee Example")).toBe("Robin");
  });

  it("trims extra spaces, tabs and line breaks", () => {
    expect(firstName("   Sam    Example  ")).toBe("Sam");
    expect(firstName("\tSam\nExample")).toBe("Sam");
  });

  it("keeps letters with accents", () => {
    expect(firstName("Zoë Example")).toBe("Zoë");
    expect(firstName("Ángel Núñez")).toBe("Ángel");
    // An accent typed as a separate mark is joined to its letter.
    expect(firstName("Rene\u0301 Example")).toBe("Ren\u00e9");
  });

  it("shortens a very long first word with an ellipsis", () => {
    const long = "Bartholomew".repeat(3);
    const shown = firstName(`${long} Example`);
    expect(shown).toBe(`${long.slice(0, FIRST_NAME_MAX - 1)}\u2026`);
    expect(Array.from(shown ?? "")).toHaveLength(FIRST_NAME_MAX);
    const exact = "A".repeat(FIRST_NAME_MAX);
    expect(firstName(exact)).toBe(exact);
    expect(Array.from(firstName("É".repeat(30)) ?? "")).toHaveLength(FIRST_NAME_MAX);
  });

  it("gives null when there is no name", () => {
    expect(firstName(null)).toBeNull();
    expect(firstName(undefined)).toBeNull();
    expect(firstName("")).toBeNull();
    expect(firstName("    ")).toBeNull();
  });

  it("greets with the first name only", () => {
    expect(greetingText("morning", firstName("Sam Example"))).toBe("Good morning, Sam");
    expect(greetingText("start", firstName("  Zoë  Example "))).toBe("Where shall we start, Zoë?");
    expect(greetingText("evening", firstName(""))).toBe("Welcome back");
  });
});

describe("showAddName", () => {
  it("shows only when there is no profile name and no account name", () => {
    expect(showAddName({ name: null, accountName: null, isGuest: false })).toBe(true);
    expect(showAddName({ name: "  ", accountName: "", isGuest: false })).toBe(true);
  });

  it("hides when either name is set", () => {
    expect(showAddName({ name: "Sam Example", accountName: null, isGuest: false })).toBe(false);
    expect(showAddName({ name: null, accountName: "Sam Example", isGuest: false })).toBe(false);
    expect(showAddName({ name: "Sam", accountName: "Sam Example", isGuest: false })).toBe(false);
  });

  it("never shows for guests, who keep their own note", () => {
    expect(showAddName({ name: null, accountName: null, isGuest: true })).toBe(false);
  });
});

import { afterEach, describe, expect, it } from "vitest";

import {
  greetingForVisit,
  greetingParts,
  greetingText,
  partOfDay,
  pickGreeting,
  resetVisitGreeting,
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

/** The first line of the home screen, picked once per visit from the time of day. */

export type GreetingKind = "morning" | "afternoon" | "evening" | "welcome" | "start";

/** The part of the day an hour (0 to 23) falls in, or null in the small hours. */
export function partOfDay(hour: number): "morning" | "afternoon" | "evening" | null {
  if (hour >= 5 && hour < 12) {
    return "morning";
  }
  if (hour >= 12 && hour < 18) {
    return "afternoon";
  }
  if (hour >= 18) {
    return "evening";
  }
  return null;
}

/**
 * Picks a greeting for an hour. `random` is a number from 0 up to 1. Most of
 * the time the greeting follows the part of the day; otherwise, and always in
 * the small hours, it is "Welcome back" or "Where shall we start".
 */
export function pickGreeting(hour: number, random: number): GreetingKind {
  const part = partOfDay(hour);
  if (part !== null && random < 0.6) {
    return part;
  }
  const rest = part === null ? random : (random - 0.6) / 0.4;
  return rest < 0.5 ? "welcome" : "start";
}

/** The greeting in three parts, so the page can shorten a long name on its own. */
export type GreetingParts = { before: string; name: string | null; after: string };

const OPENINGS: Record<GreetingKind, { before: string; after: string }> = {
  morning: { before: "Good morning, ", after: "" },
  afternoon: { before: "Good afternoon, ", after: "" },
  evening: { before: "Good evening, ", after: "" },
  welcome: { before: "Welcome back, ", after: "" },
  start: { before: "Where shall we start, ", after: "?" },
};

/** The greeting's words. Without a name it is always "Welcome back". */
export function greetingParts(kind: GreetingKind, name: string | null): GreetingParts {
  if (name === null) {
    return { before: "Welcome back", name: null, after: "" };
  }
  return { ...OPENINGS[kind], name };
}

export function greetingText(kind: GreetingKind, name: string | null): string {
  const parts = greetingParts(kind, name);
  return `${parts.before}${parts.name ?? ""}${parts.after}`;
}

/** The longest first name the greeting shows, ellipsis included. */
export const FIRST_NAME_MAX = 24;

/**
 * The first word of a name, for the greeting: spaces trimmed, letters with
 * accents kept, and a word longer than FIRST_NAME_MAX characters shortened
 * with an ellipsis. Null when there is no name.
 */
export function firstName(name: string | null | undefined): string | null {
  const word = (name ?? "").normalize("NFC").trim().split(/\s+/u)[0] ?? "";
  if (word === "") {
    return null;
  }
  const characters = Array.from(word);
  if (characters.length <= FIRST_NAME_MAX) {
    return word;
  }
  return `${characters.slice(0, FIRST_NAME_MAX - 1).join("")}\u2026`;
}

/** Whether to offer "Add your name": only with no profile name and no account name. */
export function showAddName(profile: {
  name: string | null;
  accountName: string | null;
  isGuest: boolean;
}): boolean {
  if (profile.isGuest) {
    return false;
  }
  return firstName(profile.name) === null && firstName(profile.accountName) === null;
}

let visitGreeting: GreetingKind | null = null;

/**
 * The greeting for this visit, picked on first use from the computer's clock
 * and kept until the page is reloaded, so it never changes while the page is open.
 */
export function greetingForVisit(now: () => Date = () => new Date()): GreetingKind {
  visitGreeting ??= pickGreeting(now().getHours(), Math.random());
  return visitGreeting;
}

/** Forgets the greeting for this visit. Only the tests use it. */
export function resetVisitGreeting(): void {
  visitGreeting = null;
}

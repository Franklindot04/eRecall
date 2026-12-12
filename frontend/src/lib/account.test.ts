import { describe, expect, it } from "vitest";

import { accountLines } from "@/lib/account";

describe("the account row", () => {
  it("shows the profile name with the email under it", () => {
    expect(
      accountLines({ name: "Sam", accountName: "Sam Example", email: "sam@example.com", isGuest: false }),
    ).toEqual({ first: "Sam", second: "sam@example.com" });
  });

  it("uses the account's name when no name is set", () => {
    expect(
      accountLines({ name: null, accountName: "Sam Example", email: "sam@example.com", isGuest: false }),
    ).toEqual({ first: "Sam Example", second: "sam@example.com" });
  });

  it("shows the email when there is no name at all", () => {
    expect(
      accountLines({ name: null, accountName: null, email: "sam@example.com", isGuest: false }),
    ).toEqual({ first: "sam@example.com", second: "Signed in" });
  });

  it("says Guest for a guest", () => {
    expect(accountLines({ name: null, accountName: null, email: null, isGuest: true })).toEqual({
      first: "Guest",
      second: "Memories are off",
    });
  });
});

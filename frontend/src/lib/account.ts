/** What the account row and the account panel say about who is signed in. */

export type AccountFacts = {
  /** The profile name, set in Settings. */
  name: string | null;
  /** The name the account came with, such as the GitHub name. */
  accountName: string | null;
  email: string | null;
  isGuest: boolean;
};

/**
 * The account row's two lines: the name, or the email when there is no name,
 * and the email under it. A guest is "Guest", with memories off.
 */
export function accountLines(facts: AccountFacts): { first: string; second: string } {
  if (facts.isGuest) {
    return { first: "Guest", second: "Memories are off" };
  }
  const name = facts.name ?? facts.accountName;
  if (name !== null) {
    return { first: name, second: facts.email ?? "Signed in" };
  }
  if (facts.email !== null) {
    // The email is already the first line, so it is not repeated.
    return { first: facts.email, second: "Signed in" };
  }
  return { first: "Add your name", second: "Signed in" };
}

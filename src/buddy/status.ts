// Buddy's state (decision F63): a pure function of facts read fresh on every
// question, with nothing stored. Buddy GEN4 (plan LZD-0033) is a thread of
// the shared T3 Code, whose providers are the Environment's, so he has no
// sign-in of his own and works while that T3 Code's unit runs.
//
//   works    the shared T3 Code's unit is active
//   unknown  it is not (reason `not-running`), or the entry names no Buddy
//            GEN4: no claim either way
//
// Buddy GEN3, whose state came from his own Hermes gateway and its sign-in
// card, is retired: the last of him was removed on 2026-12-08 (plan
// LZD-0033 R9).

export type BuddyState = "works" | "unknown";
/** `not-needed`: Buddy GEN4 has no sign-in of his own; `unknown` where the
 * entry names no Buddy GEN4. */
export type BuddySignInState = "unknown" | "not-needed";

/** What one reading found. */
export type BuddyFacts =
  /** Buddy GEN4: `active` whether the shared T3 Code's unit runs. */
  | Readonly<{ runtime: "shared-t3"; active: boolean }>
  /** No Buddy GEN4 here to read. */
  | Readonly<{ runtime: "unknown" }>;

export type BuddyStatus = Readonly<{
  state: BuddyState;
  reason?: "not-running";
  signIn: Readonly<{ state: BuddySignInState }>;
}>;

export function buddyStatus(facts: BuddyFacts): BuddyStatus {
  if (facts.runtime === "shared-t3")
    return facts.active
      ? { state: "works", signIn: { state: "not-needed" } }
      : {
          state: "unknown",
          reason: "not-running",
          signIn: { state: "not-needed" },
        };
  return { state: "unknown", signIn: { state: "unknown" } };
}

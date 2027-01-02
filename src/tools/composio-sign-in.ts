import type { SignInProbe } from "./catalog";
import { readSignIn, type ToolProcessResult, type ToolSignIn } from "./status";

// Composio's sign-in as its CLI tells it without a terminal (0.4.3, read in
// its source and tried with an invalid key on 2027-01-01; #1946, #187).
// `composio whoami` exits 0 whatever it finds:
// - no key stored: it prints nothing;
// - a key that works: one JSON line with the account's email;
// - a key Composio refuses, and equally a CLI that does not reach Composio:
//   the same JSON line with `"email": null`.
// So a line without an email proves nothing, and `composio orgs list`, which
// fails with Composio's own answer, decides: only its refusal of the key makes
// the sign-in `lapsed`. Anything else is a sign-in not known, never a
// sign-out: what is stored may work again in a moment.

type Run = (
  command: readonly string[],
  timeoutMs: number,
) => Promise<ToolProcessResult>;

/** Composio refusing the stored key, by its error's slug or its message. */
const refusal = /UserApiKey_Unauthorized|Invalid or revoked user API key/i;

/** Whether the command failed because Composio refuses the stored key. */
export function composioRefusesKey(result: ToolProcessResult): boolean {
  return (
    result !== "timeout" &&
    result.exitCode !== 0 &&
    refusal.test(`${result.stdout}\n${result.stderr}`)
  );
}

/** Whether a command that needs a sign-in found no key stored: it then
 * warns on a terminal only, prints nothing and exits 0. */
export function composioHoldsNoKey(result: ToolProcessResult): boolean {
  return (
    result !== "timeout" &&
    result.exitCode === 0 &&
    `${result.stdout}${result.stderr}`.trim() === ""
  );
}

/** Composio's sign-in, `lapsed` where the CLI holds a key Composio refuses. */
export async function composioSignIn(
  run: Run,
  path: string,
  probe: SignInProbe,
  timeoutMs: number,
): Promise<ToolSignIn> {
  const answer = await run([path, ...probe.argv], timeoutMs);
  if (composioHoldsNoKey(answer)) return { state: "signed-out" };
  const signIn = readSignIn(probe, answer);
  if (signIn.state !== "signed-out") return signIn;
  // The words of a CLI that says it: no key, and nothing more to ask.
  if (
    answer !== "timeout" &&
    probe.signedOut !== undefined &&
    new RegExp(probe.signedOut, "i").test(`${answer.stdout}\n${answer.stderr}`)
  )
    return signIn;
  return composioRefusesKey(await run([path, "orgs", "list"], timeoutMs))
    ? { state: "signed-out", lapsed: true }
    : { state: "unknown" };
}

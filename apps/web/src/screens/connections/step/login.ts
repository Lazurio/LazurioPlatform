import {
  type LoginView,
  loginPollGivenUp,
  parseLoginState,
} from "@lazurio/platform/launchpad/tools-view";
import { ask } from "./attempts";

const pollMs = 2_000;
export const installMs = 660_000;
export const wait = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

export type LoginPending = Extract<LoginView, { kind: "pending" }>;

/** Follows a tool's sign-in (`/api/tools/login/*`) to its end. `pending`
 * hears of it on the way; null: the Launchpad says nothing of it any more, or
 * `over` ended the watching. */
export async function followLogin(
  start: Readonly<{ tool: string; phone?: string; sshKey?: true }>,
  pending: (state: LoginPending) => void,
  over: () => boolean,
): Promise<LoginView | null> {
  const { tool } = start;
  let answer = await ask("/api/tools/login/start", start);
  let expiresAt: number | null = null;
  let session: string | null = null;
  while (!over()) {
    const state = parseLoginState(answer);
    if (state?.tool === tool) {
      if (state.kind !== "pending") return state;
      session = state.session;
      expiresAt = Date.parse(state.expiresAt) || null;
      pending(state);
    } else if (session === null || loginPollGivenUp(expiresAt, Date.now()))
      return null;
    await wait(pollMs);
    if (over()) return null;
    answer = await ask("/api/tools/login/poll", { tool, session }).catch(
      () => null,
    );
  }
  return null;
}

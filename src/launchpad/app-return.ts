import { randomBytes } from "node:crypto";
import type { ConnectProgress, ConnectStart } from "../integrations/connect";
import type { DesktopAttempt } from "../integrations/desktop-oauth";
import type { oauthReturnParameters } from "../integrations/executor-client";

// A direct sign-in that Lazurio App carries (#1633). The person signs in in
// their computer's own browser, which does not know the Environment's address
// without a system VPN, so the service returns to a port the app holds on that
// computer and the app hands the answer over its own network.
//
// The page never gets the authorization URL, the port or the answer. It asks
// for a sign-in and gets a handle and an address (`appReturnPath`), and goes to
// that address. Lazurio App stops that navigation, so the page stays, and takes
// the sign-in over with `start` and `finish` from its own process, with the
// session of the very window. Where no app takes it over (one without a signed-in
// account, a browser), the address itself goes on to the service as before.

/** Where the page goes for the app to take a sign-in over. Lazurio App
 * recognizes exactly this path (its `IntegrationSignIn.ts`). */
export const appReturnPath = "/api/integrations/app-return";

/** How long the app has to take a sign-in over: it does so at once, so one
 * nobody took is no sign-in the person could finish. */
export const appReturnClaimMs = 30_000;
/** A sign-in's whole life, and how long how it ended is remembered. */
const lifetimeMs = 10 * 60_000;
const keptMs = 11 * 60_000;

/** Whether a later request comes from the same admitted session, account and
 * Environment (`createHostedTrust().bindIntegration`). */
export type AdmissionCheck = DesktopAttempt["verifyAdmission"];
export type BindAdmission = (
  request: Request,
  subject: string,
) => Promise<AdmissionCheck | null>;

/** Starts the sign-in for an attempt of the app, or `elsewhere`, as for any
 * browser; `undo` takes back what was written for a sign-in that then did not
 * start. */
export type AppSignIn = Readonly<{
  app: string;
  start: (attempt: DesktopAttempt) => Promise<ConnectStart>;
  elsewhere: () => Promise<ConnectStart>;
  undo?: () => Promise<unknown>;
}>;

type Answer = Readonly<
  Partial<Record<(typeof oauthReturnParameters)[number], string>>
>;
type Sessions = Readonly<{
  poll: (id: string) => Promise<ConnectProgress | null>;
  cancel: (
    id: string,
  ) => Promise<ConnectProgress | "cancelled" | "unverified" | null>;
  returned: (
    parameters: Answer,
    stillOffered: undefined,
    desktop: Readonly<{
      session: string;
      attempt: DesktopAttempt;
      request: Pick<Request, "method" | "headers" | "url">;
    }>,
  ) => Promise<Readonly<{ progress: ConnectProgress }> | null>;
}>;

type Handed = {
  readonly signIn: AppSignIn;
  readonly step: boolean;
  readonly created: number;
  readonly controller: AbortController;
  attempt?: DesktopAttempt;
  /** No app took it over: it goes on as in any browser. */
  elsewhere?: true;
  /** The connect session it became. */
  session?: string;
  ended?: ConnectProgress;
};

const cancelled = { kind: "ended", reason: "cancelled" } as const;
const failed = { kind: "ended", reason: "failed" } as const;
const expired = { kind: "ended", reason: "expired" } as const;

export function createAppReturns(
  sessions: Sessions,
  now: () => number = Date.now,
) {
  const handed = new Map<string, Handed>();

  function known(id: string): Handed | undefined {
    const one = handed.get(id);
    if (
      one !== undefined &&
      one.ended === undefined &&
      now() - one.created >=
        (one.attempt || one.elsewhere ? lifetimeMs : appReturnClaimMs)
    )
      end(one, expired);
    return one;
  }
  function end(one: Handed, how: ConnectProgress) {
    one.ended ??= how;
    one.controller.abort();
  }

  return Object.freeze({
    /** A sign-in for the app to take over: what the page is answered. */
    open(signIn: AppSignIn, step: boolean) {
      for (const [id, one] of handed)
        if (now() - one.created >= keptMs) {
          one.controller.abort();
          handed.delete(id);
        }
      const session = randomBytes(16).toString("hex");
      handed.set(session, {
        signIn,
        step,
        created: now(),
        controller: new AbortController(),
      });
      return {
        kind: "authorize",
        session,
        app: signIn.app,
        handOver: `${appReturnPath}?session=${session}`,
      } as const;
    },
    has: (id: string): boolean => handed.has(id),
    /** The app takes a sign-in over: once, with the port it holds and the
     * account it is signed in with. The address and the state to open, or
     * null; a sign-in that did not start has ended. */
    async start(
      id: string,
      port: number,
      verifyAdmission: AdmissionCheck | null,
    ): Promise<Readonly<{ url: string; state: string }> | null> {
      const one = known(id);
      if (one === undefined || one.ended || one.attempt || one.elsewhere)
        return null;
      const attempt: DesktopAttempt = {
        port,
        signal: one.controller.signal,
        verifyAdmission: verifyAdmission ?? (async () => false),
      };
      one.attempt = attempt;
      const result =
        verifyAdmission === null
          ? null
          : await one.signIn.start(attempt).catch(() => null);
      const url =
        result?.kind === "authorize" && "url" in result ? result.url : null;
      const state = url === null ? null : URL.parse(url)?.searchParams;
      if (result?.kind === "authorize") one.session = result.session;
      if (url === null || !state?.get("state")) {
        await one.signIn.undo?.().catch(() => undefined);
        end(one, failed);
        return null;
      }
      // Cancelled while the service was asked.
      if (one.ended) {
        await sessions.cancel(one.session as string);
        return null;
      }
      return { url, state: state.get("state") as string };
    },
    /** What the service answered at the app's port, delivered once. Null
     * where it is no answer of this sign-in, which then still waits. */
    async finish(
      id: string,
      answer: Answer,
      request: Request,
    ): Promise<ConnectProgress | null> {
      const one = known(id);
      if (one?.session === undefined || !one.attempt || one.ended) return null;
      const outcome = await sessions.returned(answer, undefined, {
        session: one.session,
        attempt: one.attempt,
        request,
      });
      return outcome?.progress ?? null;
    },
    async poll(id: string): Promise<ConnectProgress | null> {
      const one = known(id);
      if (one === undefined) return null;
      // The connect session says it first: an answer already handed to
      // Executor may still connect after the sign-in was given up here.
      const own =
        one.session === undefined ? null : await sessions.poll(one.session);
      if (own !== null && (own.kind !== "pending" || !one.ended)) return own;
      return one.ended ?? { kind: "pending" };
    },
    async cancel(id: string): Promise<ConnectProgress | "cancelled" | null> {
      const one = known(id);
      if (one === undefined) return null;
      if (one.session !== undefined) {
        const outcome = await sessions.cancel(one.session);
        if (outcome !== null && outcome !== "unverified") {
          if (outcome === "cancelled") end(one, cancelled);
          return outcome;
        }
      }
      if (one.ended) return one.ended;
      end(one, cancelled);
      return "cancelled";
    },
    /** The page arrived at the address, so no app took the sign-in over: it
     * starts as in any browser, once. Where the person goes on, if anywhere. */
    async arrived(id: string): Promise<Readonly<{
      app: string;
      step: boolean;
      url: string | null;
    }> | null> {
      const one = known(id);
      if (one === undefined) return null;
      const back = { app: one.signIn.app, step: one.step, url: null };
      if (one.ended || one.attempt || one.elsewhere) return back;
      one.elsewhere = true;
      const result = await one.signIn.elsewhere().catch(() => null);
      if (result?.kind === "authorize") one.session = result.session;
      else {
        await one.signIn.undo?.().catch(() => undefined);
        end(one, failed);
      }
      if (one.session !== undefined && one.ended) {
        await sessions.cancel(one.session);
        return back;
      }
      return result?.kind === "authorize" && "url" in result
        ? { ...back, url: result.url }
        : back;
    },
  });
}

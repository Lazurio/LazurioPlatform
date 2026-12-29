import { microsoft365Card } from "@lazurio/platform/integrations/microsoft365-card";
import { stepUrl } from "@lazurio/platform/shell/screen-protocol";

// Pure rules of the step page of Connections (`/step/connections?at=…`): what
// a place asks for, what the Launchpad answered (its routes in
// src/launchpad/integrations-routes.ts) and which word it comes to. The words
// themselves are the components'.

/** One step. `again` signs one account in again, named as the reading names
 * it; `done` is where a service returns the person. */
export type StepPlace =
  | Readonly<{ kind: "connect" | "add" | "done"; app: string }>
  | Readonly<{ kind: "again"; app: string; account: string }>
  | Readonly<{ kind: "composio" }>;

const appPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const accountPattern = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,383}$/;

export function stepPlace(at: string | null): StepPlace | null {
  if (at === "composio") return { kind: "composio" };
  const [kind = "", app = "", ...rest] = (at ?? "").split("/");
  if (!appPattern.test(app)) return null;
  const account = rest.join("/");
  if (kind === "again")
    return accountPattern.test(account) ? { kind, app, account } : null;
  return (kind === "connect" || kind === "add" || kind === "done") &&
    account === ""
    ? { kind, app }
    : null;
}

export function placeText(place: StepPlace): string {
  return place.kind === "composio"
    ? "composio"
    : place.kind === "again"
      ? `again/${place.app}/${place.account}`
      : `${place.kind}/${place.app}`;
}

export const stepHref = (place: StepPlace): string =>
  stepUrl("connections", placeText(place));

/** Whether a further account needs a name to be told from the others.
 * Microsoft 365 names its accounts itself. */
export const needsName = (place: StepPlace): boolean =>
  place.kind === "add" && place.app !== microsoft365Card.id;

/** How a sign-in ended without a connection. `mfa` and `mfa-here`: Microsoft
 * wants a further verification, which the Environment browser can lead the
 * person through (`mfa`) or the next sign-in has to. */
export type Ending =
  | "denied"
  | "failed"
  | "expired"
  | "cancelled"
  | "mfa"
  | "mfa-here";

export type Progress =
  | Readonly<{ kind: "pending" | "connected" }>
  | Readonly<{ kind: "ended"; how: Ending }>
  /** The Launchpad knows no such sign-in: it is long over. */
  | Readonly<{ kind: "gone" }>;

type Data = Readonly<Record<string, unknown>>;
const record = (value: unknown): Data =>
  typeof value === "object" && value !== null ? (value as Data) : {};
const session = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{32}$/.test(value);

/** An answer of a poll or a cancel; null where it says nothing about the
 * sign-in, which then goes on. */
export function readProgress(value: unknown): Progress | null {
  const { kind, reason, retry, denied } = record(value);
  if (kind === "pending" || kind === "connected") return { kind };
  if (kind === "cancelled") return { kind: "ended", how: "cancelled" };
  if (kind === "blocked" && reason === "session-unknown")
    return { kind: "gone" };
  if (kind !== "ended") return null;
  return {
    kind: "ended",
    how:
      reason === "mfa-required"
        ? retry === "environment-browser"
          ? "mfa"
          : "mfa-here"
        : reason === "expired" || reason === "cancelled"
          ? reason
          : denied === true
            ? "denied"
            : "failed",
  };
}

export type Started =
  /** The person signs in at `url`, in this very tab. */
  | Readonly<{ kind: "leave"; session: string; url: string }>
  /** The person signs in in the Environment browser, shown here. */
  | Readonly<{ kind: "view"; session: string; view: string }>
  | Readonly<{ kind: "connected" }>
  | Readonly<{ kind: "refused"; reason: string; provider: unknown }>;

const https = (value: unknown): value is string => {
  try {
    return typeof value === "string" && new URL(value).protocol === "https:";
  } catch {
    return false;
  }
};

/** The answer of a connect. What is no answer of it is a refusal without a
 * reason of its own. */
export function readStarted(value: unknown): Started {
  const answer = record(value);
  if (answer.kind === "connected") return { kind: "connected" };
  if (answer.kind === "authorize" && session(answer.session)) {
    if (https(answer.view))
      return { kind: "view", session: answer.session, view: answer.view };
    if (https(answer.url))
      return { kind: "leave", session: answer.session, url: answer.url };
  }
  return {
    kind: "refused",
    reason: typeof answer.reason === "string" ? answer.reason : "",
    provider: answer.provider,
  };
}

/** A sign-in under way in this browser: which step it is and the handle by
 * which the Launchpad says how it goes. */
export type Attempt = Readonly<{ at: string; session: string }>;

/** The kept attempts by app; what is not one is left out. */
export function readAttempts(
  kept: string | null,
): Readonly<Record<string, Attempt>> {
  let value: unknown;
  try {
    value = JSON.parse(kept ?? "null");
  } catch {
    return {};
  }
  return Object.fromEntries(
    Object.entries(record(value)).flatMap(([app, each]) => {
      const { at, session: handle } = record(each);
      const place = typeof at === "string" ? stepPlace(at) : null;
      return place !== null &&
        place.kind !== "composio" &&
        place.app === app &&
        session(handle)
        ? [[app, { at: at as string, session: handle }]]
        : [];
    }),
  );
}

import { microsoft365Card } from "@lazurio/platform/integrations/microsoft365-card";
import { isApplicationKey } from "@lazurio/platform/launchpad/integrations-view";
import { appCarriesSignIns } from "@lazurio/platform/launchpad/lazurio-app";
import { stepUrl } from "@lazurio/platform/shell/screen-protocol";

// Pure rules of the step page of Connections (`/step/connections?at=…`): what
// a place asks for, what the Launchpad answered (its routes in
// src/launchpad/integrations-routes.ts) and which word it comes to. The words
// themselves are the components'.

/** A step that ends in a sign-in. `again` signs one account in again, named
 * as the reading names it; `done` is where a service returns the person. */
export type SignInPlace =
  | Readonly<{ kind: "connect" | "add" | "done"; app: string }>
  | Readonly<{ kind: "again"; app: string; account: string }>
  | Readonly<{ kind: "server-again"; id: string }>
  /** An Application of the Organization; `account` signs that one in again. */
  | Readonly<{ kind: "application"; id: string; account: string | null }>;

export type StepPlace =
  | SignInPlace
  | Readonly<{ kind: "composio" }>
  | Readonly<{ kind: "tool"; tool: string }>
  /** An own MCP server: a new one, or that one's settings. */
  | Readonly<{ kind: "server"; id: string | null }>
  | Readonly<{
      kind: "leave";
      app: string;
      path: "direct" | "composio";
      account: string;
    }>
  | Readonly<{ kind: "application-leave"; id: string; account: string }>;

const appPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const accountPattern = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,383}$/;
const toolPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function stepPlace(at: string | null): StepPlace | null {
  if (at === null) return null;
  if (at === "composio") return { kind: "composio" };
  if (at === "server") return { kind: "server", id: null };
  const [kind = "", app = "", ...rest] = at.split("/");
  if (!appPattern.test(app)) return null;
  if (rest.length === 0)
    switch (kind) {
      case "connect":
      case "add":
      case "done":
        return { kind, app };
      case "server":
      case "server-again":
        return { kind, id: app };
      case "tool":
        return toolPattern.test(app) ? { kind, tool: app } : null;
      case "application":
        return isApplicationKey(app) ? { kind, id: app, account: null } : null;
      default:
        return null;
    }
  const account = rest.join("/");
  if (kind === "leave") {
    const [path, ...named] = rest;
    const selector = named.join("/");
    return (path === "direct" || path === "composio") &&
      accountPattern.test(selector)
      ? { kind, app, path, account: selector }
      : null;
  }
  if (!accountPattern.test(account)) return null;
  if (kind === "again") return { kind, app, account };
  return (kind === "application" || kind === "application-leave") &&
    isApplicationKey(app) &&
    isApplicationKey(account)
    ? { kind, id: app, account }
    : null;
}

export function placeText(place: StepPlace): string {
  switch (place.kind) {
    case "composio":
      return place.kind;
    case "tool":
      return `tool/${place.tool}`;
    case "again":
      return `again/${place.app}/${place.account}`;
    case "leave":
      return `leave/${place.app}/${place.path}/${place.account}`;
    case "connect":
    case "add":
    case "done":
      return `${place.kind}/${place.app}`;
    default:
      return [place.kind, place.id, "account" in place ? place.account : null]
        .filter((part) => part !== null)
        .join("/");
  }
}

export const stepHref = (place: StepPlace): string =>
  stepUrl("connections", placeText(place));

/** What a sign-in is of: the app, the server or the Application by its id. */
export const subjectOf = (place: SignInPlace): string =>
  "app" in place ? place.app : place.id;

export const isSignIn = (place: StepPlace | null): place is SignInPlace =>
  place !== null &&
  !["composio", "tool", "server", "leave", "application-leave"].includes(
    place.kind,
  );

/** Lazurio App carries a direct sign-in where the page says it is shown by
 * one that can (`src/launchpad/app-return.ts`). */
export const byApp = (userAgent: string): Readonly<{ browser?: "app" }> =>
  appCarriesSignIns(userAgent) ? { browser: "app" } : {};

/** What the Launchpad is asked to start that sign-in. */
export function signInRequest(
  place: SignInPlace,
  name: string,
  inEnvironment: boolean,
  userAgent = "",
): Readonly<{ path: string; body: Readonly<Record<string, unknown>> }> {
  const back = { return: "step" };
  switch (place.kind) {
    case "server-again":
      return {
        path: "/api/integrations/custom/reconnect",
        body: { id: place.id, ...byApp(userAgent), ...back },
      };
    case "application":
      return {
        path: "/api/integrations/applications",
        body: {
          action: "start",
          id: place.id,
          ...(place.account === null ? {} : { account: place.account }),
          ...back,
        },
      };
    default:
      return {
        path: "/api/integrations/connect",
        body: {
          app: place.app,
          ...(name === "" ? {} : { name }),
          ...(place.kind === "again" ? { account: place.account } : {}),
          ...(inEnvironment ? { browser: "environment" } : byApp(userAgent)),
          ...back,
        },
      };
  }
}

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
  | Readonly<{ kind: "pending" }>
  | Readonly<{ kind: "connected" }>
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

/** A sign-in that began, `app` being what the service returns it under. */
export type Begun = Readonly<{ session: string; app: string }> &
  /** The person signs in at `url`, in this very tab. */
  (
    | Readonly<{ kind: "leave"; url: string; setup?: string }>
    /** The person signs in in the Environment browser, shown here. */
    | Readonly<{ kind: "view"; view: string }>
    /** Lazurio App takes the sign-in over at this address and the page stays. */
    | Readonly<{ kind: "app"; handOver: string }>
  );

export type Started =
  | Begun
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
  if (answer.kind === "connected" || answer.kind === "saved")
    return { kind: "connected" };
  if (
    answer.kind === "authorize" &&
    session(answer.session) &&
    typeof answer.app === "string"
  ) {
    const begun = { session: answer.session, app: answer.app };
    if (https(answer.view))
      return { ...begun, kind: "view", view: answer.view };
    if (
      typeof answer.handOver === "string" &&
      answer.handOver.startsWith("/api/integrations/app-return?")
    )
      return { ...begun, kind: "app", handOver: answer.handOver };
    if (https(answer.url))
      return {
        ...begun,
        kind: "leave",
        url: answer.url,
        ...(typeof answer.setup === "string" ? { setup: answer.setup } : {}),
      };
  }
  return {
    kind: "refused",
    reason: typeof answer.reason === "string" ? answer.reason : "",
    provider: answer.provider,
  };
}

/** A sign-in under way in this browser: which step it is and the handle by
 * which the Launchpad says how it goes. */
export type Attempt = Readonly<{
  at: string;
  session: string;
  /** What it is a sign-in to, as the person knows it. */
  name: string;
}>;

/** The kept attempts by what they are of; what is not one is left out. */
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
    Object.entries(record(value)).flatMap(([subject, each]) => {
      const { at, session: handle, name } = record(each);
      const place = typeof at === "string" ? stepPlace(at) : null;
      return isSignIn(place) &&
        subjectOf(place) === subject &&
        typeof name === "string" &&
        session(handle)
        ? [[subject, { at: at as string, session: handle, name }]]
        : [];
    }),
  );
}

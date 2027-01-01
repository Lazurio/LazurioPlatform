import { createHash } from "node:crypto";
import { isAccountSubject, isLazurioUsername } from "../shell/account-identity";
import {
  type AccountApplication,
  dashboardSlug,
  environmentIdOf,
  parseShellAccount,
} from "../shell/contract";
import type { ConnectStart } from "./connect";
import {
  type ExecutorConnection,
  type ExecutorReading,
  isOrganizationApplicationMcp,
} from "./model";

function key(...parts: string[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

type Offer = AccountApplication & { id: string };
/** Each command resolves its selection against the current account again.
 * A display name, a cached list or a browser-supplied URL cannot select a destination. */
export function applicationOffers(
  owner: string,
  document: unknown,
  origin?: string,
  forChat = false,
): Offer[] | null {
  const account = parseShellAccount(document);
  if (!account) return null;
  const login =
    account.identity?.subject ??
    (account.identity?.githubId === undefined
      ? account.operator.login
      : "gh:" + account.identity.githubId);
  const organization = dashboardSlug(owner);
  if (!login || !organization) return null;
  if (forChat) {
    // The local operator or a connection owner cannot identify the person
    // asking. Only the authenticated account relay can supply this binding.
    if (!origin || !account.identity?.subject || !account.applications)
      return null;
    const id = environmentIdOf(origin);
    if (
      !id ||
      !account.environments.some(
        (env) =>
          env.id === id &&
          !env.offline &&
          env.organizations.some((org) => org.toLowerCase() === organization) &&
          (env.apps.apps === origin || env.apps.apps === origin + "/"),
      )
    )
      return null;
  }
  return (account.applications ?? [])
    .filter((app) => app.organization.toLowerCase() === organization)
    .map((app) => ({
      ...app,
      id: key(origin ?? "", login, organization, app.module, app.url),
    }));
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Only an actual get_app_context answer from the selected connection
 * establishes who is using this Application. A gateway refusal cannot
 * distinguish lost membership from a missing scope (#1647). The subject
 * alone identifies the person. The username only labels them: module-kit's
 * AppPerson allows null, and like there an unusable one counts as none. */
export function verifiedContext(
  module: string,
  answer: unknown,
): { subject: string; username: string | null } | null {
  const execution = record(answer);
  const envelope = record(execution.structured);
  const tool = record(envelope.result);
  const result = record(tool.data);
  const context = record(result.structuredContent);
  const { subject, username } = record(context.person);
  if (
    execution.status !== "completed" ||
    execution.isError !== false ||
    envelope.status !== "completed" ||
    tool.ok !== true ||
    result.isError === true ||
    context.module !== module ||
    context.deployment !== "production" ||
    context.channel !== "mcp" ||
    (context.app_role !== "user" && context.app_role !== "admin") ||
    !isAccountSubject(subject)
  )
    return null;
  return { subject, username: isLazurioUsername(username) ? username : null };
}

export type ApplicationCard = Readonly<{
  id: string;
  name: string;
  module: string;
  state: "off" | "pending" | "active" | "expired" | "unknown" | "unsupported";
  session?: string;
  accounts: readonly Readonly<{
    id: string;
    name: string;
    state: "active" | "unknown" | "expired";
  }>[];
}>;

// Starts and removals share a lock with Custom reconnect. A momentary
// lock check can miss a whole write or an OAuth callback between awaits.
// Invalidate overlapping guidance reads without keeping a history of URLs.
export function createApplicationWrites() {
  const locked = new Set<string>();
  let revision = 0;
  let otherWrites = 0;
  return {
    has: (url: string) => locked.has(url),
    add(url: string) {
      revision++;
      locked.add(url);
    },
    delete: (url: string) => locked.delete(url),
    changed() {
      revision++;
    },
    // Custom and direct operations select a server by slug or account,
    // not by URL. Discard readings across them even on a lost response.
    track<Args extends unknown[], Result>(
      write: (...args: Args) => Promise<Result>,
    ) {
      return async (...args: Args) => {
        otherWrites++;
        try {
          return await write(...args);
        } finally {
          otherWrites--;
          revision++;
        }
      };
    },
    revision: () => (otherWrites ? null : revision),
  };
}

type Ports = {
  read: () => Promise<ExecutorReading>;
  probe: (origin: string) => Promise<boolean | null>;
  context: (
    app: Offer,
    connection: ExecutorConnection,
    refresh: boolean,
  ) => Promise<ReturnType<typeof verifiedContext> | "expired">;
  matches: (slug: string, endpoint: string) => Promise<boolean | null>;
  writing: ReturnType<typeof createApplicationWrites>;
  pending: (
    app: Offer,
    slugs: readonly string[],
  ) => { session?: string } | null;
  start: (
    app: Offer,
    slug: string | undefined,
    again: ExecutorConnection | undefined,
  ) => Promise<ConnectStart>;
  remove: (app: Offer, connection: ExecutorConnection) => Promise<void>;
};

export function createApplicationIntegrations(ports: Ports) {
  const { writing } = ports;
  const instance = crypto.randomUUID();
  const generation = new Map<string, string>();
  async function matching(app: Offer, reading: ExecutorReading) {
    if (reading.state !== "ok") return null;
    const candidates = reading.integrations
      .filter(
        (item) => item.kind === "remote" && item.target === app.url + "/mcp",
      )
      .map((item) => item.slug);
    const matches = await Promise.all(
      candidates.map((slug) => ports.matches(slug, app.url + "/mcp")),
    );
    if (matches.includes(null)) return null;
    const slugs = candidates.filter((_, i) => matches[i]);
    return {
      slugs,
      connections: reading.connections.filter((item) =>
        slugs.includes(item.integration),
      ),
    };
  }
  async function inspect(app: Offer, reading: ExecutorReading, refresh = true) {
    const { id, name, module } = app;
    const base = { id, name, module };
    const linked = await matching(app, reading);
    const supported =
      app.mcp !== false && isOrganizationApplicationMcp(app.url + "/mcp");
    const accounts = await Promise.all(
      (linked?.connections ?? []).map(async (connection) => {
        const proof =
          supported && connection.state !== "expired"
            ? await ports.context(app, connection, refresh).catch(() => null)
            : null;
        const identity = proof === "expired" ? null : proof;
        const state: ApplicationCard["accounts"][number]["state"] = identity
          ? "active"
          : connection.state === "expired" || proof === "expired"
            ? "expired"
            : "unknown";
        // Bind a confirmation to the viewer, actual account and connection. A new
        // connection under a reused Executor name invalidates the old selection.
        const selection = key(
          id,
          connection.id,
          generation.get(connection.id) ?? instance,
          identity?.subject ?? "",
          identity?.username ?? "",
          connection.label ?? "",
          state,
        );
        return {
          connection,
          view: {
            id: selection,
            state,
            name:
              identity?.username ??
              connection.label ??
              connection.id.split("/").at(-1) ??
              "",
          },
        };
      }),
    );
    const pending = ports.pending(app, linked?.slugs ?? []);
    const card = (state: ApplicationCard["state"]) => ({
      card: {
        ...base,
        ...pending,
        state,
        accounts: accounts.map((a) => a.view),
      },
      accounts,
      linked,
    });
    if (pending) return card("pending");
    if (!supported) return card("unsupported");
    if (!linked) return card("unknown");
    if (accounts.some((a) => a.view.state === "active")) return card("active");
    if (accounts.some((a) => a.view.state === "unknown"))
      return card("unknown");
    const support = await ports.probe(app.url);
    if (!support) return card(support === null ? "unknown" : "unsupported");
    return card(accounts.length ? "expired" : "off");
  }
  const blocked: ConnectStart = { kind: "blocked", reason: "path-unavailable" };
  return {
    // Check exactly one current offer. Never refresh an integration for a
    // hint, expose account details, or infer "off" from a failed read.
    async guidance(
      readOffers: () => Promise<Offer[] | null>,
      organization: string,
      module: string,
    ) {
      const unknown = { state: "unknown" } as const;
      const offers = await readOffers();
      if (!offers) return unknown;
      const app = offers.find(
        (item) =>
          item.organization.toLowerCase() === organization &&
          item.module === module,
      );
      if (!app) return { state: "unavailable" } as const;
      if (writing.has(app.url)) return unknown;
      const revision = writing.revision();
      if (revision === null) return unknown;
      const { card, linked } = await inspect(app, await ports.read(), false);
      const current = (await readOffers())?.find((item) => item.id === app.id);
      if (
        !current ||
        current.mcp !== app.mcp ||
        revision !== writing.revision() ||
        // Waiting can end by timeout alone, without a callback or a poll.
        (card.state === "pending" && !ports.pending(app, linked?.slugs ?? []))
      )
        return unknown;
      if (card.state === "off" || card.state === "expired")
        return { state: card.state, id: card.id };
      return { state: card.state };
    },
    async list(offers: readonly Offer[]): Promise<ApplicationCard[]> {
      if (offers.length === 0) return [];
      const reading = await ports.read();
      return Promise.all(
        offers.map(async (app) => (await inspect(app, reading)).card),
      );
    },
    async start(app: Offer, selection?: string): Promise<ConnectStart> {
      if (writing.has(app.url)) return blocked;
      writing.add(app.url);
      try {
        const { linked, card, accounts } = await inspect(
          app,
          await ports.read(),
        );
        if (!linked || card.state === "pending" || card.state === "unsupported")
          return blocked;
        const retry = accounts.find(
          (a) => a.view.id === selection && a.view.state === "expired",
        )?.connection;
        if (selection === undefined ? card.state !== "off" : !retry)
          return blocked;
        if (retry && !(await ports.probe(app.url))) return blocked;
        return await ports.start(
          app,
          retry?.integration ?? linked.slugs[0],
          retry,
        );
      } finally {
        writing.delete(app.url);
      }
    },
    async remove(app: Offer, selection: string) {
      if (writing.has(app.url)) return false;
      writing.add(app.url);
      try {
        const { accounts, card } = await inspect(app, await ports.read());
        const target = accounts.find(
          (a) => a.view.id === selection,
        )?.connection;
        if (!target || card.state === "pending") return false;
        // A lost response is ambiguous. Read back once, never replay the write.
        try {
          await ports.remove(app, target);
        } catch {}
        const fresh = await ports.read();
        if (
          fresh.state !== "ok" ||
          fresh.connections.some((c) => c.id === target.id)
        )
          return false;
        generation.set(target.id, crypto.randomUUID());
        return true;
      } finally {
        writing.delete(app.url);
      }
    },
  };
}

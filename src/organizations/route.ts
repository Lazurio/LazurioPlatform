import type { ContentGitHub } from "../content/github";
import { contentLockDirectory, processGitHubHost } from "../content/host";
import { sameRepository } from "../content/model";
import { matchesIds, pinnedDeclaration } from "../content/organization-root";
import { verifyOrganizationRole } from "../content/role";
import {
  readWorkDirectory,
  synchronizedPin,
  workRoot,
} from "../content/work-directory";
import {
  assignedEnvironments,
  isEnvironmentId,
  type MachineBinding,
} from "../folder/machine-binding";
import { visitorPreset } from "../folder/presets";
import { machineBinding, ownerOrganizationKey } from "../machine/binding";
import { bindMachineOperator, readMachineContext } from "../machine/context";
import { trustedInstallBase } from "../machine/installed-product";
import { readLinuxOperator } from "../machine/operator";
import { parseUniqueJson } from "../providers/unique-json";
import {
  type AccessServiceLocation,
  accessServiceOf,
  askT3LinkSources,
  askTargets,
  type T3LinkSourcesAnswer,
  type TargetsAnswer,
  utcInstant,
} from "../ssh-access/access-service";
import { activeT3Link } from "../t3-links/active";
import {
  liveTargetsForSource,
  type RecordedLink,
  readT3LinksState,
  t3LinkOrigin,
  t3LinkRole,
} from "../t3-links/links";
import { linkedEnvironmentsOn } from "../t3-links/settings";

export const routeHelp = `organization target <Organization> [--environment <id>] [--json]
  On a Personal Environment, check one assigned, reachable Work Environment
  by Organization key. Narrow to an exact assigned Environment if needed.
  Return its linked T3 environmentId only.
organization directory <Organization> [--json]
  Inside the assigned Work Environment, verify access and local AGENTS.md.
  Return only the checkout name under organizations/.
organization instructions <Organization> --json
  Only in Work, consume the verified directory and local rules together.
  Keep this response in Work. No command changes links or grants access.`;

type Context = Readonly<{
  machine: MachineBinding;
  generation: number | null;
  authSourced?: boolean;
  organizationKey?: string | undefined;
  folder: string;
  lockDirectory: string;
}>;
type WorkHost = Readonly<{
  context(): Promise<Context>;
  github: Pick<
    ContentGitHub,
    "viewer" | "membership" | "repository" | "declaration"
  >;
  sources(location: AccessServiceLocation): Promise<T3LinkSourcesAnswer>;
}>;
type SourceHost = Readonly<{
  context(): Promise<Context>;
  targets(location: AccessServiceLocation): Promise<TargetsAnswer>;
  linked(environment: string): Promise<RecordedLink | null>;
  active(origin: string, recorded: RecordedLink): Promise<number | null>;
  probe(origin: string): Promise<string | null>;
}>;

async function liveHost() {
  const operator = await readLinuxOperator();
  const home = operator.homedir;
  const { github } = processGitHubHost({
    env: { PATH: process.env.PATH, HOME: home },
    platform: operator.platform,
  });
  return {
    github,
    async context() {
      const { context, digest, generation, authSourced } =
        await readMachineContext();
      const folder = bindMachineOperator(context, operator);
      return {
        machine: machineBinding(context, digest),
        generation,
        authSourced,
        organizationKey: ownerOrganizationKey(context),
        folder,
        lockDirectory: contentLockDirectory(trustedInstallBase(home)),
      };
    },
    targets: (location: AccessServiceLocation) =>
      askTargets(location, Date.now),
    sources: (location: AccessServiceLocation) =>
      askT3LinkSources(location, Date.now),
    async linked(environment: string) {
      if ((await linkedEnvironmentsOn(home)) !== true) return null;
      const found = await readT3LinksState(home, operator.uid);
      if (
        found.kind !== "recorded" ||
        found.state.pending[environment] ||
        found.state.attempts[environment]
      )
        return null;
      return found.state.links[environment] ?? null;
    },
    active: (origin: string, recorded: RecordedLink) =>
      activeT3Link(home, origin, recorded),
    probe: probeEnvironment,
  };
}

// The existing public discovery document, without credentials or pairing.
export async function probeEnvironment(
  origin: string,
  request: (url: string, options: RequestInit) => Promise<Response> = fetch,
) {
  const response = await request(`${origin}/.well-known/t3/environment`, {
    method: "GET",
    redirect: "error",
    credentials: "omit",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok || !response.body) return null;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  try {
    let length = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      length += part.value.byteLength;
      if (length > 65536) return null;
      chunks.push(part.value);
    }
    const value = parseUniqueJson(
      new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
    ) as {
      environmentId?: unknown;
      lazurioEnvironmentTier?: unknown;
      capabilities?: { linkFence?: unknown; mcpModeLimitHeader?: unknown };
    };
    // T3 permits older peers without a tier during rolling upgrades, but
    // both guarantees are mandatory even on an already paired connection.
    return typeof value?.environmentId === "string" &&
      (value.lazurioEnvironmentTier === undefined ||
        value.lazurioEnvironmentTier === "work") &&
      value.capabilities?.linkFence === true &&
      value.capabilities.mcpModeLimitHeader === true
      ? value.environmentId
      : null;
  } finally {
    await reader.cancel();
  }
}

// The key is one component of an Environment ID, not a forge login.
const validKey = (value: string) =>
  /^[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*$/.test(value) && value.length <= 94;

type Failure =
  | "unverified-assignment"
  | "unavailable"
  | "access-unverified"
  | "rules-unavailable";
class Refused extends Error {
  constructor(readonly reason: Failure) {
    super(reason);
  }
}
function stop(reason: Failure): never {
  throw new Refused(reason);
}

async function assignedTarget(
  key: string,
  host: SourceHost,
  exact: string | undefined,
) {
  const { machine, generation, authSourced } = await host.context();
  if (machine.kind !== "personal-vm" || visitorPreset(machine))
    stop("unverified-assignment");
  const location = accessServiceOf(machine);
  const matches = (environment: string) =>
    environment.split(".")[1] === key &&
    (exact === undefined || environment === exact);
  if (!location) {
    if (
      machine.accessService !== undefined ||
      authSourced !== false ||
      generation !== null ||
      machine.owner.kind !== "principal"
    )
      stop("unverified-assignment");
    const role = t3LinkRole(machine);
    if (role.kind !== "source") stop("unverified-assignment");
    const choices = role.targets.filter((t) => matches(t.environment));
    const peer = choices[0];
    if (choices.length !== 1 || !peer) stop("unverified-assignment");
    const target = assignedEnvironments(machine).find(
      (t) => t.environment === peer.environment,
    );
    const entries = machine.relationships?.peers.filter(
      (t) => t.environment === peer.environment,
    );
    const entry = entries?.[0];
    const origin = t3LinkOrigin(peer.environment);
    if (
      !target ||
      !origin ||
      entries?.length !== 1 ||
      entry?.kind !== "workspace-vm" ||
      entry.zone !== "work" ||
      entry.ssh?.direction !== "outbound" ||
      !target.hostKeys.length
    )
      stop("unverified-assignment");
    return { machine, generation, target, origin, until: Infinity };
  }
  // An explicitly configured service always supersedes the peer list.
  const current = await host.targets(location);
  if (current.kind !== "answered")
    stop(
      current.kind === "not-recognized"
        ? "unverified-assignment"
        : "unavailable",
    );
  const peers = liveTargetsForSource(machine, current.targets).filter((peer) =>
    matches(peer.environment),
  );
  const peer = peers[0];
  if (!peer || peers.length !== 1) stop("unverified-assignment");
  const candidates = current.targets.filter(
    (item) => item.environment === peer.environment,
  );
  const target = candidates[0];
  const origin = t3LinkOrigin(peer.environment);
  if (!target || candidates.length !== 1 || !origin)
    stop("unverified-assignment");
  const until = utcInstant(target.validUntil) ?? 0;
  if (until <= Date.now()) stop("unverified-assignment");
  return { machine, generation, target, origin, until };
}

async function personalTarget(
  key: string,
  host: SourceHost,
  exact: string | undefined,
) {
  const before = await assignedTarget(key, host, exact);
  const { target, origin } = before;
  const link = await host.linked(target.environment);
  if (!link) stop("unavailable");
  // T3 extends an active row without rewriting Lazurio's original record.
  const expiry = await host.active(origin, link);
  if (
    !expiry ||
    expiry <= Date.now() ||
    (await host.probe(origin)) !== link.peerEnvironmentId
  )
    stop("unavailable");
  const after = await assignedTarget(key, host, exact);
  const current = await host.linked(target.environment);
  if (
    after.machine.contextDigest !== before.machine.contextDigest ||
    after.generation !== before.generation ||
    after.target.environment !== target.environment ||
    after.target.host !== target.host ||
    after.target.user !== target.user ||
    JSON.stringify(after.target.hostKeys) !== JSON.stringify(target.hostKeys) ||
    current?.peerEnvironmentId !== link.peerEnvironmentId ||
    current.linkedAt !== link.linkedAt ||
    current.expiresAt !== link.expiresAt
  )
    stop("unverified-assignment");
  const renewed = await host.active(origin, current);
  if (!renewed || renewed < expiry || renewed <= Date.now())
    stop("unavailable");
  if (Math.min(before.until, after.until) <= Date.now())
    stop("unverified-assignment");
  return { environmentId: link.peerEnvironmentId };
}

// This operation runs at the destination. Never accept a source-supplied
// Folder, account, permission, path or receipt as evidence.
async function assignment(requested: string, host: WorkHost) {
  const place = await host.context();
  const { machine, generation } = place;
  const work = workRoot(machine);
  const location = accessServiceOf(machine);
  const key = (place.organizationKey ?? work?.login)?.toLowerCase();
  if (!work || key !== requested.toLowerCase()) stop("unverified-assignment");
  if (!location) {
    if (!work.inbound || place.authSourced !== false || generation !== null)
      stop("unverified-assignment");
    return {
      place,
      work,
      identity: JSON.stringify(["handover", work.inbound]),
      until: Infinity,
    };
  }
  const { githubId } = work;
  const answer = await host.sources(location);
  if (answer.kind !== "answered")
    stop(
      answer.kind === "not-recognized"
        ? "unverified-assignment"
        : "unavailable",
    );
  const { target, sources } = answer;
  const source = sources[0];
  if (
    target.kind !== "work" ||
    target.machine !== machine.name ||
    target.organization.toLowerCase() !== key ||
    target.assignmentGeneration !== generation ||
    sources.length !== 1 ||
    !source ||
    source.sourceKind !== "personal" ||
    source.sourceGithubId !== githubId ||
    (utcInstant(source.validUntil) ?? 0) <= Date.now()
  )
    stop("unverified-assignment");
  return {
    place,
    work,
    identity: JSON.stringify([
      "service",
      target.nodeId,
      source.sourceNodeId,
      source.sourceEnvironment,
      source.assignmentGeneration,
    ]),
    until: utcInstant(source.validUntil) ?? 0,
  };
}

async function verifyViewer(host: WorkHost, githubId: number) {
  const who = await host.github.viewer();
  if (who.kind !== "signed-in")
    stop(who.kind === "unavailable" ? "unavailable" : "access-unverified");
  if (who.viewer.databaseId !== githubId) stop("access-unverified");
}

/** The local handoff consumer receives the checked bytes in memory. The
 * directory command below exposes only the relative directory. */
export async function workInstructions(key: string, provided?: WorkHost) {
  if (!validKey(key)) stop("unverified-assignment");
  try {
    return await checkedInstructions(key, provided ?? (await liveHost()));
  } catch (error) {
    if (error instanceof Refused) throw error;
    return stop("unavailable");
  }
}

async function checkedInstructions(key: string, host: WorkHost) {
  const { place, work, identity, until } = await assignment(key, host);
  const { githubId } = work;
  await verifyViewer(host, githubId);
  const pin = work.pin ?? (await synchronizedPin(place).catch(() => null));
  if (!pin) stop("rules-unavailable");
  const [, name] = pin.repository.split("/");
  if (!name) stop("access-unverified");
  const repo = await host.github.repository(work.login, name);
  if (repo.kind !== "observed")
    stop(repo.kind === "unavailable" ? "unavailable" : "access-unverified");
  const live = repo.repository;
  if (
    live.archived ||
    !live.readable ||
    !matchesIds(pin, live) ||
    !sameRepository(live.fullName, pin.repository) ||
    live.owner.login.toLowerCase() !== work.login
  )
    stop("access-unverified");
  const membership = await host.github.membership(work.login);
  if (membership.kind === "unavailable") stop("unavailable");
  if (
    verifyOrganizationRole({
      requested: "module-reader",
      membership,
      rootPermission: live.permission,
    }).kind !== "verified"
  )
    stop("access-unverified");
  if (!work.pin) {
    const published = await host.github.declaration(work.login, name);
    if (published.kind === "unavailable") stop("unavailable");
    const declared =
      published.kind === "file" && pinnedDeclaration(published.value, pin);
    if (!declared || !sameRepository(declared, pin.repository))
      stop("access-unverified");
  }
  // Network checks can outlive an assignment. A recorded or expired
  // source is never enough, even when GitHub still answers for this person.
  await verifyViewer(host, githubId);
  const after = await assignment(key, host);
  if (
    after.place.generation !== place.generation ||
    after.place.machine.contextDigest !== place.machine.contextDigest ||
    after.work.githubId !== githubId ||
    after.identity !== identity ||
    Math.min(until, after.until) <= Date.now()
  )
    stop("unverified-assignment");
  const rules = await readWorkDirectory(place, pin).catch(() => null);
  if (!rules) stop("rules-unavailable");
  // A static handover has no lease. Check its custody and bytes again
  // after reading local files, before returning their contents.
  if (work.inbound) {
    const final = await host.context();
    if (
      final.authSourced !== false ||
      final.generation !== null ||
      final.machine.contextDigest !== place.machine.contextDigest
    )
      stop("unverified-assignment");
  }
  if (Math.min(until, after.until) <= Date.now()) stop("unverified-assignment");
  return rules;
}

export async function runOrganizationRoute(
  args: readonly string[],
  provided?: WorkHost | SourceHost,
) {
  const [, verb, name] = args;
  const narrow = verb === "target" && args[3] === "--environment";
  const exact = narrow ? args[4] : undefined;
  const end = narrow ? 5 : 3;
  const format = args[end];
  if (
    args[0] !== "organization" ||
    (verb !== "directory" && verb !== "target" && verb !== "instructions") ||
    (verb === "instructions" && format !== "--json") ||
    !name ||
    !validKey(name) ||
    (narrow && !isEnvironmentId(exact)) ||
    !(args.length === end || (args.length === end + 1 && format === "--json"))
  )
    return { code: 2, stdout: "", stderr: "invalid-target" };
  try {
    const host = provided ?? (await liveHost());
    const key = name.toLowerCase();
    const result =
      verb === "target" && "targets" in host
        ? await personalTarget(key, host, exact)
        : verb === "directory" && "sources" in host
          ? { directory: (await workInstructions(key, host)).directory }
          : verb === "instructions" && "sources" in host
            ? await workInstructions(key, host)
            : stop("unverified-assignment");
    return {
      code: 0,
      stdout: format
        ? JSON.stringify(result)
        : (Object.values(result)[0] as string),
      stderr: "",
    };
  } catch (error) {
    return {
      code: 1,
      stdout: "",
      stderr: error instanceof Refused ? error.reason : "unavailable",
    };
  }
}

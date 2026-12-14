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
import { machineBinding } from "../machine/binding";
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

export const routeHelp = `organization target <machine.zone | zone> [--environment <id>] [--json]
  In Personal, check one assigned Work Environment. Use its exact network ID
  or a unique runtime zone. Only a zone can be narrowed with --environment.
  Return the linked T3 environmentId only. Send the network ID with the task.
organization directory <machine.zone | zone> [--json]
  In Work, verify this destination, access and local AGENTS.md.
  Return only the checkout name under organizations/.
organization instructions <machine.zone | zone> --json
  Only in Work, consume the verified directory and local rules together.
  Keep this response in Work. No command changes links or grants access.`;

type Context = Readonly<{
  machine: MachineBinding;
  generation: number | null;
  authSourced?: boolean;
  machineId?: string | undefined;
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
        machineId: context.machine.id,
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
      capabilities?: {
        linkFence?: unknown;
        mcpModeLimitHeader?: unknown;
        linkClientPairing?: unknown;
        peerLinkPairingCodes?: unknown;
      };
    };
    // Older T3 versions can omit the tier and pairing flags. Current T3
    // also omits the tier when it cannot classify the target, but marks
    // both inbound capabilities false and rejects even existing sessions.
    const caps = value?.capabilities;
    return typeof value?.environmentId === "string" &&
      (value.lazurioEnvironmentTier === undefined ||
        value.lazurioEnvironmentTier === "work") &&
      caps?.linkFence === true &&
      caps.mcpModeLimitHeader === true &&
      (caps.linkClientPairing === undefined ||
        caps.linkClientPairing === true) &&
      (caps.peerLinkPairingCodes === undefined ||
        caps.peerLinkPairingCodes === true)
      ? value.environmentId
      : null;
  } finally {
    await reader.cancel();
  }
}

// The handover names a Work machine as <zone>-<machine>. Never split
// that string on hyphens: both components may contain them. The canonical
// network ID uses a dot and the machine name is independently declared.
type Destination = Readonly<{ zone: string; exact?: string }>;
function destination(value: string, narrow?: string): Destination | null {
  const full = value.includes(".");
  if ((full && narrow !== undefined) || !/^[A-Za-z0-9.-]+$/.test(value))
    return null;
  const exact = full ? value : narrow;
  const zone = full ? value.split(".")[1] : value.toLowerCase();
  if (!zone || zone.length > 63 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(zone))
    return null;
  if (exact === undefined) return { zone };
  if (
    !isEnvironmentId(exact) ||
    !/^[a-z][a-z0-9-]{0,31}$/.test(exact.split(".")[0] ?? "") ||
    exact.split(".")[1] !== zone
  )
    return null;
  return { zone, exact };
}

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

async function assignedTarget({ zone, exact }: Destination, host: SourceHost) {
  const { machine, generation, authSourced } = await host.context();
  if (machine.kind !== "personal-vm" || visitorPreset(machine))
    stop("unverified-assignment");
  const location = accessServiceOf(machine);
  const matches = (environment: string) =>
    environment.split(".")[1] === zone &&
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
    if (choices.length !== 1 || !peer || !destination(peer.environment)?.exact)
      stop("unverified-assignment");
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
      entry.https.some(
        (host) => host.startsWith("t3code.") && `https://${host}` !== origin,
      ) ||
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
  if (!peer || peers.length !== 1 || !destination(peer.environment)?.exact)
    stop("unverified-assignment");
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

async function personalTarget(request: Destination, host: SourceHost) {
  const before = await assignedTarget(request, host);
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
  const after = await assignedTarget(request, host);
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
async function assignment({ zone, exact }: Destination, host: WorkHost) {
  const place = await host.context();
  const { machine, generation } = place;
  const work = workRoot(machine);
  const location = accessServiceOf(machine);
  const environment = `${machine.name}.${zone}`;
  if (
    !work ||
    place.machineId !== `${zone}-${machine.name}` ||
    destination(environment)?.exact !== environment ||
    (exact !== undefined && exact !== environment) ||
    (machine.entry && machine.entry.t3codeOrigin !== t3LinkOrigin(environment))
  )
    stop("unverified-assignment");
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
    target.organization !== zone ||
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
export async function workInstructions(value: string, provided?: WorkHost) {
  const request = destination(value);
  if (!request) stop("unverified-assignment");
  try {
    return await checkedInstructions(request, provided ?? (await liveHost()));
  } catch (error) {
    if (error instanceof Refused) throw error;
    return stop("unavailable");
  }
}

async function checkedInstructions(request: Destination, host: WorkHost) {
  const { place, work, identity, until } = await assignment(request, host);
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
  const after = await assignment(request, host);
  if (
    after.place.generation !== place.generation ||
    after.place.machineId !== place.machineId ||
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
      final.machineId !== place.machineId ||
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
  const request = name && destination(name, exact);
  const end = narrow ? 5 : 3;
  const format = args[end];
  if (
    args[0] !== "organization" ||
    (verb !== "directory" && verb !== "target" && verb !== "instructions") ||
    (verb === "instructions" && format !== "--json") ||
    !name ||
    !request ||
    (narrow && !exact) ||
    !(args.length === end || (args.length === end + 1 && format === "--json"))
  )
    return { code: 2, stdout: "", stderr: "invalid-target" };
  try {
    const host = provided ?? (await liveHost());
    const result =
      verb === "target" && "targets" in host
        ? await personalTarget(request, host)
        : verb === "directory" && "sources" in host
          ? { directory: (await checkedInstructions(request, host)).directory }
          : verb === "instructions" && "sources" in host
            ? await checkedInstructions(request, host)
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

import { isAbsolute, posix } from "node:path";
import {
  isEntryPort,
  isHttpsOrigin,
  isModuleOriginTemplate,
} from "../launchpad/hosted-entry";
import { type HostedEntry, parseHostedEntry } from "../launchpad/hosted-trust";
import {
  type EntryAudience,
  isEntryAudience,
} from "../launchpad/public-environment";
import { environmentIdOf, isShellBuddyOrigin } from "../shell/contract";
import { ownDataValue, stateFields } from "./state-fields";

// The handover part of a hosted Folder: a projection of the root-issued
// handover recorded at initialization. It is shown, never edited by the
// Operator; the profile change flow carries it forward unchanged. Its
// identity (machineIdentity) is immutable; the rest follows the current
// handover through `machine folder-refresh`. A workstation Folder has none.
// Nothing here is a grant: owner, assignment, host and peers describe context
// only. Optional handover fields stay absent in the binding (never `null`) so
// that a Folder adopted from an older handover still matches it byte for byte.

// The assignment of an Organization work VM, copied by Machines from the owner
// Deployment Repo (schema v0.12.61) and never inferred. It is the one fact the
// Organization presets differ on. `automation` is an Autonomous Environment
// (decisions 0169 and 0207): the work VM of an agent the Organization entrusted
// with work, its Henry for example, with the one responsible operator (an
// Organization Owner or Organization Admin) named exactly like `operator`; the
// handover carries it since Machines #277. `services` is
// the binding for Server services (0209). Only Organization Admins enter
// (0228). Like `team`, it names nobody. Any other kind fails closed.
// A free work Environment's operator (0216) is named by their Lazurio account
// (`MachineAccount`), which needs no GitHub account (root decision 0192).
export type MachineAssignment =
  | Readonly<{
      kind: "operator" | "automation";
      githubLogin: string;
      githubId: number;
    }>
  | Readonly<{ kind: "operator"; account: MachineAccount }>
  | Readonly<{ kind: "team" | "services" }>;

/** The guard of every match on an assignment's kind: each match handles every
 * kind and passes what is left here, which only `never` may be, so a kind
 * added to `MachineAssignment` fails to compile wherever it is not handled.
 * At run time it refuses, without echoing the value (it may name a person). */
export function unknownAssignment(_assignment: never): never {
  throw new Error("Invalid Machine assignment");
}

/** The person an assignment names, with their immutable GitHub id: the
 * assigned operator, or the responsible operator of a Henry
 * Environment; a free work Environment's operator only by the GitHub
 * account the receipt verified for them, if any. A Team Environment and
 * Server services name nobody, and neither does a handover
 * without an assignment. */
export function assignedPerson(
  assignment: MachineAssignment | undefined,
): Readonly<{ githubLogin: string; githubId: number }> | null {
  if (assignment === undefined) return null;
  switch (assignment.kind) {
    case "operator":
    case "automation":
      if (!("account" in assignment)) return assignment;
      return assignment.account.github === null
        ? null
        : Object.freeze({
            githubLogin: assignment.account.github.login,
            githubId: assignment.account.github.id,
          });
    case "team":
    case "services":
      return null;
    default:
      return unknownAssignment(assignment);
  }
}

/** The existing binding for Server services. They belong to the server
 * and take no Environment slot (0207, 0209). */
export const isServerServices = (
  machine: Readonly<{ owner: MachineOwner }> | null | undefined,
): boolean =>
  machine?.owner.kind === "organization" &&
  machine.owner.assignment?.kind === "services";

// A GitHub account as a binding records it: the lowercase login and the
// immutable id.
export type MachineGithubAccount = Readonly<{ login: string; id: number }>;
// The person Lazurio Auth names on a free Environment (root decision 0216),
// as the Platform resolves them from its assignment receipt
// (src/machine/assignment.ts); no handover the Machines write carries it.
// `username` is the frozen Lazurio username (root decision 0203): chosen, or
// the GitHub login of the first sign-in, and kept through a later rename,
// relink or unlink, so it is never taken for a GitHub login. `subject` is
// the Lazurio Auth subject, the identity of root decision 0192. `github` is
// a GitHub account only as the receipt verifies it, otherwise null.
export type MachineAccount = Readonly<{
  username: string;
  subject: string;
  github: MachineGithubAccount | null;
}>;

// `principal` is a personal Machine's owner as a handover declares it;
// `account` the owner of a free personal Environment from its first
// assignment on, for good: the first assignee's Lazurio account.
export type MachineOwner =
  | Readonly<{ kind: "principal"; githubLogin: string; githubId: number }>
  | Readonly<{ kind: "account" } & MachineAccount>
  | Readonly<{
      kind: "organization";
      organization: string;
      team: string | null;
      assignment?: MachineAssignment;
      /** The GitHub Organization's immutable id, where the handover names it
       * (`owner.organization_id`). Not part of the Machine's identity: a
       * refresh records it, and it is what proves a renamed Organization is
       * the same one (`ownerOrganizationCorrection`, #1281). */
      organizationId?: number;
      rootRepository?: Readonly<{ locator: string; repositoryId: number }>;
    }>;

// This Machine's tailnet peers from its own point of view, as Machines derives
// them from the home Conglomerate Host grants: names and public identity only,
// no node ids, machine keys, addresses, private keys or credentials. Rendered
// only when present; Headscale enforces it.
//
// A peer whose edge a rule opens, not a reviewed device grant, says so (root
// decision 0192, addendum of 2026-10-26; Machines #948): a work VM of an
// Organization assigned to this personal Machine's owner carries `access:
// "assigned"`, its Environment id `environment` (`<machine>.<organization>`)
// and, on its outbound SSH link under a named account, the host keys
// `hostKeys` from the Organization's records (the handover's `host_keys`).
// The three come together or not at all, and absent they stay absent, so a
// peer recorded without them keeps its bytes. They are context, not
// authority: recorded and carried forward exactly. A personal Machine's
// Folder names its assigned peers to its agents and the Platform writes the
// person's SSH config for them (`assignedEnvironments`); nothing else uses
// them.
export type MachineZone = "personal" | "work";
export type MachinePeerHostKey = Readonly<{ type: "ssh-ed25519"; key: string }>;
export type MachinePeer = Readonly<{
  name: string;
  kind: "personal-vm" | "workspace-vm" | "client-device" | "conglomerate-host";
  zone: MachineZone | null;
  organization: string | null;
  environment?: string;
  access?: "assigned";
  ssh: Readonly<{
    host: string;
    user: string | null;
    direction: "outbound" | "inbound" | "both";
    hostKeys?: readonly MachinePeerHostKey[];
  }> | null;
  https: readonly string[];
}>;
export type MachineRelationships = Readonly<{
  zone: MachineZone;
  peers: readonly MachinePeer[];
}>;

/** A Work Environment assigned to a personal Machine's owner that SSH reaches
 * from it (root decision 0192, addendum of 2026-10-26): its Environment id,
 * the alias, with its Organization and the link Machines recorded. */
export type AssignedEnvironment = Readonly<{
  environment: string;
  organization: string;
  host: string;
  user: string;
  hostKeys: readonly MachinePeerHostKey[];
}>;

/** The assigned peers of a personal Machine, in the handover's order, each
 * Environment id once (the first wins, as in an SSH config): what the
 * personal Folder's `AGENTS.md` lists and what the Platform writes into the
 * person's SSH config, from the same binding. Empty for any other Machine,
 * and for a handover without the members (below Machines' gate). */
export function assignedEnvironments(
  machine: MachineBinding | null | undefined,
): readonly AssignedEnvironment[] {
  if (machine?.kind !== "personal-vm") return [];
  return assignedPeersOf(machine);
}

/** The handover's own SSH routes of this Machine: a personal Machine's
 * assigned peers (`assignedEnvironments`), and a Work Environment's assigned
 * peers, which Machines projects only for the source of the Owner's named
 * `sister-organization-environment` exception (Machines
 * `SISTER-ORGANIZATION-ENVIRONMENT-SOURCE.md`, "The source's handover":
 * "the Platform writes `Host <id>` with the pinned host key"; #1227). The
 * access service derives nothing for that kind, so on a Work Environment
 * these routes stand next to the service's (`routesSourceOf`). Empty on any
 * other Machine. Only for SSH routes: the Folder's texts and T3 links keep
 * `assignedEnvironments`. */
export function handoverRoutes(
  machine: MachineBinding | null | undefined,
): readonly AssignedEnvironment[] {
  if (machine?.kind !== "personal-vm" && machine?.kind !== "workspace-vm")
    return [];
  return assignedPeersOf(machine);
}

function assignedPeersOf(
  machine: MachineBinding,
): readonly AssignedEnvironment[] {
  const seen = new Set<string>();
  const found: AssignedEnvironment[] = [];
  for (const peer of machine.relationships?.peers ?? []) {
    const link = peer.ssh;
    if (
      peer.access !== "assigned" ||
      peer.environment === undefined ||
      peer.organization === null ||
      link === null ||
      link.user === null ||
      link.hostKeys === undefined ||
      link.hostKeys.length === 0 ||
      seen.has(peer.environment)
    )
      continue;
    seen.add(peer.environment);
    found.push(
      Object.freeze({
        environment: peer.environment,
        organization: peer.organization,
        host: link.host,
        user: link.user,
        hostKeys: link.hostKeys,
      }),
    );
  }
  return Object.freeze(found);
}

// The hosted entry of this Machine (decision F16), projected from the
// handover's `entry` (Machines 0.12.93) one member to one: the Launchpad's four
// values that hosted admission reads (`entry.launchpad`), T3 Code's origin
// (`entry.t3code.external_origin`) and the module origin rule
// (`entry.modules.origin_template`). Finished values from the same rendering as
// the gateway; declaration, not identity. Lazurio MausBot's origin and loopback
// port (`entry.mausbot`, DEV-6632) are recorded only when the handover carries
// them, both or neither, so an entry recorded from an older handover is
// unchanged byte for byte. The Environment browser's view (`entry.browser`,
// root decision 0191, F38) follows the same rule, and so do the socket of the
// Environment's relay to the Dashboard (`entry.environment_relay.socket`, root
// decision 0194, DEV-6653 contract C3), the path of the person's sign-out
// on the shell's origins (`entry.sign_out.path`, Machines#358) and the
// audience of a public Environment (`entry.audience`, root decision 0204,
// Machines #560). The origin of Buddy's frame (`buddyOrigin`, root decision
// 0210, decision F60) is recorded only on a personal VM whose gateway routes
// it, `https://buddy.<slug>.lazurio.io` of the same base host as its
// Launchpad; the Launchpad names it in its shell document and pairs the
// shared T3 Code on it (F61's addendum of 2026-10-22). It is projected from the
// handover's `entry.buddy.external_origin` (Machines v0.12.191, #811), which
// Machines write only for a Platform that reads it.
export type MachineEntry = HostedEntry &
  Readonly<{
    t3codeOrigin: string;
    moduleOriginTemplate: string;
    mausbotOrigin?: string;
    mausbotListenPort?: number;
    // Lazurio Bots in MausBot's place (0268), from the handover's
    // `entry.mausbot.product`; absent, it is MausBot. Only with the two above.
    mausbotProduct?: "lazurio-bots";
    browserOrigin?: string;
    browserListenPort?: number;
    environmentRelaySocket?: string;
    signOutPath?: string;
    audience?: EntryAudience;
    buddyOrigin?: string;
    // Buddy GEN4 (plan LZD-0033, Machines#1398):
    // Buddy is a thread of the shared T3 Code in this folder (`<home>/Buddy`)
    // and the Folder writes his instructions there. The profile is the one the
    // handover names, always `buddy`. Both or neither, from the handover's
    // `entry.buddy.generation: 4`.
    buddyFolder?: string;
    buddyProfile?: "buddy";
  }>;

/** Which Buddy an entry names (plan LZD-0033): 4 where it records Buddy
 * GEN4's folder (`buddyFolder`, the handover's `entry.buddy.generation: 4`),
 * and undefined where it names no Buddy. The one rule every reader branches on: the gate,
 * onboarding, the persona's apply and the brain's idle check. */
export function buddyGeneration(
  entry: Pick<MachineEntry, "buddyFolder"> | undefined,
): 4 | undefined {
  return entry?.buddyFolder === undefined ? undefined : 4;
}

/** The origin of Buddy's window, where the entry names Buddy and the gateway
 * routes it; an origin recorded without Buddy names nobody. */
export const buddyWindowOrigin = (
  entry: Pick<MachineEntry, "buddyFolder" | "buddyOrigin"> | undefined,
): string | undefined =>
  buddyGeneration(entry) === 4 ? entry?.buddyOrigin : undefined;

/** Buddy GEN4's folder as the binding records it: an absolute, normalized
 * path ending in `/Buddy`. The handover's schema holds it to
 * `/home/<user>/Buddy`; the writer accepts only `<the Folder's home>/Buddy`
 * (`buddyFolderTarget`). */
export const isBuddyFolder = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 4096 &&
  isAbsolute(value) &&
  posix.normalize(value) === value &&
  posix.basename(value) === "Buddy" &&
  !value.endsWith("/");

/** The socket of the Environment's relay, by the wire schema's rule: one
 * directory under `/run` and a `.sock` file, at most 100 characters. */
export const isEnvironmentRelaySocket = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 100 &&
  /^\/run\/[a-z0-9-]+\/[a-z0-9-]+\.sock$/.test(value);

/** The path of the person's sign-out, by the wire schema's rule: exactly the
 * one path the gateway serves on the shell's origins (Machines#358). */
export const signOutPath = "/.lazurio/sign-out";
export const isSignOutPath = (value: unknown): value is string =>
  value === signOutPath;

export type MachineBinding = Readonly<{
  contextDigest: string;
  kind: "personal-vm" | "workspace-vm";
  name: string;
  owner: MachineOwner;
  network: Readonly<{ headscaleHostname: string }> | null;
  host: Readonly<{
    kind: "virtualization-host" | "provider-estate";
    id: string;
  }>;
  relationships?: MachineRelationships;
  /** The hosted entry of this Machine (decision F16): finished URLs written by
   * Machines from the same rendering as the gateway; declaration, not identity. */
  entry?: MachineEntry;
  /** Where the home Conglomerate Host's access service answers (decision F70,
   * root 0224), exactly as the handover's `access_service` declares it;
   * declaration, not identity. */
  accessService?: Readonly<{ origin: string }>;
  /** The device channel of the Environment's Assigned User, exactly as the
   * handover's `computers` declares it (HumanAndMachine-ai/Auth
   * docs/device-channel-entry.md): the gateway helper's check of a session
   * proof on loopback and the one subject whose sessions are accepted;
   * declaration, not identity. Only on a workspace VM. */
  computers?: MachineComputers;
  /** The type of the Environment, exactly as the handover's `environment`
   * states it (Machines plan LZD-0059): only a Sensitive Environment carries
   * it, only on a workspace VM assigned to one person, and it never changes.
   * Absent: today's Environment. */
  environment?: MachineEnvironment;
}>;
export type MachineEnvironment = Readonly<{ type: "sensitive" }>;
/** `environment` by the wire schema's rules and nothing looser. */
export function parseMachineEnvironment(input: unknown): MachineEnvironment {
  const value = stateFields(input, ["type"]);
  if (value.type !== "sensitive")
    throw new Error("Invalid Machine environment type");
  return Object.freeze({ type: "sensitive" });
}
export type MachineComputers = Readonly<{
  sessionCheckUrl: string;
  assignedSubject: string;
}>;
const computersCheckUrlPattern =
  /^http:\/\/127\.0\.0\.1:[1-9][0-9]{3,4}(?:\/[A-Za-z0-9._~-]+)+$/;
const computersSubjectPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** `computers` by the wire schema's rules and nothing looser. */
export function parseMachineComputers(input: unknown): MachineComputers {
  const { sessionCheckUrl, assignedSubject } = stateFields(input, [
    "sessionCheckUrl",
    "assignedSubject",
  ]);
  if (
    typeof sessionCheckUrl !== "string" ||
    sessionCheckUrl.length > 128 ||
    !computersCheckUrlPattern.test(sessionCheckUrl) ||
    typeof assignedSubject !== "string" ||
    !computersSubjectPattern.test(assignedSubject)
  )
    throw new Error("Invalid Machine computers");
  return Object.freeze({ sessionCheckUrl, assignedSubject });
}

// Exactly the shapes the vendored lazurio.machine.v1 schema imposes on the
// handover, field by field and branch by branch, so that a stored binding accepts
// everything a valid handover projects and nothing a handover could not carry:
// slugs are hyphen-separated alphanumeric words (owner, host, tailnet identity;
// a personal Machine name at most 32, a GitHub login at most 39), a workspace
// Machine name is the schema's looser `^[a-z][a-z0-9-]{0,31}$`, a peer name is
// one DNS label, an assigned peer's Environment id is two slugs joined by a
// dot (at most 96) and its host key the base64 blob of one ed25519 public
// key, without type or comment.
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const workspaceName = /^[a-z][a-z0-9-]{0,31}$/;
const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const hostname =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const osAccount = /^[a-z_][a-z0-9_-]{0,30}$/;
const environmentId = /^[a-z0-9]+(?:-[a-z0-9]+)*\.[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ed25519PublicKey = /^AAAAC3NzaC1lZDI1NTE5AAAAI[A-Za-z0-9+/]{43}$/;
const zones: readonly MachineZone[] = ["personal", "work"];
const peerKinds: readonly MachinePeer["kind"][] = [
  "personal-vm",
  "workspace-vm",
  "client-device",
  "conglomerate-host",
];
const directions: readonly NonNullable<MachinePeer["ssh"]>["direction"][] = [
  "outbound",
  "inbound",
  "both",
];
const keys = ["contextDigest", "kind", "name", "owner", "network", "host"];

function isSlug(value: unknown): value is string {
  return typeof value === "string" && slug.test(value);
}
function isMachineName(kind: unknown, value: unknown): value is string {
  return kind === "workspace-vm"
    ? typeof value === "string" && workspaceName.test(value)
    : isSlug(value) && value.length <= 32;
}
function isDnsLabel(value: unknown): value is string {
  return typeof value === "string" && dnsLabel.test(value);
}
export function isHostname(value: unknown): value is string {
  return (
    typeof value === "string" && value.length <= 253 && hostname.test(value)
  );
}

// 8444: the one port the access service listens on (Machines
// `workloads/conglomerate-host/access-service.ts` ACCESS_SERVICE_PORT).
const accessServiceOriginPattern = /^http:\/\/([a-z0-9.-]+):8444$/;
/** The access service's origin by the wire schema's rule and nothing looser
 * (decision F70 point 1): exactly `http://`, a tailnet DNS name of at least
 * three labels whose last label is not numeric (never an address literal),
 * and port 8444; no user, path, query or other port. */
export function isAccessServiceOrigin(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const name = accessServiceOriginPattern.exec(value)?.[1];
  return (
    name !== undefined &&
    isHostname(name) &&
    name.split(".").length >= 3 &&
    /^[a-z]{2,63}$/.test(name.slice(name.lastIndexOf(".") + 1))
  );
}
function isGithubId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}
function isGithubLogin(value: unknown): value is string {
  return isSlug(value) && value.length <= 39;
}
// The Lazurio Auth subject, `<issuer>/<sub>`, as the assignment receipt
// holds it (Machines `workloads/shared/free-environments.ts`).
const accountSubject = /^https:\/\/[^\s/]+(?:\/[^\s/]+)*\/[^\s/]+$/;
export function isAccountSubject(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 512 &&
    accountSubject.test(value)
  );
}
// The frozen Lazurio username: one DNS label of at most 32 characters, as
// the receipt's `dns_slug`.
export function isAccountUsername(value: unknown): value is string {
  return isSlug(value) && value.length <= 32;
}
export function isEnvironmentId(value: unknown): value is string {
  return (
    typeof value === "string" && value.length <= 96 && environmentId.test(value)
  );
}
function oneOf<T extends string>(
  values: readonly T[],
  value: unknown,
): value is T {
  return (
    typeof value === "string" && (values as readonly string[]).includes(value)
  );
}

// Every kind of the union, so that a stored binding accepts exactly the kinds
// it can hold: keyed by the type, a kind added to it fails to compile here
// until it is listed.
const assignmentKinds: Readonly<Record<MachineAssignment["kind"], true>> =
  Object.freeze({
    operator: true,
    automation: true,
    team: true,
    services: true,
  });
const isAssignmentKind = (value: unknown): value is MachineAssignment["kind"] =>
  typeof value === "string" && Object.hasOwn(assignmentKinds, value);

function assignment(input: unknown): MachineAssignment {
  const kind = ownDataValue(input, "kind");
  if (!isAssignmentKind(kind)) throw new Error("Invalid Machine assignment");
  switch (kind) {
    case "team":
    case "services":
      stateFields(input, ["kind"]);
      return Object.freeze({ kind });
    case "operator":
    case "automation": {
      if (kind === "operator" && ownDataValue(input, "account") !== undefined) {
        const value = stateFields(input, ["kind", "account"]);
        const named = stateFields(value.account, [
          "username",
          "subject",
          "github",
        ]);
        return Object.freeze({
          kind,
          account: account(named.username, named.subject, named.github),
        });
      }
      const value = stateFields(input, ["kind", "githubLogin", "githubId"]);
      if (!isGithubLogin(value.githubLogin) || !isGithubId(value.githubId))
        throw new Error("Invalid Machine assignment");
      return Object.freeze({
        kind,
        githubLogin: value.githubLogin,
        githubId: value.githubId,
      });
    }
    default:
      return unknownAssignment(kind);
  }
}

function account(
  username: unknown,
  subject: unknown,
  github: unknown,
): MachineAccount {
  if (!isAccountUsername(username) || !isAccountSubject(subject))
    throw new Error("Invalid Machine account");
  if (github === null) return Object.freeze({ username, subject, github });
  const linked = stateFields(github, ["login", "id"]);
  if (!isGithubLogin(linked.login) || !isGithubId(linked.id))
    throw new Error("Invalid Machine account");
  return Object.freeze({
    username,
    subject,
    github: Object.freeze({ login: linked.login, id: linked.id }),
  });
}

function owner(input: unknown): MachineOwner {
  if (ownDataValue(input, "kind") === "account") {
    const value = stateFields(input, ["kind", "username", "subject", "github"]);
    return Object.freeze({
      kind: "account",
      ...account(value.username, value.subject, value.github),
    });
  }
  if (ownDataValue(input, "kind") === "principal") {
    const value = stateFields(input, ["kind", "githubLogin", "githubId"]);
    if (!isGithubLogin(value.githubLogin) || !isGithubId(value.githubId))
      throw new Error("Invalid Machine owner");
    return Object.freeze({
      kind: "principal",
      githubLogin: value.githubLogin,
      githubId: value.githubId,
    });
  }
  const pinned = ownDataValue(input, "rootRepository") !== undefined;
  const assigned = ownDataValue(input, "assignment") !== undefined;
  const identified = ownDataValue(input, "organizationId") !== undefined;
  const value = stateFields(input, [
    "kind",
    "organization",
    "team",
    ...(assigned ? ["assignment"] : []),
    ...(identified ? ["organizationId"] : []),
    ...(pinned ? ["rootRepository"] : []),
  ]);
  if (
    value.kind !== "organization" ||
    !isSlug(value.organization) ||
    (value.team !== null && !isSlug(value.team)) ||
    (identified && !isGithubId(value.organizationId))
  )
    throw new Error("Invalid Machine owner");
  const root = pinned
    ? stateFields(value.rootRepository, ["locator", "repositoryId"])
    : undefined;
  let rootRepository: OrganizationOwner["rootRepository"];
  if (root) {
    if (
      !identified ||
      !isGithubId(root.repositoryId) ||
      typeof root.locator !== "string" ||
      !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?\/(?![.]{1,2}$)(?!.*[.]git$)[A-Za-z0-9._-]{1,100}$/i.test(
        root.locator,
      ) ||
      root.locator.split("/")[0]?.toLowerCase() !== value.organization
    )
      throw new Error("Invalid Machine root");
    rootRepository = Object.freeze({
      locator: root.locator,
      repositoryId: root.repositoryId,
    });
  }
  const bound = {
    kind: "organization" as const,
    organization: value.organization,
    team: value.team,
  };
  // Members in the recorded order, so a binding reads back with its bytes.
  return Object.freeze({
    ...bound,
    ...(assigned ? { assignment: assignment(value.assignment) } : {}),
    ...(identified ? { organizationId: value.organizationId as number } : {}),
    ...(rootRepository ? { rootRepository } : {}),
  });
}

// The host keys of an assigned peer, by the wire schema's rule: one to four
// distinct closed `{type, key}` items, each one ed25519 public key.
function hostKeys(input: unknown): readonly MachinePeerHostKey[] {
  if (!Array.isArray(input) || input.length < 1 || input.length > 4)
    throw new Error("Invalid Machine peer");
  const keys = Array.from(input, (item: unknown) => {
    const value = stateFields(item, ["type", "key"]);
    if (
      value.type !== "ssh-ed25519" ||
      typeof value.key !== "string" ||
      !ed25519PublicKey.test(value.key)
    )
      throw new Error("Invalid Machine peer");
    return Object.freeze({ type: value.type, key: value.key });
  });
  if (new Set(keys.map(({ key }) => key)).size !== keys.length)
    throw new Error("Invalid Machine peer");
  return Object.freeze(keys);
}

function peer(input: unknown): MachinePeer {
  // With `access` the peer is assigned and `environment` is required with
  // it; without it neither is allowed (the schema's dependentRequired). The
  // exact field list refuses either alone.
  const assigned = ownDataValue(input, "access") !== undefined;
  const value = stateFields(input, [
    "name",
    "kind",
    "zone",
    "organization",
    ...(assigned ? ["environment", "access"] : []),
    "ssh",
    "https",
  ]);
  if (
    !isDnsLabel(value.name) ||
    !oneOf(peerKinds, value.kind) ||
    (value.zone !== null && !oneOf(zones, value.zone)) ||
    (value.organization !== null && !isGithubLogin(value.organization)) ||
    !Array.isArray(value.https) ||
    value.https.length > 64 ||
    !value.https.every(isHostname) ||
    new Set(value.https).size !== value.https.length
  )
    throw new Error("Invalid Machine peer");
  // An assigned peer is a work VM of an Organization, reached over SSH.
  let membership: Readonly<{ environment: string; access: "assigned" }> | null =
    null;
  if (assigned) {
    if (
      value.access !== "assigned" ||
      !isEnvironmentId(value.environment) ||
      value.kind !== "workspace-vm" ||
      value.zone !== "work" ||
      value.organization === null ||
      value.ssh === null
    )
      throw new Error("Invalid Machine peer");
    membership = { environment: value.environment, access: value.access };
  }
  let ssh: MachinePeer["ssh"] = null;
  if (value.ssh !== null) {
    // Host keys exactly on an assigned peer's link (required there, unknown
    // elsewhere), which goes outbound under a named account.
    const link = stateFields(value.ssh, [
      "host",
      "user",
      "direction",
      ...(assigned ? ["hostKeys"] : []),
    ]);
    if (
      !isHostname(link.host) ||
      (link.user !== null &&
        (typeof link.user !== "string" || !osAccount.test(link.user))) ||
      !oneOf(directions, link.direction) ||
      (assigned && (link.user === null || link.direction !== "outbound"))
    )
      throw new Error("Invalid Machine peer");
    ssh = Object.freeze({
      host: link.host,
      user: link.user,
      direction: link.direction,
      ...(assigned ? { hostKeys: hostKeys(link.hostKeys) } : {}),
    });
  }
  return Object.freeze({
    name: value.name,
    kind: value.kind,
    zone: value.zone,
    organization: value.organization,
    ...(membership ?? {}),
    ssh,
    https: Object.freeze([...value.https]),
  });
}

function relationships(input: unknown): MachineRelationships {
  const value = stateFields(input, ["zone", "peers"]);
  if (
    !oneOf(zones, value.zone) ||
    !Array.isArray(value.peers) ||
    value.peers.length > 256
  )
    throw new Error("Invalid Machine relationships");
  return Object.freeze({
    zone: value.zone,
    peers: Object.freeze(value.peers.map(peer)),
  });
}

// All six members or none, each by the rule of the wire schema, as written;
// Lazurio MausBot's two members and the Environment browser's two members are
// optional, each pair only together (MausBot's with its product), and so are the relay's socket, the
// sign-out's path, the audience and Buddy's origin (of the Launchpad's own
// base host).
export function parseMachineEntry(input: unknown): MachineEntry {
  const withMausbot = ownDataValue(input, "mausbotOrigin") !== undefined;
  const withProduct = ownDataValue(input, "mausbotProduct") !== undefined;
  const withBrowser = ownDataValue(input, "browserOrigin") !== undefined;
  const withRelay = ownDataValue(input, "environmentRelaySocket") !== undefined;
  const withSignOut = ownDataValue(input, "signOutPath") !== undefined;
  const withAudience = ownDataValue(input, "audience") !== undefined;
  const withBuddy = ownDataValue(input, "buddyOrigin") !== undefined;
  const withBuddyFolder = ownDataValue(input, "buddyFolder") !== undefined;
  const {
    t3codeOrigin,
    moduleOriginTemplate,
    mausbotOrigin,
    mausbotListenPort,
    mausbotProduct,
    browserOrigin,
    browserListenPort,
    environmentRelaySocket,
    signOutPath: signOut,
    audience,
    buddyOrigin,
    buddyFolder,
    buddyProfile,
    ...launchpad
  }: Record<string, unknown> = stateFields(input, [
    "externalOrigin",
    "authCheckUrl",
    "authCookieName",
    "listenPort",
    "t3codeOrigin",
    "moduleOriginTemplate",
    ...(withMausbot ? ["mausbotOrigin", "mausbotListenPort"] : []),
    ...(withMausbot && withProduct ? ["mausbotProduct"] : []),
    ...(withBrowser ? ["browserOrigin", "browserListenPort"] : []),
    ...(withRelay ? ["environmentRelaySocket"] : []),
    ...(withSignOut ? ["signOutPath"] : []),
    ...(withAudience ? ["audience"] : []),
    ...(withBuddy ? ["buddyOrigin"] : []),
    ...(withBuddyFolder ? ["buddyFolder", "buddyProfile"] : []),
  ]);
  const hosted = parseHostedEntry(launchpad);
  if (!isHttpsOrigin(t3codeOrigin))
    throw new Error("Invalid hosted entry T3 Code origin");
  if (!isModuleOriginTemplate(moduleOriginTemplate))
    throw new Error("Invalid hosted entry module origin template");
  let entry: MachineEntry = { ...hosted, t3codeOrigin, moduleOriginTemplate };
  if (withMausbot) {
    if (!isHttpsOrigin(mausbotOrigin))
      throw new Error("Invalid hosted entry Lazurio MausBot origin");
    if (!isEntryPort(mausbotListenPort))
      throw new Error("Invalid hosted entry Lazurio MausBot port");
    entry = { ...entry, mausbotOrigin, mausbotListenPort };
    if (withProduct) {
      if (mausbotProduct !== "lazurio-bots")
        throw new Error("Invalid hosted entry Lazurio MausBot product");
      entry = { ...entry, mausbotProduct };
    }
  }
  if (withBrowser) {
    if (!isHttpsOrigin(browserOrigin))
      throw new Error("Invalid hosted entry Environment browser origin");
    if (!isEntryPort(browserListenPort))
      throw new Error("Invalid hosted entry Environment browser port");
    entry = { ...entry, browserOrigin, browserListenPort };
  }
  if (withRelay) {
    if (!isEnvironmentRelaySocket(environmentRelaySocket))
      throw new Error("Invalid hosted entry Environment relay socket");
    entry = { ...entry, environmentRelaySocket };
  }
  if (withSignOut) {
    if (!isSignOutPath(signOut))
      throw new Error("Invalid hosted entry sign-out path");
    entry = { ...entry, signOutPath: signOut };
  }
  if (withAudience) {
    if (!isEntryAudience(audience))
      throw new Error("Invalid hosted entry audience");
    entry = { ...entry, audience };
  }
  if (withBuddy) {
    if (
      !isShellBuddyOrigin(buddyOrigin) ||
      environmentIdOf(buddyOrigin) !== environmentIdOf(entry.externalOrigin)
    )
      throw new Error("Invalid hosted entry Buddy origin");
    entry = { ...entry, buddyOrigin };
  }
  if (withBuddyFolder) {
    if (!isBuddyFolder(buddyFolder))
      throw new Error("Invalid hosted entry Buddy folder");
    if (buddyProfile !== "buddy")
      throw new Error("Invalid hosted entry Buddy profile");
    entry = { ...entry, buddyFolder, buddyProfile };
  }
  return Object.freeze(entry);
}

export function parseMachineBinding(input: unknown): MachineBinding | null {
  if (input === null) return null;
  const withRelationships = ownDataValue(input, "relationships") !== undefined;
  const withEntry = ownDataValue(input, "entry") !== undefined;
  const withAccessService = ownDataValue(input, "accessService") !== undefined;
  const withComputers = ownDataValue(input, "computers") !== undefined;
  const withEnvironment = ownDataValue(input, "environment") !== undefined;
  const value = stateFields(input, [
    ...keys,
    ...(withRelationships ? ["relationships" as const] : []),
    ...(withEntry ? ["entry" as const] : []),
    ...(withAccessService ? ["accessService" as const] : []),
    ...(withComputers ? ["computers" as const] : []),
    ...(withEnvironment ? ["environment" as const] : []),
  ]);
  const tailnet =
    value.network === null
      ? null
      : stateFields(value.network, ["headscaleHostname"]).headscaleHostname;
  const host = stateFields(value.host, ["kind", "id"]);
  if (
    typeof value.contextDigest !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.contextDigest) ||
    (value.kind !== "personal-vm" && value.kind !== "workspace-vm") ||
    !isMachineName(value.kind, value.name) ||
    (tailnet !== null && !isSlug(tailnet)) ||
    (host.kind !== "virtualization-host" && host.kind !== "provider-estate") ||
    !isSlug(host.id)
  )
    throw new Error("Invalid Machine binding");
  const bound = owner(value.owner);
  // Ownership stays bound to the Environment kind. A personal VM lives on
  // a provider estate; an Organization VM can also be standalone (0263).
  const personalVm = value.kind === "personal-vm";
  if (
    (bound.kind !== "organization") !== personalVm ||
    (personalVm && host.kind !== "provider-estate")
  )
    throw new Error("Machine binding mixes handover branches");
  if (
    bound.kind === "organization" &&
    host.kind === "provider-estate" &&
    (bound.assignment === undefined ||
      (bound.assignment.kind !== "operator" &&
        bound.assignment.kind !== "team") ||
      (bound.assignment.kind === "operator" && "account" in bound.assignment))
  )
    throw new Error(
      "Standalone Organization Machine binding requires an operator or team assignment",
    );
  if (personalVm && tailnet === null)
    throw new Error("Personal Machine binding requires its tailnet identity");
  const binding: MachineBinding = {
    contextDigest: value.contextDigest,
    kind: value.kind,
    name: value.name,
    owner: bound,
    network:
      tailnet === null ? null : Object.freeze({ headscaleHostname: tailnet }),
    host: Object.freeze({ kind: host.kind, id: host.id }),
  };
  const entry = withEntry ? parseMachineEntry(value.entry) : undefined;
  // Buddy's frame is served by the person's Osobní Prostředí alone.
  if (entry?.buddyOrigin !== undefined && !personalVm)
    throw new Error("Only a personal Machine binding routes Buddy's frame");
  if (entry?.buddyFolder !== undefined && !personalVm)
    throw new Error("Only a personal Machine binding has Buddy's folder");
  const accessService = withAccessService
    ? parseAccessService(value.accessService)
    : undefined;
  const computers = withComputers
    ? parseMachineComputers(value.computers)
    : undefined;
  // The device channel exists only on an Organization's work VM.
  if (computers !== undefined && personalVm)
    throw new Error("Only a workspace Machine binding has a device channel");
  const environment = withEnvironment
    ? parseMachineEnvironment(value.environment)
    : undefined;
  // A Sensitive Environment is an Organization's work VM for one person.
  if (
    environment !== undefined &&
    (personalVm ||
      bound.kind !== "organization" ||
      bound.assignment?.kind !== "operator")
  )
    throw new Error(
      "Only a workspace Machine binding assigned to one person is sensitive",
    );
  const related = withRelationships
    ? relationships(value.relationships)
    : undefined;
  // The zone of the relationships is the zone of this Machine's branch.
  if (related !== undefined && (related.zone === "personal") !== personalVm)
    throw new Error("Machine relationships zone mixes handover branches");
  // Members in the handover's order; an absent one stays absent, so a binding
  // recorded without it reads back with the same bytes.
  return Object.freeze({
    ...binding,
    ...(related === undefined ? {} : { relationships: related }),
    ...(entry === undefined ? {} : { entry }),
    ...(accessService === undefined ? {} : { accessService }),
    ...(computers === undefined ? {} : { computers }),
    ...(environment === undefined ? {} : { environment }),
  });
}

function parseAccessService(input: unknown): Readonly<{ origin: string }> {
  const { origin } = stateFields(input, ["origin"]);
  if (!isAccessServiceOrigin(origin))
    throw new Error("Invalid Machine access service origin");
  return Object.freeze({ origin });
}

// The part of a binding that names the Machine: kind, name, Owner (Organization
// and Team, or a person) and tailnet node. Machines rewrites the handover on
// every apply (`installed`, and since v0.12.61 the declared assignment and the
// derived relationships), so the document digest is not identity; a re-apply of
// the same Machine must not turn an adopted Folder into a blocked one. The host
// is where the Machine runs, not which Machine it is: a server move gives the
// same guest, with its disk, name, Owner and tailnet node, a new host, and its
// Folder follows that through the refresh (#759). Everything outside the
// identity follows the current handover through the refresh. An account
// owner (root decision 0216) is the person by their Lazurio subject and
// frozen username; the GitHub account linked to them is a fact a later
// assignment generation may change, which the refresh records like an
// assignment.
export function machineIdentity(machine: MachineBinding | null) {
  if (machine === null) return null;
  const {
    assignment: _,
    organizationId: __,
    rootRepository: ___,
    ...named
  } = machine.owner as MachineBinding["owner"] &
    Readonly<{
      assignment?: unknown;
      organizationId?: unknown;
      rootRepository?: unknown;
    }>;
  const owner =
    named.kind === "account"
      ? { kind: named.kind, username: named.username, subject: named.subject }
      : named;
  return {
    kind: machine.kind,
    name: machine.name,
    owner,
    network: machine.network,
  };
}

/** Whether `live` is the Machine the Folder recorded as `recorded`: the
 * same identity (`machineIdentity`), and, once the Folder recorded the Owner
 * Organization's id, the same id again (#1281). A first id under an
 * unchanged identity is the same Machine, and the refresh records it; a
 * missing or another id after one was recorded is another Owner, so a later
 * rename could never be proved by an id the Folder took over unproved. */
export function sameMachine(
  recorded: MachineBinding | null,
  live: MachineBinding | null,
): boolean {
  if (
    JSON.stringify(machineIdentity(recorded)) !==
    JSON.stringify(machineIdentity(live))
  )
    return false;
  if (recorded?.owner.kind !== "organization") return true;
  return (
    live?.owner.kind === "organization" &&
    keepsOwnerIds(recorded.owner, live.owner)
  );
}

type OrganizationOwner = Extract<MachineOwner, { kind: "organization" }>;

// A handover can introduce either ID. Once recorded, both survive even
// the owner-rename correction. A locator can follow the same repository.
function keepsOwnerIds(recorded: OrganizationOwner, live: OrganizationOwner) {
  return (
    (recorded.organizationId === undefined ||
      recorded.organizationId === live.organizationId) &&
    (!recorded.rootRepository ||
      recorded.rootRepository.repositoryId ===
        live.rootRepository?.repositoryId)
  );
}

/** The one correction of the identity a refresh records
 * (`bindingCorrected`, decision F10's addendum of 2026-11-11). */
export type BindingCorrection = "owner-renamed";

/** A refresh whose revision records nothing but the live handover's digest
 * (`bindingRebound`, issue #111, decision F10's addendum of 2026-11-12): the
 * handover was rewritten where the Folder renders and records nothing else,
 * so doctor's `machine-binding` reads the binding as current again. */
export type BindingRebinding = "handover-digest";

/** Whether the live binding differs from the recorded one only by the one
 * correction a refresh records, `owner-renamed`: the Owner Organization was
 * renamed on GitHub, so the handover names it by its new login, and both the
 * recorded binding and the live handover name the same Organization id
 * (#1281). Nothing else proves a new login is the same Organization: GitHub
 * frees the old login and anyone may take it. So no correction is taken
 * without a recorded id, and the earlier correction by `organization_key`
 * (decision F10, addendum of 2026-11-11) is retired (addendum of
 * 2026-11-27): from the handover alone a relabelled Folder cannot be told
 * from a renamed Organization. Every other part of the identity (kind,
 * name, the Owner's kind and Team, the tailnet node) must be the same;
 * anything else stays another Machine. Null when the identities are the
 * same, too: nothing to correct. `_organizationKey` is no longer read. */
export function ownerOrganizationCorrection(
  recorded: MachineBinding | null,
  live: MachineBinding | null,
  _organizationKey?: string | undefined,
): BindingCorrection | null {
  if (recorded === null || live === null) return null;
  if (
    recorded.kind !== "workspace-vm" ||
    live.kind !== "workspace-vm" ||
    recorded.owner.kind !== "organization" ||
    live.owner.kind !== "organization" ||
    recorded.owner.organization === live.owner.organization
  )
    return null;
  const recordedOwner = recorded.owner;
  const liveOwner = live.owner;
  const recordedId = recordedOwner.organizationId;
  if (recordedId === undefined || !keepsOwnerIds(recordedOwner, liveOwner))
    return null;
  return JSON.stringify(
    machineIdentity({
      ...recorded,
      owner: { ...recordedOwner, organization: liveOwner.organization },
    }),
  ) === JSON.stringify(machineIdentity(live))
    ? "owner-renamed"
    : null;
}

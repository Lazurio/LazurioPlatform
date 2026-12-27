import { createHash } from "node:crypto";
import { machineBinding } from "../../src/machine/binding";
import { parseMachineContext } from "../../src/machine/context";
import organization from "./machine-context.json";
import personal from "./machine-context-personal.json";
import personalAssigned from "./machine-context-personal-assigned.json";
import services from "./machine-context-services.json";

// The v0.12.61 fields as Machines writes them: the assignment copied from the
// owner overlay, and the peers derived from the Conglomerate Host grants.
// `automation` (Machines #277, decision 0169) names the responsible operator
// of an Automated Environment, with the operator's shape; `services` (root
// decision 0209, DEV-6674) is the services Environment of a server and names
// nobody.
export const assignments = Object.freeze({
  operator: { kind: "operator", github_login: "example", github_id: 12345 },
  team: { kind: "team" },
  automation: { kind: "automation", github_login: "example", github_id: 12345 },
  services: { kind: "services" },
} as const);
// A work VM of operator `example`: their laptop and personal VM may reach it,
// it reaches the Conglomerate Host gateway over HTTPS and nothing over SSH.
export const workRelationships = Object.freeze({
  zone: "work",
  peers: [
    {
      name: "example-laptop",
      kind: "client-device",
      zone: "personal",
      organization: null,
      ssh: {
        host: "example-laptop.tailnet.example.invalid",
        user: null,
        direction: "inbound",
      },
      https: [],
    },
    {
      name: "example",
      kind: "personal-vm",
      zone: "personal",
      organization: null,
      ssh: {
        host: "example.tailnet.example.invalid",
        user: "operator",
        direction: "inbound",
      },
      https: [],
    },
    {
      name: "example-gateway",
      kind: "conglomerate-host",
      zone: null,
      organization: "example",
      ssh: null,
      https: ["auth.example.lazurio.io"],
    },
  ],
} as const);
// The personal VM of `example`: both ways with their laptop, outbound to
// their work VM and its Launchpad.
export const personalRelationships = Object.freeze({
  zone: "personal",
  peers: [
    {
      name: "example-laptop",
      kind: "client-device",
      zone: "personal",
      organization: null,
      ssh: {
        host: "example-laptop.tailnet.example.invalid",
        user: null,
        direction: "both",
      },
      https: [],
    },
    {
      name: "example-workspace",
      kind: "workspace-vm",
      zone: "work",
      organization: "example",
      ssh: {
        host: "example-workspace.tailnet.example.invalid",
        user: "operator",
        direction: "outbound",
      },
      https: ["launchpad.example-workspace.example.lazurio.io"],
    },
  ],
} as const);

// Machines 0.12.93: the entry as its renderer writes it from the gateway's
// route catalog, for the Machine hostname `host` (an Organization work VM:
// `<vm>.<org>.lazurio.io`; a personal VM: `<login>.lazurio.io`).
export function handoverEntry(host: string, listenPort = 20000) {
  return {
    launchpad: {
      external_origin: `https://launchpad.${host}`,
      auth_check_url: `https://${host}/oauth2/auth`,
      auth_cookie_name: "__Secure-lazurio-workspace",
      listen_port: listenPort,
    },
    t3code: { external_origin: `https://t3code.${host}` },
    modules: { origin_template: `https://{module}.${host}` },
  };
}
export const entries = Object.freeze({
  organization: handoverEntry("workspace.example.lazurio.io"),
  personal: handoverEntry("example.lazurio.io"),
});
// Root decision 0191 (F38): the entry of a Machine whose roster routes the
// Environment browser's view, as Machines writes `entry.browser`.
export function withBrowser(
  entry: ReturnType<typeof handoverEntry>,
  host: string,
  listenPort = 4848,
) {
  return {
    ...entry,
    browser: {
      external_origin: `https://browser.${host}`,
      listen_port: listenPort,
    },
  };
}

// Root decision 0194 (DEV-6653, contract C3): the entry of an Organization
// work VM that declares its own identity, as Machines writes
// `entry.environment_relay` (Machines #449).
export const environmentRelaySocket = "/run/lazurio-environment/relay.sock";
export function withEnvironmentRelay<T extends object>(
  entry: T,
  socket = environmentRelaySocket,
) {
  return { ...entry, environment_relay: { socket } };
}

// Machines#358 (F36's addendum of 2026-10-16): the entry of a Machine behind
// the Platform Launchpad, as Machines writes `entry.sign_out`.
export const signOutPath = "/.lazurio/sign-out";
export function withSignOut<T extends object>(entry: T, path = signOutPath) {
  return { ...entry, sign_out: { path } };
}

// Root decision 0204 (Machines #560): the entry of a work VM whose gateway
// admits any Lazurio account, as Machines writes `entry.audience`.
export function withAudience<T extends object>(
  entry: T,
  audience: unknown = "public",
) {
  return { ...entry, audience };
}

// Machines #2120 (F36's addendum of 2026-12-23): the entry of a work VM whose
// Deployment Repo permits Chat's own left panel, as Machines writes
// `entry.chat_panel`.
export function withChatPanel<T extends object>(
  entry: T,
  chatPanel: unknown = true,
) {
  return { ...entry, chat_panel: chatPanel };
}

// Root decision 0210, plan LZD-0033: the entry of a personal VM that declares
// Buddy GEN4, as Machines writes `entry.buddy`, last: his folder and profile
// and his window's origin on the Machine hostname `host`.
export function withBuddy<T extends object>(
  entry: T,
  host = "example.lazurio.io",
) {
  return {
    ...entry,
    buddy: {
      generation: 4,
      folder: "/home/operator/Buddy",
      profile: "buddy",
      external_origin: `https://buddy.${host}`,
    },
  };
}

// The handover shapes the presets derive from, projected exactly as the
// machine CLI would project a validated root-issued document.
export function binding(document: unknown) {
  const bytes = Buffer.from(JSON.stringify(document));
  return machineBinding(
    parseMachineContext(bytes),
    createHash("sha256").update(bytes).digest("hex"),
  );
}
const { team: _, ...withoutTeam } = organization.owner;
// An Organization work VM of one operator (no Team) with its entry on `port`,
// for the Machine hostname `host`; with `browser`, the entry also routes the
// Environment browser's view (root decision 0191), with `signOut` it names
// the person's sign-out (Machines#358) and with `audience` it is a public
// Environment (root decision 0204). With `assignment` it is instead the
// Team's (`team`), a persona's Automated Environment (`automation`), the
// services Environment of a server (`services`, root decision 0209) or the
// work Environment assigned to its operator `example` (`operator`), its
// Team kept, as the handover states it.
export function organizationWithEntry(
  listenPort = 20000,
  host = "workspace.example.lazurio.io",
  browser = false,
  signOut = false,
  audience = false,
  assignment: "operator" | "team" | "automation" | "services" | null = null,
) {
  const entry = handoverEntry(host, listenPort);
  const routed = browser ? withBrowser(entry, host) : entry;
  const signed = signOut ? withSignOut(routed) : routed;
  return binding({
    ...organization,
    owner:
      assignment === null
        ? withoutTeam
        : { ...organization.owner, assignment: assignments[assignment] },
    entry: audience ? withAudience(signed) : signed,
  });
}
// An Organization work VM of one operator whose entry, on `port`, carries
// the Environment's relay to the Dashboard (root decision 0194, Machines
// #449).
export function organizationWithRelay(
  listenPort = 20000,
  host = "workspace.example.lazurio.io",
) {
  return binding({
    ...organization,
    owner: withoutTeam,
    entry: withEnvironmentRelay(handoverEntry(host, listenPort)),
  });
}
// A personal VM of `example` with its entry on `port`, with `browser` the
// Environment browser's view, with `signOut` the person's sign-out and with
// `buddy` Buddy GEN4 (root decision 0210), a string his folder in a test's own
// home.
export function personalWithEntry(
  listenPort = 20000,
  browser = false,
  signOut = false,
  buddy: boolean | string = false,
) {
  const host = "example.lazurio.io";
  const entry = handoverEntry(host, listenPort);
  const routed = browser ? withBrowser(entry, host) : entry;
  const signed = signOut ? withSignOut(routed) : routed;
  const recorded = binding({
    ...personal,
    entry: buddy === false ? signed : withBuddy(signed, host),
  });
  if (typeof buddy !== "string" || recorded.entry === undefined)
    return recorded;
  // The handover names the operator's home; a test's own home stands for it.
  return { ...recorded, entry: { ...recorded.entry, buddyFolder: buddy } };
}
/** A handover may name Buddy with his folder and no origin of his window
 * (F61 point 1): the binding then records the folder alone. */
export function withoutBuddyOrigin<
  T extends { entry?: { buddyOrigin?: string } },
>(recorded: T): T {
  if (recorded.entry?.buddyOrigin === undefined)
    throw new Error("The fixture has Buddy's origin");
  const { buddyOrigin: _origin, ...entry } = recorded.entry;
  return { ...recorded, entry };
}
// The Automated Environment of decision 0169 as the binding records it: a work
// VM of an Organization persona with one responsible operator, projected from
// the handover's `owner.assignment` of kind `automation`.
export const automationAssignment = Object.freeze({
  kind: "automation",
  githubLogin: "example",
  githubId: 12345,
} as const);
const assignedOperator = binding({
  ...organization,
  owner: { ...organization.owner, assignment: assignments.operator },
});
export const bindings = Object.freeze({
  personal: binding(personal),
  // v0.12.59 shapes: a Team without assignment, and no Team at all.
  team: binding(organization),
  organization: binding({ ...organization, owner: withoutTeam }),
  // v0.12.61 shapes: the Team-bearing canary resolved by owner.assignment.
  assignedOperator,
  assignedTeam: binding({
    ...organization,
    owner: { ...organization.owner, assignment: assignments.team },
  }),
  related: binding({
    ...organization,
    owner: withoutTeam,
    relationships: workRelationships,
  }),
  personalRelated: binding({
    ...personal,
    relationships: personalRelationships,
  }),
  // Root decision 0192, addendum of 2026-10-26 (Machines #948): the personal
  // VM of the reference Organization's Bob, whose work VM is assigned to him;
  // its peer carries the Environment id, `access` and a pinned host key.
  personalAssigned: binding(personalAssigned),
  // Machines 0.12.93 shapes: the entry on both lanes.
  organizationEntry: organizationWithEntry(),
  personalEntry: binding({ ...personal, entry: entries.personal }),
  // Machines plan LZD-0059: a Sensitive Environment, an Organization work VM
  // assigned to one person with the type in its handover.
  sensitive: binding({
    ...organization,
    owner: { ...organization.owner, assignment: assignments.operator },
    environment: { type: "sensitive" },
  }),
  // Decision 0169: the Automated Environment, projected from its handover.
  automated: binding({
    ...organization,
    owner: { ...organization.owner, assignment: assignments.automation },
  }),
  // A Team Environment and an Automated Environment with their entry.
  teamEntry: binding({ ...organization, entry: entries.organization }),
  // Root decision 0191: the entry with the Environment browser's view, on a
  // work Environment of one operator, a Team Environment and a personal one.
  organizationBrowser: binding({
    ...organization,
    owner: withoutTeam,
    entry: withBrowser(entries.organization, "workspace.example.lazurio.io"),
  }),
  teamBrowser: binding({
    ...organization,
    entry: withBrowser(entries.organization, "workspace.example.lazurio.io"),
  }),
  personalBrowser: binding({
    ...personal,
    entry: withBrowser(entries.personal, "example.lazurio.io"),
  }),
  automatedEntry: binding({
    ...organization,
    owner: { ...organization.owner, assignment: assignments.automation },
    entry: entries.organization,
  }),
  // Root decision 0194 (DEV-6653): the entry with the Environment's relay to
  // the Dashboard, on a work Environment of one operator and, as a schema
  // could carry it, on a personal one (which ignores Organization settings).
  organizationRelay: binding({
    ...organization,
    owner: withoutTeam,
    entry: withEnvironmentRelay(entries.organization),
  }),
  personalRelay: binding({
    ...personal,
    entry: withEnvironmentRelay(entries.personal),
  }),
  // Machines#358: the entry with the person's sign-out, on a work
  // Environment of one operator and on a personal one.
  organizationSignOut: binding({
    ...organization,
    owner: withoutTeam,
    entry: withSignOut(entries.organization),
  }),
  personalSignOut: binding({
    ...personal,
    entry: withSignOut(entries.personal),
  }),
  // Root decision 0209 (DEV-6674): the services Environment of a server,
  // Služby serveru, as Machines writes its handover (with its entry, vault
  // and services), and the Team-bearing work VM of the base fixture assigned
  // to it.
  services: binding(services),
  assignedServices: binding({
    ...organization,
    owner: { ...organization.owner, assignment: assignments.services },
  }),
  // Root decision 0204 (Machines #560): a public Environment, on a work
  // Environment of one operator and on a Team Environment.
  organizationPublic: binding({
    ...organization,
    owner: withoutTeam,
    entry: withAudience(entries.organization),
  }),
  teamPublic: binding({
    ...organization,
    owner: { ...organization.owner, assignment: assignments.team },
    entry: withAudience(entries.organization),
  }),
});

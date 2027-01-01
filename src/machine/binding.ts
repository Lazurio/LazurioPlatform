import {
  isAccessServiceOrigin,
  type MachineAccount,
  type MachineAssignment,
  type MachineBinding,
  type MachineComputers,
  type MachineEntry,
  type MachineEnvironment,
  type MachineOwner,
  type MachinePeer,
  type MachineRelationships,
  parseMachineComputers,
  parseMachineEntry,
  parseMachineEnvironment,
  unknownAssignment,
} from "../folder/machine-binding";
import {
  type MachineComputers as HandoverComputers,
  type MachineEntry as HandoverEntry,
  type MachineEnvironmentType as HandoverEnvironment,
  type MachinePeer as HandoverPeer,
  type MachineRelationships as HandoverRelationships,
  type MachineContext,
  MachineContextError,
  type OrganizationAssignment,
  type OrganizationWorkspaceContext,
  type PersonalMachineContext,
} from "./context";

// The whole document is one branch; machine.kind names it.
function isPersonal(
  context: MachineContext,
): context is PersonalMachineContext {
  return context.machine.kind === "personal-vm";
}

// One member to one; `operator` and `automation` (the responsible operator of
// an Automated Environment, decision 0169) keep their own kind and person,
// `team` and `services` (the services Environment of a server, root decision
// 0209) name nobody.
function assignment(input: OrganizationAssignment): MachineAssignment {
  switch (input.kind) {
    case "team":
    case "services":
      return Object.freeze({ kind: input.kind });
    case "operator":
    case "automation":
      // A free work Environment's operator by their Lazurio account (root
      // decision 0216).
      if ("account" in input)
        return Object.freeze({
          kind: input.kind,
          account: machineAccount(input.account),
        });
      return Object.freeze({
        kind: input.kind,
        githubLogin: input.github_login,
        githubId: input.github_id,
      });
    default:
      return unknownAssignment(input);
  }
}

// One member to one, in the binding parser's order. The members of an
// assigned peer (root decision 0192, addendum of 2026-10-26) are copied
// exactly when the handover carries them and stay absent when it does not,
// so a peer without them records the bytes it always did.
function peer(input: HandoverPeer): MachinePeer {
  return Object.freeze({
    name: input.name,
    kind: input.kind,
    zone: input.zone,
    organization: input.organization,
    ...(input.environment === undefined
      ? {}
      : { environment: input.environment }),
    ...(input.access === undefined ? {} : { access: input.access }),
    ssh:
      input.ssh === null
        ? null
        : Object.freeze({
            host: input.ssh.host,
            user: input.ssh.user,
            direction: input.ssh.direction,
            ...(input.ssh.host_keys === undefined
              ? {}
              : {
                  hostKeys: Object.freeze(
                    input.ssh.host_keys.map(({ type, key }) =>
                      Object.freeze({ type, key }),
                    ),
                  ),
                }),
          }),
    https: Object.freeze([...input.https]),
  });
}

function relationships(input: HandoverRelationships): MachineRelationships {
  return Object.freeze({
    zone: input.zone,
    peers: Object.freeze(input.peers.map(peer)),
  });
}

// The device channel, one member to one; the binding's parser checks it by
// the wire rules again, so a projection that would not read back refuses.
function computers(input: HandoverComputers): MachineComputers {
  try {
    return parseMachineComputers({
      sessionCheckUrl: input.session_check_url,
      assignedSubject: input.assigned_subject,
    });
  } catch {
    throw new MachineContextError("machine-context-invalid");
  }
}

// The type of the Environment, one member to one; the binding's parser checks
// it again (and that only a workspace VM for one person carries it).
function environment(input: HandoverEnvironment): MachineEnvironment {
  try {
    return parseMachineEnvironment({ type: input.type });
  } catch {
    throw new MachineContextError("machine-context-invalid");
  }
}

// One member to one (docs/machine-handover.md#the-hosted-entry-decision-f16).
// The binding's own parser checks every value by the wire rules again, so a
// projection that would not read back refuses the handover instead of being
// recorded. Of Buddy's member only the origin is recorded: the shell document
// names it and the Launchpad pairs his T3 Code on it; his T3 Code's loopback
// port is the gateway's and nothing here talks to it. `chat_panel` is not
// recorded: a recorded copy would outlive its withdrawal, so the shell
// document reads it from the handover itself (`readShellInputs`).
function entry(input: HandoverEntry): MachineEntry {
  try {
    return parseMachineEntry({
      externalOrigin: input.launchpad.external_origin,
      authCheckUrl: input.launchpad.auth_check_url,
      authCookieName: input.launchpad.auth_cookie_name,
      listenPort: input.launchpad.listen_port,
      t3codeOrigin: input.t3code.external_origin,
      moduleOriginTemplate: input.modules.origin_template,
      ...(input.mausbot === undefined
        ? {}
        : {
            mausbotOrigin: input.mausbot.external_origin,
            mausbotListenPort: input.mausbot.listen_port,
            ...(input.mausbot.product === undefined
              ? {}
              : { mausbotProduct: input.mausbot.product }),
          }),
      ...(input.browser === undefined
        ? {}
        : {
            browserOrigin: input.browser.external_origin,
            browserListenPort: input.browser.listen_port,
          }),
      ...(input.environment_relay === undefined
        ? {}
        : { environmentRelaySocket: input.environment_relay.socket }),
      ...(input.sign_out === undefined
        ? {}
        : { signOutPath: input.sign_out.path }),
      ...(input.audience === undefined ? {} : { audience: input.audience }),
      ...(input.buddy?.external_origin === undefined
        ? {}
        : { buddyOrigin: input.buddy.external_origin }),
      // Buddy GEN4 (plan LZD-0033): the folder the Folder writes and its
      // profile.
      ...(input.buddy === undefined
        ? {}
        : {
            buddyFolder: input.buddy.folder,
            buddyProfile: input.buddy.profile,
          }),
    });
  } catch {
    throw new MachineContextError("machine-context-invalid");
  }
}

// The origin exactly as the handover declares it (decision F70 point 1). The
// schema already holds it to that form; the binding's own rule is checked
// again so a projection that would not read back refuses the handover.
function accessService(origin: string): Readonly<{ origin: string }> {
  if (!isAccessServiceOrigin(origin))
    throw new MachineContextError("machine-context-invalid");
  return Object.freeze({ origin });
}

// A personal owner as declared, or a free Environment's Lazurio account
// (root decision 0216) as its receipt resolved it.
function personalOwner(input: PersonalMachineContext["owner"]): MachineOwner {
  return input.kind === "account"
    ? Object.freeze({ kind: "account", ...machineAccount(input) })
    : Object.freeze({
        kind: "principal",
        githubLogin: input.github_login,
        githubId: input.github_id,
      });
}

function machineAccount(input: MachineAccount): MachineAccount {
  return Object.freeze({
    username: input.username,
    subject: input.subject,
    github:
      input.github === null
        ? null
        : Object.freeze({ login: input.github.login, id: input.github.id }),
  });
}

// The projection of a validated handover that the Folder records and renders.
// Paths, release inventory and custody repositories stay in the handover file;
// the binding keeps what identifies the Machine, whose it is, how it is
// assigned, which peers it has and how it is entered. Optional handover fields
// that are absent stay absent here, so a binding recorded from an older
// handover is unchanged.
export function machineBinding(
  context: MachineContext,
  contextDigest: string,
): MachineBinding {
  const network =
    context.network === undefined
      ? null
      : Object.freeze({
          headscaleHostname: context.network.headscale_hostname,
        });
  const related = {
    ...(context.relationships === undefined
      ? {}
      : { relationships: relationships(context.relationships) }),
    ...(context.entry === undefined ? {} : { entry: entry(context.entry) }),
    ...(context.access_service === undefined
      ? {}
      : { accessService: accessService(context.access_service.origin) }),
    ...(isPersonal(context) || context.computers === undefined
      ? {}
      : { computers: computers(context.computers) }),
    ...(isPersonal(context) || context.environment === undefined
      ? {}
      : { environment: environment(context.environment) }),
  };
  if (isPersonal(context))
    return Object.freeze({
      contextDigest,
      kind: "personal-vm",
      name: context.machine.name,
      owner: personalOwner(context.owner),
      network,
      host: Object.freeze({
        kind: "provider-estate",
        id: context.host.estate_id,
      }),
      ...related,
    });
  // A Sensitive Environment is an Organization's work VM for one person
  // (Machines plan LZD-0059); the binding's parser checks the same again.
  if (
    context.environment !== undefined &&
    context.owner.assignment?.kind !== "operator"
  )
    throw new MachineContextError("machine-context-invalid");
  return Object.freeze({
    contextDigest,
    kind: "workspace-vm",
    name: context.machine.name,
    owner: Object.freeze({
      kind: "organization",
      organization: context.owner.organization,
      team: context.owner.team ?? null,
      ...(context.owner.assignment === undefined
        ? {}
        : { assignment: assignment(context.owner.assignment) }),
      // The Organization's immutable GitHub id, where the handover names
      // it: what proves a renamed Organization is the same one (#1281).
      ...(context.owner.organization_id === undefined
        ? {}
        : { organizationId: context.owner.organization_id }),
      ...(context.owner.root_repository === undefined
        ? {}
        : {
            rootRepository: Object.freeze({
              locator: context.owner.root_repository.locator,
              repositoryId: context.owner.root_repository.repository_id,
            }),
          }),
    }),
    network,
    host: Object.freeze({
      kind: context.host.kind,
      id:
        context.host.kind === "virtualization-host"
          ? context.host.machine_id
          : context.host.estate_id,
    }),
    ...related,
  });
}

/** The handover's `owner.organization_key` of a work Environment, which the
 * binding does not record: the adoption check and the refresh need it to
 * recognize the one correction of the identity a refresh records
 * (`ownerOrganizationCorrection`). Undefined anywhere else. */
export function ownerOrganizationKey(
  context: MachineContext,
): string | undefined {
  return context.machine.kind === "workspace-vm" &&
    context.owner.kind === "organization"
    ? (context as OrganizationWorkspaceContext).owner.organization_key
    : undefined;
}

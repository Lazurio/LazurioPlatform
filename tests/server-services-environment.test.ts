import { afterEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { contentScope } from "../src/content/model";
import {
  assignedPerson,
  isServerServices,
  type MachineBinding,
  parseMachineBinding,
  unknownAssignment,
} from "../src/folder/machine-binding";
import {
  allowedPresets,
  derivePreset,
  githubIdentity,
  machineAssignment,
  presetProfile,
  presetReference,
  selectablePresets,
} from "../src/folder/presets";
import { renderOutputs } from "../src/folder/preview";
import { workEnvironment } from "../src/github/pilot";
import { launchpadBoot } from "../src/launchpad/boot-document";
import { hasOnboarding } from "../src/launchpad/first-run";
import {
  assignmentText,
  environmentFacts,
  presetLabel,
} from "../src/launchpad/machine-view";
import { messages } from "../src/launchpad/messages";
import {
  assigneeLogin,
  environmentKind,
  operatorLogin,
  presetKinds,
  shellDocument,
} from "../src/launchpad/shell-document";
import { machineInspection } from "../src/machine/cli";
import {
  type OrganizationWorkspaceContext,
  parseMachineContext,
} from "../src/machine/context";
import { projectHandoverServices } from "../src/machine/handover-services";
import schema from "../src/machine/lazurio-machine.v1.schema.json";
import { type Catalog, serverServicesOf } from "../src/organizations/catalog";
import { bindingValues, contextValues } from "../src/recover/private-values";
import { shellMessages } from "../src/shell/messages";
import { environmentName, environmentWho } from "../src/shell/view";
import { githubLoginRefused } from "../src/tools/github-gate";
import { assignmentOf, vaultContextOf } from "../src/vault/context";
import type { VaultHost } from "../src/vault/flow";
import { vaultMembership } from "../src/vault/members";
import { pilotWorld } from "./fixtures/github-pilot";
import { assignments, bindings } from "./fixtures/machine-bindings";
import organization from "./fixtures/machine-context.json";
import personal from "./fixtures/machine-context-personal.json";
import services from "./fixtures/machine-context-services.json";

// Root decision 0209 (plan DEV-6674): an Organization can assign a work
// Environment to host services, shown as "Služby serveru" ("Server services").
// Only Organization Admins enter. Machines gives it the closed handover assignment
// {"kind": "services"} and lists its services (Machines
// docs/server-services.md §2 and §2.1). The fixture is shaped like that
// handover with example names only: its Team is the broker's GitHub Team
// (`server-services`), whose grants scope the brokered GitHub identity, and
// the gateway handles admission independently of the handover.

const bytes = (value: unknown) => Buffer.from(JSON.stringify(value));
const servicesBinding = bindings.services;
const team = derivePreset(servicesBinding);
const organizationPresets = [
  "hosted-organization-personal",
  "hosted-organization-team",
  "hosted-organization-steward",
] as const;

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

test("the vendored schema has Machines' closed `services` assignment and the Organization branch's `services` member", () => {
  const defs = (
    schema as unknown as {
      $defs: Record<string, Record<string, unknown>>;
    }
  ).$defs;
  expect(defs.personal_vm?.additionalProperties).toBe(false);
  expect(defs.personal_vm?.properties).not.toHaveProperty("services");
  const branches = (defs.organization_assignment as { oneOf: unknown[] }).oneOf;
  expect(branches).toContainEqual({
    description: expect.any(String),
    type: "object",
    additionalProperties: false,
    required: ["kind"],
    properties: { kind: { const: "services" } },
  });
  const work = defs.organization_workspace_vm as {
    properties: Record<string, Record<string, unknown>>;
  };
  expect(work.properties.services).toMatchObject({
    type: "array",
    maxItems: 32,
    items: {
      type: "object",
      additionalProperties: false,
      required: ["id", "kind"],
    },
  });
});

test("a services Environment's handover is read exactly as written and observed with no authority", () => {
  const context = parseMachineContext(bytes(services));
  expect(JSON.stringify(context)).toBe(JSON.stringify(services));
  expect(context.owner).toEqual({
    kind: "organization",
    organization: "example",
    organization_key: "Example",
    team: "server-services",
    assignment: { kind: "services" },
  });
  if (context.owner.kind !== "organization") throw new Error("organization");
  expect(Object.isFrozen(context.owner.assignment)).toBe(true);
  if (context.machine.kind !== "workspace-vm") throw new Error("work VM");
  const listed = (context as OrganizationWorkspaceContext).services;
  expect(listed).toEqual(services.services as never);
  expect(Object.isFrozen(listed)).toBe(true);
  expect(context.account).toBeNull();
  expect(machineInspection({ context, digest: "a".repeat(64) })).toEqual({
    kind: "machine-context-observed",
    context,
    digest: "a".repeat(64),
    authority: "none",
  });
  // The assignment alone, on the base work VM of the other fixtures, reads
  // too: Machines may write it without listing a service.
  const bare = {
    ...organization,
    owner: { ...organization.owner, assignment: assignments.services },
  };
  expect(parseMachineContext(bytes(bare)).owner).toMatchObject({
    assignment: { kind: "services" },
  });
});

// Exercise the read-only migration with synthetic wire identifiers. The
// previous contract's fingerprints come from its schema, never from input.
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const obsolete = {
  id: "removed",
  kind: "former",
  repository: "Example/Former",
  page_port: 18410,
};
const removed = {
  kinds: [sha(obsolete.kind), sha("former-second")],
  personal: sha(
    JSON.stringify([obsolete.id, obsolete.kind, obsolete.repository]),
  ),
};
const readPrevious = (value: unknown) =>
  parseMachineContext(bytes(projectHandoverServices(value, removed)));

test("a mixed handover keeps current services in order, identity, entry and vault", () => {
  const [http, diagnostics] = services.services;
  const mixed = {
    ...services,
    services: [
      obsolete,
      http,
      { id: "older", kind: "former-second" },
      diagnostics,
    ],
  };
  const context = readPrevious(mixed);
  expect(context).toEqual(services as never);
  expect(serverServicesOf(context)).toEqual(
    serverServicesOf(parseMachineContext(bytes(services))),
  );
  expect(mixed.services).toHaveLength(4);
  expect(readPrevious({ ...services, services: [obsolete] })).toEqual({
    ...services,
    services: [],
  } as never);
  expect(() => parseMachineContext(bytes(mixed))).toThrow(
    "machine-context-invalid",
  );
});

test("projection does not forgive invalid items, oversized lists or unrelated errors", () => {
  for (const bad of [
    { ...obsolete, hostname: "example.invalid" },
    { ...obsolete, repository: "bad" },
    { ...obsolete, id: "bad id" },
    { ...obsolete, page_port: 1024 },
    { ...obsolete, kind: "unknown" },
    null,
  ]) {
    expect(() =>
      readPrevious({ ...services, services: [obsolete, bad] }),
    ).toThrow("machine-context-invalid");
  }
  expect(() =>
    readPrevious({ ...services, services: Array(33).fill(obsolete) }),
  ).toThrow("machine-context-invalid");
  expect(() =>
    readPrevious({ ...services, services: [obsolete], account: {} }),
  ).toThrow("machine-context-invalid");
});

test("only the exact previous personal service record or an empty list may disappear", () => {
  expect(parseMachineContext(bytes({ ...personal, services: [] }))).toEqual(
    personal as never,
  );
  expect(readPrevious({ ...personal, services: [obsolete] })).toEqual(
    personal as never,
  );
  for (const invalid of [
    [obsolete, obsolete],
    [{ ...obsolete, id: "another" }],
    [{ ...obsolete, repository: "Example/Other" }],
    [{ ...obsolete, page_port: 18500 }],
    [{ ...obsolete, page_port: 18399 }],
    [{ ...obsolete, page_port: 18400.5 }],
    [{ ...obsolete, extra: true }],
  ]) {
    expect(() => readPrevious({ ...personal, services: invalid })).toThrow(
      "machine-context-invalid",
    );
  }
});

const service = services.services[0];
for (const [name, input] of Object.entries({
  "an assignment of another unknown kind": {
    ...services,
    owner: { ...services.owner, assignment: { kind: "server-services" } },
  },
  "a services kind in another case": {
    ...services,
    owner: { ...services.owner, assignment: { kind: "Services" } },
  },
  "a services assignment naming a person": {
    ...services,
    owner: {
      ...services.owner,
      assignment: { kind: "services", github_login: "example", github_id: 1 },
    },
  },
  "a services assignment naming a Team": {
    ...services,
    owner: {
      ...services.owner,
      assignment: { kind: "services", team: "server-services" },
    },
  },
  "a services assignment on the personal branch": {
    ...personal,
    owner: { ...personal.owner, assignment: assignments.services },
  },
  "services on the personal branch": {
    ...personal,
    services: services.services,
  },
  "a service of unknown kind": {
    ...services,
    services: [{ ...service, kind: "database" }],
  },
  "a service without its kind": {
    ...services,
    services: [{ id: "reports-01" }],
  },
  "a service with a hostname": {
    ...services,
    services: [{ ...service, hostname: "reports-01.example.lazurio.io" }],
  },
  "a page on a privileged port": {
    ...services,
    services: [{ ...service, page_port: 1024 }],
  },
  "a page beyond the port range": {
    ...services,
    services: [{ ...service, page_port: 65536 }],
  },
  "services that are no list": {
    ...services,
    services: { "reports-01": service },
  },
}))
  test(`the handover refuses ${name}`, () => {
    expect(() => parseMachineContext(bytes(input))).toThrow(
      "machine-context-invalid",
    );
  });

test("the binding projects the services assignment one to one, names nobody and records no service", () => {
  expect(servicesBinding.owner).toEqual({
    kind: "organization",
    organization: "example",
    team: "server-services",
    assignment: { kind: "services" },
  });
  if (servicesBinding.owner.kind !== "organization")
    throw new Error("organization");
  expect(Object.isFrozen(servicesBinding.owner.assignment)).toBe(true);
  expect("services" in servicesBinding).toBe(false);
  expect(isServerServices(servicesBinding)).toBe(true);
  expect(isServerServices(bindings.assignedTeam)).toBe(false);
  expect(assignedPerson(servicesBinding.owner.assignment)).toBeNull();
  // The binding a Folder stores reads back exactly, and refuses what no
  // handover could project.
  expect(
    parseMachineBinding(JSON.parse(JSON.stringify(servicesBinding))),
  ).toEqual(servicesBinding);
  for (const assignment of [
    { kind: "services", githubLogin: "example", githubId: 12345 },
    { kind: "services", team: "server-services" },
    { kind: "Services" },
    { kind: "server-services" },
  ])
    expect(() =>
      parseMachineBinding({
        ...servicesBinding,
        owner: { ...servicesBinding.owner, assignment },
      }),
    ).toThrow();
  expect(() =>
    parseMachineBinding({
      ...bindings.personal,
      owner: { ...bindings.personal.owner, assignment: { kind: "services" } },
    }),
  ).toThrow();
  // Every match on the kind ends in the guard; a kind no match handles fails.
  expect(() => unknownAssignment("everyone" as never)).toThrow(
    "Invalid Machine assignment",
  );
  expect(() => assignedPerson({ kind: "everyone" } as never)).toThrow(
    "Invalid Machine assignment",
  );
});

test("Služby serveru derive the Team preset and only it: GitHub only through the Organization's broker, never a person's sign-in", () => {
  for (const binding of [servicesBinding, bindings.assignedServices]) {
    expect(machineAssignment(binding)).toBe("services");
    expect(derivePreset(binding)).toBe("hosted-organization-team");
    expect(selectablePresets(binding)).toEqual(["hosted-organization-team"]);
    expect(allowedPresets(binding)).toEqual(organizationPresets);
    expect(presetReference("hosted-organization-team", binding)).toEqual({
      name: "hosted-organization-team",
      version: 1,
      selection: "derived",
    });
    for (const other of [
      "hosted-organization-personal",
      "hosted-organization-steward",
    ] as const)
      expect(() => presetReference(other, binding)).toThrow(
        "Workspace preset is not allowed by the Machine handover",
      );
  }
  if (team === null) throw new Error("derived");
  expect(githubIdentity(team, servicesBinding)).toBe("brokered-organization");
  expect(githubLoginRefused(team, "gh", "login")).toBe(true);
  expect(githubLoginRefused(team, "gh", "ssh-key")).toBe(true);
  // No Začínáme asks the person to sign in to GitHub there, and the hosting
  // prepares its content through the broker.
  expect(hasOnboarding(team)).toBe(false);
  expect(contentScope(team, servicesBinding)).toEqual({
    allowed: false,
    reason: "prepared-by-hosting",
  });
});

test("the GitHub sign-in pilot refuses Služby serveru, also where a Folder's state names a person's Work preset", async () => {
  const world = await pilotWorld({
    preset: "hosted-organization-team",
    machine: servicesBinding,
  });
  cleanups.push(world.cleanup);
  expect(await workEnvironment(world.hostedFolder)).toEqual({
    kind: "refused",
    reason: "not-work-environment",
    preset: "hosted-organization-team",
  });
  // No supported path records the Work preset on Služby serveru (a new
  // choice takes only the Team preset, and a refresh that would derive
  // another preset is blocked); a Folder whose state says so anyway still
  // offers no person's sign-in.
  const forged = await pilotWorld({ preset: "hosted-organization-personal" });
  cleanups.push(forged.cleanup);
  const file = join(forged.folder as string, ".lazurio", "preferences.json");
  const state = JSON.parse(await readFile(file, "utf8"));
  state.machine.owner.assignment = { kind: "services" };
  await writeFile(file, JSON.stringify(state));
  expect(await workEnvironment(forged.hostedFolder)).toEqual({
    kind: "refused",
    reason: "subject-unknown",
    preset: "hosted-organization-personal",
  });
});

test("no person is named or withheld for Služby serveru, and no personal operator owns them", () => {
  const context = parseMachineContext(bytes(services));
  for (const values of [
    bindingValues(servicesBinding),
    contextValues(context),
  ]) {
    const kinds = values.map((entry) => entry.kind);
    expect(kinds).not.toContain("github-login");
    expect(kinds).not.toContain("github-id");
    expect(values).toContainEqual({ kind: "team", value: "server-services" });
    expect(values).toContainEqual({ kind: "organization", value: "example" });
  }
  expect(operatorLogin(servicesBinding)).toBeNull();
  expect(assigneeLogin(servicesBinding, "work")).toBeNull();
  // The operator's and the Automated Environment's person stay withheld.
  expect(
    bindingValues(bindings.assignedOperator).map((entry) => entry.kind),
  ).toContain("github-login");
});

test("the vault of Služby serveru fingerprints its assignment and, like a Team Environment's, adds no person", async () => {
  const context = parseMachineContext(bytes(services));
  const fingerprint = assignmentOf(context);
  expect(fingerprint).toMatch(/^[a-f0-9]{64}$/);
  const assigned = (assignment: unknown) =>
    assignmentOf(
      parseMachineContext(
        bytes({ ...services, owner: { ...services.owner, assignment } }),
      ),
    );
  expect(assigned(assignments.services)).toBe(fingerprint);
  for (const other of [
    assignments.team,
    assignments.operator,
    assignments.automation,
  ])
    expect(assigned(other)).not.toBe(fingerprint);
  if (team === null) throw new Error("derived");
  const own = vaultContextOf({
    handover: context,
    environment: presetKinds[team] as "team",
  });
  expect(own).toMatchObject({
    kind: "own",
    environment: "team",
    organization: "example",
    assignment: fingerprint,
  });
  const host = { context: async () => own } as unknown as VaultHost;
  expect(
    await vaultMembership(host, { subject: "account|1", username: "jana" }),
  ).toEqual({ kind: "vault-member-unknown", reason: "not-managed" });
});

const catalog: Catalog = {
  kind: "catalog",
  organizations: [
    {
      directory: "example_GEN3",
      organization: "example",
      displayName: "Example",
      state: "current",
      issues: [],
      executable: true,
      teams: [{ slug: "server-services", displayName: "Server services" }],
      modules: [],
      repositories: [],
    },
  ],
};

test("the shell names Služby serveru a work Environment, never a Team one, assigned to nobody", () => {
  if (team === null) throw new Error("derived");
  for (const [locale, name, kind] of [
    ["cs", "Služby serveru", "Pracovní"],
    ["en", "Server services", "Work"],
  ] as const) {
    const shell = shellDocument({
      preset: team,
      machine: servicesBinding,
      locale,
      catalog,
    });
    const [environment] = shell.environments;
    if (environment === undefined) throw new Error("The document has one");
    expect(environment).toMatchObject({
      id: "containers-01.example",
      label: name,
      kind: "work",
      organizations: ["example"],
      assignee: null,
      // Shared, for the frame of 0248's addendum of 2026-11-15.
      services: true,
    });
    expect(environment.owner).toBeUndefined();
    expect(shell.operator).toEqual({
      initials: null,
      login: null,
      avatar: null,
    });
    const copy = shellMessages(locale);
    expect(environmentName(environment, copy)).toBe(name);
    expect(environmentWho(environment, copy)).toBe(kind);
    // The Launchpad's first paint takes the same kind.
    const boot = launchpadBoot({
      preset: team,
      machine: servicesBinding,
      locale,
      catalog,
      entry: servicesBinding.entry ?? null,
      tailnet: null,
    });
    expect(boot.shell?.environments[0]?.kind).toBe("work");
  }
  expect(environmentKind(team, servicesBinding)).toBe("work");
  // A Team Environment of the same preset stays a Team one.
  expect(environmentKind(team, bindings.assignedTeam)).toBe("team");
  const teamShell = shellDocument({
    preset: team,
    machine: bindings.assignedTeam as MachineBinding,
    locale: "cs",
    catalog,
  });
  expect(teamShell.environments[0]?.kind).toBe("team");
  expect(teamShell.environments[0]?.services).toBeUndefined();
});

test("Toto Prostředí says the kind, whose it is and who works there in a person's words, and the assignment for support", () => {
  if (team === null) throw new Error("derived");
  const named = (login: string) => (login === "example" ? "Example" : null);
  const cs = messages("cs", "work");
  const en = messages("en", "work");
  const czech = environmentFacts(
    { preset: team, machine: servicesBinding, organization: named, team: null },
    cs,
  );
  expect(czech.facts).toEqual([
    ["Druh", "Pracovní Prostředí se službami serveru"],
    ["Patří", "Example"],
    ["Pracuje v něm", "Admini Organizace"],
  ]);
  expect(czech.support).toContainEqual(["Přiřazení", "Služby serveru"]);
  expect(czech.support).toContainEqual(["Team", "server-services"]);
  const english = environmentFacts(
    { preset: team, machine: servicesBinding, organization: named, team: null },
    en,
  );
  expect(english.facts).toEqual([
    ["Kind", "Work Environment with the server's services"],
    ["Belongs to", "Example"],
    ["Who works in it", "Organization Admins"],
  ]);
  expect(english.support).toContainEqual(["Assignment", "Server services"]);
  // No technical word and no Team kind in what a person reads.
  for (const [, value] of [...czech.facts, ...english.facts]) {
    expect(value).not.toBe("services");
    expect(String(value)).not.toMatch(/kind|hosted-|Týmov|\bTeam\b/);
  }
  expect(assignmentText({ kind: "services" }, cs)).toBe("Služby serveru");
  expect(assignmentText({ kind: "services" }, en)).toBe("Server services");
  // Obecné's choice says the same kind for the Team preset they have; a
  // Team Environment's stays Týmové.
  expect(cs[presetLabel(team, servicesBinding)]).toBe(
    "Pracovní Prostředí se službami serveru",
  );
  expect(cs[presetLabel(team, bindings.assignedTeam)]).toBe("Týmové Prostředí");
  expect(en[presetLabel("hosted-organization-personal", servicesBinding)]).toBe(
    "Work Environment",
  );
});

test("the generated Folder tells agents who enters Služby serveru, that the Team's rules hold there and what people call it", () => {
  if (team === null) throw new Error("derived");
  const render = (machine: MachineBinding, locale: "cs" | "en") =>
    renderOutputs({
      preset: team,
      machine,
      profile: presetProfile(team, "linux", { locale }),
    });
  const czech = render(servicesBinding, "cs");
  const agents = czech["AGENTS.md"];
  expect(agents).toContain(
    "- Přiřazení: Služby serveru (decision 0209). Vstupují sem jen Admini Organizace",
  );
  expect(agents).toContain(
    "Služby serveru jsou součástí serveru Organizace, nejsou Prostředím a nezabírají slot.",
  );
  expect(agents).toContain(
    "- Uživatel: Admin Organizace, který je právě připojený.",
  );
  expect(agents).not.toContain("- Uživatel: člen Teamu");
  // A named person publishes, as from a Team Environment (root 0209 (c)).
  expect(agents).toContain("Komu mám říct, aby tyhle změny publikoval?");
  expect(agents).toContain("brokerovaná identita Organizace");
  const manual = czech["manual/this-machine.md"];
  expect(manual).toContain("Jde ale o Služby serveru (decision 0209)");
  expect(manual).toContain(
    "Služby serveru (rozhodnutí 0209) jsou v pracovní zóně Organizace `example`.",
  );
  expect(manual).not.toContain(
    "Příchozí spojení přijímá jen od členů živého GitHub Teamu, ke kterému je svázaný",
  );
  const english = render(servicesBinding, "en");
  expect(english["AGENTS.md"]).toContain(
    "Server services are part of the Organization’s server. They are not an Environment and take no slot.",
  );
  expect(english["AGENTS.md"]).toContain(
    "- User: whichever Organization Admin is connected now.",
  );
  expect(english["manual/this-machine.md"]).toContain(
    "This, though, is Server services (decision 0209)",
  );
  // A Team Environment's Folder says none of it.
  const teamFolder = render(bindings.assignedTeam, "cs");
  expect(teamFolder["AGENTS.md"]).toContain("- Přiřazení: sdílený Teamem.");
  expect(teamFolder["AGENTS.md"]).toContain("- Uživatel: člen Teamu");
  expect(teamFolder["AGENTS.md"]).not.toContain("Služby serveru");
  expect(teamFolder["manual/this-machine.md"]).not.toContain("Služby serveru");
});

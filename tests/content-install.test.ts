import { afterEach, expect, test } from "bun:test";
import { lstat, readdir, readFile, rename, symlink } from "node:fs/promises";
import { join } from "node:path";
import {
  type InstallRequest,
  installContent,
  planContentInstall,
} from "../src/content/install";
import { createContentJobs } from "../src/content/jobs";
import { tryContentLock } from "../src/content/lock";
import {
  isDestinationName,
  materializationMarker,
} from "../src/content/materialize";
import type { ContentStep } from "../src/content/model";
import {
  classifySlotAccess,
  type OrganizationRole,
  rootBranchRules,
  verifyOrganizationRole,
} from "../src/content/role";
import { contentStatus } from "../src/content/status";
import { syncContent } from "../src/content/sync";
import { contentFact } from "../src/launchpad/content-view";
import { readFolderCatalog } from "../src/organizations/catalog";
import { expectedLegacyProjection } from "../src/organizations/legacy-projection";
import { renameNoReplace } from "../src/platform/rename";
import { type Slot, writeModule } from "./fixtures/catalog-folder";
import {
  alphaRemotes,
  alphaSlots,
  contentHost,
  createWorld,
  presetFolder,
  remoteRepository,
  stubGitHub,
  type World,
  writeOrganizationRoot,
  writeTemplate,
} from "./fixtures/content-world";
import { bindings } from "./fixtures/machine-bindings";
import {
  mkdirOwnedFixture as mkdir,
  writeOwnedFixture as writeFile,
} from "./fixtures/owned-files";
import { runChild } from "./fixtures/run-child";

// Content installation (decision F9, addendum of 2026-10-04): the root first
// into a temporary sibling, verified and published with a no-replace rename;
// the children from the root's own declaration; the preparation of what it
// cloned; the doctor's check. Real git over local bare repositories, a stub
// GitHub, synthetic names only.
const supported = ["darwin", "linux"].includes(process.platform);
const posixTest = test.skipIf(!supported);

let world: World | undefined;
afterEach(async () => {
  await world?.close();
  world = undefined;
});

const alphaReadable = {
  "Alpha/alpha_GEN3": {},
  "Alpha/web": {},
  "Alpha/mission-control": {},
  "Alpha/firmware": {},
  "Alpha/infra": {},
  "Alpha/secret": {},
};

const exists = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );

const summary = (steps: ContentStep[]) =>
  steps
    .filter((step) => step.state !== "running")
    .map(
      (step) => `${step.key}:${step.state}${step.code ? `:${step.code}` : ""}`,
    );

posixTest(
  "renameNoReplace never replaces, not even an empty directory",
  async () => {
    world = await createWorld();
    const from = join(world.root, "from");
    const to = join(world.root, "to");
    await mkdir(from);
    await mkdir(to);
    expect(renameNoReplace(from, to)).toBe("exists");
    expect(await exists(from)).toBe(true);
    const absent = join(world.root, "absent");
    expect(renameNoReplace(from, absent)).toBe("renamed");
    expect(await exists(from)).toBe(false);
    expect(isDestinationName(".hidden")).toBe(false);
    expect(isDestinationName("alpha_GEN3")).toBe(true);
  },
);

posixTest(
  "an Organization installs root first, then the declared children it can read",
  async () => {
    world = await createWorld();
    await alphaRemotes(world);
    const folder = await presetFolder(world, "local");
    const { github } = stubGitHub(world, { repositories: alphaReadable });
    const host = contentHost(world, github);
    const steps: ContentStep[] = [];
    const result = await installContent(
      folder,
      {
        items: [{ kind: "organization", login: "Alpha" }],
        roots: { alpha: "Alpha/alpha_GEN3" },
      },
      (step) => steps.push(step),
      host,
    );
    expect(result.kind).toBe("content-install");
    if (result.kind !== "content-install") return;
    expect(result.state).toBe("succeeded");
    // Every step reports running, then its end; in the fixed order.
    expect(steps.map((step) => `${step.key}:${step.state}`)).toEqual([
      "access:running",
      "access:done",
      "root:running",
      "root:done",
      "modules:running",
      "modules:done",
      "preparation:running",
      "preparation:done",
      "check:running",
      "check:done",
    ]);
    const root = join(folder, "organizations", "alpha_GEN3");
    expect(await exists(join(root, "lazurio.organization.json"))).toBe(true);
    const outcome = result.items[0];
    expect(outcome?.directory).toBe("organizations/alpha_GEN3");
    expect(outcome?.repository).toBe("Alpha/alpha_GEN3");
    expect(
      Object.fromEntries(
        (outcome?.repositories ?? []).map((entry) => [
          entry.path,
          entry.result,
        ]),
      ),
    ).toEqual({
      infra: "excluded",
      "mission-control": "materialized",
      "mission-control/db": "excluded",
      "productionspace/firmware": "materialized",
      "workspace/docs": "denied",
      "workspace/odd": "blocked",
      "workspace/planned": "no-repository",
      // A verified Organization Owner (the stub's default membership) installs the
      // restricted slot too.
      "workspace/secret": "materialized",
      "workspace/secret/db": "excluded",
      "workspace/web": "materialized",
    });
    expect(outcome?.role).toBe("organization-owner");
    for (const path of [
      "workspace/web",
      "mission-control",
      "productionspace/firmware",
      "workspace/secret",
    ])
      expect(await exists(join(root, path, ".git"))).toBe(true);
    for (const path of [
      "workspace/docs",
      "workspace/odd",
      "infra",
      "mission-control/db",
      "workspace/secret/db",
    ])
      expect(await exists(join(root, path))).toBe(false);
    // Only the modules this run cloned are prepared; never productionspace.
    expect(host.prepared.sort()).toEqual([
      "alpha/mission-control",
      "alpha/web",
    ]);
    // No temporary sibling is left anywhere.
    for (const directory of [
      join(folder, "organizations"),
      root,
      join(root, "workspace"),
      join(root, "productionspace"),
    ])
      expect(
        (await readdir(directory)).filter((name) =>
          name.includes(".lazurio-content-"),
        ),
      ).toEqual([]);
    // The catalog now holds the Organization.
    const catalog = await readFolderCatalog(folder);
    expect(catalog.organizations.map((entry) => entry.forgeLogin)).toEqual([
      "Alpha",
    ]);
    // And the status of this workstation lists it as present.
    expect((await contentStatus(folder, host)).items).toEqual([
      {
        kind: "organization",
        login: "Alpha",
        name: "Alpha Company",
        state: "present",
      },
      {
        kind: "personalspace",
        login: "example",
        state: "absent",
        onGitHub: "missing",
      },
    ]);
    // A second install of a present Organization takes the root as it is,
    // clones nothing more and prepares nothing.
    const again: ContentStep[] = [];
    const second = await installContent(
      folder,
      { items: [{ kind: "organization", login: "alpha" }] },
      (step) => again.push(step),
      host,
    );
    expect(second.kind === "content-install" && second.state).toBe("succeeded");
    expect(summary(again)).toEqual([
      "access:done",
      "root:done",
      "modules:done",
      "preparation:skipped",
      "check:done",
    ]);
    expect(
      again.find((step) => step.key === "root" && step.state === "done")
        ?.detail,
    ).toBe("present at organizations/alpha_GEN3");
  },
  60_000,
);

// ---- The person's live role ----------------------------------------------

test("the role GitHub confirms, and the scope it gives", () => {
  const owner = { kind: "member", state: "active", role: "admin" } as const;
  const member = { kind: "member", state: "active", role: "member" } as const;
  const none = { kind: "none" } as const;
  const verify = (
    requested: OrganizationRole | null,
    membership: Parameters<typeof verifyOrganizationRole>[0]["membership"],
    rootPermission: "admin" | "maintain" | "write" | "triage" | "read" | null,
  ) => {
    const answer = verifyOrganizationRole({
      requested,
      membership,
      rootPermission,
    });
    return answer.kind === "verified"
      ? `${answer.role}:${answer.restricted}`
      : "unverified";
  };
  // A stale caller cannot request administrative standing through GitHub.
  expect(verify("organization-admin" as OrganizationRole, owner, "admin")).toBe(
    "unverified",
  );
  expect(verify(null, owner, "admin")).toBe("organization-owner:include");
  expect(verify(null, member, "admin")).toBe("module-maintainer:exclude");
  expect(verify(null, member, "maintain")).toBe("module-maintainer:exclude");
  expect(verify(null, member, "write")).toBe("module-contributor:exclude");
  // A Module Reader: read or triage on the root, and an active member.
  expect(verify(null, member, "triage")).toBe("module-reader:exclude");
  expect(verify(null, member, "read")).toBe("module-reader:exclude");
  // Read alone names no one: a public root answers read to every account.
  expect(verify(null, none, "read")).toBe("unverified");
  expect(verify(null, none, "triage")).toBe("unverified");
  expect(
    verify(null, { kind: "member", state: "pending", role: "member" }, "read"),
  ).toBe("unverified");
  expect(verify(null, { kind: "unavailable" }, "read")).toBe("unverified");
  expect(verify(null, member, null)).toBe("unverified");
  // Write needs no membership (as before): an outside collaborator Module Contributor.
  expect(verify(null, none, "write")).toBe("module-contributor:exclude");
  expect(verify(null, none, null)).toBe("unverified");
  expect(verify("organization-owner", owner, null)).toBe(
    "organization-owner:include",
  );
  expect(verify("organization-owner", member, "admin")).toBe("unverified");
  expect(
    verify(
      "organization-owner",
      { kind: "member", state: "pending", role: "admin" },
      null,
    ),
  ).toBe("unverified");
  expect(verify("module-maintainer", none, "maintain")).toBe(
    "module-maintainer:exclude",
  );
  expect(verify("module-maintainer", owner, "write")).toBe("unverified");
  expect(verify("module-contributor", owner, "admin")).toBe(
    "module-contributor:exclude",
  );
  expect(verify("module-contributor", none, "read")).toBe("unverified");
  expect(verify("module-contributor", member, "triage")).toBe("unverified");
  expect(verify("module-reader", member, "read")).toBe("module-reader:exclude");
  expect(verify("module-reader", member, "triage")).toBe(
    "module-reader:exclude",
  );
  // Anyone may choose the narrowest scope GitHub confirms.
  expect(verify("module-reader", member, "write")).toBe(
    "module-reader:exclude",
  );
  expect(verify("module-reader", owner, "admin")).toBe("module-reader:exclude");
  expect(verify("module-reader", none, "read")).toBe("unverified");
  expect(verify("module-reader", none, "admin")).toBe("unverified");
  expect(verify("module-reader", { kind: "unavailable" }, "read")).toBe(
    "unverified",
  );
  expect(verify("module-reader", member, null)).toBe("unverified");
  expect(classifySlotAccess({ default_access: "private" })).toBe("restricted");
  expect(classifySlotAccess({ default_access: "role_based" })).toBe("ordinary");
  expect(classifySlotAccess({})).toBe("ordinary");
  expect(classifySlotAccess({ default_access: "everyone" })).toBe("unknown");
  expect(classifySlotAccess({ required_roles: "builder" })).toBe("unknown");
});

// The capability is asked where the role depends on it: for write, and for
// write or more when the Module Contributor is asked for; a public root
// always can have branch rules.
test("the root's branch rules are asked only where the Module role depends on them", async () => {
  const asked: string[] = [];
  const ask = async (owner: string, name: string) => {
    asked.push(`${owner}/${name}`);
    return "unavailable" as const;
  };
  const root = { fullName: "Alpha/alpha_GEN3", private: true };
  const rules = (
    permission: "admin" | "maintain" | "write" | "read" | null,
    requested: OrganizationRole | null,
    repository = root,
  ) => rootBranchRules(repository, permission, ask, requested);
  expect(await rules("write", null)).toBe("unavailable");
  expect(await rules("maintain", "module-contributor")).toBe("unavailable");
  expect(await rules("admin", "module-contributor")).toBe("unavailable");
  expect(asked).toHaveLength(3);
  expect(await rules("maintain", null)).toBe("unknown");
  expect(await rules("maintain", "module-maintainer")).toBe("unknown");
  expect(await rules("read", "module-contributor")).toBe("unknown");
  expect(await rules(null, "module-contributor")).toBe("unknown");
  expect(asked).toHaveLength(3);
  expect(
    await rules("write", null, {
      fullName: "Alpha/alpha_GEN3",
      private: false,
    }),
  ).toBe("available");
  expect(asked).toHaveLength(3);
  expect(await rootBranchRules(root, "write", undefined)).toBe("unknown");
});

// Root decision 0232: `write` is the Module Contributor where the repository
// can have branch rules and the Module Maintainer where it cannot; an
// unknown answer never makes anyone a Module Maintainer.
test("write on the root is the Module role its branch-rule capability makes it", () => {
  const member = { kind: "member", state: "active", role: "member" } as const;
  const verify = (
    requested: OrganizationRole | null,
    rootPermission: "admin" | "maintain" | "write" | "triage" | "read" | null,
    rootBranchRules: "available" | "unavailable" | "unknown" | undefined,
  ) => {
    const answer = verifyOrganizationRole({
      requested,
      membership: member,
      rootPermission,
      rootBranchRules,
    });
    return answer.kind === "verified" ? answer.role : answer.detail;
  };
  // Live resolution.
  expect(verify(null, "write", "available")).toBe("module-contributor");
  expect(verify(null, "write", "unavailable")).toBe("module-maintainer");
  expect(verify(null, "write", "unknown")).toBe("module-contributor");
  expect(verify(null, "write", undefined)).toBe("module-contributor");
  for (const rules of ["available", "unavailable", "unknown"] as const) {
    expect(verify(null, "maintain", rules)).toBe("module-maintainer");
    expect(verify(null, "admin", rules)).toBe("module-maintainer");
    expect(verify(null, "read", rules)).toBe("module-reader");
  }
  // --role module-maintainer: maintain anywhere, write only where the root
  // cannot have branch rules.
  expect(verify("module-maintainer", "maintain", "available")).toBe(
    "module-maintainer",
  );
  expect(verify("module-maintainer", "write", "unavailable")).toBe(
    "module-maintainer",
  );
  expect(verify("module-maintainer", "write", "available")).toContain(
    "which can have branch rules",
  );
  expect(verify("module-maintainer", "write", "unknown")).toContain(
    "GitHub did not say whether the repository can have branch rules",
  );
  expect(verify("module-maintainer", "read", "unavailable")).toContain(
    "no maintain permission",
  );
  // --role module-contributor: write or more; where the root cannot have
  // branch rules there is no Module Contributor, and write is the Module
  // Maintainer.
  expect(verify("module-contributor", "write", "available")).toBe(
    "module-contributor",
  );
  expect(verify("module-contributor", "write", "unknown")).toBe(
    "module-contributor",
  );
  expect(verify("module-contributor", "write", "unavailable")).toBe(
    "module-maintainer",
  );
  expect(verify("module-contributor", "maintain", "available")).toBe(
    "module-contributor",
  );
  expect(verify("module-contributor", "maintain", "unavailable")).toBe(
    "module-maintainer",
  );
  expect(verify("module-contributor", "admin", "unavailable")).toBe(
    "module-maintainer",
  );
  expect(verify("module-contributor", "read", "available")).toContain(
    "no write permission",
  );
});

async function installAlpha(
  github: ReturnType<typeof stubGitHub>["github"],
  folder: string,
  roles?: Record<string, OrganizationRole>,
) {
  const steps: ContentStep[] = [];
  const result = await installContent(
    folder,
    {
      items: [{ kind: "organization", login: "Alpha" }],
      roots: { alpha: "Alpha/alpha_GEN3" },
      ...(roles === undefined ? {} : { roles }),
    },
    (step) => steps.push(step),
    contentHost(world as World, github),
  );
  return { steps, result };
}

const results = (
  result: Awaited<ReturnType<typeof installContent>>,
): Record<string, string> =>
  result.kind === "content-install"
    ? Object.fromEntries(
        (result.items[0]?.repositories ?? []).map((entry) => [
          entry.path,
          entry.result,
        ]),
      )
    : {};

posixTest(
  "a Module Contributor, Module Maintainer or Module Reader never gets the restricted slots, and GitHub is not asked for them",
  async () => {
    world = await createWorld();
    await alphaRemotes(world);
    for (const [role, permission, roles] of [
      // Resolved live: not an Organization Owner, write on the root.
      ["module-contributor", "write", undefined],
      // Asserted: maintain on the root.
      [
        "module-maintainer",
        "maintain",
        { alpha: "module-maintainer" } as const,
      ],
      // An Organization Owner may choose the narrower Module Contributor
      // scope.
      ["module-contributor", "admin", { alpha: "module-contributor" } as const],
      // Resolved live: an active member who only reads the root.
      ["module-reader", "read", undefined],
      // Asserted: triage on the root, an active member.
      ["module-reader", "triage", { alpha: "module-reader" } as const],
    ] as const) {
      const folder = await presetFolder(world, "local");
      // A Module Reader reads every repository it gets and writes none of
      // them: read is all the install asks of a repository.
      const readOnly = role === "module-reader";
      const { github, calls } = stubGitHub(world, {
        repositories: {
          ...Object.fromEntries(
            Object.keys(alphaReadable).map((name) => [
              name,
              readOnly ? { permission: "read" as const } : {},
            ]),
          ),
          "Alpha/alpha_GEN3": { permission },
        },
        membership:
          permission === "admin"
            ? { kind: "member", state: "active", role: "admin" }
            : { kind: "member", state: "active", role: "member" },
      });
      const { steps, result } = await installAlpha(github, folder, roles);
      expect(result.kind === "content-install" && result.state).toBe(
        "succeeded",
      );
      expect(result.kind === "content-install" && result.items[0]?.role).toBe(
        role,
      );
      expect(
        steps.find((step) => step.key === "access" && step.state === "done")
          ?.detail,
      ).toBe(
        `as example (${role}, restricted slots excluded); root Alpha/alpha_GEN3 (named)`,
      );
      const scoped = results(result);
      expect(scoped["workspace/secret"]).toBe("excluded_by_role_scope");
      expect(scoped["workspace/secret/db"]).toBe("excluded_by_role_scope");
      expect(scoped["workspace/web"]).toBe("materialized");
      // Not shared by intent is no warning (issue #946): the restricted
      // slot, the denied `docs` and the `planned` slot without a repository
      // are notes; only `odd`, whose access cannot be classified, has a
      // reason.
      expect(
        steps.find((step) => step.key === "check" && step.state === "done")
          ?.detail,
      ).toBe("executable; 6 modules, 1 with a reason (see lazurio doctor)");
      expect(scoped["mission-control"]).toBe("materialized");
      expect(scoped["productionspace/firmware"]).toBe("materialized");
      expect(
        await exists(
          join(folder, "organizations", "alpha_GEN3", "workspace", "secret"),
        ),
      ).toBe(false);
      // No provider operation for anything in the restricted scope.
      expect(
        calls.some(
          (call) =>
            call.kind === "repository" &&
            call.args.join("/").toLowerCase().startsWith("alpha/secret"),
        ),
      ).toBe(false);
      // An asserted Module Maintainer or Module Contributor is confirmed by
      // the repository permission alone; the membership is not asked. A
      // Module Reader's is.
      expect(calls.some((call) => call.kind === "membership")).toBe(
        roles === undefined || role === "module-reader",
      );
    }
  },
  90_000,
);

// A module's declared data mount (launchpad-parity B7, amended 2026-10-17):
// installed with its module, on its declared branch, by the same function;
// left out while its module is not there.
posixTest(
  "a declared data mount is materialized on its branch below a module that is there, and excluded below one that is not",
  async () => {
    world = await createWorld();
    const dataSlot = (module: string): Slot => ({
      path: `workspace/${module}/db`,
      slug: `${module}-data`,
      materialization: "repository_db_mount",
      git: { url: `git@github.com:Alpha/${module}-data.git`, branch: "v3" },
    });
    await alphaRemotes(world, {
      slots: [...alphaSlots, dataSlot("web"), dataSlot("docs")],
    });
    await remoteRepository(
      world,
      "Alpha/web-data",
      (directory) => writeFile(join(directory, "README.md"), "web data"),
      "v3",
    );
    const folder = await presetFolder(world, "local");
    const { github, calls } = stubGitHub(world, {
      repositories: {
        ...alphaReadable,
        "Alpha/web-data": {},
        "Alpha/docs-data": {},
      },
    });
    const first = await installAlpha(github, folder);
    expect(first.result.kind === "content-install" && first.result.state).toBe(
      "succeeded",
    );
    const installed = results(first.result);
    expect(installed["workspace/web"]).toBe("materialized");
    expect(installed["workspace/web/db"]).toBe("materialized");
    // `docs` is denied, so its data mount waits for it, unasked.
    expect(installed["workspace/docs"]).toBe("denied");
    expect(installed["workspace/docs/db"]).toBe("excluded");
    // A database slot without `repository_db_mount` stays out, as before.
    expect(installed["mission-control/db"]).toBe("excluded");
    expect(
      calls.some(
        (call) =>
          call.kind === "repository" &&
          call.args.join("/").toLowerCase() === "alpha/docs-data",
      ),
    ).toBe(false);
    const db = join(folder, "organizations", "alpha_GEN3", "workspace/web/db");
    const branch = await runChild(
      ["git", "-C", db, "symbolic-ref", "--short", "HEAD"],
      { env: { PATH: Bun.env.PATH ?? "/usr/bin:/bin", HOME: db } },
    );
    expect(branch.stdout.trim()).toBe("v3");
    expect(await readFile(join(db, "README.md"), "utf8")).toBe("web data");
    // A second install finds both present and changes nothing.
    const second = await installAlpha(github, folder);
    expect(results(second.result)["workspace/web/db"]).toBe("present");
  },
  60_000,
);

posixTest(
  "a role GitHub does not confirm fails closed before anything is cloned",
  async () => {
    world = await createWorld();
    await alphaRemotes(world);
    for (const [membership, permission, roles] of [
      // The Organization Owner's form (the CLI without --role), but only a
      // member.
      [
        { kind: "member", state: "active", role: "member" },
        "admin",
        { alpha: "organization-owner" },
      ],
      // A pending Organization Owner invitation is not an Organization
      // Owner.
      [
        { kind: "member", state: "pending", role: "admin" },
        "read",
        { alpha: "organization-owner" },
      ],
      // Asserted Module Maintainer with write only.
      [{ kind: "none" }, "write", { alpha: "module-maintainer" }],
      // Asserted Module Contributor with read only.
      [{ kind: "none" }, "read", { alpha: "module-contributor" }],
      // Resolved live (the Launchpad): read, but not a member (a public
      // root answers read to every account).
      [{ kind: "none" }, "read", undefined],
      // Resolved live while GitHub does not answer the membership.
      [{ kind: "unavailable" }, "read", undefined],
      // Asserted Module Reader: not a member, or a pending invitation.
      [{ kind: "none" }, "read", { alpha: "module-reader" }],
      [
        { kind: "member", state: "pending", role: "member" },
        "triage",
        { alpha: "module-reader" },
      ],
    ] as const) {
      const folder = await presetFolder(world, "local");
      const { github, calls } = stubGitHub(world, {
        repositories: { ...alphaReadable, "Alpha/alpha_GEN3": { permission } },
        membership,
      });
      const { steps, result } = await installAlpha(
        github,
        folder,
        roles === undefined ? undefined : { ...roles },
      );
      expect(summary(steps)).toEqual(["access:failed:role-unverified"]);
      expect(result.kind === "content-install" && result.failure?.code).toBe(
        "role-unverified",
      );
      expect(await readdir(join(folder, "organizations"))).toEqual([]);
      // Only the root was asked about; no child.
      expect(
        calls
          .filter((call) => call.kind === "repository")
          .map((call) => call.args.join("/")),
      ).toEqual(["Alpha/alpha_GEN3"]);
    }
  },
  60_000,
);

// ---- Where the root is: a name is only a candidate --------------------------

/** A root `Alpha/<name>` that declares itself (or `declares` another
 * repository, or none), with the one module `web`. */
async function alphaRoot(
  name: string,
  declares: string | null = `Alpha/${name}`,
) {
  await remoteRepository(world as World, `Alpha/${name}`, (directory) =>
    writeOrganizationRoot(directory, {
      slug: "alpha",
      forge: "Alpha",
      slots: [alphaSlots[0] as Slot],
      ...(declares === null ? {} : { root: declares }),
    }),
  );
}

async function resolveAlpha(
  github: ReturnType<typeof stubGitHub>["github"],
  folder: string,
  root?: NonNullable<InstallRequest["roots"]>[string],
) {
  const steps: ContentStep[] = [];
  const result = await installContent(
    folder,
    {
      items: [{ kind: "organization", login: "Alpha" }],
      ...(root === undefined ? {} : { roots: { alpha: root } }),
    },
    (step) => steps.push(step),
    contentHost(world as World, github),
  );
  return { steps, result };
}

const accessDetail = (steps: ContentStep[]) =>
  steps.find((step) => step.key === "access" && step.state !== "running");

const pin = {
  repository: "Alpha/alpha_GEN4",
  organizationId: "1",
  repositoryId: "42",
};
const archive = { archived: true, permission: "read" as const, databaseId: 41 };

async function verifiedAlpha(
  name = "alpha_GEN4",
  repositoryId = "42",
  root = pin.repository,
) {
  await remoteRepository(world as World, `Alpha/${name}`, async (directory) => {
    await writeOrganizationRoot(directory, {
      slug: "alpha",
      forge: "Alpha",
      slots: [alphaSlots[0] as Slot],
      root,
    });
    const path = join(directory, "lazurio.organization.json");
    const document = JSON.parse(await readFile(path, "utf8"));
    delete document.compatibility;
    Object.assign(document.organization.forge_binding, {
      binding_state: "verified",
      organization_id: "1",
    });
    Object.assign(document.root_repository, {
      binding_state: "verified",
      repository_id: repositoryId,
    });
    await writeFile(path, JSON.stringify(document));
  });
}

posixTest(
  "a pinned root needs a GitHub identity and must respect the handover owner",
  async () => {
    world = await createWorld();
    await verifiedAlpha();
    for (const [base, anonymous] of [
      [bindings.organizationPublic, true],
      [bindings.organization, false],
    ] as const) {
      if (base.owner.kind !== "organization") throw new Error("Wrong fixture");
      const folder = await presetFolder(world, "hosted-organization-personal", {
        ...base,
        owner: { ...base.owner, organization: "alpha", organizationId: 2 },
      });
      const { github, calls } = stubGitHub(world, {
        repositories: { [pin.repository]: { databaseId: 42 } },
      });
      const { steps } = await resolveAlpha(github, folder, pin);
      expect(summary(steps)).toEqual([
        anonymous
          ? "access:failed:root-declaration-mismatch"
          : "access:failed:root-owner-mismatch",
      ]);
      if (anonymous) expect(calls).toEqual([]);
      expect(await readdir(join(folder, "organizations"))).toEqual([]);
    }
  },
);

posixTest(
  "verified root IDs must agree with GitHub even during discovery",
  async () => {
    world = await createWorld();
    await verifiedAlpha();
    await alphaRoot("alpha_GEN3");
    for (const live of [
      { databaseId: 99 },
      {
        databaseId: 42,
        owner: { login: "Alpha", databaseId: 2, kind: "Organization" },
      },
      {},
    ]) {
      const folder = await presetFolder(world, "local");
      const { github, calls } = stubGitHub(world, {
        repositories: {
          [pin.repository]: live,
          "Alpha/alpha_GEN3": archive,
        },
      });
      const { steps } = await resolveAlpha(github, folder);
      expect(summary(steps)).toEqual([
        "access:failed:root-declaration-mismatch",
      ]);
      expect(calls.filter((c) => c.kind === "declaration")).toHaveLength(1);
      expect(await readdir(join(folder, "organizations"))).toEqual([]);
    }
  },
  30_000,
);

posixTest(
  "a scan keeps the verified IDs of a root with a nonstandard name",
  async () => {
    world = await createWorld();
    await verifiedAlpha("home", "42", "Alpha/home");
    const folder = await presetFolder(world, "local");
    const { github } = stubGitHub(world, {
      repositories: { "Alpha/home": { databaseId: 43 } },
    });
    const { steps } = await resolveAlpha(github, folder);
    expect(summary(steps)).toEqual(["access:failed:root-declaration-mismatch"]);
    expect(await readdir(join(folder, "organizations"))).toEqual([]);
  },
);

posixTest(
  "a pinned root recovers into an empty Folder and refuses replacement before installing children",
  async () => {
    world = await createWorld();
    await verifiedAlpha();
    await alphaRoot("alpha_GEN3");
    await remoteRepository(world, "Alpha/web", (directory) =>
      writeModule(directory, "alpha", { id: "web" }),
    );
    const folder = await presetFolder(world, "local");
    const repositories = {
      [pin.repository]: { databaseId: 42 },
      "Alpha/alpha_GEN3": archive,
      "Alpha/web": {},
    };
    const { github } = stubGitHub(world, { repositories });
    for (const target of [folder, await presetFolder(world, "local")]) {
      const { result } = await resolveAlpha(github, target, pin);
      expect(result.kind === "content-install" && result.state).toBe(
        "succeeded",
      );
      expect(
        await exists(
          join(target, "organizations", "alpha_GEN4", "workspace", "web"),
        ),
      ).toBe(true);
    }
    const work = join(folder, "organizations", "alpha_GEN4", "local.txt");
    await writeFile(work, "preserve");
    const replaced = stubGitHub(world, {
      repositories: { ...repositories, [pin.repository]: { databaseId: 43 } },
    });
    const held = await resolveAlpha(replaced.github, folder);
    expect(
      held.result.kind === "content-install" && held.result.failure?.code,
    ).toBe("root-declaration-mismatch");
    expect(replaced.calls.some((c) => c.args[1] === "web")).toBe(false);
    expect(await readFile(work, "utf8")).toBe("preserve");
    for (const wrong of [
      { ...pin, repositoryId: "43" },
      { ...pin, organizationId: "2" },
    ]) {
      const fresh = await presetFolder(world, "local");
      const { steps } = await resolveAlpha(github, fresh, wrong);
      expect(summary(steps)).toEqual([
        "access:failed:root-declaration-mismatch",
      ]);
      expect(await readdir(join(fresh, "organizations"))).toEqual([]);
    }
  },
  30_000,
);

posixTest(
  "a pinned recovery never falls back to a readable archive or accepts it in place",
  async () => {
    world = await createWorld();
    await alphaRoot("alpha_GEN3");
    await alphaRoot("alpha_GEN4");
    await remoteRepository(world, "Alpha/web", (directory) =>
      writeModule(directory, "alpha", { id: "web" }),
    );
    const repositories = { "Alpha/alpha_GEN3": archive, "Alpha/web": {} };
    for (const live of [
      undefined,
      "unavailable",
      { databaseId: 42 },
    ] as const) {
      const folder = await presetFolder(world, "local");
      const { github, calls } = stubGitHub(world, {
        repositories: {
          ...repositories,
          ...(live === undefined ? {} : { [pin.repository]: live }),
        },
      });
      const { steps } = await resolveAlpha(github, folder, pin);
      expect(summary(steps)).toEqual([
        live === "unavailable"
          ? "access:failed:github-unavailable"
          : "access:failed:root-declaration-mismatch",
      ]);
      expect(calls.some((c) => c.args[1]?.toLowerCase() === "alpha_gen3")).toBe(
        false,
      );
      expect(await readdir(join(folder, "organizations"))).toEqual([]);
    }
    const folder = await presetFolder(world, "local");
    const { github } = stubGitHub(world, {
      repositories,
      membership: { kind: "member", state: "active", role: "member" },
    });
    const retained = await resolveAlpha(github, folder, "Alpha/alpha_GEN3");
    expect(
      retained.result.kind === "content-install" && retained.result.state,
    ).toBe("succeeded");
    const { steps } = await resolveAlpha(github, folder, pin.repository);
    expect(summary(steps)).toEqual(["access:failed:root-declaration-mismatch"]);
    expect(await readdir(join(folder, "organizations"))).toEqual([
      "alpha_GEN3",
    ]);
  },
  30_000,
);

posixTest(
  "a copied declaration cannot hide a change of live ID during the clone",
  async () => {
    world = await createWorld();
    await verifiedAlpha();
    const first = stubGitHub(world, {
      repositories: { [pin.repository]: { databaseId: 42 } },
    }).github;
    for (const [answer, code] of [
      [{ databaseId: 43 }, "root-declaration-mismatch"],
      ["unavailable", "github-unavailable"],
      [{ readable: false }, "root-denied"],
    ] as const) {
      const folder = await presetFolder(world, "local");
      const second = stubGitHub(world, {
        repositories: { [pin.repository]: answer },
      }).github;
      let reads = 0;
      const github: typeof first = {
        ...first,
        repository: (owner, name) =>
          (++reads === 1 ? first : second).repository(owner, name),
      };
      const { steps } = await resolveAlpha(github, folder, pin);
      expect(summary(steps)).toEqual(["access:done", `root:failed:${code}`]);
      expect(await readdir(join(folder, "organizations"))).toEqual([]);
    }
  },
  30_000,
);

for (const change of ["replace", "drop"]) {
  posixTest(
    `the clone cannot ${change} the verified IDs after discovery`,
    async () => {
      world = await createWorld();
      await verifiedAlpha("declaring");
      if (change === "replace") await verifiedAlpha("alpha_GEN4", "43");
      else await alphaRoot("alpha_GEN4");
      const folder = await presetFolder(world, "local");
      const stub = stubGitHub(world, {
        repositories: {
          [pin.repository]: { databaseId: 42 },
          "Alpha/declaring": {},
        },
      }).github;
      const github: typeof stub = {
        ...stub,
        declaration: () => stub.declaration("Alpha", "declaring"),
      };
      const { steps } = await resolveAlpha(github, folder);
      expect(summary(steps)).toEqual([
        "access:done",
        "root:failed:root-declaration-mismatch",
      ]);
      expect(await readdir(join(folder, "organizations"))).toEqual([]);
    },
    30_000,
  );
}

posixTest(
  "the conventional name is accepted when the repository declares itself the root",
  async () => {
    world = await createWorld();
    await alphaRemotes(world);
    const folder = await presetFolder(world, "local");
    const { github, calls } = stubGitHub(world, {
      repositories: alphaReadable,
    });
    const { steps, result } = await resolveAlpha(github, folder);
    expect(result.kind === "content-install" && result.state).toBe("succeeded");
    expect(accessDetail(steps)?.detail).toBe(
      "as example (organization-owner); root Alpha/alpha_GEN3 (by name)",
    );
    // Its declaration was read before anything was cloned; no scan.
    // (GitHub compares names case-insensitively; the login is as named.)
    // GEN4 first (it does not exist here), then GEN3 (LZD-0041 G1).
    expect(
      calls
        .filter((call) => call.kind === "declaration")
        .map((call) => call.args),
    ).toEqual([
      ["Alpha", "Alpha_GEN4"],
      ["Alpha", "Alpha_GEN3"],
    ]);
    expect(calls.some((call) => call.kind === "organizationRepositories")).toBe(
      false,
    );
    expect(await readdir(join(folder, "organizations"))).toEqual([
      "alpha_GEN3",
    ]);
  },
  30_000,
);

posixTest(
  "the GEN4 name candidate comes before GEN3, each only when it declares itself the root (LZD-0041 G1)",
  async () => {
    for (const [label, gen4Declares, expected] of [
      // A GEN4 root that declares itself is taken, the GEN3 root not asked.
      ["gen4", "Alpha/alpha_GEN4", "alpha_GEN4"],
      // A GEN4 repository whose data still name GEN3 (before its data
      // commit) is passed over for the GEN3 root that declares itself.
      ["gen4-not-yet", "Alpha/alpha_GEN3", "alpha_GEN3"],
    ] as const) {
      world = await createWorld();
      await alphaRoot("alpha_GEN4", gen4Declares);
      await alphaRoot("alpha_GEN3");
      await remoteRepository(world, "Alpha/web", (directory) =>
        writeModule(directory, "alpha", { id: "web" }),
      );
      const folder = await presetFolder(world, "local");
      const { github, calls } = stubGitHub(world, {
        repositories: {
          "Alpha/alpha_GEN4": {},
          "Alpha/alpha_GEN3": {},
          "Alpha/web": {},
        },
      });
      const { steps, result } = await resolveAlpha(github, folder);
      expect([
        label,
        result.kind === "content-install" && result.state,
      ]).toEqual([label, "succeeded"]);
      expect([label, accessDetail(steps)?.detail]).toEqual([
        label,
        `as example (organization-owner); root Alpha/${expected} (by name)`,
      ]);
      expect(
        calls.some((call) => call.kind === "organizationRepositories"),
      ).toBe(false);
      expect([label, await readdir(join(folder, "organizations"))]).toEqual([
        label,
        [expected],
      ]);
    }
  },
  60_000,
);

posixTest(
  "a name that does not declare itself the root is passed over for the one that does",
  async () => {
    world = await createWorld();
    // alpha_GEN3 exists but declares no root; home declares itself.
    await alphaRoot("alpha_GEN3", null);
    await alphaRoot("home");
    await remoteRepository(world, "Alpha/web", (directory) =>
      writeModule(directory, "alpha", { id: "web" }),
    );
    const folder = await presetFolder(world, "local");
    const { github, calls } = stubGitHub(world, {
      repositories: {
        "Alpha/alpha_GEN3": {},
        "Alpha/home": {},
        "Alpha/web": {},
      },
    });
    const { steps, result } = await resolveAlpha(github, folder);
    expect(result.kind === "content-install" && result.state).toBe("succeeded");
    expect(accessDetail(steps)?.detail).toBe(
      "as example (organization-owner); root Alpha/home (by scan)",
    );
    expect(calls.some((call) => call.kind === "organizationRepositories")).toBe(
      true,
    );
    expect(await readdir(join(folder, "organizations"))).toEqual(["home"]);
    expect(
      await exists(join(folder, "organizations", "home", "workspace", "web")),
    ).toBe(true);
  },
  30_000,
);

posixTest(
  "a root whose cloned commit does not declare itself the root is never published",
  async () => {
    world = await createWorld();
    // GitHub's default branch answered with a declaring document; the commit
    // the clone gets declares no root.
    await alphaRoot("alpha_GEN3", null);
    await alphaRoot("declaring", "Alpha/alpha_GEN3");
    await remoteRepository(world, "Alpha/web", (directory) =>
      writeModule(directory, "alpha", { id: "web" }),
    );
    const folder = await presetFolder(world, "local");
    const stub = stubGitHub(world, {
      repositories: {
        "Alpha/alpha_GEN3": {},
        "Alpha/declaring": {},
        "Alpha/web": {},
      },
    }).github;
    const github: typeof stub = {
      ...stub,
      declaration: (owner: string, name: string) =>
        `${owner}/${name}`.toLowerCase() === "alpha/alpha_gen3"
          ? stub.declaration("Alpha", "declaring")
          : stub.declaration(owner, name),
    };
    const { steps, result } = await resolveAlpha(github, folder);
    expect(summary(steps)).toEqual([
      "access:done",
      "root:failed:root-declaration-mismatch",
    ]);
    expect(result.kind === "content-install" && result.state).toBe("failed");
    expect(await exists(join(folder, "organizations", "alpha_GEN3"))).toBe(
      false,
    );
  },
  30_000,
);

posixTest(
  "a scan accepts exactly one repository that declares itself the root",
  async () => {
    world = await createWorld();
    for (const [roots, code] of [
      // None declares itself (one names another repository, one nothing).
      [
        [
          ["elsewhere", "Alpha/someone-else"],
          ["plain", null],
        ],
        "root-not-found",
      ],
      // Two declare themselves.
      [
        [
          ["first", "Alpha/first"],
          ["second", "Alpha/second"],
        ],
        "root-ambiguous",
      ],
    ] as const) {
      const repositories: Record<string, object> = {};
      for (const [name, declares] of roots) {
        await alphaRoot(name, declares);
        repositories[`Alpha/${name}`] = {};
      }
      const folder = await presetFolder(world, "local");
      const { github } = stubGitHub(world, { repositories });
      const { steps, result } = await resolveAlpha(github, folder);
      expect(summary(steps)).toEqual([`access:failed:${code}`]);
      if (code === "root-ambiguous")
        expect(
          result.kind === "content-install" && result.failure?.detail,
        ).toContain("Alpha/first, Alpha/second");
      expect(await readdir(join(folder, "organizations"))).toEqual([]);
    }
    // A listing GitHub does not answer is not "none".
    const folder = await presetFolder(world, "local");
    const { github } = stubGitHub(world, { listing: "unavailable" });
    const { steps } = await resolveAlpha(github, folder);
    expect(summary(steps)).toEqual(["access:failed:github-unavailable"]);
  },
  30_000,
);

posixTest(
  "an explicit --root is verified the same way, and rejected when it does not declare itself",
  async () => {
    world = await createWorld();
    await alphaRoot("home");
    await alphaRoot("other", "Alpha/home");
    await remoteRepository(world, "Alpha/web", (directory) =>
      writeModule(directory, "alpha", { id: "web" }),
    );
    const repositories = {
      "Alpha/home": {},
      "Alpha/other": {},
      "Alpha/web": {},
    };
    const accepted = await resolveAlpha(
      stubGitHub(world, { repositories }).github,
      await presetFolder(world, "local"),
      "Alpha/home",
    );
    expect(accessDetail(accepted.steps)?.detail).toBe(
      "as example (organization-owner); root Alpha/home (named)",
    );
    // `other` declares `home` its root, not itself: refused, and no other
    // source is tried.
    const stub = stubGitHub(world, { repositories });
    const folder = await presetFolder(world, "local");
    const rejected = await resolveAlpha(stub.github, folder, "Alpha/other");
    expect(summary(rejected.steps)).toEqual([
      "access:failed:root-declaration-mismatch",
    ]);
    expect(
      stub.calls.some((call) => call.kind === "organizationRepositories"),
    ).toBe(false);
    expect(await readdir(join(folder, "organizations"))).toEqual([]);
    // A root of another owner is refused before GitHub is asked.
    const foreign = stubGitHub(world, { repositories });
    const wrongOwner = await resolveAlpha(
      foreign.github,
      await presetFolder(world, "local"),
      "Beta/home",
    );
    expect(summary(wrongOwner.steps)).toEqual([
      "access:failed:root-owner-mismatch",
    ]);
    expect(foreign.calls.some((call) => call.kind === "declaration")).toBe(
      false,
    );
  },
  30_000,
);

posixTest(
  "an occupied destination is left untouched and nothing is cloned over it",
  async () => {
    world = await createWorld();
    await alphaRemotes(world);
    const folder = await presetFolder(world, "local");
    const occupied = join(folder, "organizations", "alpha_GEN3");
    await mkdir(occupied);
    await writeFile(join(occupied, "work.txt"), "the operator's own work");
    const { github } = stubGitHub(world, { repositories: alphaReadable });
    const steps: ContentStep[] = [];
    const result = await installContent(
      folder,
      {
        items: [{ kind: "organization", login: "Alpha" }],
        roots: { alpha: "Alpha/alpha_GEN3" },
      },
      (step) => steps.push(step),
      contentHost(world, github),
    );
    expect(summary(steps)).toEqual([
      "access:done",
      "root:failed:destination-occupied",
    ]);
    expect(result.kind === "content-install" && result.state).toBe("failed");
    expect(await readdir(occupied)).toEqual(["work.txt"]);
    expect(await readFile(join(occupied, "work.txt"), "utf8")).toBe(
      "the operator's own work",
    );
    expect(await readdir(join(folder, "organizations"))).toEqual([
      "alpha_GEN3",
    ]);
  },
  30_000,
);

posixTest(
  "a root whose own declaration names another Organization is never cloned",
  async () => {
    world = await createWorld();
    // A valid declaration, but of another Organization and its own root.
    await alphaRemotes(world, { forge: "Beta", root: "Beta/beta_GEN3" });
    const folder = await presetFolder(world, "local");
    const { github } = stubGitHub(world, { repositories: alphaReadable });
    const steps: ContentStep[] = [];
    await installContent(
      folder,
      {
        items: [{ kind: "organization", login: "Alpha" }],
        roots: { alpha: "Alpha/alpha_GEN3" },
      },
      (step) => steps.push(step),
      contentHost(world, github),
    );
    expect(summary(steps)).toEqual(["access:failed:root-declaration-mismatch"]);
    expect(await readdir(join(folder, "organizations"))).toEqual([]);
  },
  30_000,
);

posixTest(
  "an interrupted temporary sibling is removed only by the same operation",
  async () => {
    world = await createWorld();
    await alphaRemotes(world);
    const folder = await presetFolder(world, "local");
    const organizations = join(folder, "organizations");
    // A crashed run's own sibling (with its marker), and a lookalike that is
    // not ours (no marker).
    const own = join(
      organizations,
      ".alpha_GEN3.lazurio-content-0123456789abcdef",
    );
    const foreign = join(
      organizations,
      ".alpha_GEN3.lazurio-content-fedcba9876543210",
    );
    await mkdir(join(own, "checkout"), { recursive: true });
    await writeFile(join(own, "checkout", "partial"), "half a clone");
    await writeFile(
      join(own, materializationMarker),
      "lazurio-content-materialization-v1\n",
    );
    await mkdir(foreign);
    await writeFile(join(foreign, "keep"), "not ours");
    const { github } = stubGitHub(world, { repositories: alphaReadable });
    const host = contentHost(world, github);
    // Reads never clean up.
    await contentStatus(folder, host);
    await readFolderCatalog(folder);
    expect((await readdir(organizations)).sort()).toEqual(
      [
        ".alpha_GEN3.lazurio-content-0123456789abcdef",
        ".alpha_GEN3.lazurio-content-fedcba9876543210",
      ].sort(),
    );
    const result = await installContent(
      folder,
      {
        items: [{ kind: "organization", login: "Alpha" }],
        roots: { alpha: "Alpha/alpha_GEN3" },
      },
      () => {},
      host,
    );
    expect(result.kind === "content-install" && result.state).toBe("succeeded");
    expect((await readdir(organizations)).sort()).toEqual(
      [".alpha_GEN3.lazurio-content-fedcba9876543210", "alpha_GEN3"].sort(),
    );
    expect(await readFile(join(foreign, "keep"), "utf8")).toBe("not ours");
  },
  60_000,
);

posixTest("one content operation at a time per Folder", async () => {
  world = await createWorld();
  const folder = await presetFolder(world, "local");
  const { github } = stubGitHub(world);
  const held = await tryContentLock(world.lockDirectory, folder);
  expect(held).not.toBeNull();
  const result = await installContent(
    folder,
    { items: [{ kind: "personalspace" }] },
    () => {},
    contentHost(world, github),
  );
  expect(result).toEqual({ kind: "busy" });
  await held?.release();
});

// ---- Personalspace --------------------------------------------------------

posixTest(
  "an existing Personalspace on GitHub is only cloned",
  async () => {
    world = await createWorld();
    await remoteRepository(world, "example/example_GEN3", (directory) =>
      writeFile(join(directory, "README.md"), "mine"),
    );
    const folder = await presetFolder(world, "local");
    const { github, calls } = stubGitHub(world, {
      repositories: {
        "example/example_GEN3": {
          owner: { login: "example", databaseId: 12345, kind: "User" },
        },
      },
    });
    const host = contentHost(world, github);
    const steps: ContentStep[] = [];
    const result = await installContent(
      folder,
      { items: [{ kind: "personalspace" }] },
      (step) => steps.push(step),
      host,
    );
    // Not the template's files: nothing to set up, and nothing is run.
    expect(summary(steps)).toEqual([
      "find:done",
      "clone:done",
      "bootstrap:skipped",
      "check:done",
    ]);
    expect(calls.some((call) => call.kind === "generate")).toBe(false);
    expect(calls.some((call) => call.kind === "templateDerived")).toBe(false);
    expect(result.kind === "content-install" && result.items[0]).toEqual({
      item: { kind: "personalspace" },
      state: "succeeded",
      repository: "example/example_GEN3",
      directory: "personalspace/example_GEN3",
    });
    expect(
      await readFile(
        join(folder, "personalspace", "example_GEN3", "README.md"),
        "utf8",
      ),
    ).toBe("mine");
    // Present now: found locally, nothing cloned again.
    const again: ContentStep[] = [];
    await installContent(
      folder,
      { items: [{ kind: "personalspace" }] },
      (step) => again.push(step),
      host,
    );
    expect(summary(again)).toEqual([
      "find:done",
      "clone:skipped",
      "bootstrap:skipped",
      "check:done",
    ]);
    // Verified as the account's own and private: present.
    expect((await contentStatus(folder, host)).items).toEqual([
      { kind: "personalspace", login: "example", state: "present" },
    ]);
    // Signed out, it cannot be verified: blocked, never present.
    const signedOut = contentHost(
      world,
      stubGitHub(world, { viewer: { kind: "signed-out" } }).github,
    );
    expect((await contentStatus(folder, signedOut)).items).toEqual([
      {
        kind: "personalspace",
        login: null,
        state: "blocked",
        reason: "github-signed-out",
      },
    ]);
  },
  30_000,
);

// A checkout of `fullName` in `directory`, cloned outside the install the way
// a person or an earlier tool would have left it (origin on github.com).
async function checkoutOf(fullName: string, directory: string) {
  const clone = await runChild(
    ["git", "clone", "--quiet", `git@github.com:${fullName}.git`, directory],
    {
      env: {
        PATH: Bun.env.PATH ?? "/usr/bin:/bin",
        HOME: (world as World).home,
        ...(world as World).gitEnv,
      },
    },
  );
  if (clone.exitCode !== 0) throw new Error(`clone failed: ${clone.stderr}`);
}

posixTest(
  "a checkout already in personalspace/ counts only when it is the account's own, private Personalspace",
  async () => {
    world = await createWorld();
    for (const fullName of [
      "stranger/stranger_GEN3",
      "example/example_GEN3",
    ] as const)
      await remoteRepository(world, fullName, (directory) =>
        writeFile(join(directory, "README.md"), fullName),
      );
    const owned = {
      owner: { login: "example", databaseId: 12345, kind: "User" as const },
    };
    const cases = [
      // Another account's Personalspace, under its own name.
      {
        name: "stranger_GEN3",
        origin: "stranger/stranger_GEN3",
        repositories: { "example/example_GEN3": owned },
        code: "personalspace-foreign",
      },
      // Another account's checkout under the viewer's name.
      {
        name: "example_GEN3",
        origin: "stranger/stranger_GEN3",
        repositories: { "example/example_GEN3": owned },
        code: "personalspace-foreign",
      },
      // The viewer's name and origin, but GitHub does not know it as theirs.
      {
        name: "example_GEN3",
        origin: "example/example_GEN3",
        repositories: {},
        code: "personalspace-not-owned",
      },
      // Theirs, but public.
      {
        name: "example_GEN3",
        origin: "example/example_GEN3",
        repositories: { "example/example_GEN3": { ...owned, private: false } },
        code: "personalspace-public",
      },
    ];
    for (const entry of cases) {
      const folder = await presetFolder(world, "local");
      const directory = join(folder, "personalspace", entry.name);
      await checkoutOf(entry.origin, directory);
      const { github, calls } = stubGitHub(world, {
        repositories: entry.repositories,
      });
      const host = contentHost(world, github);
      const steps: ContentStep[] = [];
      const result = await installContent(
        folder,
        { items: [{ kind: "personalspace" }] },
        (step) => steps.push(step),
        host,
      );
      expect([entry.name, entry.origin, summary(steps)]).toEqual([
        entry.name,
        entry.origin,
        [`find:failed:${entry.code}`],
      ]);
      expect(result.kind === "content-install" && result.state).toBe("failed");
      // Left untouched, and nothing created or cloned.
      expect(await readdir(join(folder, "personalspace"))).toEqual([
        entry.name,
      ]);
      expect(await readFile(join(directory, "README.md"), "utf8")).toBe(
        entry.origin,
      );
      expect(calls.some((call) => call.kind === "generate")).toBe(false);
      // What lives here says the same: never "present", with the reason.
      expect((await contentStatus(folder, host)).items).toEqual([
        {
          kind: "personalspace",
          login: "example",
          state: "blocked",
          reason: entry.code,
        },
      ]);
    }
  },
  60_000,
);

/** A file of `main` of the bare remote `fullName`, or null. */
async function remoteFile(fullName: string, path: string) {
  const shown = await runChild(
    [
      "git",
      "--git-dir",
      join((world as World).remotes, `${fullName}.git`),
      "show",
      `main:${path}`,
    ],
    { env: { PATH: Bun.env.PATH ?? "/usr/bin:/bin" } },
  );
  return shown.exitCode === 0 ? shown.stdout : null;
}

const gitIn = async (directory: string, ...args: string[]) =>
  (
    await runChild(["git", "-C", directory, ...args], {
      env: { PATH: Bun.env.PATH ?? "/usr/bin:/bin" },
    })
  ).stdout.trim();

posixTest(
  "a missing Personalspace is created from the template, cloned, named by the template's own bootstrap with its gbrain, and pushed",
  async () => {
    world = await createWorld();
    const folder = await presetFolder(world, "local");
    const { github, calls } = stubGitHub(world, {
      viewer: {
        kind: "signed-in",
        viewer: { login: "example", databaseId: 12345, name: "Ex Ample" },
      },
    });
    const steps: ContentStep[] = [];
    const result = await installContent(
      folder,
      { items: [{ kind: "personalspace" }] },
      (step) => steps.push(step),
      contentHost(world, github),
    );
    expect(summary(steps)).toEqual([
      "find:done",
      "create:done",
      "clone:done",
      "bootstrap:done",
      "push:done",
      "check:done",
    ]);
    expect(result.kind === "content-install" && result.items[0]).toEqual({
      item: { kind: "personalspace" },
      state: "succeeded",
      repository: "example/example_GEN3",
      directory: "personalspace/example_GEN3",
    });
    expect(calls.find((call) => call.kind === "generate")?.args).toEqual([
      "Lazurio/PersonalspaceTemplate_GEN3",
      "example",
      "example_GEN3",
      "Privátní Personalspace GEN3.",
    ]);
    // The owner, named by the template with the profile's name, is in the
    // new repository's main; nothing of it is left uncommitted.
    const space = join(folder, "personalspace", "example_GEN3");
    const personal = JSON.parse(
      (await remoteFile("example/example_GEN3", "personal.gen3.json")) ?? "{}",
    );
    expect(personal.owner).toEqual({
      github_username: "example",
      display_name: "Ex Ample",
      type: "human",
    });
    expect(
      JSON.parse(
        (await remoteFile("example/example_GEN3", "modules.manifest.json")) ??
          "{}",
      ).owner,
    ).toBe("example");
    expect(await gitIn(space, "status", "--porcelain")).toBe("");
    expect(await gitIn(space, "log", "-1", "--format=%s")).toBe(
      "Nastav Personalspace GEN3",
    );
    // Its gbrain: created private, cloned into gbrain/, its .gitignore pushed.
    expect(await gitIn(join(space, "gbrain"), "status", "--porcelain")).toBe(
      "",
    );
    expect(await remoteFile("example/example-gbrain", ".gitignore")).toContain(
      ".gbrain/",
    );
    const bootstrap = steps.find(
      (step) => step.key === "bootstrap" && step.state === "done",
    );
    expect(bootstrap?.detail).toContain("example/example-gbrain");
  },
  60_000,
);

posixTest(
  "a failed bootstrap leaves the created Personalspace as it is, unpushed, with the next step",
  async () => {
    world = await createWorld();
    const folder = await presetFolder(world, "local");
    const { github } = stubGitHub(world, { template: "failing-bootstrap" });
    const steps: ContentStep[] = [];
    const result = await installContent(
      folder,
      { items: [{ kind: "personalspace" }] },
      (step) => steps.push(step),
      contentHost(world, github),
    );
    expect(summary(steps)).toEqual([
      "find:done",
      "create:done",
      "clone:done",
      "bootstrap:failed:personalspace-bootstrap-failed",
    ]);
    expect(result.kind === "content-install" && result.state).toBe("failed");
    const detail =
      result.kind === "content-install" ? (result.failure?.detail ?? "") : "";
    // The template's own reason, the truth about what exists, the next step.
    expect(detail).toContain("Doctor nepozoroval");
    expect(detail).toContain("nothing was committed or pushed");
    expect(detail).toContain(
      'bun run bootstrap -- --login example --display-name "example" --apply',
    );
    // Nothing reached GitHub's main, and nothing was removed.
    expect(
      JSON.parse(
        (await remoteFile("example/example_GEN3", "modules.manifest.json")) ??
          "{}",
      ).owner,
    ).toBe("owner-github-username");
    expect(await remoteFile("example/example-gbrain", ".gitignore")).toBeNull();
    expect(
      await exists(join(folder, "personalspace", "example_GEN3", "gbrain")),
    ).toBe(true);
  },
  60_000,
);

posixTest(
  "nothing is created without Bun to run the template's bootstrap with",
  async () => {
    world = await createWorld();
    const folder = await presetFolder(world, "local");
    const { github, calls } = stubGitHub(world);
    const steps: ContentStep[] = [];
    await installContent(
      folder,
      { items: [{ kind: "personalspace" }] },
      (step) => steps.push(step),
      contentHost(world, github, undefined, { bun: null }),
    );
    expect(summary(steps)).toEqual([
      "find:done",
      "create:failed:personalspace-toolchain-missing",
    ]);
    expect(calls.some((call) => call.kind === "generate")).toBe(false);
    expect(await readdir(join(folder, "personalspace"))).toEqual([]);
  },
  60_000,
);

posixTest(
  "the commits are the operator's Git identity, else the person's GitHub identity given per commit, never configured",
  async () => {
    world = await createWorld();
    const author = (repository: string) =>
      runChild(
        [
          "git",
          "--git-dir",
          join((world as World).remotes, `${repository}.git`),
          "log",
          "-1",
          "--format=%an <%ae>|%cn <%ce>",
          "main",
        ],
        { env: { PATH: Bun.env.PATH ?? "/usr/bin:/bin" } },
      ).then((child) => child.stdout.trim());
    // An identity set (the world's Fixture): it is used.
    const own = await presetFolder(world, "local");
    await installContent(
      own,
      { items: [{ kind: "personalspace" }] },
      () => {},
      contentHost(world, stubGitHub(world).github),
    );
    expect(await author("example/example_GEN3")).toBe(
      "Fixture <fixture@example.invalid>|Fixture <fixture@example.invalid>",
    );
    await world.close();
    // None set, as on a fresh Remote Environment: GitHub's identity, author
    // and committer of both commits, and no Git configuration written.
    world = await createWorld();
    const fresh = await presetFolder(world, "local");
    const steps: ContentStep[] = [];
    const result = await installContent(
      fresh,
      { items: [{ kind: "personalspace" }] },
      (step) => steps.push(step),
      contentHost(
        world,
        stubGitHub(world, {
          viewer: {
            kind: "signed-in",
            viewer: { login: "example", databaseId: 12345, name: "Ex Ample" },
          },
        }).github,
        undefined,
        { identity: false },
      ),
    );
    expect(result.kind === "content-install" && result.state).toBe("succeeded");
    const noreply =
      "Ex Ample <12345+example@users.noreply.github.com>|Ex Ample <12345+example@users.noreply.github.com>";
    expect(await author("example/example_GEN3")).toBe(noreply);
    expect(await author("example/example-gbrain")).toBe(noreply);
    expect(await readdir(world.home)).not.toContain(".gitconfig");
    const space = join(fresh, "personalspace", "example_GEN3");
    for (const checkout of [space, join(space, "gbrain")])
      expect(
        (
          await runChild(
            ["git", "-C", checkout, "config", "--local", "--get", "user.email"],
            { env: { PATH: Bun.env.PATH ?? "/usr/bin:/bin" } },
          )
        ).stdout,
      ).toBe("");
  },
  60_000,
);

posixTest(
  "a created repository without the template's marker is never bootstrapped",
  async () => {
    world = await createWorld();
    const folder = await presetFolder(world, "local");
    const { github } = stubGitHub(world, { template: "unmarked" });
    const steps: ContentStep[] = [];
    await installContent(
      folder,
      { items: [{ kind: "personalspace" }] },
      (step) => steps.push(step),
      contentHost(world, github),
    );
    expect(summary(steps)).toEqual([
      "find:done",
      "create:done",
      "clone:done",
      "bootstrap:failed:personalspace-template-unexpected",
    ]);
    expect(
      await exists(join(folder, "personalspace", "example_GEN3", "gbrain")),
    ).toBe(false);
  },
  60_000,
);

posixTest(
  "an existing Personalspace that still holds the template's placeholders is reported with the next step, never rewritten",
  async () => {
    world = await createWorld();
    await remoteRepository(world, "example/example_GEN3", (directory) =>
      writeTemplate(directory, "template"),
    );
    const folder = await presetFolder(world, "local");
    const { github } = stubGitHub(world, {
      repositories: {
        "example/example_GEN3": {
          owner: { login: "example", databaseId: 12345, kind: "User" },
        },
      },
    });
    const host = contentHost(world, github);
    const space = join(folder, "personalspace", "example_GEN3");
    for (const clone of ["clone:done", "clone:skipped"]) {
      const steps: ContentStep[] = [];
      const result = await installContent(
        folder,
        { items: [{ kind: "personalspace" }] },
        (step) => steps.push(step),
        host,
      );
      expect(summary(steps)).toEqual([
        "find:done",
        clone,
        "bootstrap:skipped",
        "check:done",
      ]);
      expect(result.kind === "content-install" && result.items[0]).toEqual({
        item: { kind: "personalspace" },
        state: "succeeded",
        repository: "example/example_GEN3",
        directory: "personalspace/example_GEN3",
        warnings: ["personalspace-placeholders"],
      });
      const detail =
        steps.find((step) => step.key === "bootstrap")?.detail ?? "";
      expect(detail).toContain("owner-github-username");
      expect(detail).toContain("task worktree");
      expect(detail).toContain(
        'bun run bootstrap -- --login example --display-name "example" --apply',
      );
      expect(detail).toContain("pull request into example/example_GEN3");
    }
    // The template's bootstrap never ran: no gbrain, nothing changed.
    expect(await exists(join(space, "gbrain"))).toBe(false);
    expect(
      await exists(join(world.remotes, "example", "example-gbrain.git")),
    ).toBe(false);
    expect(await gitIn(space, "status", "--porcelain")).toBe("");
    expect(
      JSON.parse(
        (await remoteFile("example/example_GEN3", "modules.manifest.json")) ??
          "{}",
      ).owner,
    ).toBe("owner-github-username");
  },
  60_000,
);

posixTest(
  "a Personalspace already created from the template under another name blocks creation",
  async () => {
    world = await createWorld();
    const folder = await presetFolder(world, "local");
    const { github, calls } = stubGitHub(world, {
      derived: ["example/oldname_GEN3"],
    });
    const steps: ContentStep[] = [];
    const result = await installContent(
      folder,
      { items: [{ kind: "personalspace" }] },
      (step) => steps.push(step),
      contentHost(world, github),
    );
    expect(summary(steps)).toEqual(["find:failed:personalspace-elsewhere"]);
    expect(
      result.kind === "content-install" && result.failure?.detail,
    ).toContain("example/oldname_GEN3");
    expect(calls.some((call) => call.kind === "generate")).toBe(false);
    expect(await readdir(join(folder, "personalspace"))).toEqual([]);
  },
);

posixTest(
  "a public repository is never taken as the Personalspace",
  async () => {
    world = await createWorld();
    const folder = await presetFolder(world, "local");
    const { github } = stubGitHub(world, {
      repositories: {
        "example/example_GEN3": {
          private: false,
          owner: { login: "example", databaseId: 12345, kind: "User" },
        },
      },
    });
    const steps: ContentStep[] = [];
    await installContent(
      folder,
      { items: [{ kind: "personalspace" }] },
      (step) => steps.push(step),
      contentHost(world, github),
    );
    expect(summary(steps)).toEqual(["find:failed:personalspace-public"]);
  },
);

posixTest("gh signed out stops before anything is asked", async () => {
  world = await createWorld();
  const folder = await presetFolder(world, "local");
  const { github } = stubGitHub(world, { viewer: { kind: "signed-out" } });
  const steps: ContentStep[] = [];
  await installContent(
    folder,
    { items: [{ kind: "personalspace" }] },
    (step) => steps.push(step),
    contentHost(world, github),
  );
  expect(summary(steps)).toEqual(["find:failed:github-signed-out"]);
});

// ---- Presets --------------------------------------------------------------

posixTest(
  "the Environment's kind decides its content",
  async () => {
    world = await createWorld();
    const { github } = stubGitHub(world);
    const host = contentHost(world, github);
    const organization = { kind: "organization", login: "example" } as const;
    const personalspace = { kind: "personalspace" } as const;

    // A personal Remote Environment: only the Personalspace.
    const personal = await presetFolder(
      world,
      "hosted-personal",
      bindings.personal,
    );
    expect(await contentStatus(personal, host)).toEqual({
      allowed: true,
      items: [
        {
          kind: "personalspace",
          login: "example",
          state: "absent",
          onGitHub: "missing",
        },
      ],
    });
    expect(
      await planContentInstall(personal, { items: [organization] }, host),
    ).toEqual({ kind: "not-allowed", reason: "not-for-this-environment" });
    const personalPlan = await planContentInstall(personal, {}, host);
    expect(personalPlan.kind === "planned" && personalPlan.items).toEqual([
      personalspace,
    ]);

    // Both account-based work Environments hold only their own Organization.
    for (const [preset, machine] of [
      ["hosted-organization-personal", bindings.organization],
      ["hosted-organization-steward", bindings.automated],
    ] as const) {
      const work = await presetFolder(world, preset, machine);
      expect(await contentStatus(work, host)).toEqual({
        allowed: true,
        items: [{ kind: "organization", login: "example", state: "absent" }],
      });
      for (const item of [
        personalspace,
        { kind: "organization", login: "other" } as const,
      ])
        expect(await planContentInstall(work, { items: [item] }, host)).toEqual(
          {
            kind: "not-allowed",
            reason: "not-for-this-environment",
          },
        );
      const workPlan = await planContentInstall(work, {}, host);
      expect(workPlan.kind === "planned" && workPlan.items).toEqual([
        organization,
      ]);
    }

    // The person's own computer: its Organizations and the Personalspace.
    const local = await presetFolder(world, "local");
    const localPlan = await planContentInstall(
      local,
      { items: [organization, personalspace] },
      host,
    );
    expect(localPlan.kind === "planned" && localPlan.items).toEqual([
      organization,
      personalspace,
    ]);
    expect((await contentStatus(local, host)).items).toEqual([
      {
        kind: "personalspace",
        login: "example",
        state: "absent",
        onGitHub: "missing",
      },
    ]);

    // The brokered Team Environment remains prepared by the hosting.
    for (const [preset, machine] of [
      ["hosted-organization-team", bindings.assignedTeam],
    ] as const) {
      const folder = await presetFolder(world, preset, machine);
      expect(await contentStatus(folder, host)).toEqual({
        allowed: false,
        reason: "prepared-by-hosting",
        items: [],
      });
      const steps: ContentStep[] = [];
      expect(
        await installContent(folder, {}, (step) => steps.push(step), host),
      ).toEqual({ kind: "not-allowed", reason: "prepared-by-hosting" });
      expect(steps).toEqual([]);
    }
  },
  60_000,
);

posixTest(
  "an Automated Environment installs ordinary Git content as its signed-in account, without a Module Maintainer grant",
  async () => {
    world = await createWorld();
    if (bindings.automated.owner.kind !== "organization")
      throw new Error("Wrong fixture owner");
    await remoteRepository(world, "Alpha/alpha_GEN3", async (directory) => {
      await writeOrganizationRoot(directory, {
        slug: "alpha",
        forge: "Alpha",
        root: "Alpha/alpha_GEN3",
        slots: [alphaSlots[0] as Slot],
      });
      await writeFile(join(directory, "content.txt"), "tracked content");
      await symlink("content.txt", join(directory, "content-link"));
    });
    await remoteRepository(world, "Alpha/web", (directory) =>
      writeModule(directory, "alpha", { id: "web" }),
    );
    const folder = await presetFolder(world, "hosted-organization-steward", {
      ...bindings.automated,
      owner: {
        ...bindings.automated.owner,
        kind: "organization",
        organization: "alpha",
      },
    });
    const { github } = stubGitHub(world, {
      viewer: {
        kind: "signed-in",
        viewer: { login: "alpha-helper", databaseId: 45678 },
      },
      membership: { kind: "member", role: "member", state: "active" },
      repositories: {
        "Alpha/alpha_GEN3": { permission: "write" },
        "Alpha/web": { permission: "write" },
      },
    });
    const host = contentHost(world, github);
    const result = await installContent(folder, {}, () => {}, host);
    expect(result.kind === "content-install" && result.state).toBe("succeeded");
    expect(result.kind === "content-install" && result.items[0]?.role).toBe(
      "module-contributor",
    );
    const root = join(folder, "organizations", "alpha_GEN3");
    expect(await exists(join(root, "workspace", "web", ".git"))).toBe(true);
    expect((await lstat(join(root, "content-link"))).isSymbolicLink()).toBe(
      true,
    );
    expect(await readFile(join(root, "content-link"), "utf8")).toBe(
      "tracked content",
    );
    await writeFile(join(root, "content.txt"), "resident work");
    await installContent(folder, {}, () => {}, host);
    expect(await readFile(join(root, "content.txt"), "utf8")).toBe(
      "resident work",
    );
    const signedOut = stubGitHub(world, { viewer: { kind: "signed-out" } });
    const steps: ContentStep[] = [];
    await installContent(
      folder,
      {},
      (step) => steps.push(step),
      contentHost(world, signedOut.github),
    );
    expect(summary(steps)).toEqual(["access:failed:github-signed-out"]);
  },
  60_000,
);

posixTest(
  "a personal Remote Environment holds only its owner's Personalspace",
  async () => {
    world = await createWorld();
    const { github, calls } = stubGitHub(world, {
      viewer: {
        kind: "signed-in",
        viewer: { login: "someone", databaseId: 999 },
      },
    });
    const host = contentHost(world, github);
    const personal = await presetFolder(
      world,
      "hosted-personal",
      bindings.personal,
    );
    expect((await contentStatus(personal, host)).items).toEqual([
      {
        kind: "personalspace",
        login: "someone",
        state: "absent",
        onGitHub: "unknown",
        reason: "github-identity-mismatch",
      },
    ]);
    const steps: ContentStep[] = [];
    await installContent(personal, {}, (step) => steps.push(step), host);
    expect(summary(steps)).toEqual(["find:failed:github-identity-mismatch"]);
    expect(calls.some((call) => call.kind === "repository")).toBe(false);
  },
  30_000,
);

// A free personal Environment's owner (root decision 0216) is its Lazurio
// account, with a GitHub account only as the assignment receipt verified
// it. After an unlink, or a relink to another GitHub id, the binding
// verifies none: then no GitHub account is its owner's, so none holds or
// installs its Personalspace, the owner's former account included. It is
// never treated as a Folder without an owner.
const accountOwned = (github: { login: string; id: number } | null) => ({
  ...bindings.personal,
  owner: {
    kind: "account" as const,
    username: "example",
    subject: "https://auth.example.invalid/realms/workspace/0000-0001",
    github,
  },
});

posixTest(
  "a free personal Environment whose owner has no verified GitHub account holds and installs no Personalspace",
  async () => {
    world = await createWorld();
    // gh signed in as the account the first binding linked (12345).
    const { github, calls } = stubGitHub(world);
    const host = contentHost(world, github);
    const verified = await presetFolder(
      world,
      "hosted-personal",
      accountOwned({ login: "example", id: 12345 }),
    );
    expect((await contentStatus(verified, host)).items[0]?.reason).not.toBe(
      "github-identity-mismatch",
    );
    // Unlinked, or relinked to another GitHub id: the binding verifies none,
    // and GitHub is asked about no repository.
    const asked = calls.length;
    for (const label of ["unlinked", "relinked"]) {
      const unverified = await presetFolder(
        world,
        "hosted-personal",
        accountOwned(null),
      );
      expect([label, (await contentStatus(unverified, host)).items]).toEqual([
        label,
        [
          {
            kind: "personalspace",
            login: "example",
            state: "absent",
            onGitHub: "unknown",
            reason: "github-identity-mismatch",
          },
        ],
      ]);
      const steps: ContentStep[] = [];
      await installContent(unverified, {}, (step) => steps.push(step), host);
      expect([label, summary(steps)]).toEqual([
        label,
        ["find:failed:github-identity-mismatch"],
      ]);
    }
    expect(calls.slice(asked).some((call) => call.kind === "repository")).toBe(
      false,
    );
  },
  30_000,
);

posixTest(
  "a held root whose generated projection was not regenerated stays present: no Začínáme, no install over it (#1094)",
  async () => {
    world = await createWorld();
    await alphaRemotes(world);
    const folder = await presetFolder(world, "local");
    const { github } = stubGitHub(world, { repositories: alphaReadable });
    const host = contentHost(world, github);
    const installed = await installContent(
      folder,
      {
        items: [{ kind: "organization", login: "Alpha" }],
        roots: { alpha: "Alpha/alpha_GEN3" },
      },
      () => {},
      host,
    );
    expect(installed.kind === "content-install" && installed.state).toBe(
      "succeeded",
    );
    // The canonical manifest changes, neither its declared projection
    // digest nor the generated company.gen3.json follows. (A stale digest
    // alone no longer holds a root since LZD-0041 phase A.)
    const root = join(folder, "organizations", "alpha_GEN3");
    const path = join(root, "lazurio.organization.json");
    const canonical = JSON.parse(await readFile(path, "utf8"));
    const modules = JSON.parse(
      await readFile(join(root, "modules.manifest.json"), "utf8"),
    );
    await writeFile(
      join(root, "company.gen3.json"),
      `${JSON.stringify(expectedLegacyProjection(canonical, modules).projection, null, 2)}\n`,
    );
    canonical.extensions.legacy = {
      ...canonical.extensions.legacy,
      access_governance: { agent_rule: "A sentence edited by hand." },
    };
    await writeFile(path, `${JSON.stringify(canonical, null, 2)}\n`);
    // The catalog keeps the Organization's identity; it runs nothing.
    const [entry] = (await readFolderCatalog(folder)).organizations;
    expect(entry).toMatchObject({
      directory: "alpha_GEN3",
      forgeLogin: "Alpha",
      displayName: "Alpha Company",
      state: "conflict",
      issues: [
        "canonical_projection_hash_invalid",
        "normalized_semantics_conflict",
      ],
      executable: false,
      reason: "organization-conflict",
      modules: [],
    });
    // The Launchpad's status lists it as present, so Začínáme's content
    // basic is done and nothing starts an installation.
    const status = await contentStatus(folder, host);
    expect(status.items[0]).toMatchObject({
      kind: "organization",
      login: "Alpha",
      state: "present",
      reason: "organization-conflict",
    });
    const organizationOnly = {
      ...status,
      items: status.items.filter((item) => item.kind === "organization"),
    };
    // Ready, with the Organization that does not run named for Apps' line.
    expect(contentFact(organizationOnly as never, null)).toEqual({
      state: "ready",
      conflicted: {
        kind: "organization",
        login: "Alpha",
        name: "Alpha Company",
        state: "present",
        reason: "organization-conflict",
      },
    });
    // An installation asked for anyway repairs nothing over it: the root
    // step names the conflict and the command that resolves it.
    const steps: ContentStep[] = [];
    const again = await installContent(
      folder,
      { items: [{ kind: "organization", login: "Alpha" }] },
      (step) => steps.push(step),
      host,
    );
    expect(again.kind === "content-install" && again.state).toBe("failed");
    expect(summary(steps)).toEqual([
      "access:done",
      "root:failed:organization-conflict",
    ]);
    expect(steps.at(-1)?.detail).toContain("lazurio organization check");
    expect(steps.at(-1)?.detail).not.toContain("--write");
  },
);

function movedAlpha(base = bindings.organization) {
  if (base.owner.kind !== "organization") throw new Error("Wrong fixture");
  return {
    ...base,
    owner: {
      ...base.owner,
      organization: "alpha",
      organizationId: 1,
      rootRepository: { locator: pin.repository, repositoryId: 42 },
    },
  };
}

posixTest(
  "Apps recovers the handover root without flags and CLI cannot override it",
  async () => {
    world = await createWorld();
    await verifiedAlpha();
    await alphaRoot("alpha_GEN3");
    await remoteRepository(world, "Alpha/web", (directory) =>
      writeModule(directory, "alpha", { id: "web" }),
    );
    const repositories = {
      [pin.repository]: { databaseId: 42 },
      "Alpha/alpha_GEN3": archive,
      "Alpha/web": {},
    };
    const { github, calls } = stubGitHub(world, { repositories });
    const folder = await presetFolder(
      world,
      "hosted-organization-personal",
      movedAlpha(),
    );
    const host = contentHost(world, github);
    for (const root of [
      "Alpha/alpha_GEN3",
      { ...pin, repositoryId: "41" },
      { ...pin, organizationId: "2" },
    ]) {
      expect(
        await planContentInstall(folder, { roots: { alpha: root } }, host),
      ).toMatchObject({ kind: "not-allowed", reason: "root-binding-conflict" });
    }
    expect(calls).toEqual([]);
    for (const roots of [
      undefined,
      { alpha: "Alpha/alpha_GEN4" },
      { alpha: pin },
    ]) {
      expect(await planContentInstall(folder, { roots }, host)).toMatchObject({
        kind: "planned",
        roots: { alpha: pin },
      });
    }
    const jobs = createContentJobs({ folder, host: () => host });
    expect(await jobs.start({})).toMatchObject({ kind: "started" });
    await jobs.settled();
    expect(jobs.latest()).toMatchObject({ state: "succeeded" });
    expect(
      await exists(
        join(folder, "organizations", "alpha_GEN4", "workspace", "web"),
      ),
    ).toBe(true);
    const replaced = stubGitHub(world, {
      repositories: { ...repositories, [pin.repository]: { databaseId: 9 } },
    });
    expect((await contentStatus(folder, host)).items[0]?.state).toBe("present");
    expect(
      (await contentStatus(folder, { ...host, github: replaced.github }))
        .items[0],
    ).toMatchObject({ state: "blocked", reason: "root-declaration-mismatch" });
    expect((await resolveAlpha(replaced.github, folder)).result).toMatchObject({
      state: "failed",
      failure: { code: "root-declaration-mismatch" },
    });
  },
  30000,
);

posixTest(
  "an inaccessible handover root stops recovery before the readable archive",
  async () => {
    world = await createWorld();
    await alphaRoot("alpha_GEN3");
    for (const base of [bindings.organization, bindings.organizationPublic]) {
      const folder = await presetFolder(
        world,
        "hosted-organization-personal",
        movedAlpha(base),
      );
      const { github, calls } = stubGitHub(world, {
        repositories: { "Alpha/alpha_GEN3": archive },
      });
      const { result } = await resolveAlpha(github, folder);
      expect(result).toMatchObject({
        state: "failed",
        failure: { code: "root-declaration-mismatch" },
      });
      expect(calls.some((c) => c.args[1]?.toLowerCase() === "alpha_gen3")).toBe(
        false,
      );
      expect(await readdir(join(folder, "organizations"))).toEqual([]);
    }
  },
  30000,
);

posixTest(
  "sync verifies the handover against the live root and the exact incoming commit",
  async () => {
    world = await createWorld();
    await verifiedAlpha();
    const folder = await presetFolder(
      world,
      "hosted-organization-personal",
      movedAlpha(),
    );
    const root = join(folder, "organizations", "alpha_GEN4");
    const live = (id: number) =>
      stubGitHub(world as World, {
        repositories: { [pin.repository]: { databaseId: id } },
      }).github;
    const host = contentHost(world, live(42));
    expect((await resolveAlpha(host.github, folder)).result).toMatchObject({
      state: "succeeded",
    });
    const before = await host.git.inspect(root);
    const manifest = join(root, "lazurio.organization.json");
    const original = await readFile(manifest, "utf8");
    const changed = JSON.parse(original);
    changed.root_repository.repository_id = "43";
    const run = async (...args: string[]) => {
      const result = await runChild(
        [
          "git",
          "-c",
          "user.name=Fixture",
          "-c",
          "user.email=fixture@example.invalid",
          "-c",
          "commit.gpgsign=false",
          ...args,
        ],
        {
          cwd: root,
          env: {
            PATH: Bun.env.PATH ?? "/usr/bin:/bin",
            HOME: (world as World).home,
            ...(world as World).gitEnv,
          },
        },
      );
      if (result.exitCode !== 0) throw new Error(result.stderr);
    };
    const working = join(world.root, "other");
    await run(
      "clone",
      "-q",
      join(world.remotes, "Alpha", "alpha_GEN4.git"),
      working,
    );
    const publish = async (document: string) => {
      await writeFile(join(working, "lazurio.organization.json"), document);
      await run("-C", working, "commit", "-qam", "fixture");
      await run("-C", working, "push", "-q", "origin", "HEAD:main");
    };
    const outcome = async (id: number) => {
      const result = await syncContent(folder, { ...host, github: live(id) });
      if (result.kind !== "content-sync") throw new Error(result.kind);
      return result.entries[0];
    };
    expect(await outcome(43)).toMatchObject({
      result: "blocked",
      reason: "unexpected-checkout",
    });
    expect(await outcome(42)).toMatchObject({ result: "current" });
    await publish(JSON.stringify(changed));
    expect(await outcome(42)).toMatchObject({
      result: "blocked",
      reason: "unexpected-checkout",
    });
    expect(await host.git.inspect(root)).toEqual(before);
    expect(await readFile(manifest, "utf8")).toBe(original);
    await publish(original);
    expect(await outcome(42)).toMatchObject({ result: "fast-forwarded" });
    await run(
      "remote",
      "set-url",
      "origin",
      "git@github.com:Alpha/alpha_GEN3.git",
    );
    expect(await outcome(42)).toMatchObject({
      result: "blocked",
      reason: "unexpected-checkout",
    });
    expect(await host.git.inspect(root)).toMatchObject({
      repository: "Alpha/alpha_GEN3",
    });
  },
  30000,
);

posixTest(
  "a Team root with no identity check stops before git reads the remote",
  async () => {
    world = await createWorld();
    await verifiedAlpha();
    const folder = await presetFolder(
      world,
      "hosted-organization-team",
      movedAlpha(bindings.assignedTeam),
    );
    const root = join(folder, "organizations", "alpha_GEN4");
    const clone = await runChild(
      ["git", "clone", "-q", "git@github.com:Alpha/alpha_GEN4.git", root],
      {
        cwd: folder,
        env: {
          PATH: Bun.env.PATH ?? "/usr/bin:/bin",
          HOME: world.home,
          ...world.gitEnv,
        },
      },
    );
    expect(clone.exitCode).toBe(0);
    const { github, calls } = stubGitHub(world, {
      repositories: { [pin.repository]: { databaseId: 42 } },
    });
    const host = contentHost(world, github);
    let reads = 0;
    const result = await syncContent(folder, {
      ...host,
      git: {
        ...host.git,
        async remoteHead() {
          reads++;
          return { kind: "failed" as const };
        },
      },
    });
    expect(result).toMatchObject({
      kind: "content-sync",
      entries: [{ result: "unavailable", reason: "owner-unverified" }],
    });
    expect(reads).toBe(0);
    expect(calls).toEqual([]);
  },
);

posixTest(
  "restoring the pre-move Folder explicitly restores its retained archive reader",
  async () => {
    world = await createWorld();
    await alphaRoot("alpha_GEN3");
    const { github } = stubGitHub(world, {
      repositories: { "Alpha/alpha_GEN3": archive },
      membership: { kind: "member", state: "active", role: "member" },
    });
    const before = bindings.organization;
    if (before.owner.kind !== "organization") throw new Error("Wrong fixture");
    const folder = await presetFolder(world, "hosted-organization-personal", {
      ...before,
      owner: { ...before.owner, organization: "alpha", organizationId: 1 },
    });
    expect((await resolveAlpha(github, folder)).result).toMatchObject({
      state: "succeeded",
      items: [{ repository: "Alpha/alpha_GEN3" }],
    });
    const marker = join(folder, "organizations", "alpha_GEN3", "local.txt");
    await writeFile(marker, "preserve");
    const snapshot = join((world as World).root, "checkpoint");
    await rename(folder, snapshot);
    const converted = await presetFolder(
      world,
      "hosted-organization-personal",
      movedAlpha(),
    );
    await rename(converted, folder);
    expect((await resolveAlpha(github, folder)).result).toMatchObject({
      state: "failed",
    });
    expect(await readdir(join(folder, "organizations"))).toEqual([]);
    await rename(folder, converted);
    await rename(snapshot, folder);
    expect((await resolveAlpha(github, folder)).result).toMatchObject({
      state: "succeeded",
      items: [{ repository: "Alpha/alpha_GEN3" }],
    });
    expect(await readFile(marker, "utf8")).toBe("preserve");
  },
  30000,
);

import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { inspectCheckoutDirectory } from "../folder/owned-directory";
import { observeOrganizationApplications } from "../organizations/read-applications";
import { readModuleApplication } from "./read-application";

// Why a start is refused for a slot the app requires (root decision 0176
// point 4): the slot of `required_module_slots` is not declared in the
// Organization manifest, is declared `planned_slot`, or is not on this
// Environment beside the app (not checked out, or not a directory of the
// checkout). The start's part of issue #128; the catalog, Diagnostics and
// doctor follow there. A module's own data mount is required as well, and
// provided by its preparation (`provideDataMounts`, launchpad-parity B7):
// GitHub refuses this identity the repository (`data-mount-denied`),
// something that is no checkout is at its place and stays untouched
// (`data-mount-occupied`),
// GitHub or the Folder's content lock does not answer now
// (`data-mount-unavailable`), or the clone failed: an empty repository, a
// missing branch, the network (`data-mount-clone-failed`); or, for a
// Personalspace module, a data repository that is not the holder's own,
// private one (`data-mount-foreign`, root decision 0091). A module whose
// data were switched to the Environment's own branch for STAGING
// (`lazurio module staging-data prepare`) and whose `db/` is no longer that
// separated target is refused as well (`staging-data-unverified`, with the
// failed check as its detail); nothing is changed and nothing falls back to
// the production target.
export const requiredSlotReasons = [
  "required-slot-undeclared",
  "required-slot-planned",
  "required-slot-missing",
  "data-mount-denied",
  "data-mount-occupied",
  "data-mount-unavailable",
  "data-mount-clone-failed",
  "data-mount-foreign",
  "staging-data-unverified",
] as const;
export type RequiredSlotReason = (typeof requiredSlotReasons)[number];

/** A start refused for a required slot; `slot` is the declared slot,
 * relative to the Organization root, and `detail` a short word of what
 * failed where the reason has one (`staging-data-unverified`: the check).
 * The message is never shown. */
export class RequiredSlotRefused extends Error {
  readonly reason: RequiredSlotReason;
  readonly slot: string;
  readonly detail: string | undefined;
  constructor(reason: RequiredSlotReason, slot: string, detail?: string) {
    super(`Required slot ${reason}`);
    this.name = "RequiredSlotRefused";
    this.reason = reason;
    this.slot = slot;
    this.detail = detail;
  }
}

// The one slot form that names a sibling Module (root decision 0176): an
// Organization-relative `workspace/<slug>`. Its data mount
// `workspace/<slug>/db` and every other slot are required to be there, but
// they are data, never an address.
const siblingSlot = /^workspace\/([a-z0-9][a-z0-9-]*)$/;

/** The sibling modules among an app's required slots, by module id: each
 * `workspace/<slug>` but the app's own module. */
function siblingModules(slots: readonly string[], module: string): string[] {
  return slots.flatMap((slot) => {
    const id = siblingSlot.exec(slot)?.[1];
    return id === undefined || id === module ? [] : [id];
  });
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** The slots a starting application requires, checked against its own
 * Organization, and the loopback origins of the sibling modules among them.
 *
 * Every slot of `required_module_slots` must be declared in the Organization
 * manifest, not `planned_slot`, and checked out beside the application
 * (root decision 0176 point 4); otherwise this throws `RequiredSlotRefused`
 * and the application is not started.
 *
 * Then, by sibling module id (root decision 0176, addendum of 2026-10-10;
 * decision F26, addendum of 2026-10-10): for each `workspace/<slug>`, the
 * entrypoint of that sibling's default app as `<protocol>://<host>:<port>`,
 * read from the sibling's own declaration at this call, never remembered. A
 * sibling that is there but app-less, unreadable or without an HTTP(S)
 * entrypoint has no origin, and neither has the application's own module.
 * Whether the sibling runs is not asked: its address is its lease, and it
 * answers only while it runs. */
export async function requiredSlotOrigins(input: {
  organizationDirectory: string;
  company: string;
  module: string;
  slots: readonly string[];
}): Promise<Readonly<Record<string, string>>> {
  const origins: Record<string, string> = Object.create(null);
  if (input.slots.length === 0) return Object.freeze(origins);
  const { result, documents } = await observeOrganizationApplications(
    input.organizationDirectory,
    { admission: "executable" },
  );
  if (
    result.kind !== "applications-observed" ||
    result.company !== input.company ||
    documents === null
  )
    throw new Error("Organization of the required slots unavailable");
  const declarations = Array.isArray(record(documents.modules)?.module_slots)
    ? (record(documents.modules)?.module_slots as unknown[])
    : [];
  for (const slot of input.slots) {
    const declared = declarations
      .map(record)
      .filter((item) => item?.path === slot);
    if (declared.length !== 1)
      throw new RequiredSlotRefused("required-slot-undeclared", slot);
    if (declared[0]?.status === "planned_slot")
      throw new RequiredSlotRefused("required-slot-planned", slot);
    try {
      // Each directory of the slot, as for a module: no symlink, the
      // operator's own checkout.
      let path = input.organizationDirectory;
      for (const segment of slot.split("/")) {
        path = join(path, segment);
        await inspectCheckoutDirectory(path);
      }
    } catch {
      throw new RequiredSlotRefused("required-slot-missing", slot);
    }
  }
  const wanted = new Set(siblingModules(input.slots, input.module));
  for (const entry of result.entries) {
    if (
      entry.kind !== "module-observed" ||
      entry.module === null ||
      !wanted.has(entry.module) ||
      entry.path !== `workspace/${entry.module}` ||
      entry.defaultApp === null
    )
      continue;
    const app = entry.defaultApp;
    if (
      !entry.apps.some(
        (item) => item.package === app && item.kind === "runtime-declared",
      )
    )
      continue;
    try {
      const plan = await readModuleApplication(
        join(input.organizationDirectory, entry.path),
        app,
      );
      if (
        plan.kind !== "declared-runtime-plan" ||
        plan.runtime.company !== input.company ||
        plan.runtime.module !== entry.module
      )
        continue;
      const listener = plan.listeners.find(
        (item) => item.role === "entrypoint",
      );
      if (!listener || !["http", "https"].includes(listener.protocol)) continue;
      const host = listener.host.includes(":")
        ? `[${listener.host}]`
        : listener.host;
      origins[entry.module] = `${listener.protocol}://${host}:${listener.port}`;
    } catch {
      // Unreadable now: no origin; the sibling is there, so the start goes on.
    }
  }
  return Object.freeze(origins);
}

/** Every module some app of the Organization declares as its sibling (root
 * decision 0176), by module id, read from the declarations now: the default
 * apps whose origins a start gives. They never sleep (root decision 0195
 * point 23), since their callers reach them at their loopback address. It
 * throws when any declaration that may name one cannot be read: an
 * Organization whose apps cannot be observed, a module that is on this
 * Environment but unreadable, an app whose runtime is invalid. A module not
 * on this Environment declares nothing here: none of its apps can start. */
export async function declaredSiblings(
  organizationDirectory: string,
): Promise<ReadonlySet<string>> {
  const { result } = await observeOrganizationApplications(
    organizationDirectory,
    { admission: "executable" },
  );
  if (result.kind !== "applications-observed")
    throw new Error("Organization applications unavailable");
  const siblings = new Set<string>();
  for (const entry of result.entries) {
    const directory = join(organizationDirectory, entry.path);
    if (entry.kind !== "module-observed" || entry.module === null) {
      const present = await lstat(directory).then(
        () => true,
        (error: { code?: unknown }) => error?.code !== "ENOENT",
      );
      if (present) throw new Error("Module declaration unavailable");
      continue;
    }
    for (const app of entry.apps) {
      const plan =
        app.kind === "runtime-declared"
          ? await readModuleApplication(directory, app.package)
          : null;
      if (plan?.kind !== "declared-runtime-plan")
        throw new Error("Application declaration unavailable");
      const slots = plan.runtime.optional.required_module_slots;
      if (Array.isArray(slots))
        for (const id of siblingModules(slots, entry.module)) siblings.add(id);
    }
  }
  return siblings;
}

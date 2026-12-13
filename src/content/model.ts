import type { MachineBinding } from "../folder/machine-binding";
import { githubIdentity, type PresetName } from "../folder/presets";

// Content installation (decision F9, addendum of 2026-10-04; root decision
// 0188): the explicit operation that puts an Environment's content into its
// Lazurio Folder. Which content an Environment holds is decided by its kind,
// the Folder's recorded preset, and nothing else:
// - `local` (the person's own computer): its Organizations and the
//   Personalspace;
// - `hosted-personal` (the person's personal Remote Environment): only the
//   Personalspace, never an Organization repository;
// - `hosted-organization-personal` and `hosted-organization-steward`: only
//   the Organization of the handover, never a Personalspace;
// - `hosted-organization-team`: content the
//   hosting prepares; this operation reports them and does nothing there.
// A public Environment (root decision 0204, decision F55's addendum of
// 2026-10-17), whatever its preset, has no GitHub identity: it holds only the
// Organization of its handover, read anonymously as a reader, never a
// Personalspace.
// Nothing here grants access: GitHub decides at every operation boundary.

/** What one install request names. */
export type ContentItemRef =
  | Readonly<{ kind: "organization"; login: string }>
  | Readonly<{ kind: "personalspace" }>;

export type ContentItemState = "absent" | "present" | "blocked";

/** One item of `contentStatus`, the shape `GET /api/content` answers. */
export type ContentItem =
  | Readonly<{
      kind: "organization";
      login: string;
      name?: string;
      state: ContentItemState;
      reason?: string;
    }>
  | Readonly<{
      kind: "personalspace";
      login: string | null;
      state: ContentItemState;
      onGitHub?: "exists" | "missing" | "unknown";
      reason?: string;
    }>;

/** Why this Environment does not install content at all, or not this item:
 * `prepared-by-hosting` (a Team Environment, whose content the
 * hosting prepares), `not-for-this-environment` (an item its kind never
 * holds), `folder-unreadable` (the Folder's state could not be read). */
export type ContentRefusal =
  | "root-binding-conflict"
  | "prepared-by-hosting"
  | "not-for-this-environment"
  | "folder-unreadable";

export type ContentStatus = Readonly<{
  allowed: boolean;
  reason?: ContentRefusal;
  items: readonly ContentItem[];
}>;

/** The fixed step vocabulary (contract of the Launchpad UI). */
export const organizationSteps = [
  "access",
  "root",
  "modules",
  "preparation",
  "check",
] as const;
/** `bootstrap` and `push` run only for a Personalspace the run created (the
 * template's own bootstrap, then the commit and push of what it wrote,
 * decision F9's addendum of 2026-10-14); for any other one `bootstrap` is
 * reported skipped with what it found. */
export const personalspaceSteps = [
  "find",
  "create",
  "clone",
  "bootstrap",
  "push",
  "check",
] as const;
export type StepKey =
  | (typeof organizationSteps)[number]
  | (typeof personalspaceSteps)[number];
export type StepState = "running" | "done" | "failed" | "skipped";

/** The stable failure codes a step may carry; the Launchpad writes the
 * person's sentence from the code, `detail` is a short English line for
 * agents. */
export const contentFailureCodes = [
  // GitHub identity of this Environment
  "github-signed-out",
  "github-unavailable",
  "github-identity-mismatch",
  // Organization root
  "root-not-found",
  "root-ambiguous",
  "organization-ambiguous",
  "root-denied",
  "root-owner-mismatch",
  "role-unverified",
  "organization-template",
  "root-declaration-invalid",
  "root-declaration-mismatch",
  "organization-unreadable",
  // a root here that resolves conflict (LazurioPlatform#1094)
  "organization-conflict",
  // materialization of one repository
  "destination-occupied",
  "destination-invalid",
  "clone-failed",
  "checkout-unexpected",
  "publish-failed",
  // the final check of an Organization: the catalog's reason, or none
  "organization-missing",
  // Personalspace
  "personalspace-ambiguous",
  "personalspace-unavailable",
  "personalspace-foreign",
  "personalspace-public",
  "personalspace-not-owned",
  "personalspace-elsewhere",
  "create-failed",
  "personalspace-not-private",
  "create-not-ready",
  // the template's bootstrap of a Personalspace this run creates (asked
  // before it creates anything: Bun and a Git identity)
  "personalspace-toolchain-missing",
  "git-identity-missing",
  "personalspace-template-unexpected",
  "personalspace-bootstrap-failed",
  "personalspace-commit-failed",
  "personalspace-push-failed",
  "gbrain-commit-failed",
  "gbrain-push-failed",
  "check-failed",
  // the operation itself
  "content-busy",
  "operation-failed",
] as const;
export type ContentFailureCode = (typeof contentFailureCodes)[number];

/** What a succeeded item may still carry: `personalspace-placeholders`, a
 * Personalspace that holds the template's placeholders and is left as it is
 * (its `bootstrap` step says the next step). */
export const contentWarningCodes = ["personalspace-placeholders"] as const;
export type ContentWarningCode = (typeof contentWarningCodes)[number];

export type ContentStep = Readonly<{
  item: ContentItemRef;
  key: StepKey;
  state: StepState;
  detail?: string;
  /** Only on a failed step: a `contentFailureCodes` member, or for the
   * Organization `check` the catalog's reason (`organization-conflict`, …). */
  code?: string;
  /** Only on a failed step that GitHub's rate limit stopped: the operation
   * that failed had a request of its own refused for the limit. */
  cause?: ContentFailureCause;
}>;

/** Why a step stopped, where the run saw it: GitHub refused a request of
 * the very operation that failed for a rate limit (#1223, `observeLimit`),
 * with the limit GitHub's `rate_limit` names at the end of the run (`limit`,
 * `reset`). A step whose failure is also known without GitHub (no write
 * permission, a public Personalspace…) carries none. Začínáme waits for the
 * limit and runs the stopped items once more after it only by this cause,
 * never by reading a failure's text (Pablo's review of #1224). */
export type ContentFailureCause = Readonly<{
  kind: "github-rate-limit";
  limit?: "hourly" | "secondary";
  reset?: string;
}>;

export type ContentFailure = Readonly<{
  item: ContentItemRef;
  key: StepKey;
  code: string;
  detail: string;
  cause?: ContentFailureCause;
}>;

/** A named root and both immutable GitHub IDs from the recorded handover. */
export type RootPin = Readonly<{
  repository: string;
  organizationId: string;
  repositoryId: string;
}>;

export function handoverRoot(
  machine: MachineBinding | null,
): RootPin | undefined {
  const owner = machine?.owner;
  if (owner?.kind !== "organization" || !owner.rootRepository) return undefined;
  if (owner.organizationId === undefined)
    throw new Error("Missing root owner ID");
  return Object.freeze({
    repository: owner.rootRepository.locator,
    organizationId: String(owner.organizationId),
    repositoryId: String(owner.rootRepository.repositoryId),
  });
}

/** What the Folder's recorded preset admits. */
export type ContentScope =
  | Readonly<{ allowed: false; reason: "prepared-by-hosting" }>
  | Readonly<{
      allowed: true;
      /** `folder`: the Organizations the Folder holds, and any other one an
       * install names; `none`: no Organization; otherwise exactly this
       * GitHub login (the handover's Organization). */
      organizations:
        | "folder"
        | "none"
        | Readonly<{ only: string; organizationId?: number }>;
      personalspace: boolean;
      /** The person a personal Remote Environment belongs to: its
       * Personalspace must be theirs. `githubId: null` is a free personal
       * Environment's owner without a verified GitHub account (root
       * decision 0216): no GitHub account is theirs, so none holds or
       * installs its Personalspace. Null only where no owner restricts it
       * (a workstation, an Organization's Environment). */
      personalOwner: Readonly<{ githubId: number | null }> | null;
      /** `anonymous` only on a public Environment (`githubIdentity` none):
       * no gh account, no role GitHub confirms and no read of GitHub's API;
       * the Organization is cloned over anonymous HTTPS without any
       * credential helper, as a reader. Absent everywhere else. */
      github?: "anonymous";
    }>;

/** The scope of an Environment from its recorded preset and Machine binding
 * (`derivePreset` decides the preset; the Folder records it). */
export function contentScope(
  preset: PresetName,
  machine: MachineBinding | null,
): ContentScope {
  // A public Environment, by the entry its binding records: its own
  // Organization only, anonymously; nothing of a person.
  if (githubIdentity(preset, machine) === "none")
    return Object.freeze({
      allowed: true,
      organizations:
        machine?.owner.kind === "organization"
          ? Object.freeze({ only: machine.owner.organization })
          : "none",
      personalspace: false,
      personalOwner: null,
      github: "anonymous",
    });
  switch (preset) {
    case "local":
      return Object.freeze({
        allowed: true,
        organizations: "folder",
        personalspace: true,
        personalOwner: null,
      });
    case "hosted-personal":
      return Object.freeze({
        allowed: true,
        organizations: "none",
        personalspace: true,
        // A free Environment's owner (root decision 0216) by the GitHub
        // account the receipt verified; without one, an owner no GitHub
        // account matches, never no owner.
        personalOwner:
          machine?.owner.kind === "principal"
            ? Object.freeze({ githubId: machine.owner.githubId })
            : machine?.owner.kind === "account"
              ? Object.freeze({ githubId: machine.owner.github?.id ?? null })
              : null,
      });
    case "hosted-organization-personal":
    case "hosted-organization-steward":
    case "hosted-organization-sensitive":
      // A work Environment holds the Organization of its handover only. A
      // binding without one (impossible for this preset) admits nothing.
      return machine?.owner.kind === "organization"
        ? Object.freeze({
            allowed: true,
            organizations: Object.freeze({
              only: machine.owner.organization,
              ...(machine.owner.organizationId === undefined
                ? {}
                : { organizationId: machine.owner.organizationId }),
            }),
            personalspace: false,
            personalOwner: null,
          })
        : Object.freeze({
            allowed: true,
            organizations: "none",
            personalspace: false,
            personalOwner: null,
          });
    case "hosted-organization-team":
      return Object.freeze({ allowed: false, reason: "prepared-by-hosting" });
  }
}

/** Whether the scope admits one requested item. */
export function scopeAdmits(scope: ContentScope, item: ContentItemRef) {
  if (!scope.allowed) return false;
  if (item.kind === "personalspace") return scope.personalspace;
  if (scope.organizations === "none") return false;
  if (scope.organizations === "folder") return true;
  return item.login.toLowerCase() === scope.organizations.only.toLowerCase();
}

/** A GitHub login, as GitHub spells them. */
export const githubLoginPattern =
  /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
/** `<owner>/<repository>` of github.com. */
export const repositoryPattern =
  /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?\/[A-Za-z0-9_.-]{1,100}$/;

/** Whether two GitHub coordinates name the same repository (GitHub compares
 * owner and name case-insensitively). */
export const sameRepository = (a: string, b: string) =>
  a.toLowerCase() === b.toLowerCase();

/** One item in the text and JSON lines of the CLI. */
export const itemLabel = (item: ContentItemRef) =>
  item.kind === "organization" ? `organization ${item.login}` : "personalspace";

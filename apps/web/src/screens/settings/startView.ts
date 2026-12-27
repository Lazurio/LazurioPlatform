import type { ConnectionsOverview } from "@lazurio/platform/connections/pairing";
import {
  demoOnboarding,
  hasOnboarding,
} from "@lazurio/platform/launchpad/first-run";
import { keyGroups } from "@lazurio/platform/launchpad/ssh-view";
import type {
  VaultPageModel,
  VaultPagePerson,
} from "@lazurio/platform/launchpad/vault-page-view";
import type { Shell, ShellSetup } from "@lazurio/platform/shell/contract";
import type { SshAccessOverview } from "@lazurio/platform/ssh-access/access";

/** `unknown` is said as such: a step nothing could read is never done. */
export type StepState = "done" | "missing" | "failed" | "unknown";
export type Basic = "buddy" | "ai" | "github" | "content";

/** The basics of this Environment in the order of Začínáme (first-run.ts);
 * null where the document names none: the Environment has none, or its
 * Launchpad could not tell. */
export function basicSteps(
  setup: ShellSetup | undefined,
): readonly Readonly<{ step: Basic; state: StepState }>[] | null {
  if (setup === undefined) return null;
  const { buddy, ai, github, content } = setup;
  const step = (name: Basic, said: (typeof setup)[Basic]) => ({
    step: name,
    state:
      said === undefined
        ? ("unknown" as const)
        : said === "ready" || said === "connected"
          ? ("done" as const)
          : said,
  });
  return [
    // Absent: no Buddy here, so no step of his.
    ...(buddy === undefined ? [] : [step("buddy", buddy)]),
    step("ai", ai),
    step("github", github),
    step("content", content),
  ];
}

/** The step of the vault; null where the Environment has none on purpose or
 * not yet, so there is nothing for the person to finish. */
export function vaultStep(
  { status, environment }: VaultPageModel,
  person: VaultPagePerson | null,
): StepState | null {
  switch (status.state) {
    case "unsupported":
      return ["no-vault", "no-tailnet", "workstation"].includes(status.reason)
        ? null
        : "unknown";
    case "needs-connection":
      return "missing";
    case "unreachable":
      return "unknown";
    case "connected":
      // Only the agents use the vault there: nobody signs in to it.
      if (
        environment === "team" ||
        environment === "automated" ||
        status.origin === "pilot-0197"
      )
        return "done";
      if (person?.kind !== "known") return "unknown";
      return person.state === "member" || person.state === "not-invited"
        ? "done"
        : "missing";
    case "revoked":
    case "failed":
    case "not-allowed":
      return "failed";
    case "not-set-up":
    case "creating":
      return "missing";
  }
}

/** Which first steps the Environment has, by the Launchpad's own rules: a
 * public one shows its visitors what to try, and one its Organization
 * prepares has none. */
export type Onboarding = "basics" | "demo" | "none";
export const onboarding = (
  shell: Pick<Shell, "audience">,
  preset: string | null,
): Onboarding =>
  demoOnboarding(shell) ? "demo" : hasOnboarding(preset) ? "basics" : "none";

/** Whether something outside controls this Environment already. What could
 * not be read counts only when nothing else says yes; neither do phones
 * Codex did not answer for. */
export function devicesStep(
  phones: ConnectionsOverview | null,
  ssh: SshAccessOverview | null,
): StepState {
  if (
    (phones?.devices.length ?? 0) > 0 ||
    keyGroups(ssh?.keys ?? []).devices.length > 0
  )
    return "done";
  return phones === null ||
    (phones.state === "no-remote-control" && phones.reason !== "unsupported") ||
    ssh === null ||
    ssh.keys === null
    ? "unknown"
    : "missing";
}

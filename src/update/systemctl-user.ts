import type { ToolRunner } from "../tools/status";

// `systemctl --user` for this account's own units: the Launchpad asks it
// whether the shared T3 Code that Buddy GEN4's window opens runs
// (`launchpad/buddy-gate.ts`).

export type ServiceRun = Readonly<{
  run: ToolRunner;
  env: Readonly<Record<string, string>>;
}>;

/** `systemctl --user <args>`; false when it did not run, timed out or the
 * manager refused. */
export async function systemctl(
  service: ServiceRun,
  timeoutMs: number,
  ...args: string[]
): Promise<boolean> {
  const result = await service
    .run(["systemctl", "--user", ...args], timeoutMs, service.env, {
      maxBytes: 64 * 1024,
    })
    .catch(() => "timeout" as const);
  return result !== "timeout" && result.exitCode === 0;
}

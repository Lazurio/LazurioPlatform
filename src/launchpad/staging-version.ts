import { isHttpsOrigin, moduleOrigin } from "./hosted-entry";

type ModuleIdentity = Readonly<{
  organization: string;
  module: string;
  /** Identifies this repository and its current registration, even when
   * another Module later takes the same name. */
  registration: string;
}>;

// Local inputs to the display rule, not a wire format. The reader pairs
// the unambiguous default app in this Environment's catalog with the
// authorized, verified production release for that registration. No release
// for a trial, an internal service, a failed first install or a removal.
// A failed update can leave the existing production release in service.
// A document never waits for a network read. Until that source is available
// both callers have no evidence and deliver the page without STAGING.
export type StagingEvidence = (origin: string) => Readonly<{
  template: string;
  target: ModuleIdentity & Readonly<{ application: boolean; trial: boolean }>;
  production: (ModuleIdentity & Readonly<{ validUntil: number }>) | null;
}> | null;

export function stagingVersion(
  origin: string,
  read: StagingEvidence | undefined,
  hosted?: Readonly<{ organization: string; id: string }>,
): "staging" | null {
  if (!read || !isHttpsOrigin(origin)) return null;
  try {
    const evidence = read(origin);
    if (!evidence?.production) return null;
    const { template, target, production } = evidence;
    if (
      target.application !== true ||
      target.trial !== false ||
      !target.organization.trim() ||
      target.organization === "personalspace" ||
      !target.registration.trim() ||
      (hosted &&
        (hosted.organization !== target.organization ||
          hosted.id !== target.module)) ||
      moduleOrigin(template, target.module) !== origin ||
      production.organization !== target.organization ||
      production.module !== target.module ||
      production.registration !== target.registration ||
      !Number.isSafeInteger(production.validUntil) ||
      production.validUntil <= Date.now()
    )
      return null;
    return "staging";
  } catch {
    return null;
  }
}

import type { BotsWatchReport } from "../intake/watch";

// Lazurio Bots in Settings → Environment: how they stand as the intake of work
// sees them from outside (docs/intake.md, "Watching Bots"). The Launchpad only
// shows it: it neither asks Bots nor starts them.

/** The answer of `GET /api/bots`. `watched` false: no intake watches Bots in
 * this Environment now, or Lazurio MausBot still stands in their place, so
 * nothing is known of them. */
export type BotsAnswer =
  | Readonly<{ watched: false }>
  | Readonly<{
      watched: true;
      /** The last look found something wrong, too short a time ago to call it a fault. */
      unsure: boolean;
      fault: Readonly<{
        kind: "no-answer" | "work-waits";
        since: number;
        /** The issue in which a person was told. */
        issue: string | null;
      }> | null;
    }>;

/** A look comes twice a minute; after this long nobody watches any more. */
const STALE_MS = 3 * 60_000;

export function botsAnswer(
  report: BotsWatchReport | null,
  now: number,
): BotsAnswer {
  if (report === null || now - report.at > STALE_MS) return { watched: false };
  const { fault } = report;
  if (report.mausbot && !fault) return { watched: false };
  return {
    watched: true,
    unsure:
      fault === undefined &&
      (report.unsure === true || report.answered === undefined),
    fault: fault
      ? { kind: fault.kind, since: fault.since, issue: fault.issue ?? null }
      : null,
  };
}

/** The route's answer as the page takes it; anything else is no answer. */
export function parseBotsAnswer(value: unknown): BotsAnswer | null {
  if (typeof value !== "object" || value === null) return null;
  const { watched, unsure, fault } = value as Record<string, unknown>;
  if (watched === false) return { watched };
  if (watched !== true || typeof unsure !== "boolean") return null;
  if (fault === null) return { watched, unsure, fault };
  if (typeof fault !== "object" || fault === undefined) return null;
  const { kind, since, issue } = fault as Record<string, unknown>;
  if (
    !(kind === "no-answer" || kind === "work-waits") ||
    typeof since !== "number" ||
    !Number.isFinite(since) ||
    !(
      issue === null ||
      (typeof issue === "string" && issue.startsWith("https://"))
    )
  )
    return null;
  return { watched, unsure, fault: { kind, since, issue } };
}

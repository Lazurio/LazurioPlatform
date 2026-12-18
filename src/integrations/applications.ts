import { createHash } from "node:crypto";
import { isAccountSubject, isLazurioUsername } from "../shell/account-identity";
import { type AccountApplication, parseShellAccount } from "../shell/contract";

function key(...parts: string[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

type Offer = AccountApplication & { id: string };
/** Each command resolves its selection against the current account again.
 * A display name, a cached list or a browser-supplied URL cannot select a destination. */
export function applicationOffers(
  owner: string,
  document: unknown,
): Offer[] | null {
  const account = parseShellAccount(document);
  if (!account?.operator.login) return null;
  const organization = owner.toLowerCase();
  return (account.applications ?? [])
    .filter((app) => app.organization.toLowerCase() === organization)
    .map((app) => ({
      ...app,
      id: key(account.operator.login ?? "", organization, app.module, app.url),
    }));
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Only an actual get_app_context answer from the selected connection
 * establishes who is using this Application. A gateway refusal cannot
 * distinguish lost membership from a missing scope (#1647). */
export function verifiedContext(module: string, answer: unknown) {
  const execution = record(answer);
  const envelope = record(execution.structured);
  const result = record(envelope.result);
  const context = record(result.structuredContent);
  const { subject, username } = record(context.person);
  if (
    execution.status !== "completed" ||
    execution.isError !== false ||
    envelope.status !== "completed" ||
    result.isError === true ||
    context.module !== module ||
    context.deployment !== "production" ||
    context.channel !== "mcp" ||
    (context.app_role !== "user" && context.app_role !== "admin") ||
    !isAccountSubject(subject) ||
    !isLazurioUsername(username)
  )
    return null;
  return { subject, username };
}

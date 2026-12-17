import type { ExecutorReading } from "./model";

// Executor 1.6.11 cannot attest to a per-Application grant or revoke
// renewal. Never turn a list of connections into a positive assertion of
// effective access. Do not equate DELETE with sign-out either.
export function applicationObservation(
  origin: string,
  reading: ExecutorReading,
) {
  if (reading.state !== "ok") return { origin, state: "unknown" };
  const matching = reading.integrations.filter(
    (item) => item.kind === "remote" && item.target === `${origin}/mcp`,
  );
  const linked = reading.connections.some((connection) =>
    matching.some((server) => server.slug === connection.integration),
  );
  return { origin, state: linked ? "unknown" : "blocked" };
}

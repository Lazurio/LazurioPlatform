import { stateFields } from "../folder/state-fields";
import type { createUpdateJobs } from "../update/everything";
import type { UpdatePill } from "./update-pill";

type Respond = (body: unknown, status?: number) => Response;
const everything = "/api/update/everything";

// Unmatched paths fall through synchronously. The server admits each request,
// reads POST bodies and catches failures from apply alongside other writes.
export function createUpdateRoutes({
  updates,
  pill,
  publicEnvironment,
}: Readonly<{
  updates: ReturnType<typeof createUpdateJobs> | undefined;
  pill: UpdatePill | undefined;
  publicEnvironment: boolean;
}>) {
  async function status(response: Respond) {
    if (!pill) return response({ error: "update-unavailable" }, 503);
    try {
      return response(await pill.status());
    } catch {
      return response({ error: "operation-failed" }, 500);
    }
  }

  async function apply(input: unknown, response: Respond) {
    if (!pill) return response({ error: "update-unavailable" }, 503);
    const value = stateFields(input, ["version"]);
    if (typeof value.version !== "string")
      return response({ error: "invalid-version" }, 400);
    const result = await pill.apply(value.version);
    return response(result, result.kind === "started" ? 200 : 409);
  }

  return {
    get(path: string, closing: boolean, response: Respond) {
      if (path !== everything && path !== "/api/update/status") return;
      if (closing) return response({ error: "closing" }, 503);
      if (path !== everything) return status(response);

      // Nová karta shows the newest run, running or ended (decision 0212).
      if (publicEnvironment) return response({ error: "not-found" }, 404);
      if (!updates) return response({ error: "update-unavailable" }, 503);
      return response({ kind: "update-everything", job: updates.latest() });
    },
    post(path: string, input: unknown, response: Respond) {
      if (path === "/api/update/apply") return apply(input, response);
      if (path !== everything) return;

      // Start one update or join the run already under way (decision 0212).
      stateFields(input, []);
      if (publicEnvironment) return response({ error: "not-found" }, 404);
      if (!updates) return response({ error: "update-unavailable" }, 503);
      return response({ kind: "update-everything", ...updates.start() }, 202);
    },
  };
}

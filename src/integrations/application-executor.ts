import { verifiedContext } from "./applications";
import { type ExecutorEndpoint, executorCall } from "./executor-client";
import type { ExecutorConnection } from "./model";

// The address displayed in Custom intentionally omits query strings and
// credentials. Compare the full configured endpoint before using a server.
export async function exactServer(
  executor: ExecutorEndpoint,
  slug: string,
  endpoint: string,
) {
  const answer = await executorCall(
    executor,
    "GET",
    "/mcp/servers/" + encodeURIComponent(slug),
  );
  if (answer.kind !== "answer" || answer.status !== 200) return false;
  const config = (
    answer.body as {
      config?: { transport?: unknown; endpoint?: unknown };
    } | null
  )?.config;
  return config?.transport === "remote" && config.endpoint === endpoint;
}

export async function applicationContext(
  executor: ExecutorEndpoint | null,
  app: { module: string; url: string },
  connection: ExecutorConnection,
) {
  if (!executor) return null;
  const [owner, slug, name] = connection.id.split("/");
  if (
    !owner ||
    !slug ||
    !name ||
    slug !== connection.integration ||
    !(await exactServer(executor, slug, app.url + "/mcp"))
  )
    return null;
  // Executor's fixed read-only tool on this precise connection. Do not
  // approve any paused execution or consume a free-form text result.
  const address = [slug, owner, name, "get_app_context"]
    .map((segment) => "[" + JSON.stringify(segment) + "]")
    .join("");
  const answer = await executorCall(executor, "POST", "/executions", {
    code: "return await tools" + address + "({});",
  });
  if (answer.kind !== "answer" || answer.status !== 200) return null;
  const execution = answer.body as {
    status?: string;
    isError?: boolean;
    structured?: {
      status?: string;
      result?: { ok?: boolean; error?: { code?: string } };
    };
  } | null;
  const tool = execution?.structured?.result;
  if (
    execution?.status === "completed" &&
    execution.isError === false &&
    execution.structured?.status === "completed" &&
    tool?.ok === false &&
    tool.error?.code === "oauth_reauth_required"
  )
    return "expired" as const;
  return verifiedContext(app.module, answer.body);
}

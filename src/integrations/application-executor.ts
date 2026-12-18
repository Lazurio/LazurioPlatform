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
  if (answer.kind !== "answer" || answer.status !== 200) return null;
  const config = (
    answer.body as {
      config?: { transport?: unknown; endpoint?: unknown };
    } | null
  )?.config;
  if (!config?.transport) return null;
  if (config.transport !== "remote" || config.endpoint !== endpoint)
    return false;
  const detail = await executorCall(
    executor,
    "GET",
    "/integrations/" + encodeURIComponent(slug),
  );
  if (detail.kind !== "answer" || detail.status !== 200) return null;
  const methods = (
    detail.body as {
      authMethods?: { kind?: string; oauth?: { discoveryUrl?: unknown } }[];
    } | null
  )?.authMethods;
  if (!Array.isArray(methods)) return null;
  const method = methods.find((item) => item?.kind === "oauth");
  return !!method && (method.oauth?.discoveryUrl ?? endpoint) === endpoint;
}

export async function applicationContext(
  executor: ExecutorEndpoint | null,
  app: { module: string; url: string },
  connection: ExecutorConnection,
  refresh = true,
): Promise<ReturnType<typeof verifiedContext> | "expired"> {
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
    tool?.ok === false
  ) {
    if (tool.error?.code === "oauth_reauth_required") return "expired" as const;
    // OAuth may complete before the background tool sync. Refresh only
    // this connection once. Never replay a sign-in or approve a pause.
    if (
      refresh &&
      tool.error?.code === "tool_not_found" &&
      (await exactServer(executor, slug, app.url + "/mcp"))
    ) {
      const path = [owner, slug, name].map(encodeURIComponent).join("/");
      const synced = await executorCall(
        executor,
        "POST",
        "/connections/" + path + "/refresh",
      );
      if (synced.kind === "answer" && synced.status === 200)
        return applicationContext(executor, app, connection, false);
    }
  }
  return verifiedContext(app.module, answer.body);
}

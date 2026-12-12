// What the application host refuses in an app's `lazurio.runtime`, beyond
// what the Platform's own start path refuses. The host reads the declaration
// before it builds or starts anything (HumanAndMachine-ai/Machines
// v0.12.298, `workloads/workspace-vm/apps-runtime.py`, `runtime()` and
// `static_writer()`), and a declaration it refuses never runs as an
// Application. The rules are copied here so that `lazurio module readiness`
// and the check run `lazurio-readiness` refuse the same Module before a
// merge; the host stays the authority, and a change of its rules is a change
// of this file.

/** The host's names (apps-runtime.py `SCRIPT`, `OUTPUT`, `LISTENER`,
 * `SECRET`, `STATIC_FALLBACKS`). */
const SCRIPT = /^[A-Za-z0-9][A-Za-z0-9:._-]{0,63}$/;
const OUTPUT =
  /^[A-Za-z0-9_][A-Za-z0-9._-]*(?:\/[A-Za-z0-9_][A-Za-z0-9._-]*)*$/;
const LISTENER = /^[a-z][a-z0-9-]*$/;
const SECRET = /^[A-Z][A-Z0-9_]{0,63}$/;
const STATIC_FALLBACKS = ["404", "spa"];

export type HostRefusal = Readonly<{ code: string; reason: string }>;

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

/**
 * The refusals of the host's `runtime()` for one app's package.json. Empty
 * when the host would accept the declaration. `generation` is the app's data
 * generation: a static app with records (V3, V4) would have to write, which
 * the host refuses (`apps-application-static-writer`).
 */
export function hostRuntimeRefusals(
  pkg: Readonly<Record<string, unknown>> | null,
  generation: string | null,
): HostRefusal[] {
  const refusals: HostRefusal[] = [];
  const refuse = (code: string, reason: string) =>
    refusals.push(Object.freeze({ code, reason }));
  const declared = record(record(pkg?.lazurio)?.runtime);
  if (declared === null || declared.schema_version !== "lazurio.runtime.v1") {
    refuse(
      "apps-application-runtime-invalid",
      "package.json has no lazurio.runtime of schema lazurio.runtime.v1",
    );
    return refusals;
  }
  const scripts = record(pkg?.scripts) ?? {};
  const script = (name: unknown) =>
    typeof name === "string" &&
    SCRIPT.test(name) &&
    Object.hasOwn(scripts, name);
  const start = declared.start_script;
  const build = declared.build_script;
  const output = declared.build_output;
  const isStatic = start === undefined || start === null;
  if (isStatic) {
    const fallback = declared.static_fallback ?? "404";
    if (build === undefined || build === null)
      refuse(
        "apps-application-static-invalid",
        "an app without start_script is a static build and needs build_script",
      );
    if (output === undefined || output === null)
      refuse(
        "apps-application-static-invalid",
        "an app without start_script is a static build and needs build_output",
      );
    if (typeof fallback !== "string" || !STATIC_FALLBACKS.includes(fallback))
      refuse(
        "apps-application-static-invalid",
        `static_fallback must be ${STATIC_FALLBACKS.join(" or ")}`,
      );
    if (hasItems(declared.optional_secrets) || hasItems(declared.secrets))
      refuse(
        "apps-application-static-invalid",
        "a static build runs nothing, so it cannot take secrets",
      );
    if (generation === "V3" || generation === "V4")
      refuse(
        "apps-application-static-writer",
        "a static build cannot hold or write records; the app needs a server of its own (start_script)",
      );
  } else {
    if (Object.hasOwn(declared, "static_fallback"))
      refuse(
        "apps-application-runtime-invalid",
        "an app with start_script declares no static_fallback",
      );
    if (!script(start))
      refuse(
        "apps-application-runtime-invalid",
        `start_script must name a script of package.json matching ${SCRIPT.source}`,
      );
  }
  if (build !== undefined && build !== null && !script(build))
    refuse(
      "apps-application-runtime-invalid",
      `build_script must name a script of package.json matching ${SCRIPT.source}`,
    );
  if (
    output !== undefined &&
    output !== null &&
    (build === undefined ||
      build === null ||
      typeof output !== "string" ||
      !OUTPUT.test(output) ||
      output.split("/").includes("..") ||
      output.length > 200)
  )
    refuse(
      "apps-application-runtime-invalid",
      "build_output must be a plain relative path of at most 200 characters, written by build_script",
    );
  const listeners = declared.listeners;
  const listener = Array.isArray(listeners) ? record(listeners[0]) : null;
  if (
    !Array.isArray(listeners) ||
    listeners.length !== 1 ||
    listener === null ||
    listener.role !== "entrypoint" ||
    listener.protocol !== "http" ||
    !LISTENER.test(String(listener.id))
  )
    refuse(
      "apps-application-listener-unsupported",
      "the app must have exactly one listener: the entrypoint, over http",
    );
  else {
    const health = record(listener.health);
    const path = health?.path;
    if (
      health?.kind !== "http" ||
      typeof path !== "string" ||
      !path.startsWith("/") ||
      path.startsWith("//") ||
      path.includes("\\") ||
      [...path].some((char) => (char.codePointAt(0) ?? 0) < 33)
    )
      refuse(
        "apps-application-listener-unsupported",
        "the entrypoint's health must be an http path such as /healthz",
      );
  }
  const secrets = declared.secrets ?? [];
  if (
    !Array.isArray(secrets) ||
    !secrets.every((name) => typeof name === "string" && SECRET.test(name))
  )
    refuse(
      "apps-application-runtime-invalid",
      `secrets must be names matching ${SECRET.source}`,
    );
  return refusals;
}

function hasItems(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0;
}

import { readFile } from "node:fs/promises";

// Where the Applications this Environment's person maintains run in
// production (root decision 0239, amendment of 2026-12-31): the apps host of
// the same server. Machines writes the file as root when an Organization Admin
// names the Environment, and removes it when they do so no more (Machines
// docs/production-applications.md, "What the Environment is told"). Public
// values only. Being named gives the way there and no right to any
// Application, which the host reads from the person's live rights on GitHub.

export const applicationsHostPath = "/etc/lazurio/applications-host.json";
const schemaVersion = "lazurio.applications-host.v1";

export type ApplicationsHost = Readonly<{
  machine: string;
  ssh: Readonly<{ host: string; port: number; user: string; hostKey: string }>;
  /** Komodo's address on that host, reached through the SSH way only. */
  komodo: string;
}>;

const own = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null && Object.hasOwn(value, key)
    ? (value as Record<string, unknown>)[key]
    : undefined;
const matching = (value: unknown, pattern: RegExp): string | null =>
  typeof value === "string" && pattern.test(value) ? value : null;

/** The file as it is, `absent` without one and `invalid` for anything this
 * release does not read: each value becomes a part of an SSH command. */
export async function readApplicationsHost(
  path = applicationsHostPath,
): Promise<ApplicationsHost | "absent" | "invalid"> {
  let value: unknown;
  try {
    value = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    return own(error, "code") === "ENOENT" ? "absent" : "invalid";
  }
  const ssh = own(value, "ssh");
  const machine = matching(own(value, "machine"), /^[a-z][a-z0-9-]{0,62}$/);
  const host = matching(own(ssh, "host"), /^\d{1,3}(\.\d{1,3}){3}$/);
  const user = matching(own(ssh, "user"), /^[a-z][a-z0-9-]{0,31}$/);
  const hostKey = matching(
    own(ssh, "host_key"),
    /^ssh-ed25519 [A-Za-z0-9+/]{68}$/,
  );
  const port = own(ssh, "port");
  const komodo = matching(
    own(own(value, "komodo"), "address"),
    /^127\.0\.0\.1:\d{2,5}$/,
  );
  if (
    own(value, "schema_version") !== schemaVersion ||
    machine === null ||
    host === null ||
    user === null ||
    hostKey === null ||
    komodo === null ||
    typeof port !== "number" ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65_535
  )
    return "invalid";
  return Object.freeze({
    machine,
    ssh: Object.freeze({ host, port, user, hostKey }),
    komodo,
  });
}

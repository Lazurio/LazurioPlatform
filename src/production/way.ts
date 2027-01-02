import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { ApplicationsHost } from "./applications-host";

// The way to Komodo for the length of one command: SSH with the Environment's
// own key into an account that forwards to Komodo's port and does nothing
// else, held to the host key Machines wrote. This side is a socket in a
// directory only this account enters, so no other account of the Environment
// gets on it and no port is taken.

export type Way = Readonly<{ socket: string; close: () => Promise<void> }>;
export type WayFailure =
  /** The host answers and does not let this Environment in: it is not named
   * there yet, or its way is closed for now. */
  | "refused"
  /** Nothing answers there. */
  | "unreachable"
  /** Another host answers than the one Machines named. */
  | "host-key-changed"
  | "ssh-failed";

export class WayError extends Error {
  constructor(readonly reason: WayFailure) {
    super(reason);
  }
}

const openMs = 20_000;

const failureOf = (said: string): WayFailure =>
  /permission denied/i.test(said)
    ? "refused"
    : /host key verification failed|identification has changed/i.test(said)
      ? "host-key-changed"
      : /timed out|connection refused|no route|unreachable|connection closed|connection reset/i.test(
            said,
          )
        ? "unreachable"
        : "ssh-failed";

const answers = (socket: string) =>
  new Promise<boolean>((resolve) => {
    const line = connect(socket);
    line.once("connect", () => {
      line.destroy();
      resolve(true);
    });
    line.once("error", () => resolve(false));
  });

/** Opens it, or throws a `WayError`. `keyPath` is absolute. */
export async function openWay(
  host: ApplicationsHost,
  keyPath: string,
  env: Readonly<Record<string, string | undefined>>,
): Promise<Way> {
  const directory = await mkdtemp(join(tmpdir(), "lazurio-app-"));
  const socket = join(directory, "komodo.sock");
  const knownHosts = join(directory, "known_hosts");
  const clean = () => rm(directory, { recursive: true, force: true });
  try {
    await writeFile(knownHosts, `applications-host ${host.ssh.hostKey}\n`, {
      mode: 0o600,
    });
    // It ends with this process, however that ends.
    const ssh = spawn(
      "setpriv",
      [
        ...["--pdeathsig", "TERM", "ssh"],
        ...["-F", "none", "-N", "-T", "-i", keyPath, "-p", `${host.ssh.port}`],
        ...Object.entries({
          BatchMode: "yes",
          ConnectTimeout: "10",
          ControlPath: "none",
          ExitOnForwardFailure: "yes",
          GlobalKnownHostsFile: "/dev/null",
          HostKeyAlias: "applications-host",
          IdentitiesOnly: "yes",
          IdentityAgent: "none",
          LogLevel: "ERROR",
          ServerAliveCountMax: "2",
          ServerAliveInterval: "10",
          StrictHostKeyChecking: "yes",
          UpdateHostKeys: "no",
          UserKnownHostsFile: knownHosts,
        }).flatMap(([name, value]) => ["-o", `${name}=${value}`]),
        ...["-L", `${socket}:${host.komodo}`],
        `${host.ssh.user}@${host.ssh.host}`,
      ],
      {
        stdio: ["ignore", "ignore", "pipe"],
        env: { HOME: env.HOME, PATH: env.PATH },
      },
    );
    let said = "";
    ssh.stderr.on("data", (bytes) => {
      said = `${said}${bytes}`.slice(-4_000);
    });
    let ended = false;
    const end = new Promise<void>((resolve) => {
      const done = () => {
        ended = true;
        resolve();
      };
      ssh.once("error", done);
      ssh.once("close", done);
    });
    const close = async () => {
      if (!ended) ssh.kill("SIGTERM");
      await end;
      await clean();
    };
    const until = Date.now() + openMs;
    while (!ended && Date.now() < until) {
      if (await answers(socket)) return Object.freeze({ socket, close });
      await delay(50);
    }
    const timedOut = !ended;
    await close();
    throw new WayError(timedOut ? "unreachable" : failureOf(said));
  } catch (error) {
    await clean();
    throw error;
  }
}

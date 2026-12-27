import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import type { ToolRunner } from "../tools/status";
import { resolveOnPath } from "../tools/status";

// One SSH connection to GitHub for one synchronization (docs/content-sync.md,
// "One connection"): most of a repository's network step is the TCP, key
// exchange and sign-in of a connection of its own. An OpenSSH master opened
// for this run alone carries the run's git commands as sessions instead.
//
// It is only ever a shortcut. The master is the same `ssh` with the person's
// own configuration, keys and host key checking; a command that does not
// succeed over it is asked again over a connection of its own, and only that
// answer counts (`network` in git.ts). Where the person shares connections
// themselves, or anything here fails, nothing is shared.

/** The one destination that is shared: GitHub as Git's SSH remotes name it. */
export const sharedDestination = "git@github.com";

/** Whether git hands ssh exactly `sharedDestination` for this effective URL
 * (after the person's `insteadOf`): no other host, user or port. */
export const reachesSharedDestination = (url: string) =>
  url.startsWith("git@github.com:") || url.startsWith("ssh://git@github.com/");

export type SharedConnection = Readonly<{
  /** The master's socket for one command to `sharedDestination`, or null: use
   * a connection of its own. The first command starts the master and never
   * waits for it, so a run of one repository is as fast as without it. */
  socket(): Promise<string | null>;
  /** Whether a started master is there. */
  shared(): Promise<boolean>;
  /** The master did not carry a command that then succeeded without it:
   * nothing more goes over it. */
  distrust(): void;
  /** Ends the master and removes its socket's directory. */
  close(): Promise<void>;
}>;

/** How long the master may take before the run goes on without it. */
const openTimeoutMs = 15_000;
/** The master ends by itself this long after its last session, so it does
 * not outlive a run whose process was killed. */
const persistSeconds = 30;

export function sharedConnection(
  input: Readonly<{
    path: string | undefined;
    platform: string;
    run: ToolRunner;
    /** The environment the run's network commands get. */
    env: Readonly<Record<string, string>>;
    /** Test seam: where the socket's private directory is made. */
    directory?: string | undefined;
  }>,
): SharedConnection {
  let opening: Promise<string | null> | undefined;
  let stop = () => {};
  let closed = false;
  let distrusted = false;
  let executable: string | undefined;
  let directory: string | undefined;

  const open = async (): Promise<string | null> => {
    executable = await resolveOnPath("ssh", input.path, input.platform);
    if (executable === undefined) return null;
    // The person's own shared connection stays theirs. `ssh -G` prints the
    // configuration that applies and connects nowhere.
    const configured = await input.run(
      [executable, "-G", sharedDestination],
      5_000,
      input.env,
    );
    if (
      configured === "timeout" ||
      configured.exitCode !== 0 ||
      !/^hostname /m.test(configured.stdout) ||
      /^controlpath (?!none$)/m.test(configured.stdout) ||
      /^controlmaster (?!(?:false|no)$)/m.test(configured.stdout)
    )
      return null;
    // `/tmp`, not the temporary directory: a socket's path has at most 104
    // bytes on macOS, whose TMPDIR alone takes about half. mkdtemp makes it
    // new and for this account only (0700).
    directory = await mkdtemp(join(input.directory ?? "/tmp", "lazurio-ssh-"));
    const socket = join(directory, "s");
    if (closed) return null;
    const ready = await new Promise<boolean>((resolve) => {
      // `-f` with ControlPersist: this process ends once the connection is
      // signed in and its socket listens; the master stays behind it. No
      // stream of ours goes to either, since the master would hold it open.
      const child = spawn(
        executable as string,
        [
          "-M",
          "-N",
          "-f",
          "-o",
          "BatchMode=yes",
          "-o",
          `ControlPath=${socket}`,
          "-o",
          `ControlPersist=${persistSeconds}`,
          "-o",
          "ConnectTimeout=10",
          // A connection that died silently ends within about 20 s.
          "-o",
          "ServerAliveInterval=5",
          "-o",
          "ServerAliveCountMax=3",
          "-o",
          "ClearAllForwardings=yes",
          sharedDestination,
        ],
        { env: { ...input.env }, stdio: "ignore", detached: true },
      );
      stop = () => {
        try {
          // Its own group: a ProxyCommand goes with it.
          if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
        } catch {}
      };
      const timer = setTimeout(() => stop(), openTimeoutMs);
      const done = (value: boolean) => {
        clearTimeout(timer);
        stop = () => {};
        resolve(value);
      };
      child.once("error", () => done(false));
      child.once("exit", (code) => done(code === 0));
    });
    return ready ? socket : null;
  };

  const opened = async () => {
    const socket = (await opening) ?? null;
    return closed || distrusted ? null : socket;
  };
  return Object.freeze({
    async socket() {
      if (opening !== undefined) return opened();
      if (!closed) opening = open().catch(() => null);
      return null;
    },
    shared: async () => (await opened()) !== null,
    distrust() {
      distrusted = true;
    },
    async close() {
      closed = true;
      stop();
      const socket = await opening;
      if (socket && executable !== undefined)
        await input
          .run(
            [
              executable,
              "-O",
              "exit",
              "-o",
              `ControlPath=${socket}`,
              sharedDestination,
            ],
            2_000,
            input.env,
          )
          .catch(() => {});
      if (directory !== undefined)
        await rm(directory, { recursive: true, force: true }).catch(() => {});
    },
  });
}

import { spawn } from "node:child_process";
import { lstat, mkdtemp, rm } from "node:fs/promises";
import { delimiter, isAbsolute, join } from "node:path";
import type { ToolRunner } from "../tools/status";
import { resolveOnPath } from "../tools/status";

// One SSH connection to GitHub for one synchronization (docs/content-sync.md,
// "One connection"): most of a repository's network step is the TCP, key
// exchange and sign-in of a connection of its own. The first repository's
// connection is opened as an OpenSSH master. Only commands with the same
// effective SSH configuration can use it.
//
// It is the same `ssh` with the person's own configuration, keys and host key
// checking. Where the person shares connections themselves, or the master
// cannot be made, nothing is shared. A person is never asked for a key more
// often than when each repository signs in by itself: the master stands for
// the first one's sign-in, and any other repository signs in at most once.

/** The one destination that is shared: GitHub as Git's SSH remotes name it. */
export const sharedDestination = "git@github.com";

/** Whether git hands ssh exactly `sharedDestination` for this effective URL
 * (after the person's `insteadOf`): no other host, user or port. */
export const reachesSharedDestination = (url: string) =>
  url.startsWith("git@github.com:") || url.startsWith("ssh://git@github.com/");

/** How one git command reaches GitHub:
 * - `session`: over the master at `socket`; `opener`, when the master was
 *   opened for this very command and checkout;
 * - `ended`: opening the master for this command ended as its own connection
 *   would have, with ssh's words, or null when the time ran out or the
 *   connection was lost at once;
 * - `own`: a connection of its own. */
export type SharedWay =
  | Readonly<{ kind: "session"; socket: string; opener: boolean }>
  | Readonly<{ kind: "ended"; output: string | null }>
  | Readonly<{ kind: "own" }>;

export type SharedConnection = Readonly<{
  /** For one command to `sharedDestination` from the checkout `directory`.
   * The first one opens the master, within its own time. */
  way(directory: string, timeoutMs: number): Promise<SharedWay>;
  /** Whether a master is there. */
  shared(): Promise<boolean>;
  /** Whether the master's connection has ended, or ends within a moment: a
   * command fails a little before the master is seen gone. */
  lost(): Promise<boolean>;
  /** Runs a command on a connection of its own: `ownConnections` at once. */
  alone<T>(work: () => Promise<T>): Promise<T>;
  /** The master did not carry a command that then succeeded without it:
   * nothing more goes over it. */
  distrust(): void;
  /** Ends the master and removes its socket's directory. */
  close(): Promise<void>;
}>;

/** As many connections at once as a synchronization without a master has. */
export const ownConnections = 4;

// The master lives in a process group of its own below this shell, whose
// standard input is a pipe only the run's process holds. When that process
// ends, however it ends, the pipe closes and the shell removes the socket's
// directory and ends its own group: the master and what it started, nothing
// else. Only wait's diagnostic is silenced: if the parent died, writing
// "Terminated" to its closed pipe can kill the shell before cleanup. ssh
// keeps its own stderr so the parent can still read sign-in failures.
const keeper = `directory=$1; shift
end() { trap '' TERM INT HUP; rm -rf -- "$directory"; kill -KILL 0; }
trap end TERM INT HUP
exec 3<&0
{ read -r _ <&3; kill -TERM 0; } 2>/dev/null &
"$@" </dev/null 3<&- &
wait $! 2>/dev/null
end`;

/** ssh's own words for a connection or a sign-in that failed or was lost,
 * which the command's own connection would have met alike; never a failure to
 * make the master's socket. */
const signInFailed = (output: string) =>
  !/^(?:unix_listener|muxserver)/m.test(output) &&
  /Permission denied|Too many authentication failures|Could not resolve hostname|Connection (?:timed out|refused|reset|closed)|Connection to \S+ closed|client_loop|kex_exchange_identification|Operation timed out|Network is unreachable|No route to host/i.test(
    output,
  );

const maxOutput = 64 * 1024;

// Even identical output from ssh -G can mean different things in different
// working directories. A helper can inspect its cwd and a relative key or
// known-hosts file can name a different file in each checkout.
function shareable(
  settings: string,
  env: Readonly<Record<string, string>>,
): boolean {
  if (
    !/^hostname \S/m.test(settings) ||
    !/^controlmaster (?:false|no)$/m.test(settings) ||
    /^controlpath (?!none$)/m.test(settings) ||
    /^forkafterauthentication yes$/m.test(settings) ||
    /^(?:proxycommand|proxyjump|knownhostscommand|localcommand|pkcs11provider) /m.test(
      settings,
    )
  )
    return false;
  // OpenSSH builds without a built-in provider print this default in -G
  // before expanding it. An unset SSH_SK_PROVIDER disables the provider.
  for (const [, provider] of settings.matchAll(
    /^securitykeyprovider (.*)$/gm,
  )) {
    if (provider === "internal") continue;
    if (provider === "$SSH_SK_PROVIDER" && env.SSH_SK_PROVIDER === undefined)
      continue;
    return false;
  }
  for (const [, paths] of settings.matchAll(
    /^(?:identityfile|certificatefile|identityagent|userknownhostsfile|globalknownhostsfile|revokedhostkeys) (.+)$/gm,
  )) {
    if (
      paths
        ?.split(/\s+/)
        .some(
          (path) =>
            !isAbsolute(path) && !path.startsWith("~/") && path !== "none",
        )
    )
      return false;
  }
  return true;
}

export function sharedConnection(
  input: Readonly<{
    path: string | undefined;
    platform: string;
    run: ToolRunner;
    /** The environment the run's network commands get. */
    env: Readonly<Record<string, string>>;
    /** Test seam: where the socket's private directory is made. */
    parent?: string | undefined;
  }>,
): SharedConnection {
  type Opened =
    | Readonly<{ kind: "open"; socket: string; ssh: string; settings: string }>
    | Exclude<SharedWay, { kind: "session" }>;
  let opening: Promise<Opened> | undefined;
  let end: (() => Promise<void>) | undefined;
  let usable = true;
  let gone = new Promise<void>(() => {});

  // Match exec can select a key, a destination or a socket by checkout.
  // Compare the entire effective configuration in memory for each command.
  // Do not log it or cache the answer between ls-remote and fetch.
  const configuration = async (ssh: string, cwd: string, timeoutMs: number) => {
    const result = await input
      .run(
        [ssh, "-G", "-o", "BatchMode=yes", sharedDestination],
        Math.min(5_000, timeoutMs),
        input.env,
        { cwd },
      )
      .catch(() => null);
    return result !== null && result !== "timeout" && result.exitCode === 0
      ? result.stdout
      : undefined;
  };

  const open = async (checkout: string, timeoutMs: number): Promise<Opened> => {
    const own = { kind: "own" } as const;
    const deadline = Date.now() + timeoutMs;
    if (
      input.path?.split(delimiter).some((path) => !isAbsolute(path)) ||
      (input.env.SSH_AUTH_SOCK && !isAbsolute(input.env.SSH_AUTH_SOCK))
    )
      return own;
    const ssh = await resolveOnPath("ssh", input.path, input.platform);
    if (ssh === undefined) return own;
    const settings = await configuration(ssh, checkout, timeoutMs);
    if (settings === undefined || !shareable(settings, input.env)) return own;
    // `/tmp`, not the temporary directory: a socket's path has at most 104
    // bytes on macOS, whose TMPDIR alone takes about half. mkdtemp makes it
    // new and for this account only (0700).
    const directory = await mkdtemp(
      join(input.parent ?? "/tmp", "lazurio-ssh-"),
    );
    const socket = join(directory, "s");
    const child = spawn(
      "/bin/sh",
      [
        "-c",
        keeper,
        "sh",
        directory,
        ssh,
        "-M",
        "-N",
        "-o",
        "BatchMode=yes",
        "-o",
        `ControlPath=${socket}`,
        "-o",
        "ControlPersist=no",
        // A connection that died silently ends within about 20 s.
        "-o",
        "ServerAliveInterval=5",
        "-o",
        "ServerAliveCountMax=3",
        "-o",
        "ClearAllForwardings=yes",
        sharedDestination,
      ],
      {
        cwd: checkout,
        env: { ...input.env },
        stdio: ["pipe", "ignore", "pipe"],
        detached: true,
      },
    );
    let output = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (text: string) => {
      output = (output + text).slice(0, maxOutput);
    });
    child.stderr.on("error", () => {});
    child.stdin.on("error", () => {});
    const said = new Promise<void>((resolve) => {
      child.stderr.once("close", resolve);
    });
    let ended = false;
    const closed = new Promise<void>((resolve) => {
      const done = async () => {
        ended = true;
        usable = false;
        // Its last words; never waited for longer, since what a
        // ProxyCommand left in the background may hold the stream open.
        await Promise.race([said, Bun.sleep(200)]);
        child.stderr.destroy();
        resolve();
      };
      child.once("error", done);
      child.once("exit", done);
    });
    gone = closed;
    end = async () => {
      child.stdin.end();
      const late = setTimeout(() => {
        try {
          if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
        } catch {}
      }, 2_000);
      await closed;
      clearTimeout(late);
      await rm(directory, { recursive: true, force: true }).catch(() => {});
    };
    // ssh makes the socket once it is signed in, already listening.
    while (!ended && Date.now() < deadline) {
      if (await lstat(socket).catch(() => null))
        return { kind: "open", socket, ssh, settings };
      await Bun.sleep(10);
    }
    const timedOut = !ended;
    await end();
    if (timedOut) return { kind: "ended", output: null };
    return signInFailed(output) ? { kind: "ended", output } : own;
  };

  let running = 0;
  const waiting: (() => void)[] = [];
  return Object.freeze({
    async way(directory, timeoutMs) {
      const opener = opening === undefined;
      opening ??= open(directory, timeoutMs).catch(() => ({ kind: "own" }));
      const opened = await opening;
      if (opened.kind !== "open") return opener ? opened : { kind: "own" };
      if (
        !opener &&
        (!usable ||
          (await configuration(opened.ssh, directory, timeoutMs)) !==
            opened.settings)
      )
        return { kind: "own" };
      // The master may have ended while we checked the configuration.
      if (!usable)
        return opener ? { kind: "ended", output: null } : { kind: "own" };
      return { kind: "session", socket: opened.socket, opener };
    },
    shared: async () => (await opening)?.kind === "open" && usable,
    lost: () =>
      Promise.race([gone.then(() => true), Bun.sleep(500).then(() => false)]),
    async alone(work) {
      if (running >= ownConnections)
        await new Promise<void>((resolve) => waiting.push(resolve));
      else running++;
      try {
        return await work();
      } finally {
        // The place goes to the next one, or is free.
        const next = waiting.shift();
        if (next) next();
        else running--;
      }
    },
    distrust() {
      usable = false;
    },
    async close() {
      usable = false;
      // A run closes once its commands have ended, so nothing is opening.
      await opening;
      await end?.();
    },
  });
}

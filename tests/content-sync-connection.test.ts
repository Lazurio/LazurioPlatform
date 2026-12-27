import { afterEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { chmod, lstat, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { userInfo } from "node:os";
import { dirname, join } from "node:path";
import { processContentGit } from "../src/content/git";
import {
  reachesSharedDestination,
  sharedConnection,
} from "../src/content/ssh-connection";
import { type SyncProgress, syncContent } from "../src/content/sync";
import { runTool } from "../src/tools/status";
import { type Slot, writeModule } from "./fixtures/catalog-folder";
import {
  createWorld,
  presetFolder,
  remoteRepository,
  stubGitHub,
  type World,
  writeOrganizationRoot,
} from "./fixtures/content-world";
import {
  mkdirOwnedFixture as mkdir,
  writeOwnedFixture as writeFile,
} from "./fixtures/owned-files";
import { runChild } from "./fixtures/run-child";

// One SSH connection per synchronization (docs/content-sync.md, "One
// connection"): the product's own git and ssh commands over an `ssh` on PATH
// that stands in for GitHub, and once over a real OpenSSH client and server.
const posixTest = test.skipIf(!["darwin", "linux"].includes(process.platform));
const sshd = "/usr/sbin/sshd";
const opensshTest = test.skipIf(
  !["darwin", "linux"].includes(process.platform) || !existsSync(sshd),
);

let world: World | undefined;
const after: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const end of after.splice(0)) await end();
  await world?.close();
  world = undefined;
});

async function ok(
  command: string[],
  options: Parameters<typeof runChild>[1] = {},
) {
  const result = await runChild(command, options);
  if (result.exitCode !== 0)
    throw new Error(`${command.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

/** The Organization `Alpha` with modules `m0`…, cloned with their origins
 * on `git@github.com`. */
async function organization(current: World, count: number) {
  const names = Array.from({ length: count }, (_, index) => `m${index}`);
  await remoteRepository(current, "Alpha/alpha_GEN3", async (directory) => {
    await writeOrganizationRoot(directory, {
      slug: "alpha",
      forge: "Alpha",
      slots: names.map(
        (name): Slot => ({
          path: `workspace/${name}`,
          slug: name,
          git: { url: `git@github.com:Alpha/${name}.git`, branch: "main" },
        }),
      ),
      root: "Alpha/alpha_GEN3",
    });
    await writeFile(join(directory, ".gitignore"), "workspace/\n");
  });
  for (const name of names)
    await remoteRepository(current, `Alpha/${name}`, (directory) =>
      writeModule(directory, "alpha", { id: name }),
    );
  const folder = await presetFolder(current, "local");
  const root = join(folder, "organizations", "alpha_GEN3");
  for (const [repository, path] of [
    ["alpha_GEN3", root],
    ...names.map((name) => [name, join(root, "workspace", name)]),
  ] as [string, string][])
    await ok(
      [
        "git",
        "clone",
        "--quiet",
        "--branch",
        "main",
        `git@github.com:Alpha/${repository}.git`,
        path,
      ],
      { env: { PATH: Bun.env.PATH, HOME: current.home, ...current.gitEnv } },
    );
  return { folder, root };
}

/** One more commit on the remote's `main`. */
async function advance(current: World, name: string) {
  const bare = join(current.remotes, "Alpha", `${name}.git`);
  const commit = await ok([
    "git",
    "-C",
    bare,
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "commit-tree",
    "main^{tree}",
    "-p",
    "main",
    "-m",
    "advance",
  ]);
  await ok(["git", "-C", bare, "update-ref", "refs/heads/main", commit]);
  return commit;
}

type Mode =
  | "works"
  /** The master cannot be made, for a reason of its own. */
  | "unmade"
  /** GitHub refuses the sign-in of every connection. */
  | "refused"
  /** The master's connection is lost under the first session. */
  | "lost"
  /** Every sign-in waits for a person who does not answer. */
  | "unanswered"
  /** The master signs in, then every session over it fails in the words of
   * an ended access. */
  | "broken"
  /** The master signs in, then a session over it never answers. */
  | "silent";

/** An `ssh` for the PATH that serves the world's remotes and writes down
 * each of its command lines. */
async function standIn(
  current: World,
  mode: Mode,
  configuration = "hostname github.com\ncontrolmaster false\n",
) {
  const bin = join(current.root, "bin");
  const log = join(current.root, "ssh.log");
  await mkdir(bin);
  await writeFile(log, "");
  await writeFile(join(current.root, "ssh.configuration"), configuration);
  await writeFile(
    join(bin, "ssh"),
    `#!/bin/sh
echo "$*" >> '${log}'
socket=
for last in "$@"; do
  case "$last" in ControlPath=*) socket=\${last#ControlPath=};; esac
done
case " $* " in
  *" -G "*) cat '${join(current.root, "ssh.configuration")}'; exit;;
esac
[ ${mode} = unmade ] && case " $* " in *" -M "*) echo "unix_listener: cannot bind to path: Permission denied" >&2; exit 255;; esac
if [ -z "$socket" ] || [ "$1" = -M ]; then
  [ ${mode} = refused ] && { echo "git@github.com: Permission denied (publickey)." >&2; exit 255; }
  [ ${mode} = unanswered ] && exec sleep 60
fi
[ "$1" = -M ] && { echo $$ > "$socket.new"; mv "$socket.new" "$socket"; exec sleep 60; }
if [ -n "$socket" ]; then
  [ ${mode} = lost ] && { kill "$(cat "$socket")"; exit 255; }
  [ ${mode} = broken ] && { echo "ERROR: Repository not found. Permission denied" >&2; exit 255; }
  [ ${mode} = silent ] && exec sleep 60
fi
cd '${current.remotes}' || exit 1
repository=\${last#*\\'}; repository=\${repository%\\'}
[ -d "$repository" ] || { printf 'ERROR: Repository not found.\\n' >&2; exit 1; }
eval "git \${last#git-}"
`,
  );
  await chmod(join(bin, "ssh"), 0o755);
  return {
    path: `${bin}:${Bun.env.PATH}`,
    async calls() {
      const lines = (await readFile(log, "utf8")).split("\n").filter(Boolean);
      const sessions = lines.filter((line) => line.includes("upload-pack"));
      return {
        configuration: lines.filter((line) => line.startsWith("-G ")),
        masters: lines.filter((line) => line.startsWith("-M ")),
        shared: sessions.filter((line) => line.includes("ControlPath=")),
        own: sessions.filter((line) => !line.includes("ControlPath=")),
      };
    },
  };
}

const hostOf = (
  current: World,
  path: string | undefined,
  env: Record<string, string> = {},
) => ({
  github: stubGitHub(current).github,
  git: processContentGit({
    path,
    home: current.home,
    platform: process.platform,
    run: runTool,
    env,
  }),
  lockDirectory: current.lockDirectory,
});

async function answers(
  folder: string,
  host: Parameters<typeof syncContent>[1],
  request: Parameters<typeof syncContent>[2] = {},
) {
  const run = await syncContent(folder, host, request);
  if (run.kind !== "content-sync") throw new Error(JSON.stringify(run));
  return Object.fromEntries(
    run.entries.map((entry) => [
      entry.path,
      entry.reason === undefined
        ? entry.result
        : `${entry.result}:${entry.reason}`,
    ]),
  );
}

const current = (count: number) => ({
  ".": "current",
  ...Object.fromEntries(
    Array.from({ length: count }, (_, i) => [`workspace/m${i}`, "current"]),
  ),
});

const socketOf = (line: string | undefined) =>
  /ControlPath=(\S+)/.exec(line ?? "")?.[1] as string;

posixTest(
  "a run opens one connection for all its repositories, with the person's own host key checking, and leaves nothing behind",
  async () => {
    world = await createWorld();
    const { folder, root } = await organization(world, 3);
    const commit = await advance(world, "m1");
    const ssh = await standIn(world, "works");
    expect(await answers(folder, hostOf(world, ssh.path))).toEqual({
      ...current(3),
      "workspace/m1": "fast-forwarded",
    });
    expect(
      await ok([
        "git",
        "-C",
        join(root, "workspace", "m1"),
        "rev-parse",
        "HEAD",
      ]),
    ).toBe(commit);
    const calls = await ssh.calls();
    expect(calls.masters).toHaveLength(1);
    // Four heads and one fetch. Even the fetch checks the configuration
    // again: it may have changed since reading the head.
    expect(calls.configuration).toHaveLength(5);
    expect(calls.own).toHaveLength(0);
    expect(calls.shared).toHaveLength(5);
    const socket = socketOf(calls.masters[0]);
    // Below macOS's 104 bytes with the suffix ssh binds it under first.
    expect(`${socket}.0123456789abcdef`.length).toBeLessThan(104);
    expect(calls.shared.every((line) => socketOf(line) === socket)).toBe(true);
    expect(existsSync(dirname(socket))).toBe(false);
    // Nothing about host keys is said, so the configuration decides.
    for (const line of [...calls.masters, ...calls.shared]) {
      expect(line).toContain("BatchMode=yes");
      expect(line).not.toMatch(/HostKey|KnownHosts/i);
    }
  },
  60_000,
);

posixTest(
  "a shared connection that breaks, whatever its words, is never an answer about a repository",
  async () => {
    world = await createWorld();
    const { folder } = await organization(world, 3);
    const ssh = await standIn(world, "broken");
    expect(await answers(folder, hostOf(world, ssh.path))).toEqual(current(3));
    expect((await ssh.calls()).own).toHaveLength(4);
  },
  60_000,
);

posixTest(
  "after a command that only its own connection carried, nothing more goes over the shared one",
  async () => {
    world = await createWorld();
    const { folder } = await organization(world, 3);
    const ssh = await standIn(world, "broken");
    expect(
      await answers(folder, hostOf(world, ssh.path), { concurrency: 1 }),
    ).toEqual(current(3));
    expect((await ssh.calls()).shared).toHaveLength(1);
  },
  60_000,
);

posixTest(
  "one repository's refused access stays that repository's, asked on its own connection, and the others keep the shared one",
  async () => {
    world = await createWorld();
    const { folder } = await organization(world, 3);
    await rm(join(world.remotes, "Alpha", "m0.git"), { recursive: true });
    const ssh = await standIn(world, "works");
    expect(
      await answers(folder, hostOf(world, ssh.path), { concurrency: 1 }),
    ).toEqual({
      ...current(3),
      "workspace/m0": "denied:repository-denied",
    });
    const calls = await ssh.calls();
    expect(calls.shared).toHaveLength(4);
    expect(calls.own).toHaveLength(1);
  },
  60_000,
);

posixTest(
  "a session that never answers leaves time to ask on its own connection",
  async () => {
    world = await createWorld();
    const { folder } = await organization(world, 2);
    const ssh = await standIn(world, "silent");
    expect(
      await answers(folder, hostOf(world, ssh.path), { timeoutMs: 8_000 }),
    ).toEqual(current(2));
  },
  60_000,
);

posixTest(
  "a master that cannot be made leaves every repository its own connection",
  async () => {
    world = await createWorld();
    const { folder } = await organization(world, 2);
    const ssh = await standIn(world, "unmade");
    expect(await answers(folder, hostOf(world, ssh.path))).toEqual(current(2));
    const calls = await ssh.calls();
    expect(calls.masters).toHaveLength(1);
    expect(calls.shared).toHaveLength(0);
    expect(calls.own).toHaveLength(3);
    expect(existsSync(dirname(socketOf(calls.masters[0])))).toBe(false);
  },
  60_000,
);

for (const [mode, answer] of [
  ["refused", "denied:repository-denied"],
  ["unanswered", "unavailable:remote-unavailable"],
] as const)
  posixTest(
    `a sign-in that is ${mode} is the root's answer, asked for once, as with its own connection`,
    async () => {
      world = await createWorld();
      const { folder } = await organization(world, 2);
      const ssh = await standIn(world, mode);
      const started = Date.now();
      expect(
        await answers(folder, hostOf(world, ssh.path), { timeoutMs: 3_000 }),
      ).toEqual({ ".": answer });
      expect(Date.now() - started).toBeLessThan(8_000);
      const calls = await ssh.calls();
      expect(calls.masters).toHaveLength(1);
      expect(calls.shared).toHaveLength(0);
      expect(calls.own).toHaveLength(0);
      expect(existsSync(dirname(socketOf(calls.masters[0])))).toBe(false);
    },
    60_000,
  );

posixTest(
  "a connection lost under the root ends the run as its own connection would, without a second sign-in",
  async () => {
    world = await createWorld();
    const { folder } = await organization(world, 2);
    const ssh = await standIn(world, "lost");
    expect(await answers(folder, hostOf(world, ssh.path))).toEqual({
      ".": "unavailable:remote-unavailable",
    });
    const calls = await ssh.calls();
    expect(calls.masters).toHaveLength(1);
    expect(calls.own).toHaveLength(0);
  },
  60_000,
);

posixTest(
  "a root GitHub does not show is denied without a second sign-in",
  async () => {
    world = await createWorld();
    const { folder } = await organization(world, 2);
    await rm(join(world.remotes, "Alpha", "alpha_GEN3.git"), {
      recursive: true,
    });
    const ssh = await standIn(world, "works");
    expect(await answers(folder, hostOf(world, ssh.path))).toEqual({
      ".": "denied:repository-denied",
    });
    const calls = await ssh.calls();
    expect(calls.masters).toHaveLength(1);
    expect(calls.shared).toHaveLength(1);
    expect(calls.own).toHaveLength(0);
  },
  60_000,
);

posixTest(
  "each command uses its own connection if its SSH settings differ or cannot be checked",
  async () => {
    world = await createWorld();
    const ssh = await standIn(world, "works");
    const connection = sharedConnection({
      path: ssh.path,
      platform: process.platform,
      env: { PATH: ssh.path },
      run: async (argv, timeout, env, options) => {
        if (options?.cwd === world?.home) return "timeout";
        if (options?.cwd === world?.remotes) throw new Error("no ssh");
        return runTool(argv, timeout, env, options);
      },
    });
    after.push(() => connection.close());
    const use = (dir: string) => connection.way(dir, 5_000);
    const settings = join(world.root, "ssh.configuration");
    const original = await readFile(settings, "utf8");
    const opened = await use(world.root);
    if (opened.kind !== "session") throw new Error("expected a shared session");
    for (const change of [
      "identityfile /keys/other",
      "controlpath /other/socket",
      "stricthostkeychecking yes",
    ]) {
      await writeFile(settings, `${original}${change}\n`);
      expect(await use(world.root)).toEqual({ kind: "own" });
    }
    await writeFile(settings, original);
    expect(await use(world.home)).toEqual({ kind: "own" });
    expect(await use(world.remotes)).toEqual({ kind: "own" });
    expect(await use(world.root)).toEqual({ ...opened, opener: false });
    expect((await ssh.calls()).masters).toHaveLength(1);
  },
  30_000,
);

for (const [name, configuration, env] of [
  [
    "a ControlPath",
    "hostname github.com\ncontrolmaster false\ncontrolpath /home/person/.ssh/cm\n",
  ],
  ["ControlMaster auto", "hostname github.com\ncontrolmaster auto\n"],
  [
    "ForkAfterAuthentication",
    "hostname github.com\ncontrolmaster false\nforkafterauthentication yes\n",
  ],
  ["no answer to ssh -G", ""],
  [
    "a relative identity",
    "hostname github.com\ncontrolmaster false\nidentityfile ./id\n",
  ],
  [
    "a relative known hosts file",
    "hostname github.com\ncontrolmaster false\nuserknownhostsfile /etc/known_hosts ./known\n",
  ],
  [
    "a proxy helper",
    "hostname github.com\ncontrolmaster false\nproxycommand /bin/proxy %h\n",
  ],
  [
    "an external security key provider",
    "hostname github.com\ncontrolmaster false\nsecuritykeyprovider /keys/provider\n",
  ],
  [
    "a custom security key provider variable",
    "hostname github.com\ncontrolmaster false\nsecuritykeyprovider $OTHER_PROVIDER\n",
  ],
  [
    "a configured SSH_SK_PROVIDER",
    "hostname github.com\ncontrolmaster false\nsecuritykeyprovider $SSH_SK_PROVIDER\n",
    { SSH_SK_PROVIDER: "./provider" },
  ],
] as const)
  posixTest(
    `the person's own configuration with ${name} is left to them`,
    async () => {
      world = await createWorld();
      const { folder } = await organization(world, 2);
      const ssh = await standIn(world, "works", configuration);
      expect(await answers(folder, hostOf(world, ssh.path, env))).toEqual(
        current(2),
      );
      const calls = await ssh.calls();
      expect(calls.masters).toHaveLength(0);
      expect(calls.shared).toHaveLength(0);
      expect(calls.own).toHaveLength(3);
    },
    60_000,
  );

posixTest(
  "GIT_SSH_COMMAND, GIT_SSH, core.sshCommand, another place behind the origin and a run of one repository share nothing",
  async () => {
    world = await createWorld();
    const { folder, root } = await organization(world, 1);
    const ssh = await standIn(world, "works");
    const command = join(world.root, "bin", "ssh");
    for (const env of [
      { GIT_SSH_COMMAND: command },
      { GIT_SSH: command },
      // The world's own `insteadOf`: the origin is a path on this disk.
      { ...world.gitEnv },
    ])
      expect(await answers(folder, hostOf(world, ssh.path, env))).toEqual(
        current(1),
      );
    expect(
      await answers(folder, hostOf(world, ssh.path), {
        organization: "Alpha",
        repository: ".",
      }),
    ).toEqual({ ".": "current" });
    // Even an explicit "ssh" opts out, although it names the same program.
    for (const [checkout, value] of [
      [root, "ssh"],
      [join(root, "workspace", "m0"), `${command} -4`],
    ] as const)
      await ok(["git", "-C", checkout, "config", "core.sshCommand", value]);
    expect(await answers(folder, hostOf(world, ssh.path))).toEqual(current(1));
    const calls = await ssh.calls();
    expect(calls.configuration).toHaveLength(0);
    expect(calls.masters).toHaveLength(0);
    expect(calls.shared).toHaveLength(0);
  },
  60_000,
);

posixTest(
  "a failed read of core.sshCommand does not authorize the default SSH command",
  async () => {
    world = await createWorld();
    const { root } = await organization(world, 1);
    const ssh = await standIn(world, "works");
    const git = processContentGit({
      path: ssh.path,
      platform: process.platform,
      home: world.home,
      env: {},
      run: async (argv, timeout, env, options) =>
        argv.includes("core.sshCommand")
          ? "timeout"
          : runTool(argv, timeout, env, options),
    });
    const connection = git.shareConnection?.();
    if (!connection) throw new Error("Missing connection");
    after.push(() => connection.close());
    expect(
      await git.remoteHead(
        root,
        { kind: "account", connection },
        "main",
        5_000,
      ),
    ).toEqual({ kind: "failed" });
    expect(await ssh.calls()).toEqual({
      configuration: [],
      masters: [],
      shared: [],
      own: [],
    });
  },
  30_000,
);

posixTest(
  "eight repositories at once over the shared connection, four without it",
  async () => {
    world = await createWorld();
    const { folder } = await organization(world, 10);
    const ssh = await standIn(world, "works");
    const atOnce = async (env: Record<string, string>) => {
      let running = 0;
      let most = 0;
      await answers(folder, hostOf(world as World, ssh.path, env), {
        onProgress: ({ step }: SyncProgress) => {
          if (step === "checking") most = Math.max(most, ++running);
          if (step === "done") running--;
        },
      });
      return most;
    };
    expect(await atOnce({})).toBe(8);
    expect(
      await atOnce({ GIT_SSH_COMMAND: join(world.root, "bin", "ssh") }),
    ).toBe(4);
  },
  60_000,
);

test("only GitHub's own SSH address is shared, and Windows shares nothing", () => {
  expect(reachesSharedDestination("git@github.com:Alpha/web.git")).toBe(true);
  expect(reachesSharedDestination("ssh://git@github.com/Alpha/web")).toBe(true);
  for (const url of [
    "https://github.com/Alpha/web.git",
    "ssh://git@github.com:443/Alpha/web.git",
    "ssh://git@ssh.github.com:443/Alpha/web.git",
    "git@github.com-work:Alpha/web.git",
    "other@github.com:Alpha/web.git",
    "/srv/git@github.com:Alpha/web.git",
  ])
    expect(reachesSharedDestination(url)).toBe(false);
  expect(
    processContentGit({
      path: "",
      home: "C:\\Users\\person",
      platform: "win32",
      run: runTool,
      env: {},
    }).shareConnection?.(),
  ).toBeNull();
});

posixTest(
  "without a place for the socket nothing is shared, and commands on their own connections run four at once",
  async () => {
    world = await createWorld();
    const ssh = await standIn(world, "works");
    const nowhere = sharedConnection({
      path: ssh.path,
      platform: process.platform,
      run: runTool,
      env: { PATH: ssh.path },
      parent: join(world.root, "missing"),
    });
    expect(await nowhere.shared()).toBe(false);
    expect(await nowhere.way(world.root, 5_000)).toEqual({ kind: "own" });
    expect(await nowhere.shared()).toBe(false);
    let running = 0;
    let most = 0;
    await Promise.all(
      Array.from({ length: 11 }, (_, index) =>
        nowhere
          .alone(async () => {
            most = Math.max(most, ++running);
            await Bun.sleep(5);
            running--;
            if (index % 3 === 0) throw new Error("ended");
          })
          .catch(() => {}),
      ),
    );
    expect(most).toBe(4);
    expect(running).toBe(0);
    await nowhere.close();
    expect((await ssh.calls()).masters).toHaveLength(0);
  },
  30_000,
);

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

posixTest(
  "a run's process that is killed takes its master, what the master started and the socket's directory with it",
  async () => {
    world = await createWorld();
    const ssh = await standIn(world, "works");
    const pids = join(world.root, "pids");
    // A master with a helper of its own, as a ProxyCommand is.
    await writeFile(
      join(world.root, "bin", "ssh"),
      `#!/bin/sh
[ "$1" = -G ] && { echo "hostname github.com"; echo "controlmaster false"; exit; }
for last in "$@"; do
  case "$last" in ControlPath=*) socket=\${last#ControlPath=};; esac
done
sleep 60 &
echo "$$ $!" > '${pids}'
: > "$socket"
wait
`,
    );
    const script = join(world.root, "run.ts");
    await writeFile(
      script,
      `import { sharedConnection } from ${JSON.stringify(join(import.meta.dir, "../src/content/ssh-connection"))};
import { runTool } from ${JSON.stringify(join(import.meta.dir, "../src/tools/status"))};
const path = ${JSON.stringify(ssh.path)};
const way = await sharedConnection({ path, platform: process.platform, run: runTool, env: { PATH: path } }).way(${JSON.stringify(world.root)}, 10_000);
console.log(JSON.stringify(way));
await Bun.sleep(60_000);
`,
    );
    const child = Bun.spawn([process.execPath, script], {
      stdout: "pipe",
      stderr: "inherit",
    });
    const { value } = await child.stdout.getReader().read();
    const way = JSON.parse(new TextDecoder().decode(value));
    expect(way).toMatchObject({ kind: "session", opener: true });
    const [master, helper] = (await readFile(pids, "utf8"))
      .trim()
      .split(" ")
      .map(Number) as [number, number];
    expect(alive(master) && alive(helper)).toBe(true);
    child.kill("SIGKILL");
    await child.exited;
    const deadline = Date.now() + 5_000;
    while (
      (alive(master) || alive(helper) || existsSync(dirname(way.socket))) &&
      Date.now() < deadline
    )
      await Bun.sleep(20);
    expect(alive(master)).toBe(false);
    expect(alive(helper)).toBe(false);
    expect(existsSync(dirname(way.socket))).toBe(false);
  },
  30_000,
);

/** A real OpenSSH server for the world's remotes, and an `ssh` on PATH: the
 * real client, only sent there as this account. */
async function openssh(
  current: World,
  configuration: (identity: string) => string[] = (identity) => [identity],
) {
  const directory = join(current.root, "openssh");
  const bin = join(current.root, "bin");
  await mkdir(directory);
  await mkdir(bin);
  for (const name of ["host", "client"]) await keyPair(join(directory, name));
  const port = await new Promise<number>((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
  const serve = join(directory, "serve");
  await writeFile(
    serve,
    `#!/bin/sh\nPATH='${Bun.env.PATH}'\ncd '${current.remotes}' && eval "git \${SSH_ORIGINAL_COMMAND#git-}"\n`,
  );
  await chmod(serve, 0o755);
  await writeFile(
    join(directory, "server"),
    `ListenAddress 127.0.0.1:${port}
HostKey ${join(directory, "host")}
AuthorizedKeysFile ${join(directory, "client.pub")}
PidFile none
StrictModes no
UsePAM no
PasswordAuthentication no
ForceCommand ${serve}
`,
  );
  await writeFile(
    join(directory, "known"),
    `github.com ${await readFile(join(directory, "host.pub"), "utf8")}`,
  );
  const options = configuration(`IdentityFile "${join(directory, "client")}"`);
  await writeFile(
    join(directory, "client.config"),
    `Host github.com
  HostName 127.0.0.1
  Port ${port}
  HostKeyAlias github.com
  IdentitiesOnly yes
  UserKnownHostsFile ${join(directory, "known")}
  GlobalKnownHostsFile /dev/null
  StrictHostKeyChecking yes
${options.map((line) => `  ${line}\n`).join("")}`,
  );
  const real = await ok(["sh", "-c", "command -v ssh"]);
  await writeFile(
    join(bin, "ssh"),
    `#!/bin/bash
arguments=()
for argument in "$@"; do
  [ "$argument" = git@github.com ] && argument='${userInfo().username}@github.com'
  arguments+=("$argument")
done
exec '${real}' -F '${join(directory, "client.config")}' "\${arguments[@]}"
`,
  );
  await chmod(join(bin, "ssh"), 0o755);
  const log = join(directory, "log");
  const server = Bun.spawn(
    [sshd, "-D", "-e", "-f", join(directory, "server")],
    { stdout: "ignore", stderr: Bun.file(log) },
  );
  after.push(async () => {
    server.kill();
    await server.exited;
  });
  const path = `${bin}:${Bun.env.PATH}`;
  for (let tries = 0; ; tries++) {
    const listening = await Bun.connect({
      hostname: "127.0.0.1",
      port,
      socket: { data() {} },
    }).then(
      (socket) => {
        socket.end();
        return true;
      },
      () => false,
    );
    if (listening) break;
    if (tries === 100) throw new Error(await readFile(log, "utf8"));
    await Bun.sleep(50);
  }
  return {
    directory,
    path,
    signIns: async () =>
      (await readFile(log, "utf8")).split("Accepted publickey").length - 1,
  };
}

async function keyPair(file: string) {
  await ok(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", file]);
}

opensshTest(
  "OpenSSH can share its connection with an unset default security key provider",
  async () => {
    world = await createWorld();
    const { folder } = await organization(world, 3);
    const server = await openssh(world, (identity) => [
      identity,
      "SecurityKeyProvider $SSH_SK_PROVIDER",
    ]);
    expect(await answers(folder, hostOf(world, server.path))).toEqual(
      current(3),
    );
    expect(await server.signIns()).toBe(1);
  },
  60_000,
);

opensshTest(
  "a real OpenSSH master carries the run in a private directory, and its loss in the middle changes no answer",
  async () => {
    world = await createWorld();
    const { folder, root } = await organization(world, 3);
    const server = await openssh(world);
    const host = hostOf(world, server.path);
    expect(await answers(folder, host)).toEqual(current(3));
    expect(await server.signIns()).toBe(1);

    const connection = host.git.shareConnection?.();
    if (!connection) throw new Error("Nothing shared");
    const way = await connection.way(root, 20_000);
    if (way.kind !== "session") throw new Error(JSON.stringify(way));
    expect((await lstat(dirname(way.socket))).mode & 0o777).toBe(0o700);
    expect((await lstat(way.socket)).isSocket()).toBe(true);
    const head = () =>
      host.git.remoteHead(
        root,
        { kind: "account", connection },
        "main",
        20_000,
      );
    expect((await head()).kind).toBe("commit");
    expect(await server.signIns()).toBe(2);
    await ok(
      [
        join(world.root, "bin", "ssh"),
        "-O",
        "exit",
        "-o",
        `ControlPath=${way.socket}`,
        "git@github.com",
      ],
      { env: { PATH: server.path, HOME: world.home } },
    );
    expect((await head()).kind).toBe("commit");
    expect(await server.signIns()).toBe(3);
    await connection.close();
    expect(existsSync(dirname(way.socket))).toBe(false);
  },
  60_000,
);

opensshTest(
  "OpenSSH Match exec selects a refused key in one checkout even when the root's master could read it",
  async () => {
    world = await createWorld();
    const { folder, root } = await organization(world, 2);
    const child = join(root, "workspace", "m0");
    const key = join(child, ".git", "other-key");
    await keyPair(key);
    const server = await openssh(world, (identity) => [
      'Match exec "test -f .git/other-key"',
      `IdentityFile "${key}"`,
      'Match !exec "test -f .git/other-key"',
      identity,
    ]);
    const host = hostOf(world, server.path);
    expect(
      await host.git.remoteHead(child, { kind: "account" }, "main", 20_000),
    ).toEqual({ kind: "denied" });
    expect(await answers(folder, host)).toEqual({
      ...current(2),
      "workspace/m0": "denied:repository-denied",
    });
    // The root and m1 can still use one connection.
    expect(await server.signIns()).toBe(1);
  },
  60_000,
);

opensshTest(
  "OpenSSH runs the same ProxyCommand from each of the four checkouts",
  async () => {
    world = await createWorld();
    const { folder, root } = await organization(world, 3);
    const proxied = join(world.root, "proxied");
    const proxy = join(world.root, "proxy");
    await writeFile(
      proxy,
      `#!/bin/sh\npwd -P >> '${proxied}'\nexec '${process.execPath}' '${proxy}.ts' "$1"\n`,
    );
    await chmod(proxy, 0o755);
    await writeFile(
      `${proxy}.ts`,
      `import { connect } from "node:net";
const socket = connect(Number(process.argv[2]), "127.0.0.1");
process.stdin.pipe(socket);
socket.pipe(process.stdout);
socket.on("close", () => process.exit());
`,
    );
    const server = await openssh(world, (identity) => [
      identity,
      `ProxyCommand '${proxy}' %p`,
    ]);
    expect(await answers(folder, hostOf(world, server.path))).toEqual(
      current(3),
    );
    const calls = (await readFile(proxied, "utf8")).trimEnd().split("\n");
    expect(calls.sort()).toEqual([
      root,
      join(root, "workspace", "m0"),
      join(root, "workspace", "m1"),
      join(root, "workspace", "m2"),
    ]);
  },
  60_000,
);

opensshTest(
  "a key whose every use a person confirms is confirmed once for a run and refused once",
  async () => {
    world = await createWorld();
    const { folder } = await organization(world, 3);
    const server = await openssh(world);
    const asked = join(world.root, "asked");
    const verdict = join(world.root, "verdict");
    const askpass = join(world.root, "askpass");
    await writeFile(
      askpass,
      `#!/bin/sh\necho asked >> '${asked}'\nexit "$(cat '${verdict}')"\n`,
    );
    await chmod(askpass, 0o755);
    const agent = join(world.root, "agent");
    const running = Bun.spawn(["ssh-agent", "-D", "-a", agent], {
      env: {
        PATH: Bun.env.PATH,
        HOME: world.home,
        DISPLAY: ":none",
        SSH_ASKPASS: askpass,
        SSH_ASKPASS_REQUIRE: "force",
      },
      stdout: "ignore",
      stderr: "ignore",
    });
    after.push(async () => {
      running.kill();
      await running.exited;
    });
    for (let tries = 0; !existsSync(agent) && tries < 100; tries++)
      await Bun.sleep(20);
    const key = join(server.directory, "client");
    await ok(["ssh-add", "-q", "-c", key], {
      env: { PATH: Bun.env.PATH, HOME: world.home, SSH_AUTH_SOCK: agent },
    });
    // Only the agent holds the key now.
    await rm(key);
    const host = hostOf(world, server.path, { SSH_AUTH_SOCK: agent });
    await writeFile(verdict, "0");
    expect(await answers(folder, host)).toEqual(current(3));
    expect(await readFile(asked, "utf8")).toBe("asked\n");
    await writeFile(verdict, "1");
    expect(await answers(folder, host)).toEqual({
      ".": "denied:repository-denied",
    });
    expect(await readFile(asked, "utf8")).toBe("asked\nasked\n");
  },
  60_000,
);

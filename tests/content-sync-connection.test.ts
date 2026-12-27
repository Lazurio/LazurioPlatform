import { afterEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { chmod, lstat, readdir, readFile, rm } from "node:fs/promises";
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
let after: (() => Promise<void>) | undefined;
afterEach(async () => {
  await after?.();
  after = undefined;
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
  /** The master never signs in. */
  | "refused"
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
  *" -O exit "*) rm -f "$socket"; exit;;
  *" -M "*) [ ${mode} = refused ] && exit 255; : > "$socket"; exit 0;;
esac
if [ -n "$socket" ]; then
  [ ${mode} = broken ] && { echo "ERROR: Repository not found. Permission denied" >&2; exit 255; }
  [ ${mode} = silent ] && exec sleep 60
fi
cd '${current.remotes}' && eval "git \${last#git-}"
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
        ended: lines.filter((line) => line.startsWith("-O exit ")),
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
  "a run opens one connection for every repository after the first, with the person's own host key checking, and leaves nothing behind",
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
    // The root never waits for the master; three heads and one fetch use it.
    expect(calls.own).toHaveLength(1);
    expect(calls.shared).toHaveLength(4);
    expect(calls.ended).toHaveLength(1);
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
    expect(calls.shared).toHaveLength(3);
    expect(calls.own).toHaveLength(2);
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
  "a master that cannot sign in leaves every repository its own connection",
  async () => {
    world = await createWorld();
    const { folder } = await organization(world, 2);
    const ssh = await standIn(world, "refused");
    expect(await answers(folder, hostOf(world, ssh.path))).toEqual(current(2));
    const calls = await ssh.calls();
    expect(calls.masters).toHaveLength(1);
    expect(calls.shared).toHaveLength(0);
    expect(existsSync(dirname(socketOf(calls.masters[0])))).toBe(false);
  },
  60_000,
);

for (const [name, configuration] of [
  [
    "a ControlPath",
    "hostname github.com\ncontrolmaster false\ncontrolpath /home/person/.ssh/cm\n",
  ],
  ["ControlMaster auto", "hostname github.com\ncontrolmaster auto\n"],
  ["no answer to ssh -G", ""],
] as const)
  posixTest(
    `the person's own configuration with ${name} is left to them`,
    async () => {
      world = await createWorld();
      const { folder } = await organization(world, 2);
      const ssh = await standIn(world, "works", configuration);
      expect(await answers(folder, hostOf(world, ssh.path))).toEqual(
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
    for (const checkout of [root, join(root, "workspace", "m0")])
      await ok([
        "git",
        "-C",
        checkout,
        "config",
        "core.sshCommand",
        `${command} -4`,
      ]);
    expect(await answers(folder, hostOf(world, ssh.path))).toEqual(current(1));
    const calls = await ssh.calls();
    expect(calls.configuration).toHaveLength(0);
    expect(calls.masters).toHaveLength(0);
    expect(calls.shared).toHaveLength(0);
  },
  60_000,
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
  "without a place for the socket nothing is shared, and closing ends a master that is still signing in",
  async () => {
    world = await createWorld();
    const ssh = await standIn(world, "works");
    const input = {
      path: ssh.path,
      platform: process.platform,
      run: runTool,
      env: { PATH: ssh.path },
    };
    const nowhere = sharedConnection({
      ...input,
      directory: join(world.root, "missing"),
    });
    expect(await nowhere.socket()).toBeNull();
    expect(await nowhere.shared()).toBe(false);
    await nowhere.close();
    expect((await ssh.calls()).masters).toHaveLength(0);

    const pid = join(world.root, "master.pid");
    await writeFile(
      join(world.root, "bin", "ssh"),
      `#!/bin/sh
[ "$1" = -G ] && { echo "hostname github.com"; exit; }
echo $$ > '${pid}.new' && mv '${pid}.new' '${pid}'
exec sleep 60
`,
    );
    const slow = sharedConnection({ ...input, directory: world.root });
    expect(await slow.socket()).toBeNull();
    while (!existsSync(pid)) await Bun.sleep(10);
    const master = Number(await readFile(pid, "utf8"));
    const started = Date.now();
    await slow.close();
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(() => process.kill(master, 0)).toThrow();
    expect(
      (await readdir(world.root)).filter((name) =>
        name.startsWith("lazurio-ssh-"),
      ),
    ).toEqual([]);
  },
  30_000,
);

opensshTest(
  "a real OpenSSH master carries the run in a private directory, and its loss in the middle changes no answer",
  async () => {
    world = await createWorld();
    const { folder } = await organization(world, 3);
    const directory = join(world.root, "openssh");
    const bin = join(world.root, "bin");
    await mkdir(directory);
    await mkdir(bin);
    for (const name of ["host", "client"])
      await ok([
        "ssh-keygen",
        "-q",
        "-t",
        "ed25519",
        "-N",
        "",
        "-f",
        join(directory, name),
      ]);
    const port = await new Promise<number>((resolve) => {
      const server = createServer().listen(0, "127.0.0.1", () => {
        const { port } = server.address() as { port: number };
        server.close(() => resolve(port));
      });
    });
    const serve = join(directory, "serve");
    await writeFile(
      serve,
      `#!/bin/sh\nPATH='${Bun.env.PATH}'\ncd '${world.remotes}' && eval "git \${SSH_ORIGINAL_COMMAND#git-}"\n`,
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
    await writeFile(
      join(directory, "client.config"),
      `Host github.com
  HostName 127.0.0.1
  Port ${port}
  HostKeyAlias github.com
  IdentityFile ${join(directory, "client")}
  IdentitiesOnly yes
  UserKnownHostsFile ${join(directory, "known")}
  GlobalKnownHostsFile /dev/null
  StrictHostKeyChecking yes
`,
    );
    // The real client, only sent to this server as this account.
    const real = (await ok(["sh", "-c", "command -v ssh"])) as string;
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
    const server = Bun.spawn(
      [sshd, "-D", "-e", "-f", join(directory, "server")],
      { stdout: "ignore", stderr: Bun.file(join(directory, "log")) },
    );
    after = async () => {
      server.kill();
      await server.exited;
    };
    const path = `${bin}:${Bun.env.PATH}`;
    const env = { PATH: path, HOME: world.home };
    for (let tries = 0; ; tries++) {
      const probe = await runChild(
        [join(bin, "ssh"), "git@github.com", "git-upload-pack 'none'"],
        { env },
      );
      if (probe.stderr.includes("none")) break;
      if (tries === 50) throw new Error(probe.stderr);
      await Bun.sleep(100);
    }
    const host = hostOf(world, path);
    const connections = async () =>
      (await readFile(join(directory, "log"), "utf8")).split(
        "Accepted publickey",
      ).length - 1;
    const before = await connections();
    expect(await answers(folder, host)).toEqual(current(3));
    // The root's own connection and the shared one.
    expect((await connections()) - before).toBe(2);

    // The master ends while the run goes on.
    const connection = host.git.shareConnection?.();
    if (!connection) throw new Error("Nothing shared");
    expect(await connection.socket()).toBeNull();
    const socket = (await connection.socket()) as string;
    expect((await lstat(dirname(socket))).mode & 0o777).toBe(0o700);
    expect((await lstat(socket)).isSocket()).toBe(true);
    const head = () =>
      host.git.remoteHead(
        join(folder, "organizations", "alpha_GEN3"),
        { kind: "account", connection },
        "main",
        20_000,
      );
    expect((await head()).kind).toBe("commit");
    await ok(
      [
        join(bin, "ssh"),
        "-O",
        "exit",
        "-o",
        `ControlPath=${socket}`,
        "git@github.com",
      ],
      { env },
    );
    expect((await head()).kind).toBe("commit");
    await connection.close();
    expect(existsSync(dirname(socket))).toBe(false);
  },
  60_000,
);

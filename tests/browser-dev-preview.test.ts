import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { isDevPreview } from "../src/browser/people/dev-preview";

test("a host name or port is never DEV evidence", async () => {
  for (const origin of [
    "https://notes.example.test",
    "http://localhost",
    "http://127.0.0.1:80",
    "http://localhost.example.test:3010",
    "http://example.test:3010",
    "http://localhost:3001/path",
    "http://user@localhost:3001",
    "not a URL",
  ])
    expect(await isDevPreview(origin)).toBe(false);
});

test.skipIf(process.platform !== "linux" || !existsSync("/usr/bin/lsof"))(
  "a real Module worktree dev command owns its port only until another process takes it",
  async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "browser-dev-")));
    const git = (...args: string[]) =>
      execFileSync("git", args, {
        cwd: root,
        env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1" },
        stdio: "ignore",
      });
    const work = join(root, "preview");
    const app = join(work, "app");
    async function run(cwd: string, script: string, port = 0) {
      const child = Bun.spawn([process.execPath, "run", script], {
        cwd,
        detached: true,
        env: {
          PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
          PORT: String(port),
        },
        stdout: "pipe",
        stderr: "ignore",
      });
      try {
        const { value } = await child.stdout.getReader().read();
        const address = `http://127.0.0.1:${Number(new TextDecoder().decode(value))}`;
        expect(new URL(address).port).not.toBe("0");
        return { address, dev: await isDevPreview(address) };
      } finally {
        if (child.exitCode === null) process.kill(-child.pid, "SIGKILL");
        await child.exited;
      }
    }
    try {
      git("init", "-q");
      git(
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.test",
        "commit",
        "-qm",
        "fixture",
        "--allow-empty",
      );
      git("worktree", "add", "--detach", work);
      for (const directory of [root, work]) {
        await mkdir(join(directory, "app"));
        await writeFile(
          join(directory, "lazurio.module.json"),
          JSON.stringify({
            schema_version: "lazurio.module.v1",
            id: "notes",
            company: "Example",
            application: false,
            tcp_port_policy: { mode: "single" },
            port_leases: [{ id: "main", host: "127.0.0.1", port: 4100 }],
            apps: ["app/package.json"],
            default_app: "app/package.json",
          }),
        );
        await writeFile(
          join(directory, "app/package.json"),
          JSON.stringify({
            name: "notes",
            scripts: { dev: "bun listen.ts", other: "bun listen.ts" },
            lazurio: {
              runtime: {
                schema_version: "lazurio.runtime.v1",
                id: "notes-web",
                title: "Notes",
                company: "Example",
                module: "notes",
                surface: "internal",
                dev_script: "dev",
                tags: [],
                listeners: [
                  {
                    id: "web",
                    role: "entrypoint",
                    lease: "main",
                    protocol: "http",
                    health: { kind: "http", path: "/" },
                  },
                ],
              },
            },
          }),
        );
        await writeFile(
          join(directory, "app/listen.ts"),
          'console.log(Bun.serve({hostname:"127.0.0.1",port:Number(process.env.PORT),fetch:()=>new Response("Notes")}).port);',
        );
      }
      const { address, dev } = await run(app, "dev");
      expect(dev).toBe(true);
      expect(await isDevPreview(address)).toBe(false);
      expect((await run(app, "other", Number(new URL(address).port))).dev).toBe(
        false,
      );
      expect((await run(join(root, "app"), "dev")).dev).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  15000,
);

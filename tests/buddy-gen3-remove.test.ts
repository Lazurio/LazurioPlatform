import { afterEach, expect, test } from "bun:test";
import { type ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { exportArchive } from "../src/buddy/archive/export";
import { verifyArchive } from "../src/buddy/archive/verify";
import { type BuddyContext, runBuddyCommand } from "../src/buddy/cli";
import {
  type CrashPoint,
  delegaceDigests,
  type Gen3Remove,
  Interrupted,
  removeBuddyGen3,
} from "../src/buddy/gen3-remove";
import { writeBuddyLocked } from "../src/folder/buddy-folder";
import { buddyFolderPaths } from "../src/folder/buddy-gen4";
import { buddyLayerPaths } from "../src/folder/outputs";
import {
  initializeMachineFolder,
  refreshMachineFolder,
} from "../src/machine/cli";
import { runTool } from "../src/tools/status";
import type { CliContext } from "../src/update/cli";
import { buddyGen3Home } from "./fixtures/buddy-archive";
import { binding, entries } from "./fixtures/machine-bindings";
import personal from "./fixtures/machine-context-personal.json";

// `lazurio buddy gen3 remove` (plan LZD-0033 R9) against a synthetic home:
// Buddy GEN3's Hermes and T3 Code stores, his skills, scheduler, memory,
// Delegace's state, his three units and his layer in the Folder, a Folder
// converted to Buddy GEN4, and a fake `systemctl` and `hermes` on PATH that
// write every call. His running processes are real processes of this
// account whose argv lies in the synthetic `~/.hermes` and `~/.t3-buddy`.

// The processes are read from /proc.
const linux = test.skipIf(process.platform !== "linux");

const units = [
  "lazurio-t3-buddy.service",
  "hermes-gateway.service",
  "delegace.service",
] as const;
const secrets = [
  "Ahoj Buddy",
  "TAJNÝ PROMPT ÚLOHY",
  "VÝSTUP ÚLOHY",
  "TAJNÉ ZADÁNÍ DELEGACE",
  "PAMĚŤ STARÉHO BUDDYHO",
];

const noChoices = {
  preset: undefined,
  locale: "cs",
  detail: undefined,
  coordination: undefined,
} as const;

const converted = (home: string) => {
  const machine = binding({
    ...personal,
    entry: {
      ...entries.personal,
      buddy: {
        generation: 4,
        folder: "/home/operator/Buddy",
        profile: "buddy",
      },
    },
  });
  return {
    ...machine,
    entry: {
      ...(machine.entry as NonNullable<typeof machine.entry>),
      buddyFolder: join(home, "Buddy"),
    },
  };
};

const children: ChildProcess[] = [];
afterEach(() => {
  for (const child of children.splice(0)) child.kill("SIGKILL");
});

type Options = Readonly<{
  gen3?: boolean;
  tasks?: boolean | "unreadable";
  skills?: boolean;
  delegations?: boolean;
  memoriesLink?: "file" | "directory" | "directory-outside";
  skillLink?: boolean;
  /** A custom skill whose directory is a symlink: into `~/.hermes`, or to
   * a directory outside every removed path. */
  linkedSkill?: "inside" | "outside";
  gen4?: boolean;
}>;

async function world(options: Options = {}) {
  const home = await realpath(await mkdtemp(join(tmpdir(), "gen3-remove-")));
  const tools = await realpath(
    await mkdtemp(join(tmpdir(), "gen3-remove-tools-")),
  );
  const at = (...parts: string[]) => join(home, ...parts);
  const put = async (path: string, text: string, mode = 0o600) => {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await writeFile(path, text, { mode });
  };
  const folder = at("Lazurio");
  await mkdir(join(folder, "organizations"), { recursive: true, mode: 0o700 });
  await mkdir(join(folder, "personalspace"), { mode: 0o700 });
  await chmod(folder, 0o700);

  const unitDirectory = at(".config", "systemd", "user");
  const systemd = join(tools, "systemd");
  await mkdir(systemd);
  await mkdir(join(tools, "bin"));
  if (options.gen3 !== false) {
    await buddyGen3Home(home);
    await put(
      at(".hermes", "hermes-agent", "venv", "bin", "hermes"),
      "#!/bin/sh\n",
      0o700,
    );
    await mkdir(at(".local", "bin"), { recursive: true });
    await symlink(
      "../../.hermes/hermes-agent/venv/bin/hermes",
      at(".local", "bin", "hermes"),
    );
    await put(at(".hermes", "gateway.js"), "setInterval(() => {}, 1000);\n");
    await put(
      at(".t3-buddy", "runtime", "versions", "1.0.0", "t3.js"),
      "setInterval(() => {}, 1000);\n",
    );
    if (options.skills !== false) {
      await put(
        at(".hermes", "skills", ".bundled_manifest"),
        "bundled-one:abc\n",
      );
      await put(
        at(".hermes", "skills", "productivity", "bundled-one", "SKILL.md"),
        "bundled",
      );
      await put(
        at(".hermes", "skills", "mine", "moje-rutina", "SKILL.md"),
        "vlastní skill",
      );
      await put(
        at(".hermes", "skills", "mine", "moje-rutina", "references", "a.md"),
        "odkaz",
      );
    }
    if (options.skillLink)
      await symlink(
        at(".hermes"),
        at(".hermes", "skills", "mine", "moje-rutina", "loop"),
      );
    await put(at(".hermes", "memories", "MEMORY.md"), "PAMĚŤ STARÉHO BUDDYHO");
    await put(at(".hermes", "memories", "USER.md"), "uživatel");
    if (options.memoriesLink === "file") {
      await put(at("elsewhere.md"), "mimo");
      await symlink(at("elsewhere.md"), at(".hermes", "memories", "link.md"));
    }
    if (options.memoriesLink === "directory") {
      await put(at(".hermes", "notes", "older.md"), "starší poznámka");
      await symlink(at(".hermes", "notes"), at(".hermes", "memories", "dir"));
    }
    if (options.memoriesLink === "directory-outside") {
      await put(at("notes", "older.md"), "starší poznámka");
      await symlink(at("notes"), at(".hermes", "memories", "dir"));
    }
    if (options.linkedSkill !== undefined) {
      const skill =
        options.linkedSkill === "inside"
          ? at(".hermes", "skill-store", "jedinecny")
          : at("my-skills", "jedinecny");
      await put(join(skill, "SKILL.md"), "jedinečný skill");
      await put(join(skill, "scripts", "run.sh"), "echo jedinečný");
      await symlink(skill, at(".hermes", "skills", "jedinecny"));
    }
    if (options.tasks === true) {
      await put(
        at(".hermes", "cron", "jobs.json"),
        JSON.stringify({
          jobs: [
            {
              id: "j1",
              name: "Ranní přehled",
              prompt: "TAJNÝ PROMPT ÚLOHY",
              schedule: {
                kind: "cron",
                expr: "0 8 * * *",
                display: "0 8 * * *",
              },
              schedule_display: "0 8 * * *",
              enabled: true,
              next_run_at: "2026-11-30T08:00:00+01:00",
            },
            {
              id: "j2",
              name: "Pátek",
              prompt: "TAJNÝ PROMPT ÚLOHY",
              schedule: { kind: "cron", expr: "0 16 * * 5" },
              enabled: false,
            },
          ],
        }),
      );
      await put(
        at(".hermes", "cron", "output", "j1", "run.md"),
        "VÝSTUP ÚLOHY",
      );
    }
    if (options.tasks === "unreadable")
      await put(at(".hermes", "cron", "jobs.json"), "{ not json");
    if (options.delegations !== false) {
      const delegations = at(
        ".local",
        "state",
        "lazurio",
        "buddy",
        "delegations",
      );
      await put(
        join(delegations, "d-open.json"),
        JSON.stringify({
          verze: 1,
          id: "d-open",
          nazev: "Rozbor smlouvy",
          bot: "Zuko",
          termin: "30. 11. 10:00",
          stav: "bezi",
          zadani: "TAJNÉ ZADÁNÍ DELEGACE",
        }),
      );
      await put(
        join(delegations, "d-done.json"),
        JSON.stringify({
          verze: 1,
          id: "d-done",
          nazev: "Hotová věc",
          bot: "Zuko",
          stav: "vyrizeno",
          zadani: "TAJNÉ ZADÁNÍ DELEGACE",
        }),
      );
    }
    const delegace = await readFile(
      join(import.meta.dir, "fixtures", "delegace-released.service"),
      "utf8",
    );
    await put(
      join(unitDirectory, "lazurio-t3-buddy.service"),
      "[Service]\nExecStart=%h/.t3-buddy/runtime/versions/1.0.0/t3 serve --base-dir %h/.t3-buddy\n",
      0o644,
    );
    await put(
      join(unitDirectory, "hermes-gateway.service"),
      "[Service]\nExecStart=%h/.hermes/hermes-agent/venv/bin/hermes gateway run\nRestart=always\n",
      0o644,
    );
    await put(join(unitDirectory, "delegace.service"), delegace, 0o644);
    await put(
      join(
        unitDirectory,
        "hermes-gateway.service.d",
        "lazurio-acting-sender.conf",
      ),
      "[Service]\nEnvironment=T3CODE_ACTING_SENDER=buddy\n",
      0o644,
    );
    for (const unit of units)
      for (const mark of ["loaded", "enabled", "active"])
        await writeFile(join(systemd, `${unit}.${mark}`), "");
  }
  // What is not Buddy GEN3's and must stay.
  await put(
    join(unitDirectory, "t3code.service"),
    "[Service]\nExecStart=/x\n",
    0o644,
  );
  await put(
    join(unitDirectory, "lazurio-launchpad.service"),
    "[Service]\nExecStart=/y\n",
    0o644,
  );
  await put(at(".local", "bin", "delegace"), "#!/bin/sh\n", 0o700);
  await put(at(".gbrain", "brain.db"), "brain");
  await put(at("Buddy", "poznamky.md"), "moje poznámky");
  await put(
    at("Buddy", "archiv", "buddy-gen3-20261123T000000Z", "manifest.json"),
    "{}\n",
  );
  await put(
    at("Buddy", "archiv", "buddy-gen3-20261123T000000Z", "records.jsonl"),
    '{"id":"x"}\n',
  );

  const machine =
    options.gen4 === false ? binding({ ...personal }) : converted(home);
  expect((await initializeMachineFolder(folder, machine, noChoices)).code).toBe(
    0,
  );
  if (options.gen3 !== false) {
    // Buddy GEN3's layer as an earlier install left it, and a file of
    // Buddy's own beside it.
    for (const path of buddyLayerPaths)
      await put(join(folder, path), `layer ${path}`);
  }
  await put(join(folder, ".agents", "buddy", "poznamky.md"), "Buddyho vlastní");

  const log = join(tools, "calls.log");
  await writeFile(log, "");
  await writeFile(
    join(tools, "bin", "systemctl"),
    `#!/bin/sh
printf 'systemctl %s\\n' "$*" >> '${log}'
S='${systemd}'
U='${unitDirectory}'
[ "$1" = "--user" ] || exit 2
shift
verb="$1"
for u; do :; done
case "$verb" in
  show)
    if [ -e "$S/$u.loaded" ]; then load=loaded; fp="$U/$u"; else load=not-found; fp=""; fi
    if [ -e "$S/$u.active" ]; then a=active; else a=inactive; fi
    if [ "$load" = not-found ]; then f=""; elif [ -e "$S/$u.enabled" ]; then f=enabled; else f=disabled; fi
    t=""; [ -e "$S/$u.trigger" ] && t=$(cat "$S/$u.trigger")
    printf 'LoadState=%s\\nActiveState=%s\\nUnitFileState=%s\\nTriggeredBy=%s\\nFragmentPath=%s\\n' "$load" "$a" "$f" "$t" "$fp"
    ;;
  disable) [ -e "$S/fail-$u" ] && exit 1; rm -f "$S/$u.enabled" "$S/$u.active" ;;
  enable) touch "$S/$u.enabled" ;;
  reset-failed) [ -e "$S/fail-reset-$u" ] && exit 1; rm -f "$S/$u.failed" ;;
  start) [ -e "$S/fail-start-$u" ] && exit 1; touch "$S/$u.active" ;;
  daemon-reload)
    for f in "$S"/*.loaded; do
      [ -e "$f" ] || continue
      n=$(basename "$f" .loaded)
      [ -e "$U/$n" ] || rm -f "$f"
    done ;;
  *) exit 1 ;;
esac
`,
    { mode: 0o755 },
  );
  for (const name of ["hermes", "delegace"])
    await writeFile(
      join(tools, "bin", name),
      `#!/bin/sh\nprintf '${name} %s\\n' "$*" >> '${log}'\n`,
      { mode: 0o755 },
    );
  const env = { HOME: home, PATH: `${join(tools, "bin")}:/usr/bin:/bin` };
  return {
    home,
    tools,
    folder,
    systemd,
    at,
    env,
    calls: async () =>
      (await readFile(log, "utf8")).split("\n").filter((line) => line !== ""),
    cleanup: async () => {
      await rm(home, { recursive: true, force: true });
      await rm(tools, { recursive: true, force: true });
    },
  };
}
type World = Awaited<ReturnType<typeof world>>;

/** Buddy GEN3's gateway and T3 Code, running. */
async function runGen3(w: World) {
  for (const script of [
    w.at(".hermes", "gateway.js"),
    w.at(".t3-buddy", "runtime", "versions", "1.0.0", "t3.js"),
  ]) {
    const child = spawn(process.execPath, [script], { stdio: "ignore" });
    children.push(child);
  }
  await waitFor(async () => (await gen3Pids(w)).length === 2);
}

async function gen3Pids(w: World): Promise<number[]> {
  const found: number[] = [];
  for (const name of await readdir("/proc")) {
    if (!/^[0-9]+$/.test(name)) continue;
    const cmdline = await readFile(`/proc/${name}/cmdline`, "utf8").catch(
      () => "",
    );
    if (
      cmdline.includes(`${w.home}/.hermes/`) ||
      cmdline.includes(`${w.home}/.t3-buddy/`)
    )
      found.push(Number(name));
  }
  return found;
}

async function waitFor(check: () => Promise<boolean>) {
  const deadline = Date.now() + 5000;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error("timed out");
    await Bun.sleep(20);
  }
}

let clock = Date.parse("2026-11-30T10:00:00.000Z");
const nextNow = () => {
  clock += 60_000;
  const at = new Date(clock);
  return () => at;
};

type Run = Readonly<{
  crash?: CrashPoint;
  exporter?: typeof exportArchive;
  /** Changes the world at a point, without interrupting. */
  at?: Readonly<{ point: CrashPoint; change: () => Promise<void> }>;
}>;

/** `exports()`: final exports into ~/Buddy/archiv; `checks()`: the
 * comparison exports of a run that resumes at readiness. */
function remover(w: World) {
  let exports = 0;
  let checks = 0;
  const run = (options: Run = {}) =>
    removeBuddyGen3({
      folder: w.folder,
      env: w.env,
      run: runTool,
      version: "1.2.3",
      now: nextNow(),
      settleMs: 3000,
      quietMs: 300,
      exporter: async (input) => {
        if (input.output === undefined) exports += 1;
        else checks += 1;
        return (options.exporter ?? exportArchive)(input);
      },
      crash: async (point) => {
        if (point === options.at?.point) await options.at.change();
        if (point === options.crash) throw new Interrupted(point);
      },
    });
  return { run, exports: () => exports, checks: () => checks };
}

const gen3Paths = (w: World) => [
  w.at(".hermes"),
  w.at(".t3-buddy"),
  w.at(".local", "bin", "hermes"),
  ...units.map((unit) => w.at(".config", "systemd", "user", unit)),
  w.at(".config", "systemd", "user", "hermes-gateway.service.d"),
  ...buddyLayerPaths.map((path) => join(w.folder, path)),
];

const present = async (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );

async function presence(w: World) {
  const out: Record<string, boolean> = {};
  for (const path of gen3Paths(w)) out[path] = await present(path);
  return out;
}

/** Every file and directory under `root` by its bytes and mode, skipping
 * what `skip` says. */
async function fingerprint(
  root: string,
  skip: (rel: string) => boolean = () => false,
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const walk = async (directory: string, prefix: string) => {
    for (const name of (await readdir(directory)).sort()) {
      const rel = `${prefix}${name}`;
      if (skip(rel)) continue;
      const path = join(directory, name);
      const info = await lstat(path);
      if (info.isDirectory()) {
        out[`${rel}/`] = (info.mode & 0o777).toString(8);
        await walk(path, `${rel}/`);
      } else
        out[rel] = `${(info.mode & 0o777).toString(8)} ${createHash("sha256")
          .update(await readFile(path))
          .digest("hex")}`;
    }
  };
  await walk(root, "");
  return out;
}

const archivEntries = async (w: World) =>
  (await readdir(w.at("Buddy", "archiv"))).sort();

const disabled = (calls: readonly string[]) =>
  calls.filter((call) => call.startsWith("systemctl --user disable"));

const noSecrets = (text: string) => {
  for (const secret of secrets) expect(text).not.toContain(secret);
};

async function expectRemoved(w: World, answer: Gen3Remove) {
  expect(answer).toMatchObject({ kind: "buddy-gen3-remove", state: "removed" });
  expect(Object.values(await presence(w)).some(Boolean)).toBe(false);
  // The proof is the answer, byte for byte as JSON.
  const proof = JSON.parse(
    await readFile(w.at("Buddy", "archiv", "gen3-odstraneni.json"), "utf8"),
  );
  expect(proof).toEqual(JSON.parse(JSON.stringify(answer)));
  expect(
    await present(
      w.at(".local", "state", "lazurio", "buddy", "gen3-remove", "record.json"),
    ),
  ).toBe(false);
}

linux(
  "1: without Buddy GEN4 declared, or with a Folder it cannot read, nothing is done and the reason is said",
  async () => {
    const w = await world({ gen4: false });
    try {
      await runGen3(w);
      const before = await fingerprint(w.home);
      const answer = await remover(w).run();
      expect(answer).toMatchObject({ state: "refused", reason: "not-gen4" });
      expect(await fingerprint(w.home)).toEqual(before);
      expect(await w.calls()).toEqual([]);
      expect((await gen3Pids(w)).length).toBe(2);
    } finally {
      await w.cleanup();
    }
    const v = await world();
    try {
      await writeFile(
        join(v.folder, ".lazurio", "preferences.json"),
        "{ broken",
      );
      const before = await fingerprint(v.home);
      const answer = await remover(v).run();
      expect(answer).toMatchObject({
        state: "refused",
        reason: "folder-unreadable",
      });
      expect(await fingerprint(v.home)).toEqual(before);
      expect(await v.calls()).toEqual([]);
    } finally {
      await v.cleanup();
    }
  },
);

linux(
  "2, 6, 7, 11, 12, 13, 14, 18, 20: stopped, exported anew and verified, copied as real files, removed exactly, the proof without content, and nothing else restarted",
  async () => {
    const w = await world({ tasks: true, memoriesLink: "file" });
    try {
      await runGen3(w);
      const { run, exports } = remover(w);
      const answer = await run();
      await expectRemoved(w, answer);
      expect(exports()).toBe(1);

      // 2: a final export into a new folder, verified; the earlier one stays.
      const archive = (await archivEntries(w)).filter((name) =>
        name.startsWith("buddy-gen3-"),
      );
      expect(archive).toEqual([
        "buddy-gen3-20261123T000000Z",
        expect.stringMatching(/^buddy-gen3-\d{8}T\d{6}Z$/),
      ]);
      const final = w.at("Buddy", "archiv", archive[1] ?? "");
      expect((await verifyArchive(final)).state).toBe("verified");
      expect(answer.archive).toMatchObject({
        path: `~/Buddy/archiv/${archive[1]}`,
        records: 17,
        attachments: 6,
      });
      const stamp = (archive[1] ?? "").slice("buddy-gen3-".length);

      // 6 and 11: the three units, disabled and stopped, then a reread;
      // nothing of anything else.
      const calls = await w.calls();
      expect(disabled(calls)).toEqual(
        units.map((unit) => `systemctl --user disable --now -- ${unit}`),
      );
      expect(calls).toContain("systemctl --user daemon-reload");
      // #1333: each unit's failed state is cleared after the reload, so no
      // removed unit stays listed as failed.
      for (const unit of units)
        expect(
          calls.indexOf(`systemctl --user reset-failed -- ${unit}`),
        ).toBeGreaterThan(calls.indexOf("systemctl --user daemon-reload"));
      for (const call of calls) {
        expect(call).toMatch(/^systemctl --user /);
        expect(call).not.toMatch(/t3code|launchpad|mausbot|gbrain|restart/);
      }
      expect(await gen3Pids(w)).toEqual([]);
      for (const kept of [
        w.at(".config", "systemd", "user", "t3code.service"),
        w.at(".config", "systemd", "user", "lazurio-launchpad.service"),
        w.at(".local", "bin", "delegace"),
        w.at(
          ".local",
          "state",
          "lazurio",
          "buddy",
          "delegations",
          "d-open.json",
        ),
      ])
        expect({ kept, there: await present(kept) }).toEqual({
          kept,
          there: true,
        });

      // 12: the four files of the layer go, Buddy's own file beside them stays.
      expect(
        await readFile(
          join(w.folder, ".agents", "buddy", "poznamky.md"),
          "utf8",
        ),
      ).toBe("Buddyho vlastní");

      // 3, 13, 14: real files, compared with what the sources were.
      const copies = await fingerprint(w.at("Buddy", "archiv"), (rel) =>
        rel.startsWith("buddy-gen3-"),
      );
      const files = Object.keys(copies).filter((key) => !key.endsWith("/"));
      expect(files.sort()).toEqual(
        [
          `delegations-${stamp}/d-done.json`,
          `delegations-${stamp}/d-open.json`,
          `gen3-otevrene-${stamp}.md`,
          "gen3-odstraneni.json",
          `hermes-cron-${stamp}/jobs.json`,
          `hermes-cron-${stamp}/output/j1/run.md`,
          `hermes-memories-${stamp}/MEMORY.md`,
          `hermes-memories-${stamp}/USER.md`,
          `hermes-memories-${stamp}/link.md`,
          `hermes-skills-${stamp}/mine/moje-rutina/SKILL.md`,
          `hermes-skills-${stamp}/mine/moje-rutina/references/a.md`,
        ].sort(),
      );
      for (const file of files) {
        const info = await lstat(w.at("Buddy", "archiv", file));
        expect({
          file,
          regular: info.isFile(),
          mode: info.mode & 0o777,
        }).toEqual({ file, regular: true, mode: 0o600 });
      }
      // The memory's symlink became the file it named.
      expect(
        await readFile(
          w.at("Buddy", "archiv", `hermes-memories-${stamp}`, "link.md"),
          "utf8",
        ),
      ).toBe("mimo");
      expect(
        await readFile(
          w.at("Buddy", "archiv", `hermes-memories-${stamp}`, "MEMORY.md"),
          "utf8",
        ),
      ).toBe("PAMĚŤ STARÉHO BUDDYHO");

      // 7, 18, 20: counts and names, never a text.
      expect(answer).toMatchObject({
        version: "1.2.3",
        tasks: 2,
        delegations: { copied: 2, open: 1 },
        skills: 1,
        memories: 3,
        open_items: `~/Buddy/archiv/gen3-otevrene-${stamp}.md`,
        buddy: { generation: 4, instructions: "current" },
      });
      expect(answer.removed).toEqual([
        ...units.map((unit) => `~/.config/systemd/user/${unit}`),
        "~/.config/systemd/user/hermes-gateway.service.d",
        "~/.t3-buddy",
        "~/.hermes",
        "~/.local/bin/hermes",
        ...buddyLayerPaths.map((path) => `~/Lazurio/${path}`),
      ]);
      // A `delegace` that is not Lazurio's Delegace script stays, and the
      // proof says why.
      expect(answer.kept).toEqual([
        { path: "~/.local/bin/delegace", reason: "modified-or-unknown" },
      ]);
      noSecrets(JSON.stringify(answer));
      const open = await readFile(
        w.at("Buddy", "archiv", `gen3-otevrene-${stamp}.md`),
        "utf8",
      );
      expect(open).toContain("„Ranní přehled“: rozvrh `0 8 * * *`");
      expect(open).toContain("2026-11-30T08:00:00+01:00");
      expect(open).toContain("„Pátek“: rozvrh `0 16 * * 5`, pozastavená");
      expect(open).toContain(`~/Buddy/archiv/hermes-cron-${stamp}/jobs.json`);
      expect(open).toContain(
        `„Rozbor smlouvy“ pro bota Zuko, termín 30. 11. 10:00, stav bezi: \`~/Buddy/archiv/delegations-${stamp}/d-open.json\``,
      );
      expect(open).not.toContain("Hotová věc");
      noSecrets(open);

      // 14: nothing ran Hermes or Delegace.
      expect(calls.filter((call) => !call.startsWith("systemctl"))).toEqual([]);
    } finally {
      await w.cleanup();
    }
  },
);

linux(
  "2: when verify fails, nothing is removed, the services run again and the reason is said",
  async () => {
    const w = await world();
    try {
      const { run } = remover(w);
      const answer = await run({
        exporter: async (input) => {
          const done = await exportArchive(input);
          if (done.path !== undefined)
            await writeFile(join(done.path, "records.jsonl"), "{}\n");
          return done;
        },
      });
      expect(answer).toMatchObject({
        state: "refused",
        reason: "archive-unverified",
        services: "restored",
      });
      expect(Object.values(await presence(w)).every(Boolean)).toBe(true);
      const calls = await w.calls();
      for (const unit of units) {
        expect(calls).toContain(`systemctl --user enable -- ${unit}`);
        expect(calls).toContain(`systemctl --user start -- ${unit}`);
      }
      expect(calls).not.toContain("systemctl --user daemon-reload");
      expect(
        await present(w.at("Buddy", "archiv", "gen3-odstraneni.json")),
      ).toBe(false);
    } finally {
      await w.cleanup();
    }
  },
);

linux(
  "3, 4: no own skills and no tasks are recorded as none, and nothing is copied for them",
  async () => {
    const w = await world({ skills: false, delegations: false });
    try {
      const answer = await remover(w).run();
      await expectRemoved(w, answer);
      expect(answer).toMatchObject({
        tasks: 0,
        skills: 0,
        delegations: { copied: 0, open: 0 },
      });
      expect(answer.open_items).toBeUndefined();
      const names = await archivEntries(w);
      expect(
        names.filter(
          (name) =>
            name.startsWith("hermes-skills-") ||
            name.startsWith("hermes-cron-") ||
            name.startsWith("delegations-") ||
            name.startsWith("gen3-otevrene-"),
        ),
      ).toEqual([]);
      // 13: the memory is copied always.
      expect(names.some((name) => name.startsWith("hermes-memories-"))).toBe(
        true,
      );
    } finally {
      await w.cleanup();
    }
  },
);

for (const [what, options, reason] of [
  [
    "a list of tasks that cannot be read",
    { tasks: "unreadable" },
    "tasks-unreadable",
  ],
  ["a skill that links back into itself", { skillLink: true }, "copy-loop"],
  [
    "a memory symlink to a directory outside the removed paths",
    { memoriesLink: "directory-outside" },
    "copy-link-outside",
  ],
  [
    "a custom skill linked to a directory outside the removed paths",
    { linkedSkill: "outside" },
    "copy-link-outside",
  ],
] as const)
  linux(`3, 4, 13: ${what} stops everything before any removal`, async () => {
    const w = await world(options);
    try {
      await runGen3(w);
      const answer = await remover(w).run();
      expect(answer).toMatchObject({
        state: "refused",
        reason,
        services: "restored",
      });
      expect(Object.values(await presence(w)).every(Boolean)).toBe(true);
      expect(await w.calls()).not.toContain("systemctl --user daemon-reload");
    } finally {
      await w.cleanup();
    }
  });

linux(
  "5: ~/Buddy beyond the archive and Lazurio's own files, ~/.gbrain and an earlier archive stay byte for byte",
  async () => {
    const w = await world({ tasks: true });
    try {
      const rendered = new Set<string>(buddyFolderPaths);
      const buddy = (rel: string) =>
        rendered.has(rel) ||
        [...rendered].some((path) => path.startsWith(`${rel}/`)) ||
        rel === "archiv";
      const before = {
        buddy: await fingerprint(w.at("Buddy"), buddy),
        gbrain: await fingerprint(w.at(".gbrain")),
        archive: await fingerprint(
          w.at("Buddy", "archiv", "buddy-gen3-20261123T000000Z"),
        ),
      };
      await expectRemoved(w, await remover(w).run());
      expect({
        buddy: await fingerprint(w.at("Buddy"), buddy),
        gbrain: await fingerprint(w.at(".gbrain")),
        archive: await fingerprint(
          w.at("Buddy", "archiv", "buddy-gen3-20261123T000000Z"),
        ),
      }).toEqual(before);
    } finally {
      await w.cleanup();
    }
  },
);

linux(
  "8: a second run after success does nothing and says the old Buddy is gone",
  async () => {
    const w = await world();
    try {
      const { run, exports } = remover(w);
      await expectRemoved(w, await run());
      const proof = await readFile(
        w.at("Buddy", "archiv", "gen3-odstraneni.json"),
      );
      const before = await fingerprint(w.home);
      const calls = (await w.calls()).length;
      const again = await run();
      expect(again).toMatchObject({ state: "absent", reason: "already-gone" });
      expect(await fingerprint(w.home)).toEqual(before);
      expect(
        await readFile(w.at("Buddy", "archiv", "gen3-odstraneni.json")),
      ).toEqual(proof);
      expect((await w.calls()).length).toBe(calls);
      expect(exports()).toBe(1);
    } finally {
      await w.cleanup();
    }
  },
);

linux(
  "9: an Environment where Buddy GEN3 never was gets never-here and nothing changes",
  async () => {
    const w = await world({ gen3: false });
    try {
      const before = await fingerprint(w.home);
      const answer = await remover(w).run();
      expect(answer).toMatchObject({ state: "absent", reason: "never-here" });
      expect(await fingerprint(w.home)).toEqual(before);
      expect(await w.calls()).toEqual([]);
    } finally {
      await w.cleanup();
    }
  },
);

linux(
  "10: Buddy GEN4's instructions lose the old Buddy beside him and keep the archive's sentences",
  async () => {
    const w = await world();
    try {
      const agents = () => readFile(w.at("Buddy", "AGENTS.md"), "utf8");
      const before = await agents();
      expect(before).toContain("## Starý Buddy vedle");
      await expectRemoved(w, await remover(w).run());
      const after = await agents();
      expect(after).not.toContain("## Starý Buddy vedle");
      expect(after).toContain("~/Buddy/archiv/buddy-gen3-*/records.jsonl");
      expect(after).toContain("gen3-otevrene-<čas>.md");
    } finally {
      await w.cleanup();
    }
  },
);

linux(
  "8, 15, 16: interrupted in the middle of the removal, the record outside the removed paths stays readable, and the next run finishes without a new export",
  async () => {
    const w = await world({ tasks: true });
    try {
      await runGen3(w);
      const { run, exports } = remover(w);
      await expect(run({ crash: "mid-removal" })).rejects.toBeInstanceOf(
        Interrupted,
      );
      expect(await present(w.at(".t3-buddy"))).toBe(false);
      expect(await present(w.at(".hermes"))).toBe(true);
      const record = JSON.parse(
        await readFile(
          w.at(
            ".local",
            "state",
            "lazurio",
            "buddy",
            "gen3-remove",
            "record.json",
          ),
          "utf8",
        ),
      );
      expect(record).toMatchObject({
        phase: "removing",
        export: { manifest_sha256: expect.stringMatching(/^[0-9a-f]{64}$/) },
      });
      noSecrets(JSON.stringify(record));
      const before = await archivEntries(w);
      const answer = await run();
      await expectRemoved(w, answer);
      expect(exports()).toBe(1);
      // Nothing doubled: the same export, copies and list.
      expect(await archivEntries(w)).toEqual(
        [...before, "gen3-odstraneni.json"].sort(),
      );
    } finally {
      await w.cleanup();
    }
  },
);

for (const change of ["missing", "changed"] as const)
  linux(
    `16: after the removal began, a ${change} manifest of the recorded export stops the next run`,
    async () => {
      const w = await world();
      try {
        const { run, exports } = remover(w);
        await expect(run({ crash: "mid-removal" })).rejects.toBeInstanceOf(
          Interrupted,
        );
        const record = join(
          w.at(
            ".local",
            "state",
            "lazurio",
            "buddy",
            "gen3-remove",
            "record.json",
          ),
        );
        const { export: exported } = JSON.parse(await readFile(record, "utf8"));
        const manifest = join(exported.path, "manifest.json");
        if (change === "missing") await rm(manifest);
        else await writeFile(manifest, `${await readFile(manifest, "utf8")} `);
        const answer = await run();
        expect(answer).toMatchObject({
          state: "refused",
          reason: "archive-changed",
        });
        expect(await present(w.at(".hermes"))).toBe(true);
        expect(await present(record)).toBe(true);
        expect(exports()).toBe(1);
      } finally {
        await w.cleanup();
      }
    },
  );

linux(
  "8: interrupted after stopping, before the record of readiness, the next run prepares anew and finishes",
  async () => {
    const w = await world();
    try {
      const { run, exports } = remover(w);
      await expect(run({ crash: "after-stop" })).rejects.toBeInstanceOf(
        Interrupted,
      );
      expect(Object.values(await presence(w)).every(Boolean)).toBe(true);
      await expectRemoved(w, await run());
      expect(exports()).toBe(1);
    } finally {
      await w.cleanup();
    }
  },
);

linux(
  "8: interrupted after the record of readiness, the next run checks it again and exports anew only when Buddy GEN3 wrote since",
  async () => {
    const w = await world();
    try {
      const { run, exports } = remover(w);
      await expect(run({ crash: "after-ready" })).rejects.toBeInstanceOf(
        Interrupted,
      );
      await expectRemoved(w, await run());
      expect(exports()).toBe(1);
    } finally {
      await w.cleanup();
    }
    const v = await world();
    try {
      const { run, exports } = remover(v);
      await expect(run({ crash: "after-ready" })).rejects.toBeInstanceOf(
        Interrupted,
      );
      await writeFile(v.at(".hermes", "memories", "MEMORY.md"), "nový fakt");
      const answer = await run();
      await expectRemoved(v, answer);
      expect(exports()).toBe(2);
      const memories = (await archivEntries(v)).filter((name) =>
        name.startsWith("hermes-memories-"),
      );
      expect(memories.length).toBe(2);
    } finally {
      await v.cleanup();
    }
  },
);

linux(
  "8: interrupted after the removal, before the proof, the next run checks that nothing is left, writes the instructions and the proof",
  async () => {
    const w = await world();
    try {
      const { run, exports } = remover(w);
      await expect(run({ crash: "after-removal" })).rejects.toBeInstanceOf(
        Interrupted,
      );
      expect(Object.values(await presence(w)).some(Boolean)).toBe(false);
      expect(await readFile(w.at("Buddy", "AGENTS.md"), "utf8")).toContain(
        "## Starý Buddy vedle",
      );
      await expectRemoved(w, await run());
      expect(await readFile(w.at("Buddy", "AGENTS.md"), "utf8")).not.toContain(
        "## Starý Buddy vedle",
      );
      expect(exports()).toBe(1);
    } finally {
      await w.cleanup();
    }
  },
);

linux(
  "17: a process that comes back after TERM stops everything before the export",
  async () => {
    const w = await world();
    const supervisor = join(w.tools, "supervisor.js");
    try {
      await writeFile(
        supervisor,
        `const { spawn } = require("node:child_process");
const start = () => spawn(process.execPath, [process.env.WORKER], { stdio: "ignore" }).on("exit", () => setTimeout(start, 50));
start();
setInterval(() => {}, 1000);
`,
      );
      const child = spawn(process.execPath, [supervisor], {
        stdio: "ignore",
        env: { ...process.env, WORKER: w.at(".hermes", "gateway.js") },
      });
      children.push(child);
      await waitFor(async () => (await gen3Pids(w)).length === 1);
      const { run, exports } = remover(w);
      const answer = await run();
      expect(answer).toMatchObject({
        state: "refused",
        reason: "processes-restarting",
        services: "restored",
      });
      expect(exports()).toBe(0);
      expect(Object.values(await presence(w)).every(Boolean)).toBe(true);
      expect(
        (await archivEntries(w)).filter(
          (name) => name !== "buddy-gen3-20261123T000000Z",
        ),
      ).toEqual([]);
    } finally {
      await w.cleanup();
    }
  },
);

linux(
  "17: a unit that will not stop, or that a timer starts, stops everything before the export",
  async () => {
    for (const [mark, reason] of [
      ["fail-hermes-gateway.service", "stop-failed"],
      ["delegace.service.trigger", "unit-triggered"],
    ] as const) {
      const w = await world();
      try {
        await writeFile(
          join(w.systemd, mark),
          mark.endsWith(".trigger") ? "delegace.timer" : "",
        );
        const { run, exports } = remover(w);
        const answer = await run();
        expect(answer).toMatchObject({ state: "refused", reason });
        expect(exports()).toBe(0);
        expect(Object.values(await presence(w)).every(Boolean)).toBe(true);
      } finally {
        await w.cleanup();
      }
    }
  },
);

// The last released Delegace script, byte for byte: the service left the
// repository with Buddy GEN3 (plan LZD-0033), and the removal still has to
// recognize a copy of it in a home.
const delegaceScript = () =>
  readFile(join(import.meta.dir, "fixtures", "delegace-released"));

test("the last released Delegace script is one the removal recognizes", async () => {
  expect(
    delegaceDigests.has(
      createHash("sha256")
        .update(await delegaceScript())
        .digest("hex"),
    ),
  ).toBe(true);
});

linux(
  "Delegace's own script, byte for byte as released, and the drop-in of its unit go with Buddy GEN3; nothing is kept",
  async () => {
    const w = await world();
    try {
      await writeFile(
        w.at(".local", "bin", "delegace"),
        await delegaceScript(),
        {
          mode: 0o755,
        },
      );
      await mkdir(w.at(".config", "systemd", "user", "delegace.service.d"), {
        recursive: true,
      });
      await writeFile(
        w.at(
          ".config",
          "systemd",
          "user",
          "delegace.service.d",
          "lazurio.conf",
        ),
        "[Service]\nEnvironment=X=1\n",
      );
      await runGen3(w);
      const answer = await remover(w).run();
      expect(answer.state).toBe("removed");
      expect(answer.removed).toContain("~/.local/bin/delegace");
      expect(answer.removed).toContain(
        "~/.config/systemd/user/delegace.service.d",
      );
      expect(answer.kept).toBeUndefined();
      expect(await present(w.at(".local", "bin", "delegace"))).toBe(false);
      expect(
        await present(w.at(".config", "systemd", "user", "delegace.service.d")),
      ).toBe(false);
    } finally {
      await w.cleanup();
    }
  },
);

for (const [what, content, reason] of [
  [
    "the released script with one line added",
    async () =>
      Buffer.concat([await delegaceScript(), Buffer.from("# mine\n")]),
    "modified-or-unknown",
  ],
  [
    "a script that only shares the released script's lines",
    async () =>
      Buffer.from(
        '#!/usr/bin/env python3\nACTING_SENDER = "delegace"\nparser = argparse.ArgumentParser(prog="delegace")\n',
      ),
    "modified-or-unknown",
  ],
  ["a symlink to the released script", undefined, "not-a-file"],
] as const)
  linux(
    `~/.local/bin/delegace as ${what} stays, named in the proof`,
    async () => {
      const w = await world();
      try {
        const path = w.at(".local", "bin", "delegace");
        if (content === undefined) {
          await rm(path);
          await symlink(
            join(import.meta.dir, "..", "src", "buddy", "delegace", "delegace"),
            path,
          );
        } else await writeFile(path, await content(), { mode: 0o755 });
        const before = await lstat(path).then(async (info) =>
          info.isSymbolicLink() ? "link" : await readFile(path, "base64"),
        );
        const answer = await remover(w).run();
        expect(answer.state).toBe("removed");
        expect(answer.removed).not.toContain("~/.local/bin/delegace");
        expect(answer.kept).toEqual([
          { path: "~/.local/bin/delegace", reason },
        ]);
        expect(
          await lstat(path).then(async (info) =>
            info.isSymbolicLink() ? "link" : await readFile(path, "base64"),
          ),
        ).toBe(before);
      } finally {
        await w.cleanup();
      }
    },
  );

linux(
  "finding 1: after readiness, a changed T3 attachment makes the next run export anew instead of reusing the archive",
  async () => {
    const w = await world();
    try {
      const { run, exports, checks } = remover(w);
      await expect(run({ crash: "after-ready" })).rejects.toBeInstanceOf(
        Interrupted,
      );
      const attachment = w.at(
        ".t3-buddy",
        "userdata",
        "attachments",
        "buddy-1111.png",
      );
      await writeFile(attachment, "png-bytes, edited since");
      const digest = createHash("sha256")
        .update("png-bytes, edited since")
        .digest("hex");
      const answer = await run();
      await expectRemoved(w, answer);
      expect({ exports: exports(), checks: checks() }).toEqual({
        exports: 2,
        checks: 1,
      });
      const final = w.at(
        "Buddy",
        "archiv",
        (answer.archive?.path ?? "").slice("~/Buddy/archiv/".length),
      );
      const files = await readdir(join(final, "attachments"));
      expect(files.some((name) => name.startsWith(digest.slice(0, 12)))).toBe(
        true,
      );
      // The comparison export left nothing behind.
      expect(
        (
          await readdir(
            w.at(".local", "state", "lazurio", "buddy", "gen3-remove"),
          )
        ).filter((name) => name.includes("check-")),
      ).toEqual([]);
    } finally {
      await w.cleanup();
    }
  },
);

linux(
  "finding 1: after readiness, a changed file behind a memory symlink makes the next run copy it anew",
  async () => {
    const w = await world({ memoriesLink: "file" });
    try {
      const { run, exports } = remover(w);
      await expect(run({ crash: "after-ready" })).rejects.toBeInstanceOf(
        Interrupted,
      );
      await writeFile(w.at("elsewhere.md"), "mimo, změněno");
      const answer = await run();
      await expectRemoved(w, answer);
      expect(exports()).toBe(2);
      const memories = (await archivEntries(w)).filter((name) =>
        name.startsWith("hermes-memories-"),
      );
      expect(memories.length).toBe(2);
      expect(
        await readFile(
          w.at("Buddy", "archiv", memories[1] ?? "", "link.md"),
          "utf8",
        ),
      ).toBe("mimo, změněno");
    } finally {
      await w.cleanup();
    }
  },
);

linux(
  "finding 1: after readiness with nothing changed, the comparison export matches and the archive is reused",
  async () => {
    const w = await world({ memoriesLink: "file" });
    try {
      const { run, exports, checks } = remover(w);
      await expect(run({ crash: "after-ready" })).rejects.toBeInstanceOf(
        Interrupted,
      );
      await expectRemoved(w, await run());
      expect({ exports: exports(), checks: checks() }).toEqual({
        exports: 1,
        checks: 1,
      });
    } finally {
      await w.cleanup();
    }
  },
);

linux(
  "finding 2: a custom skill whose directory is a symlink into ~/.hermes is copied as real files before ~/.hermes goes",
  async () => {
    const w = await world({ linkedSkill: "inside", memoriesLink: "directory" });
    try {
      const answer = await remover(w).run();
      await expectRemoved(w, answer);
      expect(answer.skills).toBe(2);
      const archiv = await archivEntries(w);
      const skills = archiv.find((name) => name.startsWith("hermes-skills-"));
      const memories = archiv.find((name) =>
        name.startsWith("hermes-memories-"),
      );
      for (const [file, text] of [
        [join(skills ?? "", "jedinecny", "SKILL.md"), "jedinečný skill"],
        [
          join(skills ?? "", "jedinecny", "scripts", "run.sh"),
          "echo jedinečný",
        ],
        [join(memories ?? "", "dir", "older.md"), "starší poznámka"],
      ] as const) {
        const path = w.at("Buddy", "archiv", file);
        expect({ file, regular: (await lstat(path)).isFile() }).toEqual({
          file,
          regular: true,
        });
        expect(await readFile(path, "utf8")).toBe(text);
      }
    } finally {
      await w.cleanup();
    }
  },
);

linux(
  "finding 3: an archive that changes after readiness stops the removal, and the services run again as they were",
  async () => {
    const w = await world();
    try {
      const record = w.at(
        ".local",
        "state",
        "lazurio",
        "buddy",
        "gen3-remove",
        "record.json",
      );
      const change = async () => {
        const { export: exported } = JSON.parse(await readFile(record, "utf8"));
        const manifest = join(exported.path, "manifest.json");
        await writeFile(manifest, `${await readFile(manifest, "utf8")} `);
      };
      const answer = await remover(w).run({
        at: { point: "after-ready", change },
      });
      expect(answer).toMatchObject({
        state: "refused",
        reason: "archive-changed",
        services: "restored",
      });
      for (const unit of units)
        for (const mark of ["enabled", "active"])
          expect({
            unit,
            mark,
            there: await present(join(w.systemd, `${unit}.${mark}`)),
          }).toEqual({ unit, mark, there: true });
      expect(Object.values(await presence(w)).every(Boolean)).toBe(true);
      expect(await present(record)).toBe(false);
    } finally {
      await w.cleanup();
    }
  },
);

linux(
  "finding 3: when the services cannot be started again, the record with their states stays, back at readiness",
  async () => {
    const w = await world();
    try {
      const record = w.at(
        ".local",
        "state",
        "lazurio",
        "buddy",
        "gen3-remove",
        "record.json",
      );
      await writeFile(join(w.systemd, "fail-start-hermes-gateway.service"), "");
      const change = async () => {
        const { export: exported } = JSON.parse(await readFile(record, "utf8"));
        const manifest = join(exported.path, "manifest.json");
        await writeFile(manifest, `${await readFile(manifest, "utf8")} `);
      };
      const answer = await remover(w).run({
        at: { point: "after-ready", change },
      });
      expect(answer).toMatchObject({
        state: "refused",
        reason: "archive-changed",
        services: "restore-failed",
      });
      const kept = JSON.parse(await readFile(record, "utf8"));
      expect(kept.phase).toBe("ready");
      expect(kept.services).toEqual(
        units.map((unit) => ({ unit, enabled: true, active: true })),
      );
      expect(Object.values(await presence(w)).every(Boolean)).toBe(true);
    } finally {
      await w.cleanup();
    }
  },
);

linux(
  "a unit or ~/.local/bin/hermes of another origin stops everything before anything is stopped",
  async () => {
    const w = await world();
    try {
      await writeFile(
        w.at(".config", "systemd", "user", "hermes-gateway.service"),
        "[Service]\nExecStart=/opt/hermes/bin/hermes gateway run\n",
      );
      const answer = await remover(w).run();
      expect(answer).toMatchObject({
        state: "refused",
        reason: "unit-foreign",
        services: "untouched",
      });
      expect(disabled(await w.calls())).toEqual([]);
    } finally {
      await w.cleanup();
    }
    const v = await world();
    try {
      await rm(v.at(".local", "bin", "hermes"));
      await symlink("/opt/hermes/bin/hermes", v.at(".local", "bin", "hermes"));
      const answer = await remover(v).run();
      expect(answer).toMatchObject({
        state: "refused",
        reason: "hermes-foreign",
      });
      expect(await v.calls()).toEqual([]);
    } finally {
      await v.cleanup();
    }
  },
);

// #1484: where an earlier removal by hand took both conversation stores
// but left other traces of Buddy GEN3, there is nothing to export; the
// removal records `no-sources` and goes on as after a verified export.
const hermesDb = (w: World) => w.at(".hermes", "state.db");
const t3Db = (w: World) => w.at(".t3-buddy", "userdata", "statev2.sqlite");

linux(
  "#1484: traces without either store are removed, with the proof saying no-sources and no records, the copies kept and the web chat's attachments left copied first",
  async () => {
    const w = await world({ tasks: true });
    try {
      await rm(hermesDb(w));
      await rm(t3Db(w));
      const { run, exports, checks } = remover(w);
      const answer = await run();
      await expectRemoved(w, answer);
      expect({ exports: exports(), checks: checks() }).toEqual({
        exports: 0,
        checks: 0,
      });
      // The web chat's attachment that was left (the fixture's
      // buddy-1111.png) lies in the archive, byte for byte, before
      // ~/.t3-buddy went.
      const attachments = (await archivEntries(w)).find((name) =>
        name.startsWith("t3-attachments-"),
      );
      expect(
        await readFile(
          w.at("Buddy", "archiv", attachments ?? "", "buddy-1111.png"),
          "utf8",
        ),
      ).toBe("png-bytes");
      expect(answer).toMatchObject({
        export: "no-sources",
        archive: {
          records: 0,
          attachments: 1,
          attachments_missing: 0,
          attachments_path: `~/Buddy/archiv/${attachments}`,
        },
        tasks: 2,
        delegations: { copied: 2, open: 1 },
        skills: 1,
        memories: 2,
      });
      expect(answer.archive?.path).toBeUndefined();
      // No new export beside the earlier one; the copies are there.
      const archiv = await archivEntries(w);
      expect(archiv.filter((name) => name.startsWith("buddy-gen3-"))).toEqual([
        "buddy-gen3-20261123T000000Z",
      ]);
      for (const prefix of [
        "hermes-skills-",
        "hermes-cron-",
        "hermes-memories-",
        "delegations-",
        "gen3-otevrene-",
        "t3-attachments-",
      ])
        expect({
          prefix,
          there: archiv.some((name) => name.startsWith(prefix)),
        }).toEqual({ prefix, there: true });
      noSecrets(JSON.stringify(answer));
      // The next run says the old Buddy is gone.
      expect(await run()).toMatchObject({
        state: "absent",
        reason: "already-gone",
      });
    } finally {
      await w.cleanup();
    }
  },
);

linux(
  "#1484: only units of Buddy GEN3 left, nothing else of his: they go and the proof says no-sources",
  async () => {
    const w = await world({ delegations: false, skills: false });
    try {
      for (const path of [
        w.at(".hermes"),
        w.at(".t3-buddy"),
        w.at(".local", "bin", "hermes"),
      ])
        await rm(path, { recursive: true, force: true });
      const { run, exports } = remover(w);
      const answer = await run();
      await expectRemoved(w, answer);
      expect(exports()).toBe(0);
      expect(answer).toMatchObject({
        export: "no-sources",
        archive: { records: 0, attachments: 0, attachments_missing: 0 },
        tasks: 0,
        delegations: { copied: 0, open: 0 },
        skills: 0,
        memories: 0,
      });
      expect(answer.open_items).toBeUndefined();
      expect(answer.archive?.attachments_path).toBeUndefined();
      expect(answer.removed).toEqual([
        ...units.map((unit) => `~/.config/systemd/user/${unit}`),
        "~/.config/systemd/user/hermes-gateway.service.d",
        ...buddyLayerPaths.map((path) => `~/Lazurio/${path}`),
      ]);
    } finally {
      await w.cleanup();
    }
  },
);

linux(
  "#1484: with one store missing and the other holding rows, nothing changes from before: no removal without a verified export",
  async () => {
    for (const [gone, reason] of [
      [t3Db, "export-t3-source-missing"],
      [hermesDb, "export-hermes-source-missing"],
    ] as const) {
      const w = await world();
      try {
        await rm(gone(w));
        const before = await presence(w);
        const answer = await remover(w).run();
        expect(answer).toMatchObject({
          state: "refused",
          reason,
          services: "restored",
        });
        expect(answer.export).toBeUndefined();
        expect(await presence(w)).toEqual(before);
        expect(
          await present(w.at("Buddy", "archiv", "gen3-odstraneni.json")),
        ).toBe(false);
      } finally {
        await w.cleanup();
      }
    }
  },
);

linux(
  "#1484: without either store, a target of unclear origin still stops everything before anything is stopped",
  async () => {
    const w = await world();
    try {
      await rm(hermesDb(w));
      await rm(t3Db(w));
      await writeFile(
        w.at(".config", "systemd", "user", "hermes-gateway.service"),
        "[Service]\nExecStart=/opt/other/gateway\n",
      );
      // Everything but the run's own lock is as it was.
      const own = (rel: string) => rel.startsWith(".local/state/lazurio/");
      const before = await fingerprint(w.home, own);
      const answer = await remover(w).run();
      expect(answer).toMatchObject({
        state: "refused",
        reason: "unit-foreign",
        services: "untouched",
      });
      expect(await fingerprint(w.home, own)).toEqual(before);
      expect(disabled(await w.calls())).toEqual([]);
    } finally {
      await w.cleanup();
    }
  },
);

linux(
  "#1484: nothing of Buddy GEN3 there, no store either: absent, never-here",
  async () => {
    const w = await world({ gen3: false });
    try {
      const before = await fingerprint(w.home);
      const { run, exports } = remover(w);
      expect(await run()).toMatchObject({
        state: "absent",
        reason: "never-here",
      });
      expect(exports()).toBe(0);
      expect(await fingerprint(w.home)).toEqual(before);
    } finally {
      await w.cleanup();
    }
  },
);

linux(
  "#1484: interrupted without stores: a store that is back is exported, a run interrupted mid-removal finishes with the attachments' copy checked, and an attachment that came after readiness is copied anew",
  async () => {
    const w = await world();
    try {
      const saved = [hermesDb(w), t3Db(w)].map((path) => ({
        path,
        copy: `${path}.saved`,
      }));
      for (const { path, copy } of saved) {
        await writeFile(copy, await readFile(path));
        await rm(path);
      }
      const { run, exports } = remover(w);
      await expect(run({ crash: "after-ready" })).rejects.toBeInstanceOf(
        Interrupted,
      );
      expect(exports()).toBe(0);
      for (const { path, copy } of saved) {
        await writeFile(path, await readFile(copy));
        await rm(copy);
      }
      const answer = await run();
      await expectRemoved(w, answer);
      expect(exports()).toBe(1);
      expect(answer.export).toBe("verified");
      expect(answer.archive?.path).toMatch(/^~\/Buddy\/archiv\/buddy-gen3-/);
    } finally {
      await w.cleanup();
    }
    const v = await world();
    try {
      await rm(hermesDb(v));
      await rm(t3Db(v));
      const { run, exports } = remover(v);
      // ~/.t3-buddy, attachments and all, goes before the crash point.
      await expect(run({ crash: "mid-removal" })).rejects.toBeInstanceOf(
        Interrupted,
      );
      expect(await present(v.at(".t3-buddy"))).toBe(false);
      const answer = await run();
      await expectRemoved(v, answer);
      expect(exports()).toBe(0);
      expect(answer).toMatchObject({
        export: "no-sources",
        archive: { attachments: 1 },
      });
      expect(
        await readFile(
          join(
            v.home,
            (answer.archive?.attachments_path ?? "").slice(2),
            "buddy-1111.png",
          ),
          "utf8",
        ),
      ).toBe("png-bytes");
    } finally {
      await v.cleanup();
    }
    // Interrupted after readiness, an attachment that came since is copied
    // by a new preparation, not lost with the recorded copy.
    const u = await world();
    try {
      await rm(hermesDb(u));
      await rm(t3Db(u));
      const { run } = remover(u);
      await expect(run({ crash: "after-ready" })).rejects.toBeInstanceOf(
        Interrupted,
      );
      await writeFile(
        u.at(".t3-buddy", "userdata", "attachments", "later.png"),
        "later-bytes",
      );
      const answer = await run();
      await expectRemoved(u, answer);
      expect(answer.archive?.attachments).toBe(2);
      expect(
        await readFile(
          join(
            u.home,
            (answer.archive?.attachments_path ?? "").slice(2),
            "later.png",
          ),
          "utf8",
        ),
      ).toBe("later-bytes");
    } finally {
      await u.cleanup();
    }
  },
);

linux(
  "#1484: a removal resumed before ~/.t3-buddy went copies an attachment that came since, and copies nothing anew when nothing changed",
  async () => {
    const recordOf = (w: World) =>
      w.at(".local", "state", "lazurio", "buddy", "gen3-remove", "record.json");
    // As if interrupted after the record said removing, before anything of
    // ~/.t3-buddy went (for example during the daemon reload).
    const toRemoving = async (w: World) => {
      const record = JSON.parse(await readFile(recordOf(w), "utf8"));
      await writeFile(
        recordOf(w),
        `${JSON.stringify({ ...record, phase: "removing" }, null, 2)}\n`,
      );
    };
    const attachmentCopies = async (w: World) =>
      (await archivEntries(w)).filter((name) =>
        name.startsWith("t3-attachments-"),
      );
    const w = await world();
    try {
      await rm(hermesDb(w));
      await rm(t3Db(w));
      const { run, exports } = remover(w);
      await expect(run({ crash: "after-ready" })).rejects.toBeInstanceOf(
        Interrupted,
      );
      await toRemoving(w);
      await writeFile(
        w.at(".t3-buddy", "userdata", "attachments", "later.png"),
        "later-bytes",
      );
      const answer = await run();
      await expectRemoved(w, answer);
      expect(exports()).toBe(0);
      const copies = await attachmentCopies(w);
      expect(copies.length).toBe(2);
      expect(answer.archive).toMatchObject({ records: 0, attachments: 2 });
      const kept = join(
        w.home,
        (answer.archive?.attachments_path ?? "").slice(2),
      );
      for (const [file, text] of [
        ["buddy-1111.png", "png-bytes"],
        ["later.png", "later-bytes"],
      ] as const)
        expect(await readFile(join(kept, file), "utf8")).toBe(text);
    } finally {
      await w.cleanup();
    }
    const v = await world();
    try {
      await rm(hermesDb(v));
      await rm(t3Db(v));
      const { run } = remover(v);
      await expect(run({ crash: "after-ready" })).rejects.toBeInstanceOf(
        Interrupted,
      );
      await toRemoving(v);
      const answer = await run();
      await expectRemoved(v, answer);
      expect(await attachmentCopies(v)).toEqual([
        (answer.archive?.attachments_path ?? "").slice(
          "~/Buddy/archiv/".length,
        ),
      ]);
      expect(answer.archive?.attachments).toBe(1);
    } finally {
      await v.cleanup();
    }
  },
);

linux(
  "19: neither a refresh of the Folder nor a write of Buddy's instructions removes or stops anything of Buddy GEN3",
  async () => {
    const w = await world();
    try {
      await runGen3(w);
      const before = await presence(w);
      expect(
        (await refreshMachineFolder(w.folder, converted(w.home))).code,
      ).toBe(0);
      expect(await writeBuddyLocked(w.folder, async () => {})).toBeUndefined();
      expect(await presence(w)).toEqual(before);
      expect(await w.calls()).toEqual([]);
      expect((await gen3Pids(w)).length).toBe(2);
    } finally {
      await w.cleanup();
    }
  },
);

linux(
  "7: lazurio buddy gen3 remove --json prints the proof; usage is exact",
  async () => {
    const w = await world();
    try {
      const context: BuddyContext = {
        identity: { version: "1.2.3" } as unknown as CliContext["identity"],
        platform: process.platform,
        env: w.env,
        executable: "/usr/local/bin/lazurio",
        now: nextNow(),
      };
      for (const args of [
        ["gen3", "remove", "--folder", "relative"],
        ["gen3", "remove", "--output", w.home],
        ["gen3", "remove", "now"],
      ])
        expect((await runBuddyCommand(args, context)).code).toBe(2);
      const result = await runBuddyCommand(
        ["gen3", "remove", "--folder", w.folder, "--json"],
        context,
      );
      expect(result.code).toBe(0);
      const answer = JSON.parse(result.stdout ?? "");
      expect(answer).toMatchObject({ state: "removed", version: "1.2.3" });
      expect(
        JSON.parse(
          await readFile(
            w.at("Buddy", "archiv", "gen3-odstraneni.json"),
            "utf8",
          ),
        ),
      ).toEqual(answer);
      noSecrets(result.stdout ?? "");
      const again = await runBuddyCommand(
        ["gen3", "remove", "--folder", w.folder, "--json"],
        context,
      );
      expect(again.code).toBe(0);
      expect(JSON.parse(again.stdout ?? "")).toMatchObject({
        state: "absent",
        reason: "already-gone",
      });
    } finally {
      await w.cleanup();
    }
  },
);

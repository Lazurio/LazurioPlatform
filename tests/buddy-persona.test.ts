import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  checkPersona,
  confirmPersona,
  isActingName,
  type Persona,
  personaFileText,
  personaFromValues,
  personaLockPath,
  personaMode,
  personaPath,
  readPersona,
  writePersona,
} from "../src/buddy/persona";
import goldens from "./fixtures/buddy-persona/goldens.json";

// Buddy's persona (decision F64): one source, `persona.json`, checked and
// written byte for byte as the interim installer does. Buddy GEN3's SOUL.md
// and gateway drop-in, which the Platform derived from it too, are gone with
// him (plan LZD-0033 R9); Buddy GEN4's folder is tested in
// tests/folder-buddy-gen4.test.ts and his apply in
// tests/launchpad-buddy-gen4.test.ts.
//
// The goldens are the installer's own output: `buddy-install.sh` 2026-10-30.5,
// sha256 7487e0c732a6d9fac296027d96afb591651a975b7e0189b9e0aceb6679f6c886
// (`goldens.provenance`). `tests/fixtures/buddy-persona/generate-goldens.py`
// checked that sha256, extracted the Python helper the installer writes at run
// time (its heredoc `h.py`) into a temporary directory and ran the helper's
// own commands into real files: `persona-check`, `soul-render`,
// `acting-dropin-render` and `persona-build`, and its `sd_env` for raw values.
// 2026-10-25.1 (sha256 f2413529…3c3e) rendered every one of these bytes the
// same but for SOUL.md's name sentence, which 2026-10-30.5 replaces in all four
// variants (#703); 2026-10-24.2 (sha256 fdd770f3…25ea5) rendered the same as
// 2026-10-25.1, which adds only the refusal of lone surrogates. The installer
// lives outside this repository (an interim draft its maintainer owns, until
// Machines take the install over), so the provenance is its recorded sha256
// and these committed goldens; with the installer at hand they are produced
// again by `python3 -I tests/fixtures/buddy-persona/generate-goldens.py
// <buddy-install.sh> tests/fixtures/buddy-persona/goldens.json`. Three files
// the installer's own container tests compare with `cmp` (its
// `bob-SOUL-en.md`, `bob-SOUL-en-bobr.md` and
// `bob-lazurio-acting-sender.conf`) are among them, byte for byte. Example
// names only.

const personaOf = (document: unknown): Persona => {
  const check = checkPersona(document);
  if (!check.ok) throw new Error(`not a persona: ${check.field}`);
  return check.persona;
};

test("the provenance of the goldens is the installer 2026-10-30.5, by its sha256", () => {
  expect(goldens.provenance.version).toBe("2026-10-30.5");
  expect(goldens.provenance.sha256).toBe(
    "7487e0c732a6d9fac296027d96afb591651a975b7e0189b9e0aceb6679f6c886",
  );
  // cs and en, ty and vy, with and without a tone, Buddy named Buddy, and the
  // quoting of ", \ and % all present.
  const soul = goldens.render.flatMap((golden) => Object.keys(golden.soul));
  expect(soul.filter((locale) => locale === "cs").length).toBeGreaterThan(8);
  expect(soul.filter((locale) => locale === "en").length).toBeGreaterThan(8);
});

test("the persona's file, byte for byte as persona-build writes it: each value stripped as Python strips, a blank tone left out", () => {
  for (const golden of goldens.build) {
    const values = golden.values;
    const check = personaFromValues(
      {
        buddyName: values.BI_BUDDY,
        address: values.BI_ADDRESS,
        user: {
          nominative: values.BI_NOM,
          accusative: values.BI_ACC,
          dative: values.BI_DAT,
        },
        tone: values.BI_TONE,
      },
      undefined,
    );
    if (!check.ok) throw new Error(`${golden.id}: ${check.field}`);
    expect({ id: golden.id, text: personaFileText(check.persona) }).toEqual({
      id: golden.id,
      text: golden.text,
    });
    expect(golden.mode).toBe(`0o${personaMode.toString(8)}`);
  }
});

// ---- Validation parity -------------------------------------------------------

const posix = test.skipIf(process.platform === "win32");

/** Where the Platform knowingly answers otherwise than `persona_check`:
 * Python's json reads NaN, which is no JSON. */
const divergences: Readonly<Record<string, string>> = {
  "nan-member": "unreadable",
};

posix(
  "every persona the installer's persona_check takes, the Platform takes; every one it refuses, the Platform refuses for the same member, a lone surrogate in any member and the order of the checks included; one knowing exception",
  async () => {
    const home = await realpath(
      await mkdtemp(join(tmpdir(), "persona-check-")),
    );
    try {
      await mkdir(dirname(personaPath(home)), { recursive: true });
      const outcomes: Record<string, string> = {};
      for (const golden of goldens.check) {
        await writeFile(personaPath(home), golden.text);
        const read = await readPersona(home);
        const outcome =
          read.state === "valid"
            ? "accepted"
            : read.state === "invalid"
              ? `invalid:${read.field}`
              : read.state;
        outcomes[golden.id] = outcome;
        const divergence = divergences[golden.id];
        if (divergence !== undefined) {
          expect({ id: golden.id, outcome }).toEqual({
            id: golden.id,
            outcome: divergence,
          });
          continue;
        }
        if (golden.outcome === "accepted")
          expect({ id: golden.id, outcome }).toEqual({
            id: golden.id,
            outcome: "accepted",
          });
        else if (golden.outcome === "refused")
          expect({ id: golden.id, outcome }).toEqual({
            id: golden.id,
            outcome: `invalid:${golden.field}`,
          });
        // The installer crashed on it: any refusal will do.
        else
          expect({ id: golden.id, outcome }).not.toEqual({
            id: golden.id,
            outcome: "accepted",
          });
      }
      // Lone surrogates are refused alike, member by member, in the
      // installer's order; a paired one is one character.
      expect(
        Object.fromEntries(
          Object.entries(outcomes).filter(
            ([id]) =>
              id.startsWith("lone-surrogate") ||
              id.startsWith("order-") ||
              id.includes("paired"),
          ),
        ),
      ).toEqual({
        "lone-surrogate-buddy": "invalid:buddy_name",
        "lone-surrogate-nominative": "invalid:user.nominative",
        "lone-surrogate-accusative": "invalid:user.accusative",
        "lone-surrogate-dative": "invalid:user.dative",
        "lone-surrogate-tone": "invalid:tone",
        "order-nominative-surrogate-before-accusative":
          "invalid:user.nominative",
        "valid-paired-surrogate-escape": "accepted",
      });
      expect(Object.keys(outcomes).length).toBe(goldens.check.length);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  },
);

test("a name as T3 Code takes it is the installer's acting_name_ok: JavaScript's trim and Python's strip differ only where a refused category decides", () => {
  for (const [name, takes] of [
    ["Ada", true],
    ["A".repeat(64), true],
    ["A".repeat(65), false],
    ["🦖".repeat(32), true],
    ["🦖".repeat(33), false],
    [" Ada", false],
    ["Ada\u00a0", false],
    // Python strips these, JavaScript keeps them: both refuse them as Cc.
    ["\u001cAda", false],
    ["\u0085Ada", false],
    // JavaScript trims this, Python keeps it: both refuse it as Cf.
    ["\ufeffAda", false],
    ["A\u200bda", false],
    ["A\ue000da", false],
    ["A\u2028da", false],
    ["Ada%", true],
  ] as const)
    expect({ name, takes: isActingName(name) }).toEqual({ name, takes });
});

// ---- Writing the persona ---------------------------------------------------

/** Ada's persona, as Začínáme sends it. */
const values = {
  buddyName: "Rex",
  address: "ty",
  user: { nominative: "Ada", accusative: "Adu", dative: "Adě" },
} as const;

const revisionOfFile = async (path: string) =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex");

posix(
  "a write is atomic, 0600 in a 0700 directory, and only over the file the writer read: another revision is persona-changed and nothing is written",
  async () => {
    const home = await realpath(
      await mkdtemp(join(tmpdir(), "persona-write-")),
    );
    try {
      const path = personaPath(home);
      // A directory someone left open is made private, as install -d -m 700.
      await mkdir(dirname(path), { recursive: true, mode: 0o755 });
      await chmod(dirname(path), 0o755);
      const first = await writePersona(home, values, null);
      expect(first.kind).toBe("written");
      expect((await stat(path)).mode & 0o777).toBe(0o600);
      expect((await stat(dirname(path))).mode & 0o777).toBe(0o700);
      expect(await readFile(path, "utf8")).toBe(
        personaFileText(personaOf(JSON.parse(await readFile(path, "utf8")))),
      );
      const revision = await revisionOfFile(path);
      expect(first).toMatchObject({ revision });
      // No temporary file stays.
      expect((await readdir(dirname(path))).sort()).toEqual([
        ".persona.lock",
        "persona.json",
      ]);

      // Absent is a revision too: a writer that saw no file writes nothing
      // over one that appeared.
      const stale = await writePersona(home, values, null);
      expect(stale).toMatchObject({
        kind: "persona-changed",
        current: { state: "valid", revision },
      });
      const other = await writePersona(
        home,
        { ...values, buddyName: "Max" },
        "0".repeat(64),
      );
      expect(other.kind).toBe("persona-changed");
      // The conflict comes first: values typed over a persona that changed
      // meanwhile are not judged, the person sees the persona as it is now.
      expect(
        await writePersona(home, { ...values, address: "oni" }, "0".repeat(64)),
      ).toMatchObject({
        kind: "persona-changed",
        current: { state: "valid", revision },
      });
      expect(await revisionOfFile(path)).toBe(revision);

      // The same values over the same revision: nothing is written.
      const before = await stat(path);
      expect(await writePersona(home, values, revision)).toMatchObject({
        kind: "unchanged",
        revision,
      });
      const after = await stat(path);
      expect([after.ino, after.mtimeMs]).toEqual([before.ino, before.mtimeMs]);

      // Another writer between the read and the replace (the installer, a
      // second tab): nothing is replaced, and the answer is the file now.
      const racing = await writePersona(
        home,
        { ...values, buddyName: "Max" },
        revision,
        {
          during: async () => {
            await writeFile(
              path,
              personaFileText({
                ...personaOf({
                  schema_version: "lazurio.buddy-persona.v1",
                  buddy_name: "Bobr",
                  address: "vy",
                  user: values.user,
                }),
              }),
            );
          },
        },
      );
      expect(racing).toMatchObject({
        kind: "persona-changed",
        current: { state: "valid", persona: { buddyName: "Bobr" } },
      });
      expect((await readdir(dirname(path))).sort()).toEqual([
        ".persona.lock",
        "persona.json",
      ]);

      // A refused value names its member, and writes nothing.
      const current = await revisionOfFile(path);
      expect(
        await writePersona(
          home,
          { ...values, user: { ...values.user, accusative: "Ad\u200bu" } },
          current,
        ),
      ).toEqual({ kind: "invalid", field: "user.accusative" });
      expect(
        await writePersona(home, { ...values, address: "oni" }, current),
      ).toEqual({ kind: "invalid", field: "address" });
      expect(await revisionOfFile(path)).toBe(current);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  },
);

posix(
  "members the Platform does not know stay, the first confirmation stays, a tone is kept, replaced or left to Lazurio's line, and values are stripped",
  async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "persona-keep-")));
    try {
      const path = personaPath(home);
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      await writeFile(
        path,
        JSON.stringify({
          schema_version: "lazurio.buddy-persona.v1",
          buddy_name: "Rex",
          address: "ty",
          user: { nominative: "Ada", accusative: "Adu", dative: "Adě", x: 1 },
          tone: "Krátce.",
          future: { kept: true },
        }),
        { mode: 0o600 },
      );
      const clock = () => new Date("2026-10-25T08:00:00.500Z");
      const confirmed = await writePersona(
        home,
        { ...values, buddyName: "  Max\u00a0", confirm: true },
        await revisionOfFile(path),
        { now: clock },
      );
      expect(confirmed.kind).toBe("written");
      const document = JSON.parse(await readFile(path, "utf8"));
      expect(document).toEqual({
        schema_version: "lazurio.buddy-persona.v1",
        buddy_name: "Max",
        address: "ty",
        user: { nominative: "Ada", accusative: "Adu", dative: "Adě", x: 1 },
        tone: "Krátce.",
        confirmed_at: "2026-10-25T08:00:00Z",
        future: { kept: true },
      });
      // The installer's order of members.
      expect(Object.keys(document)).toEqual([
        "schema_version",
        "buddy_name",
        "address",
        "user",
        "tone",
        "confirmed_at",
        "future",
      ]);
      // A later write keeps the first confirmation, confirm or not.
      await writePersona(
        home,
        { ...values, confirm: true, tone: null },
        await revisionOfFile(path),
        { now: () => new Date("2026-11-01T00:00:00Z") },
      );
      const next = JSON.parse(await readFile(path, "utf8"));
      expect(next.confirmed_at).toBe("2026-10-25T08:00:00Z");
      expect("tone" in next).toBe(false);
      await writePersona(
        home,
        { ...values, tone: "  Vlídně. " },
        await revisionOfFile(path),
      );
      expect(JSON.parse(await readFile(path, "utf8")).tone).toBe("Vlídně.");
      await writePersona(
        home,
        { ...values, tone: "   " },
        await revisionOfFile(path),
      );
      expect("tone" in JSON.parse(await readFile(path, "utf8"))).toBe(false);
      // A confirmation the Platform cannot read is no confirmation.
      const raw = JSON.parse(await readFile(path, "utf8"));
      await writeFile(path, JSON.stringify({ ...raw, confirmed_at: "včera" }));
      expect(await readPersona(home)).toMatchObject({
        state: "valid",
        persona: { buddyName: "Rex" },
      });
      const read = await readPersona(home);
      expect(read.state).toBe("valid");
      expect(
        read.state === "valid" ? read.persona.confirmedAt : "none",
      ).toBeUndefined();
      // A persona the installer refuses is put right by a valid one over its
      // revision, and what the Platform does not know of it stays.
      await writeFile(
        path,
        JSON.stringify({ ...raw, address: "oni", future: { kept: 2 } }),
      );
      const invalid = await readPersona(home);
      expect(invalid).toMatchObject({ state: "invalid", field: "address" });
      expect(
        await writePersona(home, values, await revisionOfFile(path)),
      ).toMatchObject({ kind: "written" });
      expect(JSON.parse(await readFile(path, "utf8"))).toMatchObject({
        address: "ty",
        future: { kept: 2 },
      });
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  },
);

posix(
  "two writers of one revision: the persona's lock lets exactly one write, and the other answers persona-changed with the persona the first wrote",
  async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "persona-race-")));
    try {
      const first = await writePersona(home, values, null);
      if (first.kind !== "written") throw new Error(first.kind);
      // Each one dwells between its read and its replace, long enough for
      // the other to read the same revision were nothing holding it back.
      const dwell = {
        during: () => new Promise<void>((done) => setTimeout(done, 200)),
      };
      const [max, bobr] = await Promise.all([
        writePersona(
          home,
          { ...values, buddyName: "Max" },
          first.revision,
          dwell,
        ),
        writePersona(
          home,
          { ...values, buddyName: "Bobr" },
          first.revision,
          dwell,
        ),
      ]);
      expect([max.kind, bobr.kind].sort()).toEqual([
        "persona-changed",
        "written",
      ]);
      const winner = max.kind === "written" ? "Max" : "Bobr";
      expect(max.kind === "written" ? bobr : max).toMatchObject({
        kind: "persona-changed",
        current: { state: "valid", persona: { buddyName: winner } },
      });
      expect(
        JSON.parse(await readFile(personaPath(home), "utf8")).buddy_name,
      ).toBe(winner);
      // A confirmation is a writer too: whichever goes first, nothing either
      // wrote is lost.
      const seen = await readPersona(home);
      if (seen.state !== "valid") throw new Error(seen.state);
      const [confirmed, renamed] = await Promise.all([
        confirmPersona(home, dwell),
        writePersona(
          home,
          { ...values, buddyName: "Rex" },
          seen.revision,
          dwell,
        ),
      ]);
      expect(confirmed.kind).toBe("written");
      const after = JSON.parse(await readFile(personaPath(home), "utf8"));
      expect(after.confirmed_at).toBeString();
      expect(after.buddy_name).toBe(
        renamed.kind === "written" ? "Rex" : winner,
      );
      expect(["written", "persona-changed"]).toContain(renamed.kind);
      // The lock stays where it is, private and empty.
      expect((await stat(personaLockPath(home))).mode & 0o777).toBe(0o600);
      expect((await stat(personaLockPath(home))).size).toBe(0);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  },
);

posix(
  "a writer in another process holds the lock from its read to its replace: a writer here waits for it and then answers persona-changed",
  async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "persona-proc-")));
    try {
      const first = await writePersona(home, values, null);
      if (first.kind !== "written") throw new Error(first.kind);
      const script = join(home, "writer.ts");
      await writeFile(
        script,
        [
          `import { writePersona } from ${JSON.stringify(join(import.meta.dir, "..", "src", "buddy", "persona.ts"))};`,
          "const [home, revision] = process.argv.slice(2);",
          'const persona = { buddyName: "Bobr", address: "ty", user: { nominative: "Ada", accusative: "Adu", dative: "Ad\u011b" } };',
          "const answer = await writePersona(home, persona, revision, {",
          '  during: async () => { console.log("inside"); await Bun.sleep(400); },',
          "});",
          "console.log(answer.kind);",
        ].join("\n"),
      );
      const child = Bun.spawn(
        [process.execPath, script, home, first.revision],
        {
          stdout: "pipe",
        },
      );
      const reader = child.stdout.getReader();
      let output = "";
      while (!output.includes("inside")) {
        const { value, done } = await reader.read();
        if (done) break;
        output += new TextDecoder().decode(value);
      }
      expect(output).toContain("inside");
      const here = await writePersona(
        home,
        { ...values, buddyName: "Max" },
        first.revision,
      );
      expect(here).toMatchObject({
        kind: "persona-changed",
        current: { state: "valid", persona: { buddyName: "Bobr" } },
      });
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        output += new TextDecoder().decode(value);
      }
      expect(await child.exited).toBe(0);
      expect(output.trim().split("\n")).toEqual(["inside", "written"]);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  },
);

posix(
  "a link where the persona or its directory belongs is never written through",
  async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "persona-link-")));
    try {
      const path = personaPath(home);
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      const outside = join(home, "outside.json");
      await writeFile(outside, "{}");
      await symlink(outside, path);
      expect(await readPersona(home)).toEqual({ state: "unreadable" });
      expect(await writePersona(home, values, null)).toEqual({
        kind: "unsafe",
      });
      expect(await readFile(outside, "utf8")).toBe("{}");
      await rm(dirname(path), { recursive: true });
      const elsewhere = join(home, "elsewhere");
      await mkdir(elsewhere);
      await symlink(elsewhere, dirname(path));
      expect(await writePersona(home, values, null)).toEqual({
        kind: "unsafe",
      });
      expect(await readdir(elsewhere)).toEqual([]);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  },
);

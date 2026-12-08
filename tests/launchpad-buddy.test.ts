import { expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  promptRefreshMarked,
  readPromptInputs,
  recordPromptInputs,
} from "../src/buddy/gateway-refresh";
import { personaPath, soulPath, writePersona } from "../src/buddy/persona";
import {
  initializeFolder,
  initializeHandoverFolder,
} from "../src/folder/initialize-folder";
import { buddyRulesPath } from "../src/folder/outputs";
import { executionOs } from "../src/folder/platform";
import { presetProfile } from "../src/folder/presets";
import { buddyRoutePaths } from "../src/launchpad/buddy-routes";
import type { AuthFetcher } from "../src/launchpad/hosted-trust";
import { startLaunchpad } from "../src/launchpad/server";
import type { ToolRunner } from "../src/tools/status";
import {
  organizationWithEntry,
  personalWithEntry,
} from "./fixtures/machine-bindings";
import { freePort } from "./fixtures/ports";

// Decisions F63 and F65 in the Launchpad: `GET /api/buddy` and his persona on
// a hosted Osobní Prostředí whose entry names Buddy. The POST passes only the
// hosted same-origin rule; elsewhere every route is absent. Buddy GEN3's
// sign-in routes and his Hermes gateway went with him (plan LZD-0033 R9).

const posix = test.skipIf(process.platform === "win32");
type Json = Record<string, unknown>;

async function hosted(
  kind: "buddy" | "personal" | "organization" = "buddy",
  /** What happens to the account's home and the Folder before the
   * Launchpad starts, after Buddy's last refresh was recorded. */
  before?: (home: string, folder: string) => Promise<void>,
  /** The account's tools: by default every one fails, so systemd does not
   * answer. */
  run: ToolRunner = async () => ({ exitCode: 1, stdout: "", stderr: "" }),
) {
  const parent = await realpath(
    await mkdtemp(join(tmpdir(), "launchpad-buddy-")),
  );
  // The account's home, with the `~/.hermes` Buddy GEN3's persona files go
  // to until they leave with him.
  const fake = { userHome: join(parent, "home") };
  await mkdir(join(fake.userHome, ".hermes"), {
    recursive: true,
    mode: 0o700,
  });
  const bin = join(fake.userHome, ".local", "bin");
  await mkdir(bin, { recursive: true, mode: 0o700 });
  const folder = join(parent, "Lazurio");
  await mkdir(folder, { mode: 0o700 });
  await mkdir(join(folder, "organizations"), { mode: 0o755 });
  await mkdir(join(folder, "personalspace"), { mode: 0o700 });
  const port = freePort();
  const preset =
    kind === "organization"
      ? "hosted-organization-personal"
      : "hosted-personal";
  const machine =
    kind === "organization"
      ? organizationWithEntry(port)
      : personalWithEntry(port, false, false, kind === "buddy");
  const entry = machine.entry;
  if (entry === undefined) throw new Error("The fixture has an entry");
  await initializeHandoverFolder(folder, {
    preset,
    machine,
    profile: presetProfile(preset, executionOs(process.platform), {
      locale: "cs",
    }),
  });
  // Buddy's prompts were last refreshed from the Folder's Lazurio layer
  // (F64's addendum of 2026-10-25), as an installed Buddy's.
  await recordPromptInputs(fake.userHome, await readPromptInputs(folder));
  await before?.(fake.userHome, folder);
  const fetcher: AuthFetcher = async (_url, init) =>
    new Headers(init.headers).get("cookie") ===
    "__Secure-lazurio-workspace=valid"
      ? new Response("ok")
      : new Response("no", { status: 401 });
  const app = await startLaunchpad(
    folder,
    undefined,
    undefined,
    undefined,
    { fetcher },
    { path: bin, home: fake.userHome, platform: process.platform, run },
  );
  const base = `http://127.0.0.1:${entry.listenPort}`;
  const host = new URL(entry.externalOrigin).host;
  const valid = { host, cookie: "__Secure-lazurio-workspace=valid" };
  const sameOrigin = {
    ...valid,
    origin: entry.externalOrigin,
    "sec-fetch-site": "same-origin",
    "content-type": "application/json",
  };
  const send = (
    path: string,
    init: { method?: string; headers?: Record<string, string>; body?: string },
  ) =>
    fetch(`${base}${path}`, {
      method: init.method ?? "GET",
      headers: init.headers ?? valid,
      ...(init.body === undefined ? {} : { body: init.body }),
    });
  const answer = async (response: Response) => ({
    status: response.status,
    body: (await response.json()) as Json,
  });
  return {
    fake,
    entry,
    valid,
    sameOrigin,
    send,
    get: async (path: string) => answer(await send(path, {})),
    post: async (path: string, body: unknown = {}) =>
      answer(
        await send(path, {
          method: "POST",
          headers: sameOrigin,
          body: JSON.stringify(body),
        }),
      ),
    /** The reads the Launchpad began on its own at its start ended. */
    settled: () => app.settled(),
    async close() {
      await app.close();
      await rm(parent, { recursive: true, force: true });
    },
  };
}

posix(
  "GET /api/buddy: an entry that names no Buddy GEN4 claims nothing, in the Folder's locale",
  async () => {
    const app = await hosted();
    try {
      expect(await app.get(buddyRoutePaths.read)).toEqual({
        status: 200,
        body: {
          kind: "buddy",
          state: "unknown",
          signIn: { state: "unknown" },
          locale: "cs",
          // No persona here (F65): the page offers an empty introduction.
          persona: null,
        },
      });
    } finally {
      await app.close();
    }
  },
);

posix(
  "admission: the POST only same-origin from the Launchpad's own origin; Buddy's frame and other sites are refused, and a read needs the session",
  async () => {
    const app = await hosted();
    try {
      const body = {
        buddyName: "Rex",
        address: "ty",
        user: { nominative: "Ada", accusative: "Adu", dative: "Adě" },
        revision: null,
      };
      const { origin: _origin, ...withoutOrigin } = app.sameOrigin;
      const { "sec-fetch-site": _site, ...withoutSite } = app.sameOrigin;
      for (const headers of [
        withoutOrigin,
        withoutSite,
        { ...app.sameOrigin, "sec-fetch-site": "cross-site" },
        { ...app.sameOrigin, "sec-fetch-site": "same-site" },
        { ...app.sameOrigin, origin: "https://buddy.example.lazurio.io" },
        { ...app.sameOrigin, origin: "https://evil.example" },
        { ...app.sameOrigin, cookie: "__Secure-lazurio-workspace=forged" },
      ]) {
        const response = await app.send(buddyRoutePaths.persona, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
        });
        expect(response.status).toBe(401);
        await response.body?.cancel();
      }
      const { cookie: _cookie, ...anonymous } = app.valid;
      const unadmitted = await app.send(buddyRoutePaths.read, {
        headers: anonymous,
      });
      expect(unadmitted.status).toBe(401);
      await unadmitted.body?.cancel();
      // Nothing was written by any refused attempt.
      await expect(lstat(personaPath(app.fake.userHome))).rejects.toThrow();
    } finally {
      await app.close();
    }
  },
);

posix(
  "each route takes its method, JSON of its exact fields and no query; Buddy GEN3's sign-in routes are gone",
  async () => {
    const app = await hosted();
    try {
      const status = async (
        path: string,
        init: {
          method?: string;
          headers?: Record<string, string>;
          body?: string;
        },
      ) => {
        const response = await app.send(path, init);
        return { status: response.status, body: await response.json() };
      };
      expect(await status(buddyRoutePaths.persona, {})).toEqual({
        status: 405,
        body: { error: "method-not-allowed" },
      });
      expect(
        await status(buddyRoutePaths.read, {
          method: "POST",
          headers: app.sameOrigin,
          body: "{}",
        }),
      ).toEqual({ status: 405, body: { error: "method-not-allowed" } });
      expect(
        await status(buddyRoutePaths.persona, {
          method: "POST",
          headers: { ...app.sameOrigin, "content-type": "text/plain" },
          body: "{}",
        }),
      ).toEqual({ status: 415, body: { error: "invalid-content-type" } });
      expect(
        await status(buddyRoutePaths.persona, {
          method: "POST",
          headers: app.sameOrigin,
          body: JSON.stringify({ padding: "x".repeat(20 * 1024) }),
        }),
      ).toEqual({ status: 413, body: { error: "body-too-large" } });
      expect(
        await status(buddyRoutePaths.persona, {
          method: "POST",
          headers: app.sameOrigin,
          body: "[]",
        }),
      ).toEqual({ status: 400, body: { error: "invalid-request" } });
      expect(await status(`${buddyRoutePaths.read}?fresh=1`, {})).toEqual({
        status: 400,
        body: { error: "invalid-query" },
      });
      // Buddy GEN3's sign-in routes are no Buddy route any more.
      for (const path of [
        "/api/buddy/sign-in/start",
        "/api/buddy/sign-in/poll",
        "/api/buddy/sign-in/cancel",
        "/api/buddy/sign-out",
      ]) {
        const answer = await app.post(path, {});
        expect(answer.status).toBe(404);
        expect(answer.body.error).not.toBe("buddy-absent");
      }
    } finally {
      await app.close();
    }
  },
);

posix(
  "without Buddy's recorded origin every route answers 404 buddy-absent",
  async () => {
    for (const kind of ["personal", "organization"] as const) {
      const app = await hosted(kind);
      try {
        expect(await app.get(buddyRoutePaths.read)).toEqual({
          status: 404,
          body: { error: "buddy-absent" },
        });
        expect(await app.post(buddyRoutePaths.persona, {})).toEqual({
          status: 404,
          body: { error: "buddy-absent" },
        });
      } finally {
        await app.close();
      }
    }
  },
);

posix(
  "a workstation has no recorded entry: every Buddy route is absent there",
  async () => {
    const parent = await realpath(
      await mkdtemp(join(tmpdir(), "launchpad-buddy-local-")),
    );
    const home = join(parent, "home");
    await mkdir(home, { mode: 0o700 });
    const folder = join(parent, "Lazurio");
    await initializeFolder(folder, {
      os: executionOs(process.platform),
      access: "local",
      purpose: "human",
      locale: "en",
      detail: "concise",
      coordination: "direct",
    });
    const app = await startLaunchpad(
      folder,
      undefined,
      undefined,
      undefined,
      {},
      {
        path: "/usr/bin:/bin",
        home,
        xdg: {},
        platform: process.platform,
        run: async () => ({ exitCode: 1, stdout: "", stderr: "" }),
      },
    );
    try {
      const url = new URL(app.url);
      const token = url.hash.slice(1);
      const read = await fetch(new URL(buddyRoutePaths.read, url.origin), {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(read.status).toBe(404);
      expect(await read.json()).toEqual({ error: "buddy-absent" });
      const save = await fetch(new URL(buddyRoutePaths.persona, url.origin), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          Origin: url.origin,
          "Content-Type": "application/json",
        },
        body: "{}",
      });
      expect(save.status).toBe(404);
      expect(await save.json()).toEqual({ error: "buddy-absent" });
    } finally {
      await app.close();
      await rm(parent, { recursive: true, force: true });
    }
  },
);

/** The journal lines this process writes, for the persona's tests. */
function journal() {
  const lines: string[] = [];
  const spy = spyOn(console, "log").mockImplementation(
    (...values: unknown[]) => {
      lines.push(values.map(String).join(" "));
    },
  );
  return { lines, restore: () => spy.mockRestore() };
}

// ---- His persona (decision F65) --------------------------------------------

/** Ada's persona, as the installer leaves it. */
const persona = {
  buddyName: "Rex",
  address: "ty",
  user: { nominative: "Ada", accusative: "Adu", dative: "Adě" },
} as const;

const fileRevision = async (path: string) =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex");

async function withPersona(home: string) {
  await mkdir(dirname(personaPath(home)), { recursive: true, mode: 0o700 });
  expect((await writePersona(home, persona, null)).kind).toBe("written");
  return fileRevision(personaPath(home));
}

posix(
  "POST /api/buddy/persona: the change written over the revision the page read and confirmed, then applied; GET /api/buddy shows it; the journal names no name, value or revision",
  async () => {
    const lines = journal();
    const app = await hosted();
    try {
      const revision = await withPersona(app.fake.userHome);
      expect((await app.get(buddyRoutePaths.read)).body.persona).toEqual({
        ...persona,
        confirmed: false,
        revision,
        pending: false,
      });
      const saved = await app.post(buddyRoutePaths.persona, {
        buddyName: "Mattyčus",
        address: "vy",
        user: { nominative: "Ada", accusative: "Adu", dative: "Adě" },
        confirm: true,
        revision,
      });
      const written = await fileRevision(personaPath(app.fake.userHome));
      const shown = {
        buddyName: "Mattyčus",
        address: "vy",
        user: { nominative: "Ada", accusative: "Adu", dative: "Adě" },
        confirmed: true,
        revision: written,
        // Hermes is not installed here, so his stored prompts could not be
        // cleared yet: the change stays on its way and is retried.
        pending: true,
      };
      expect(saved).toEqual({
        status: 200,
        body: {
          kind: "persona",
          outcome: "written",
          persona: shown,
          applied: {
            state: "failed",
            reason: "prompts-incomplete",
            restart: "unavailable",
          },
        },
      });
      // F64's apply derived his SOUL.md from it, and owes the refresh.
      expect(await readFile(soulPath(app.fake.userHome), "utf8")).toContain(
        "Mattyčus",
      );
      expect(await promptRefreshMarked(app.fake.userHome)).toBe(true);
      expect((await app.get(buddyRoutePaths.read)).body.persona).toEqual(shown);
      const personaLines = lines.lines
        .filter((line) => line.includes('"buddy-persona"'))
        .map((line) => JSON.parse(line) as Json);
      expect(personaLines).toEqual([
        {
          scope: "buddy-persona",
          operation: "apply",
          outcome: "failed",
          reason: "prompts-incomplete",
        },
        {
          scope: "buddy-persona",
          operation: "save",
          outcome: "written",
          applied: "failed",
        },
      ]);
      const everything = lines.lines.join("\n");
      for (const secret of [
        "Mattyčus",
        "Rex",
        "Ada",
        "Adu",
        "Adě",
        revision,
        written,
      ])
        expect(everything).not.toContain(secret);
    } finally {
      lines.restore();
      await app.close();
    }
  },
);

posix(
  "a change over another revision is 409 persona-changed with the persona as it is now; a member the installer refuses is 400 invalid-<member>; exact fields; nothing written",
  async () => {
    const app = await hosted();
    try {
      const revision = await withPersona(app.fake.userHome);
      const before = await readFile(personaPath(app.fake.userHome), "utf8");
      const change = (overrides: Record<string, unknown>) => ({
        ...persona,
        user: { ...persona.user },
        revision,
        ...overrides,
      });
      expect(
        await app.post(
          buddyRoutePaths.persona,
          change({ buddyName: "Bob", revision: "0".repeat(64) }),
        ),
      ).toEqual({
        status: 409,
        body: {
          kind: "blocked",
          reason: "persona-changed",
          current: { ...persona, confirmed: false, revision, pending: false },
        },
      });
      // A page that read no persona where there is one.
      expect(
        (await app.post(buddyRoutePaths.persona, change({ revision: null })))
          .status,
      ).toBe(409);
      const refusals: [Record<string, unknown>, string][] = [
        [{ buddyName: "" }, "invalid-buddy-name"],
        [{ buddyName: "Rex<script>" }, "invalid-buddy-name"],
        [{ buddyName: 7 }, "invalid-buddy-name"],
        [{ address: "oni" }, "invalid-address"],
        [{ address: null }, "invalid-address"],
        [
          { user: { ...persona.user, nominative: "" } },
          "invalid-user-nominative",
        ],
        [
          { user: { ...persona.user, accusative: "A{d}u" } },
          "invalid-user-accusative",
        ],
        [{ user: { ...persona.user, dative: 3 } }, "invalid-user-dative"],
        [{ user: "Ada" }, "invalid-user"],
        [{ user: { nominative: "Ada" } }, "invalid-user"],
        [{ revision: "abc" }, "invalid-revision"],
        [{ revision: "A".repeat(64) }, "invalid-revision"],
        [{ confirm: "yes" }, "invalid-confirm"],
      ];
      for (const [overrides, error] of refusals)
        expect({
          overrides,
          answer: await app.post(buddyRoutePaths.persona, change(overrides)),
        }).toEqual({ overrides, answer: { status: 400, body: { error } } });
      // Exactly its fields: none missing, none more.
      const { revision: _revision, ...withoutRevision } = change({});
      for (const body of [withoutRevision, change({ tone: "Mluv krátce." })])
        expect(await app.post(buddyRoutePaths.persona, body)).toEqual({
          status: 400,
          body: { error: "invalid-request" },
        });
      expect(await readFile(personaPath(app.fake.userHome), "utf8")).toBe(
        before,
      );
      // A read only: GET on the change is 405.
      const read = await app.send(buddyRoutePaths.persona, {});
      expect(read.status).toBe(405);
      await read.body?.cancel();
    } finally {
      await app.close();
    }
  },
);

// ---- His stored prompts after a release (F64's addendum of 2026-10-25) ----

/** The journal lines of Buddy's persona this process wrote. */
const personaLinesOf = (lines: readonly string[]) =>
  lines
    .filter((line) => line.includes('"buddy-persona"'))
    .map((line) => JSON.parse(line) as Json);

posix(
  "the Launchpad reads Buddy's persona once at its start: a refresh his changed Lazurio layer owes starts F64's apply without any request; nothing owed, or no Buddy in the entry, starts none",
  async () => {
    const lines = journal();
    // A Platform update wrote his new rules while no Launchpad ran.
    const rulesChanged = async (home: string, folder: string) => {
      await withPersona(home);
      await writeFile(
        join(folder, buddyRulesPath),
        "Buddy's rules of the previous release\n",
      );
    };
    try {
      const app = await hosted("buddy", rulesChanged);
      try {
        await app.settled();
        // One apply, F64's: SOUL.md derived, and the refresh it could not
        // finish here (Hermes is not installed) owed and retried.
        expect(personaLinesOf(lines.lines)).toEqual([
          {
            scope: "buddy-persona",
            operation: "apply",
            outcome: "failed",
            reason: "prompts-incomplete",
          },
        ]);
        expect(await readFile(soulPath(app.fake.userHome), "utf8")).toContain(
          "Rex",
        );
        expect(await promptRefreshMarked(app.fake.userHome)).toBe(true);
      } finally {
        await app.close();
      }
      lines.lines.length = 0;
      // Nothing owed: the start applies nothing.
      const quiet = await hosted("buddy", async (home) => {
        await withPersona(home);
      });
      try {
        await quiet.settled();
        expect(personaLinesOf(lines.lines)).toEqual([]);
        await expect(lstat(soulPath(quiet.fake.userHome))).rejects.toThrow();
      } finally {
        await quiet.close();
      }
      // No Buddy in the entry: nothing of his is read, whatever changed.
      const personal = await hosted("personal", rulesChanged);
      try {
        await personal.settled();
        expect(personaLinesOf(lines.lines)).toEqual([]);
        await expect(lstat(soulPath(personal.fake.userHome))).rejects.toThrow();
        expect(await promptRefreshMarked(personal.fake.userHome)).toBe(false);
      } finally {
        await personal.close();
      }
    } finally {
      lines.restore();
    }
  },
);

import { expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { initializeHandoverFolder } from "../src/folder/initialize-folder";
import {
  type MachineBinding,
  parseMachineBinding,
} from "../src/folder/machine-binding";
import { executionOs } from "../src/folder/platform";
import { presetProfile } from "../src/folder/presets";
import { refreshFolder } from "../src/folder/update-profile";
import { parseBoot } from "../src/launchpad/boot";
import { startLaunchpad } from "../src/launchpad/server";
import {
  permitsChatPanel,
  shellDocument,
} from "../src/launchpad/shell-document";
import type { UpdatePill } from "../src/launchpad/update-pill";
import {
  machineContextPath,
  parseMachineContext,
  readMachineContext,
} from "../src/machine/context";
import schema from "../src/machine/lazurio-machine.v1.schema.json";
import { parseShell } from "../src/shell/contract";
import { isProductVersion } from "../src/update/identity";
import {
  binding,
  entries,
  handoverEntry,
  withAudience,
  withChatPanel,
  withSignOut,
} from "./fixtures/machine-bindings";
import organization from "./fixtures/machine-context.json";
import personal from "./fixtures/machine-context-personal.json";
import { freePort } from "./fixtures/ports";

// F36's addendum of 2026-12-23: Machines permits Chat's own left panel as
// `entry.chat_panel` (Machines #2120). The Launchpad says `chatPanel` in its
// shell document only while the handover it reads at that moment carries it;
// the Folder records no copy. Example names only.

const { team: _, ...withoutTeam } = organization.owner;
const work = (entry: object | undefined) => ({
  ...organization,
  owner: withoutTeam,
  ...(entry === undefined ? {} : { entry }),
});
const bytes = (value: unknown) => Buffer.from(JSON.stringify(value));
const parse = (value: unknown) => parseMachineContext(bytes(value));
const notTrue = [false, null, "true", 1, {}, []];

test("the vendored schema carries Machines #2120's entry.chat_panel exactly: true alone, never on a personal VM", () => {
  const { $defs } = schema as unknown as {
    $defs: Record<
      string,
      { properties: Record<string, unknown>; required?: string[] }
    >;
  };
  expect($defs.entry?.properties.chat_panel).toEqual({
    description: expect.any(String),
    const: true,
  });
  expect($defs.entry?.required).not.toContain("chat_panel");

  const input = work(withChatPanel(entries.organization));
  expect(JSON.stringify(parse(input))).toBe(JSON.stringify(input));
  // A document without the member stays valid and gains nothing.
  expect(parse(work(entries.organization)).entry).not.toHaveProperty(
    "chat_panel",
  );
  for (const wrong of notTrue)
    expect(() =>
      parse(work(withChatPanel(entries.organization, wrong))),
    ).toThrow("machine-context-invalid");
  expect(() =>
    parse({ ...personal, entry: withChatPanel(entries.personal) }),
  ).toThrow("machine-context-invalid");
  expect(() =>
    parse({ ...work(entries.organization), chat_panel: true }),
  ).toThrow("machine-context-invalid");
});

test("the binding records no permission, and a recorded one is refused", () => {
  const without = binding(work(entries.organization));
  const permitted = binding(work(withChatPanel(entries.organization)));
  expect({ ...permitted, contextDigest: without.contextDigest }).toEqual(
    without,
  );
  for (const name of ["chatPanel", "chat_panel"])
    expect(() =>
      parseMachineBinding({
        ...without,
        entry: { ...without.entry, [name]: true },
      }),
    ).toThrow();
});

test("only the handover of the Launchpad and Chat the Folder records permits the panel", () => {
  const machine = binding(work(entries.organization));
  const live = parse(work(withChatPanel(entries.organization)));
  expect(permitsChatPanel(machine, live)).toBe(true);
  expect(permitsChatPanel(machine, null)).toBe(false);
  expect(permitsChatPanel(machine, parse(work(undefined)))).toBe(false);
  expect(permitsChatPanel(machine, parse(work(entries.organization)))).toBe(
    false,
  );
  // A Folder that records no Machine, or no entry.
  for (const recorded of [null, binding(work(undefined))])
    expect(permitsChatPanel(recorded as MachineBinding | null, live)).toBe(
      false,
    );
  const other = handoverEntry("other.example.lazurio.io");
  for (const entry of [
    other,
    { ...entries.organization, launchpad: other.launchpad },
    { ...entries.organization, t3code: other.t3code },
  ])
    expect(permitsChatPanel(machine, parse(work(withChatPanel(entry))))).toBe(
      false,
    );
});

test("a newer Lazurio is announced only with the panel, and never to the visitors of a public Environment", () => {
  const input = {
    preset: "hosted-organization-personal",
    machine: binding(work(entries.organization)),
    locale: "en",
    catalog: { kind: "catalog", organizations: [] },
    updateTo: "1.1.0",
  } as const;
  expect(shellDocument(input)).not.toHaveProperty("updateTo");
  expect(shellDocument({ ...input, chatPanel: true }).updateTo).toBe("1.1.0");
  expect(
    shellDocument({ ...input, chatPanel: true, updateTo: null }),
  ).not.toHaveProperty("updateTo");
  // A product's version may be longer than the document takes one: it is left
  // out, and the document stays one.
  for (const [length, announced] of [
    [64, true],
    [65, false],
  ] as const) {
    const updateTo = `1.1.0-${"a".repeat(length - 6)}`;
    expect(isProductVersion(updateTo)).toBe(true);
    const document = shellDocument({ ...input, chatPanel: true, updateTo });
    expect(document.updateTo).toBe(announced ? updateTo : undefined);
    expect(parseShell(document)).toEqual(document);
  }
  const visited = shellDocument({
    ...input,
    chatPanel: true,
    machine: binding(work(withAudience(entries.organization))),
  });
  expect(visited.audience).toBe("public");
  expect(visited).not.toHaveProperty("updateTo");
});

test("a running Launchpad permits the panel exactly while its handover does, on the document and on the page, and changes nothing else", async () => {
  const parent = await realpath(
    await mkdtemp(join(tmpdir(), "panel-permission-")),
  );
  const folder = join(parent, "Lazurio");
  const root = join(parent, "machine");
  const file = join(root, machineContextPath);
  const port = freePort();
  const entry = withSignOut(
    handoverEntry("workspace.example.lazurio.io", port),
  );
  const permitted = work(withChatPanel(entry));
  const write = async (value: unknown) => {
    await rm(file, { force: true });
    await writeFile(file, bytes(value), { mode: 0o644 });
  };
  // What the update's pill says can be updated to, and how often it was asked.
  let offer = async (): Promise<string | null> => null;
  let offered = 0;
  const pill = {
    start: () => {},
    stop: () => {},
    offered: () => {
      offered += 1;
      return offer();
    },
  } as unknown as UpdatePill;
  try {
    await mkdir(dirname(file), { recursive: true, mode: 0o755 });
    await mkdir(folder, { mode: 0o700 });
    await mkdir(join(folder, "organizations"), { mode: 0o755 });
    await mkdir(join(parent, "base", "update"), {
      recursive: true,
      mode: 0o700,
    });
    await write(permitted);
    // The Folder is recorded while the permission is given.
    const preset = "hosted-organization-personal";
    await initializeHandoverFolder(folder, {
      preset,
      machine: binding(permitted),
      profile: presetProfile(preset, executionOs(process.platform)),
    });
    const app = await startLaunchpad(
      folder,
      undefined,
      undefined,
      { base: join(parent, "base"), version: "1.0.0", pill },
      {
        fetcher: async () => new Response("ok"),
        ownerKey: async () => null,
        offlineTailnet: async () => null,
        serverServices: async () => null,
        // The handover as production reads it: custody, schema, parser.
        liveContext: async () =>
          (
            await readMachineContext({
              platform: "linux",
              root,
              custodian: process.getuid?.() ?? 0,
            })
          ).context,
      },
      // Tools of its own: never the host's gh, its speed or its sign-ins.
      {
        path: join(parent, "bin"),
        home: join(parent, "home"),
        platform: process.platform,
        run: async () => ({
          exitCode: 1,
          stdout: "",
          stderr: "You are not logged into any GitHub hosts.",
        }),
      },
    );
    try {
      const read = async (path: string) => {
        const answer = await fetch(`http://127.0.0.1:${port}${path}`, {
          headers: {
            host: "launchpad.workspace.example.lazurio.io",
            cookie: "__Secure-lazurio-workspace=valid",
          },
        });
        expect(answer.status).toBe(200);
        return answer.text();
      };
      const documents = async () => {
        const document = JSON.parse(await read("/.lazurio/shell.json"));
        expect(parseShell(document)).not.toBeNull();
        const boot = /id="lazurio-boot">([^<]*)</.exec(await read("/"))?.[1];
        return {
          document,
          page: parseBoot(boot ?? "")?.shell,
        };
      };
      // The first read starts the background reading of `setup`, which
      // joins the document once it ends: every document is compared whole
      // with one that has it.
      expect((await documents()).document.chatPanel).toBe(true);
      await app.settled();
      const on = await documents();
      expect(on.document.setup).toBeDefined();
      expect(on.document.chatPanel).toBe(true);
      expect(on.page?.chatPanel).toBe(true);
      const { chatPanel: __, ...off } = on.document;
      expect(off.signOut).toBe("/.lazurio/sign-out");
      const isOff = async () => {
        const { document, page } = await documents();
        expect(document).toEqual(off);
        expect(page).not.toBeUndefined();
        expect(page).not.toHaveProperty("chatPanel");
      };
      const isOn = async () => {
        await write(permitted);
        expect((await documents()).document).toEqual(on.document);
      };

      // A newer Lazurio joins the document alone and only while there is one;
      // what cannot be read is not announced and costs nothing.
      offer = async () => "1.1.0";
      expect(await documents()).toEqual({
        ...on,
        document: { ...on.document, updateTo: "1.1.0" },
      });
      offer = async () => {
        throw new Error("unreadable");
      };
      expect((await documents()).document).toEqual(on.document);
      offer = async () => "1.1.0";
      await write(work(entry));
      const asked = offered;
      await isOff();
      expect(offered).toBe(asked);
      offer = async () => null;
      await isOn();

      // Withdrawn: off at the next read, before and after the Folder
      // records the new handover.
      await write(work(entry));
      await isOff();
      await refreshFolder(folder, binding(work(entry)));
      await isOff();
      await isOn();
      for (const wrong of notTrue) {
        await write(work(withChatPanel(entry, wrong)));
        await isOff();
      }
      await isOn();
      // Another target's handover, one without an entry, and one that is
      // not in its owner's sole custody.
      await write(
        work(withChatPanel(handoverEntry("other.example.lazurio.io", port))),
      );
      await isOff();
      await write(work(undefined));
      await isOff();
      await write(permitted);
      await chmod(file, 0o666);
      await isOff();
      await isOn();
      await rm(file);
      await isOff();
      expect(
        await readFile(join(folder, ".lazurio", "preferences.json"), "utf8"),
      ).not.toMatch(/chat_?panel/i);
    } finally {
      await app.close();
    }
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FolderAdoptionError } from "../src/folder/handover-layout";
import {
  initializeFolder,
  initializeHandoverFolder,
} from "../src/folder/initialize-folder";
import { renderManual } from "../src/folder/manual";
import {
  manualPaths,
  type OutputPath,
  outputFile,
  recordedOutputEntries,
  recordedOutputPaths,
} from "../src/folder/outputs";
import { executionOs } from "../src/folder/platform";
import {
  allowedPresets,
  githubIdentity,
  presetProfile,
} from "../src/folder/presets";
import { renderOutputs } from "../src/folder/preview";
import {
  aiSignInRouting,
  buddyChatRouting,
  buddyPublicationRules,
  buddyWindowRouting,
  launchpadRouting,
  networkLine,
  ownSignInIdentity,
  publicationRules,
  questionTool,
  threadsRule,
  visitorsOf,
} from "../src/folder/render";
import { resumeInitialization } from "../src/folder/resume-initialization";
import { updateProfile } from "../src/folder/update-profile";
import { journeys } from "./fixtures/journeys";
import {
  assignments,
  binding,
  bindings,
  entries,
  personalRelationships,
  personalWithEntry,
  withBuddy,
  workRelationships,
} from "./fixtures/machine-bindings";
import organization from "./fixtures/machine-context.json";
import personal from "./fixtures/machine-context-personal.json";
import { runChild } from "./fixtures/run-child";
import { tryBinding } from "./fixtures/try-environments";

const os = executionOs(process.platform);

// The manual follows the Folder locale under the same file names. Both
// languages are written paragraph by paragraph side by side, so they have the
// same lines and the same sections; only `this-machine.md`, `working-here.md`
// and `troubleshooting.md` differ between presets. Review the snapshots when the
// wording changes deliberately.
test("the manual follows the locale with the same structure in both languages and names no legacy source", () => {
  for (const journey of journeys) {
    const render = (locale: "cs" | "en") =>
      renderManual({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      });
    const cs = render("cs");
    const en = render("en");
    expect(Object.keys(cs)).toEqual(Object.keys(en));
    for (const path of manualPaths) {
      for (const text of [cs[path], en[path]]) {
        expect(text).not.toContain("undefined");
        expect(text.endsWith("\n")).toBe(true);
      }
      expect(cs[path]).not.toEqual(en[path]);
      const lines = { cs: cs[path].split("\n"), en: en[path].split("\n") };
      expect(lines.cs.length).toBe(lines.en.length);
      expect(lines.cs.map((line) => /^#+ /.exec(line)?.[0] ?? "")).toEqual(
        lines.en.map((line) => /^#+ /.exec(line)?.[0] ?? ""),
      );
    }
    expect(cs["manual/lazurio.md"]).toContain("## Co je Lazurio");
    expect(en["manual/lazurio.md"]).toContain("## What Lazurio is");
  }
  // The Platform manual is the authority for an agent on the Machine; it never
  // points at the retired root repository (decision F14).
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      });
      for (const path of recordedOutputPaths(outputs))
        expect(outputs[path]).not.toMatch(/HumanAndMachines\/Lazurio/);
    }
});

test("device admission and desktop handoff distinguish personal and Organization paths", () => {
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      });
      const manual = outputs["manual/this-machine.md"];
      expect(manual).toContain("Headscale");
      expect(manual).toContain("Conglomerate Host");
      expect(manual).not.toContain(
        "In the Organization overview check both computers",
      );
      expect(manual).not.toContain(
        "V Přehledu Organizace zkontroluj oba počítače",
      );
      // Who approves a device for a Personal Environment: in a Conglomerate
      // today the host owner's reviewed change, as the target the
      // Organization Admin (decision 0245); in Lazurio's personal tailnet the
      // person, as the target (decision 0246). No Personal Environment is
      // without a tailnet.
      expect(manual).toContain(
        locale === "cs"
          ? "cílově ho schvaluje Admin Organizace jako každé zařízení (decision 0245)"
          : "as the target, the Organization Admin approves it like any device (decision 0245)",
      );
      expect(manual).toContain(
        locale === "cs"
          ? "V osobním tailnetu Lazuria si zařízení cílově schvaluje jeho uživatel sám (decision 0246)"
          : "In Lazurio's personal tailnet, as the target, its user approves their own devices (decision 0246)",
      );
      expect(manual).not.toContain(
        locale === "cs"
          ? "Osobní Prostředí bez tailnetu a SSH"
          : "A personal Environment without tailnet or SSH",
      );
      if (journey.machine !== null) {
        expect(manual).toContain(
          locale === "cs"
            ? "prostě názvem Organizace"
            : "simply be named after the Organization",
        );
        expect(manual).toContain("ChatGPT Desktop");
        expect(outputs["AGENTS.md"]).toContain(
          locale === "cs"
            ? "Připojení počítače a projektu v ChatGPT Desktopu"
            : "Connecting a computer and a ChatGPT Desktop project",
        );
      }
    }
});

// The hosted rules of base-instructions-4: SSH only by tailnet hostname with a
// pinned key, updates by the Machines pin, content sync not in the product.
test("hosted presets carry the SSH and update rules; a workstation keeps its own update path", () => {
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      });
      const hosted = journey.machine !== null;
      const machine = outputs["manual/this-machine.md"];
      const troubleshooting = outputs["manual/troubleshooting.md"];
      expect(outputs["AGENTS.md"].includes("`100.64.0.x`")).toBe(hosted);
      for (const rule of [
        'HostKeyAlias="$PEER"',
        "known_hosts_lazurio",
        "CurrentTailnet.Name",
        "StrictHostKeyChecking=yes",
        "ssh-keyscan",
      ])
        expect(machine.includes(rule)).toBe(hosted);
      expect(
        troubleshooting.includes(
          locale === "cs"
            ? "Verzi Lazuria na tomhle Environmentu vlastní uživatel."
            : "The user owns the version of Lazurio in this Environment.",
        ),
      ).toBe(hosted);
      // Only the workstation, which may run the supervised unit, names the
      // result after the switch; both say there is no way back.
      expect(troubleshooting.includes("`activation-unhealthy`")).toBe(!hosted);
      expect(
        troubleshooting.includes(
          locale === "cs"
            ? "Cesta zpět neexistuje: Lazurio se nikdy nevrací na dřívější verzi."
            : "There is no way back: Lazurio never returns to an earlier version.",
        ),
      ).toBe(true);
      expect(
        outputs["manual/working-here.md"].includes(
          locale === "cs"
            ? "## Organizace a její manifest"
            : "## The Organization and its manifest",
        ),
      ).toBe(journey.preset !== "hosted-personal");
    }
});

// There is no program rollback (proposed decision F21, recovery-mode
// shaping): no generated text may offer a command, unit or retained version
// that returns to an earlier version, in any preset or locale.
test("no generated output mentions a rollback command or a way back to an earlier version", () => {
  const rollback = [
    /update rollback/i,
    /rollback/i,
    /lazurio-rollback/i,
    /--auto\b/,
    /previous version/i,
    /předchozí verzi/i,
    /\bvrátí? (na|se na)/i,
  ];
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      });
      for (const path of recordedOutputPaths(outputs))
        for (const pattern of rollback)
          expect([
            journey.preset,
            path,
            locale,
            outputs[path]?.match(pattern)?.[0] ?? null,
          ]).toEqual([journey.preset, path, locale, null]);
    }
});

// The Operator owns the version of Lazurio and updates it with the one
// updater, on a hosted Machine too; the provider's pin is a minimum (decision
// F17 addendum 2026-09-28). Since the addendum of 2026-10-02 the agent runs the
// update itself, in the background at the start of every piece of work, on
// every preset. No generated text may still forbid the update, wait for the
// Operator to ask for it or hand the version to the pin. Since the addendum of
// 2026-10-30 the update refreshes the Folder itself: every text says so, none
// still has the agent run the refresh after an update, and every text names
// the refresh to run once a blocked one is resolved.
test("no generated output forbids lazurio update or gives the product version to the pin", () => {
  const forbidding = [
    /(do not|don't|never) run `lazurio (update|install)/i,
    /nespouštěj[^.\n]*`lazurio (update|install)/i,
    /owned by the Machines operator's pin/i,
    /pin selects the product release/i,
    /updated by the Machines operator through the pinned release/i,
    /the Machines operator updates the pin/i,
    /vlastní pin provozovatele Machines/i,
    /vybírá release produktu pin/i,
    /pin aktualizuje provozovatel Machines/i,
    /aktualizuje provozovatel Machines \(Machines operator\) přes pinnutý release/i,
    /only when they ask for it/i,
    /jen když o to požádá/i,
    /not on your own initiative/i,
    /ne z vlastní iniciativy/i,
  ];
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      });
      for (const [path, text] of recordedOutputEntries(outputs))
        for (const pattern of forbidding)
          expect([path, locale, pattern.test(text)]).toEqual([
            path,
            locale,
            false,
          ]);
      const hosted = journey.machine !== null;
      const troubleshooting = outputs["manual/troubleshooting.md"];
      // The update refreshes the Folder itself, on every preset.
      expect(troubleshooting).toMatch(
        locale === "cs"
          ? /`lazurio update[^`]*` po aktualizaci sám obnoví generované soubory/
          : /After an update, `lazurio update[^`]*` itself refreshes/,
      );
      expect(troubleshooting).toContain(
        locale === "cs"
          ? "uživatele o obnovu nežádáš"
          : "never ask the user to refresh anything",
      );
      // A blocked refresh: named for the agent, resolved with the user's
      // consent, then the refresh with its real command.
      expect(troubleshooting).toContain("`folderRefresh`");
      expect(troubleshooting).toContain(
        hosted
          ? "`lazurio machine folder-refresh`"
          : "`lazurio update --folder <Folder>`",
      );
      for (const [path, text] of recordedOutputEntries(outputs))
        for (const stale of [
          /Folder refresh needed/,
          /run it as part of the same update/,
          /spusť ho jako součást téže aktualizace/,
        ])
          expect([path, locale, stale.test(text)]).toEqual([
            path,
            locale,
            false,
          ]);
    }
});

// From a personal VM the peers are named neutrally from the record: the
// handover says what Headscale lets this Machine reach, not whose a peer is,
// so nothing calls a peer the owner's and every use needs the Operator's
// confirmation.
const peer = (
  name: string,
  kind: string,
  zone: string | null,
  organization: string | null,
  direction: string,
) => ({
  name,
  kind,
  zone,
  organization,
  ssh: { host: `${name}.tailnet.example.invalid`, user: null, direction },
  https: [],
});
test("a personal VM names reachable peers neutrally from the record and requires the Operator's confirmation", () => {
  const profile = presetProfile("hosted-personal", "linux");
  const render = (machine: typeof bindings.personal, locale = profile) =>
    renderManual({ preset: "hosted-personal", machine, profile: locale })[
      "manual/this-machine.md"
    ];
  const section = (text: string) =>
    text.slice(text.indexOf("## From this personal Remote Environment"));
  const related = section(render(bindings.personalRelated));
  expect(related).toContain(
    "Peers this Environment may reach over SSH, exactly as the handover records them:",
  );
  expect(related).toContain(
    "- `example-workspace` (work Remote Environment, work zone, Organization `example`): SSH from here to `example-workspace.tailnet.example.invalid` as `operator`; HTTPS `launchpad.example-workspace.example.lazurio.io`.",
  );
  expect(related).toContain(
    "- `example-laptop` (client device, personal zone): SSH both ways with `example-laptop.tailnet.example.invalid`; no HTTPS.",
  );
  expect(related).toContain(
    "confirm with the user that it is theirs or assigned to them",
  );
  expect(related).not.toMatch(/owner's (work VM|device)/i);
  expect(render(bindings.personalRelated)).toMatchSnapshot();

  // No relationships in the handover: nothing is guessed.
  expect(section(render(bindings.personal))).toContain(
    "The handover records no other peer this Environment may reach over SSH; do not look for one beyond the managed routes, tell the user.",
  );
  // Managed routes are distinguished from the handover's peers: an
  // Environment with one is assigned and used without confirmation, also
  // when the handover lists no peer (review of #826).
  expect(section(render(bindings.personal))).toContain(
    "an Environment with a managed route is assigned to the user and you do not confirm it; use it even when the handover lists no such peer.",
  );

  // A work VM of a foreign zone, peers of an unknown zone and a client device
  // outside the personal zone are listed exactly as recorded, never as the
  // Operator's; an inbound-only peer is not reachable from here.
  const mixed = section(
    render(
      binding({
        ...personal,
        relationships: {
          zone: "personal",
          peers: [
            peer("example-phone", "client-device", "personal", null, "inbound"),
            peer("foreign-vm", "workspace-vm", "personal", "other", "outbound"),
            peer("unknown-vm", "workspace-vm", null, null, "outbound"),
            peer("unzoned-device", "client-device", null, null, "both"),
            peer("work-laptop", "client-device", "work", "other", "outbound"),
          ],
        },
      }),
    ),
  );
  expect(mixed).not.toContain("example-phone");
  expect(mixed).toContain(
    "- `foreign-vm` (work Remote Environment, personal zone, Organization `other`): SSH from here to `foreign-vm.tailnet.example.invalid`; no HTTPS.",
  );
  expect(mixed).toContain(
    "- `unknown-vm` (work Remote Environment): SSH from here to `unknown-vm.tailnet.example.invalid`; no HTTPS.",
  );
  expect(mixed).toContain(
    "- `unzoned-device` (client device): SSH both ways with `unzoned-device.tailnet.example.invalid`; no HTTPS.",
  );
  expect(mixed).toContain(
    "- `work-laptop` (client device, work zone, Organization `other`): SSH from here to `work-laptop.tailnet.example.invalid`; no HTTPS.",
  );
  expect(mixed).toContain(
    "confirm with the user that it is theirs or assigned to them",
  );
  expect(mixed).not.toMatch(/owner's (work VM|device)/i);

  for (const preset of [
    "hosted-organization-personal",
    "hosted-organization-team",
  ] as const)
    expect(
      renderManual({
        preset,
        machine: bindings.related,
        profile: presetProfile(preset, "linux"),
      })["manual/this-machine.md"],
    ).not.toContain("## From this personal Remote Environment");

  // The same guidance in Czech.
  const cs = render(
    bindings.personalRelated,
    presetProfile("hosted-personal", "linux", { locale: "cs" }),
  );
  expect(cs).toContain("## Z tohohle osobního Remote Environmentu");
  expect(cs).toContain(
    "potvrď s uživatelem, že je jeho nebo že je přiřazený jemu",
  );
  expect(
    cs.slice(cs.indexOf("## Z tohohle osobního Remote Environmentu")),
  ).not.toContain("Ownerov");
  expect(cs).toMatchSnapshot();
});

// The SSH example is runnable shell, with the host-key pin always present.
test("the SSH example is a runnable command with a mandatory host-key pin", async () => {
  for (const locale of ["cs", "en"] as const) {
    const machine = renderManual({
      preset: "hosted-personal",
      machine: bindings.personalRelated,
      profile: presetProfile("hosted-personal", "linux", { locale }),
    })["manual/this-machine.md"];
    const [block = ""] = machine
      .slice(machine.indexOf("  ```sh\n") + 8)
      .split("  ```");
    const script = block
      .split("\n")
      .map((line) => line.replace(/^ {2}/, ""))
      .join("\n");
    expect(script).toContain(
      'ssh -o HostKeyAlias="$PEER" -o UserKnownHostsFile="$HOME/.ssh/known_hosts_lazurio" -o StrictHostKeyChecking=yes "$TARGET"',
    );
    const parsed = await runChild(["sh", "-n", "-c", script]);
    expect(parsed.exitCode).toBe(0);
  }
});

for (const journey of journeys.filter((entry) => entry.os !== "windows"))
  test(`rendered manual/this-machine.md snapshot: ${journey.preset}`, () => {
    expect(
      renderManual({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os),
      })["manual/this-machine.md"],
    ).toMatchSnapshot();
  });

for (const path of manualPaths.filter((p) => p !== "manual/this-machine.md"))
  test(`rendered ${path} snapshot`, () => {
    expect(
      renderManual({
        preset: "local",
        machine: null,
        profile: presetProfile("local", "linux"),
      })[path],
    ).toMatchSnapshot();
    expect(
      renderManual({
        preset: "local",
        machine: null,
        profile: presetProfile("local", "linux", { locale: "cs" }),
      })[path],
    ).toMatchSnapshot();
  });

// troubleshooting.md on a hosted Machine: updates by the Machines pin.
for (const journey of journeys.filter((entry) => entry.machine !== null))
  for (const locale of ["cs", "en"] as const)
    test(`rendered manual/troubleshooting.md snapshot: ${journey.preset} / ${locale}`, () => {
      expect(
        renderManual({
          preset: journey.preset,
          machine: journey.machine,
          profile: presetProfile(journey.preset, journey.os, { locale }),
        })["manual/troubleshooting.md"],
      ).toMatchSnapshot();
    });

test("this-machine.md renders relationships only when the binding carries them", () => {
  const profile = presetProfile("hosted-organization-personal", "linux");
  const plain = renderManual({
    preset: "hosted-organization-personal",
    machine: bindings.organization,
    profile,
  })["manual/this-machine.md"];
  expect(plain).not.toContain("## Relationships");
  const related = renderManual({
    preset: "hosted-organization-personal",
    machine: bindings.related,
    profile,
  })["manual/this-machine.md"];
  expect(related).toContain("## Relationships");
  expect(related).toContain("this Environment is in the work zone");
  expect(related).toContain(
    "- `example-laptop` (client device, personal zone): SSH to this Environment from `example-laptop.tailnet.example.invalid`; no HTTPS.",
  );
  expect(related).toContain(
    "- `example-gateway` (Conglomerate Host, Organization `example`): no SSH; HTTPS `auth.example.lazurio.io`.",
  );
  expect(related).toMatchSnapshot();
});

test("this-machine.md renders the assignment exactly as the handover carries it", () => {
  const operator = renderManual({
    preset: "hosted-organization-personal",
    machine: bindings.assignedOperator,
    profile: presetProfile("hosted-organization-personal", "linux"),
  })["manual/this-machine.md"];
  expect(operator).toContain(
    "- Assignment: assigned to user `example` (GitHub id 12345).",
  );
  expect(operator).not.toContain("sample-team");
  expect(operator).toMatchSnapshot();
  const team = renderManual({
    preset: "hosted-organization-team",
    machine: bindings.assignedTeam,
    profile: presetProfile("hosted-organization-team", "linux"),
  })["manual/this-machine.md"];
  expect(team).toContain("- Assignment: shared by the Team.");
  expect(team).toContain("Team `sample-team`");
  expect(team).toMatchSnapshot();
});

test.skipIf(process.platform === "win32")(
  "initialization writes the manual with recorded digests; a hand-edited manual file is refused by name and never overwritten",
  async () => {
    const parent = await realpath(await mkdtemp(join(tmpdir(), "manual-")));
    const folder = join(parent, "Lazurio");
    const profile = presetProfile("local", os);
    try {
      await initializeFolder(folder, profile);
      // The six documents and the hidden marker of the initialization.
      expect((await readdir(join(folder, "manual"))).sort()).toEqual(
        [
          ".lazurio-generated",
          ...manualPaths.map((path) => outputFile(folder, path).name),
        ].sort(),
      );
      const manifest = JSON.parse(
        await readFile(join(folder, ".lazurio", "instructions.json"), "utf8"),
      );
      for (const path of recordedOutputPaths(manifest.outputs))
        expect(manifest.outputs[path]).toBe(
          createHash("sha256")
            .update(await readFile(join(folder, path)))
            .digest("hex"),
        );
      // Idempotent: the same inputs change nothing.
      expect(await updateProfile(folder, 1, { profile })).toEqual({
        kind: "unchanged",
      });
      // The manual follows a locale change, under the same file names.
      expect(
        await updateProfile(folder, 1, {
          profile: { ...profile, locale: "cs" },
        }),
      ).toEqual({ kind: "updated", revision: 2 });
      const roles = await readFile(join(folder, "manual", "roles.md"), "utf8");
      expect(roles.startsWith("# Role\n")).toBe(true);
      expect(await readFile(join(folder, "AGENTS.md"), "utf8")).toContain(
        "## Manuál",
      );
      // An edit is refused with the file's path and preserved.
      await writeFile(
        join(folder, "manual", "roles.md"),
        `${roles}\nMy note\n`,
      );
      expect(await updateProfile(folder, 2, { profile })).toEqual({
        kind: "blocked",
        reason: "drift",
        path: "manual/roles.md",
      });
      expect(await readFile(join(folder, "manual", "roles.md"), "utf8")).toBe(
        `${roles}\nMy note\n`,
      );
      expect(await readdir(join(folder, ".lazurio"))).not.toContain(
        "transaction",
      );
      // A removed file is drift as well; nothing is recreated behind the user.
      await rm(join(folder, "manual", "glossary.md"));
      expect(await updateProfile(folder, 2, { profile })).toEqual({
        kind: "blocked",
        reason: "drift",
        path: "manual/roles.md",
      });
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

test.skipIf(process.platform === "win32")(
  "adoption refuses a foreign manual/ by name, then adopts and resumes with the manual in place",
  async () => {
    const parent = await realpath(
      await mkdtemp(join(tmpdir(), "manual-adopt-")),
    );
    const folder = join(parent, "Lazurio");
    const source = {
      preset: "hosted-organization-personal" as const,
      machine: bindings.organization,
      profile: presetProfile("hosted-organization-personal", os),
    };
    try {
      await mkdir(folder, { mode: 0o700 });
      await mkdir(join(folder, "organizations"), { mode: 0o700 });
      await mkdir(join(folder, "manual"), { mode: 0o700 });
      await writeFile(join(folder, "manual", "notes.md"), "operator notes");
      await expect(initializeHandoverFolder(folder, source)).rejects.toThrow(
        new FolderAdoptionError("foreign-entry", "manual"),
      );
      expect(await readFile(join(folder, "manual", "notes.md"), "utf8")).toBe(
        "operator notes",
      );
      await rm(join(folder, "manual"), { recursive: true });
      await expect(
        initializeHandoverFolder(folder, source, async (step) => {
          if (step === "manual") throw new Error("interrupted");
        }),
      ).rejects.toThrow("interrupted");
      expect(await resumeInitialization(folder)).toEqual({
        kind: "recovered",
        revision: 1,
      });
      expect(await initializeHandoverFolder(folder, source)).toMatchObject({
        kind: "already-adopted",
        revision: 1,
      });
      const machine = await readFile(
        join(folder, "manual", "this-machine.md"),
        "utf8",
      );
      expect(machine).toContain("hosted-organization-personal");
      expect(machine).toContain(`\`${bindings.organization.name}\``);
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  },
);

for (const locale of ["cs", "en"] as const) {
  test(`${locale}: web Chat and verified native clients have separate entry requirements`, () => {
    const cs = locale === "cs";
    for (const machine of [bindings.organizationBrowser, bindings.related]) {
      const output = renderOutputs({
        preset: "hosted-organization-personal",
        machine,
        profile: presetProfile("hosted-organization-personal", "linux", {
          locale,
        }),
      });
      const manual = output["manual/this-machine.md"];
      expect(manual).toContain(
        cs ? "bez ručního párování T3" : "without manual T3 pairing",
      );
      expect(manual).toContain(
        cs ? "jen pokud Lazurio ověřilo" : "only if Lazurio has verified",
      );
      expect(manual).toContain(
        cs
          ? "Páruje se zvlášť přes systémový Tailscale na schváleném zařízení"
          : "It pairs separately over system Tailscale on an approved device",
      );
      expect(manual).toContain(
        cs
          ? "Párovací kód ani připojení k síti"
          : "Neither a pairing code nor network access",
      );
      expect(output["manual/mechanisms.md"]).toContain(
        cs ? "jen vlastní provoz" : "only its own traffic",
      );
    }
  });
}

// How the user sees work in progress (F22 addendum of 2026-10-20): it runs
// beside the stable application, never in its place, and the Environment
// browser shows it where the entry routes one. Without that browser the
// handover decides, never a guess (decision F14 addendum 2026-10-02): only
// ChatGPT Desktop's built-in browser reaches a `localhost` port of the
// Environment, through a tunnel it opens itself and that OpenAI does not
// document; T3 Code and Lazurio MausBot forward nothing. A workstation has no
// such section and opens the preview in its own browser.
test("previews run beside the stable application: in the Environment browser where it is routed, otherwise as the user connects", () => {
  const { team: _, ...owner } = organization.owner;
  const gatewayOnly = binding({
    ...organization,
    owner,
    relationships: {
      zone: "work",
      peers: [
        {
          name: "example-gateway",
          kind: "conglomerate-host",
          zone: null,
          organization: "example",
          ssh: null,
          https: ["auth.example.lazurio.io"],
        },
      ],
    },
  });
  const render = (machine: typeof bindings.related | null) =>
    renderOutputs({
      preset: machine === null ? "local" : "hosted-organization-personal",
      machine,
      profile: presetProfile(
        machine === null ? "local" : "hosted-organization-personal",
        "linux",
      ),
    });
  const withBrowser = render(bindings.organizationBrowser);
  expect(withBrowser["AGENTS.md"]).toContain(
    "- Never run an application in progress in place of the stable one from `main` (its `runtime.url`): run it from the worktree on its own loopback port and show it in a new tab of the Environment browser (`manual/this-machine.md`).",
  );
  expect(withBrowser["manual/this-machine.md"]).toContain(
    "as the point Development preview of the section The Environment browser below describes.",
  );
  expect(withBrowser["manual/this-machine.md"]).not.toContain(
    "open the preview in its built-in browser",
  );

  const overSsh = render(bindings.related);
  expect(overSsh["AGENTS.md"]).toContain(
    "run it from the worktree on its own loopback port; `manual/this-machine.md` says how to show it.",
  );
  // The SSH line about `localhost` is gone: the Environment browser opens it.
  expect(overSsh["AGENTS.md"]).not.toContain("connects here over SSH");
  const machine = overSsh["manual/this-machine.md"];
  for (const sentence of [
    "Per the handover, the user connects here over SSH.",
    "works with you in the clients they prefer, possibly several at once: ChatGPT Desktop (formerly Codex Desktop) over SSH, Lazurio Chat on the web and Lazurio MausBot.",
    "the user may be working in another one meanwhile.",
    // Plan LZD-0025 B9: the client is told per message, never inferred.
    "T3 Code tells you with a `<message_origin>` line at its start. Without it (ChatGPT Desktop, an older T3 Code, a message from an unknown client), never infer the client from this manual or from the user connecting here over SSH, never write it into a record, and ask when something depends on it.",
    "OpenAI does not document this and older versions cannot do it, so check that the page really loaded.",
    "When you run in T3 Code or Lazurio MausBot, no port reaches the user.",
    "- **Starting a preview.** Run work in progress from the worktree beside the stable application",
  ])
    expect(machine).toContain(sentence);
  // The claim the review rejected: forwarding is not a documented fact.
  expect(machine).not.toContain(
    "Codex forwards the port to the operator itself",
  );
  const browserOnly = render(gatewayOnly)["manual/this-machine.md"];
  expect(browserOnly).toContain(
    "the user does not connect here over SSH, so they cannot see `localhost` from here.",
  );
  expect(browserOnly).not.toContain("built-in browser");
  expect(render(bindings.organization)["manual/this-machine.md"]).toContain(
    "The handover does not record where the user connects from.",
  );
  expect(render(null)["AGENTS.md"]).toContain(
    "run it from the worktree on its own loopback port and open it in this computer's browser (`manual/working-here.md`).",
  );
  for (const journey of journeys) {
    const outputs = renderOutputs({
      preset: journey.preset,
      machine: journey.machine,
      profile: presetProfile(journey.preset, journey.os),
    });
    expect(
      outputs["manual/this-machine.md"].includes(
        "## How the user works with you",
      ),
    ).toBe(journey.machine !== null);
    expect(outputs["manual/working-here.md"]).toContain(
      "## Stable applications and development previews",
    );
    // Work in progress never takes the stable application's place.
    for (const text of Object.values(outputs))
      expect(text).not.toContain(
        "Start a module's application in progress (`lazurio module start`)",
      );
  }
});

// A work Environment belongs to the Organization and serves work only; the
// agent says so on a personal request (decision F14 addendum 2026-10-02). A
// personal Remote Environment has no such rule.
test("a work Environment tells the Operator it serves work only", () => {
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const machine = renderManual({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      })["manual/this-machine.md"];
      expect(
        machine.includes(
          locale === "cs" ? "- **Jen pro práci.**" : "- **Work only.**",
        ),
      ).toBe(journey.machine !== null && journey.preset !== "hosted-personal");
    }
});

// A work product that belongs in no repository goes to the Operator's own
// Documents folder of the OS, never into the Folder (Matěj 2026-10-02: a
// standard folder, not an invented one).
test("work products go to the Documents folder of the execution OS", () => {
  for (const journey of journeys) {
    const agents = renderOutputs({
      preset: journey.preset,
      machine: journey.machine,
      profile: presetProfile(journey.preset, journey.os),
    })["AGENTS.md"];
    expect(agents).toContain(
      journey.os === "windows"
        ? "in the Documents folder (`[Environment]::GetFolderPath('MyDocuments')`)"
        : "in `~/Documents/<task>/`",
    );
    expect(agents).toContain(
      "never write anything at the top level of the Folder",
    );
  }
});

// Decision F35: where the Folder records a hosted entry, the Operator reaches
// the Documents folder through the Launchpad's Files page, so agents hand over
// the link `lazurio files link` prints, never a path. Without an entry (a
// workstation, or a Remote Environment whose handover has none yet) no browser
// reaches that page and agents keep giving the full path.
test("with a hosted entry agents hand over the Files link; without one the full path", () => {
  const organizationOrigin = "https://launchpad.workspace.example.lazurio.io";
  const withEntry = [
    [
      "hosted-personal",
      bindings.personalEntry,
      "https://launchpad.example.lazurio.io",
    ],
    [
      "hosted-organization-personal",
      bindings.organizationEntry,
      organizationOrigin,
    ],
    [
      "hosted-organization-team",
      binding({ ...organization, entry: entries.organization }),
      organizationOrigin,
    ],
    [
      "hosted-organization-steward",
      binding({
        ...organization,
        owner: { ...organization.owner, assignment: assignments.automation },
        entry: entries.organization,
      }),
      organizationOrigin,
    ],
  ] as const;
  for (const [preset, machine, origin] of withEntry)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset,
        machine,
        profile: presetProfile(preset, "linux", { locale }),
      });
      const agents = outputs["AGENTS.md"];
      const manual = outputs["manual/this-machine.md"];
      expect(agents).toContain(
        locale === "cs"
          ? "Uživateli místo cesty předej odkaz, který vypíše `lazurio files link <cesta>`: otevře se mu v prohlížeči a soubor stáhne."
          : "Hand the user the link `lazurio files link <path>` prints instead of the path: it opens in their browser and downloads the file.",
      );
      expect(agents).toContain(`\`${origin}/files\``);
      expect(agents).not.toContain(
        locale === "cs" ? "uveď celou cestu" : "give the full path",
      );
      for (const sentence of locale === "cs"
        ? [
            "nikdy cestu `/home/…`",
            `stránce Soubory Launchpadu (\`${origin}/files\`)`,
            "Odkaz není veřejný: otevře ho jen ten, kdo se na tenhle Environment smí přihlásit.",
            "Soubor mimo `~/Documents` a `~/Downloads` nebo se jménem začínajícím tečkou odkaz nemá",
          ]
        : [
            "never a `/home/…` path",
            `Files page (\`${origin}/files\`)`,
            "The link is not public: only someone who may sign in to this Environment opens it.",
            "A file outside `~/Documents` and `~/Downloads`, or with a name that starts with a dot, has no link",
          ])
        expect(manual).toContain(sentence);
      expect(
        manual.includes(
          locale === "cs"
            ? "společná celému Teamu"
            : "shared by the whole Team",
        ),
      ).toBe(preset === "hosted-organization-team");
    }
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      });
      for (const text of Object.values(outputs))
        expect(text).not.toContain("lazurio files link");
      expect(outputs["AGENTS.md"]).toContain(
        locale === "cs" ? "uveď celou cestu" : "give the full path",
      );
    }
});

const panelNavigation = {
  cs: "Když uživatel chce Launchpad, Nástroje nebo Soubory, nebo ho tam posíláš ty, v ChatGPT Desktopu otevři přesnou adresu v panelu vedle chatu, v jiném klientovi pošli odkaz.",
  en: "When the user wants the Launchpad, Tools or Files, or you send them there, open the exact URL in the side panel if you run in ChatGPT Desktop, or send the link in other clients.",
};

for (const locale of ["cs", "en"] as const) {
  for (const preset of [
    "hosted-organization-personal",
    "hosted-organization-sensitive",
  ] as const) {
    test(`${locale} ${preset}: panel navigation requires a request or referral and excludes sensitive steps`, () => {
      const sensitive = preset === "hosted-organization-sensitive";
      const machine = sensitive
        ? binding({
            ...organization,
            owner: { ...organization.owner, assignment: assignments.operator },
            environment: { type: "sensitive" },
            entry: entries.organization,
          })
        : bindings.organizationEntry;
      const outputs = renderOutputs({
        preset,
        machine,
        profile: presetProfile(preset, "linux", { locale }),
      });
      const cs = locale === "cs";
      for (const path of ["AGENTS.md", "manual/this-machine.md"] as const) {
        const route = outputs[path]
          .split("\n")
          .find((line) =>
            line.startsWith(
              cs ? "- Launchpad tohohle" : "- This Environment's Launchpad",
            ),
          );
        expect(route).toContain(panelNavigation[locale]);
        expect(route).toContain(
          cs
            ? (sensitive
                ? "Pro přihlášení a citlivé kroky"
                : "Pro přihlášení, napojení služeb a citlivé kroky") +
                " vždy vynech panel a pošli jen odkaz na Launchpad"
            : (sensitive
                ? "For sign-in or sensitive actions"
                : "For sign-in, service connections or sensitive actions") +
                ", always skip the panel and send only the Launchpad link",
        );
        expect(route).toContain(
          cs
            ? "Uživatel tyto kroky provede na vlastní důvěryhodné stránce mimo panel."
            : "The user completes these steps on their own trusted page outside the panel.",
        );
        expect(route?.includes("/integrations")).toBe(!sensitive);
      }
    });
  }
}

// Decision F19 addendum 2026-10-04: where the Folder records a hosted entry,
// an agent sends the Operator to the Launchpad's Settings → Tools for the
// GitHub sign-in (with the Machine's SSH key) and for Composio, and never asks
// for a password, token or code. A Team Environment has the brokered
// Organization identity and an Automated Environment the persona's account,
// so neither is told to sign a person's GitHub account in. Without an entry no
// browser reaches the Launchpad and nothing points there.
test("with a hosted entry agents send the Operator to the Launchpad for sign-ins and connections", () => {
  const organizationOrigin = "https://launchpad.workspace.example.lazurio.io";
  const withEntry = [
    [
      "hosted-personal",
      bindings.personalEntry,
      "https://launchpad.example.lazurio.io",
      "own",
    ],
    [
      "hosted-organization-personal",
      bindings.organizationEntry,
      organizationOrigin,
      "own",
    ],
    [
      "hosted-organization-team",
      binding({ ...organization, entry: entries.organization }),
      organizationOrigin,
      "brokered",
    ],
    [
      "hosted-organization-steward",
      binding({
        ...organization,
        owner: { ...organization.owner, assignment: assignments.automation },
        entry: entries.organization,
      }),
      organizationOrigin,
      "persona",
    ],
  ] as const;
  for (const [preset, machine, origin, github] of withEntry)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset,
        machine,
        profile: presetProfile(preset, "linux", { locale }),
      });
      const cs = locale === "cs";
      const tools = `\`${origin}/settings/tools\``;
      for (const text of [
        outputs["AGENTS.md"],
        outputs["manual/this-machine.md"],
      ]) {
        expect(text).toContain(
          cs
            ? `- Launchpad tohohle Environmentu (uživatelům mu říkej Lazurio; „Lazurio“ i „Launchpad“ od uživatele znamená tuhle stránku) je na \`${origin}\` (Nástroje ${tools}, Soubory \`${origin}/files\`, Integrace \`${origin}/integrations\`): uživatel v něm otevírá aplikace, Soubory, Integrace a Nastavení (ozubené kolo vedle názvu Environmentu).`
            : `- This Environment's Launchpad (call it Lazurio towards users; „Lazurio“ and „Launchpad“ from the user both mean this page) is at \`${origin}\` (Tools ${tools}, Files \`${origin}/files\`, Integrations \`${origin}/integrations\`): there the user opens applications, Files, Integrations and Settings (the gear beside the Environment's name).`,
        );
        expect(text).toContain(panelNavigation[locale]);
        expect(text).toContain(
          cs
            ? "Pro přihlášení, napojení služeb a citlivé kroky vždy vynech panel a pošli jen odkaz na Launchpad" +
                (github === "brokered" ? "" : " (AI v Začínáme)") +
                ". Uživatel tyto kroky provede na vlastní důvěryhodné stránce mimo panel. O heslo, token ani kód nežádej."
            : "For sign-in, service connections or sensitive actions, always skip the panel and send only the Launchpad link" +
                (github === "brokered" ? "" : " (AI in Začínáme)") +
                ". The user completes these steps on their own trusted page outside the panel. Never ask for a password, token or code.",
        );
        expect(text).toContain(
          cs
            ? "jinou neskládej a nikdy místo nich nedávej `localhost` ani `127.0.0.1`"
            : "Use only these handover URLs. Never invent one or substitute `localhost` or `127.0.0.1`",
        );
        // An app is connected on its Integrace card, by the person (decision
        // F42): the routing names the page, and the agent no longer walks
        // them through Composio's setup.
        expect(text).not.toContain(
          cs
            ? "Když tu Composio zapnuté není"
            : "When Composio is not enabled here",
        );
        expect(text).not.toContain(
          cs
            ? "Aplikace jako Outlook, Teams nebo kalendář"
            : "applications such as Outlook, Teams or a calendar",
        );
        const ownSignIn = cs
          ? `otevři uživateli ${tools} jako výše. U gh klikne na Přihlásit, případně Propojit SSH klíč, a jednorázový kód zadá na github.com; sám ho nepřihlašuj.`
          : `open ${tools} for the user as above. On gh they click Sign in, or Link SSH key, and enter the one-time code on github.com; do not sign them in yourself.`;
        const brokered = cs
          ? "- GitHub: tady jednáš jako brokerovaná identita Organizace (Lazurio for GitHub) a osobní účet GitHubu se sem nepřihlašuje."
          : "- GitHub: here you act as the brokered Organization identity (Lazurio for GitHub), and no personal GitHub account is signed in here.";
        expect(text.includes(ownSignIn)).toBe(github === "own");
        expect(text.includes(brokered)).toBe(github === "brokered");
        expect(
          text.includes(
            cs
              ? "Bez toho nejsou dostupné repozitáře ani aplikace Organizace; po přihlášení aktualizuj checkouty Organizace a modulů (`git pull --ff-only`) a moduly z manifestu Organizace, které tu chybějí a k nimž má uživatel přístup, naklonuj na jejich deklarované místo podle `manual/troubleshooting.md`."
              : "Without it the Organization's repositories and applications are unavailable; after the sign-in, update the checkouts of the Organization and its modules (`git pull --ff-only`) and clone the modules of the Organization's manifest that are missing here and that the user can access into their declared places as `manual/troubleshooting.md` describes.",
          ),
        ).toBe(github === "own" && preset !== "hosted-personal");
      }
    }
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      });
      for (const text of Object.values(outputs)) {
        expect(text).not.toContain("/settings/tools");
        expect(text).not.toContain("/integrations/app/");
      }
    }
});

// Where the user finds Buddy GEN4 (plan LZD-0033): where the binding says
// this Osobní Prostředí has moved to him (`buddyFolder`), AGENTS.md and the
// manual say, right after the Launchpad's lines, that he is in a window in
// this Environment's Lazurio opened from the figure, with no address of his
// own, and agents never write to him (root decision 0210). Buddy GEN3's
// address (`buddyOrigin`, decision F60) is no longer named anywhere, and an
// Environment not moved yet gets no line about the window.
test("where the binding names Buddy GEN4, agents point the user to his window in Lazurio and never write to him; no file names Buddy GEN3's address", () => {
  const gen4 = binding({
    ...personal,
    relationships: personalRelationships,
    entry: {
      ...entries.personal,
      buddy: {
        generation: 4,
        folder: "/home/operator/Buddy",
        profile: "buddy",
      },
    },
  });
  expect(gen4.entry?.buddyFolder).toBe("/home/operator/Buddy");
  const window = {
    cs: "- Buddy je v okně v Lazuriu tohoto Prostředí",
    en: "- Buddy is in a window in this Environment's Lazurio",
  } as const;
  // The rule that agents never message Buddy stays beside it (root decision
  // 0210, its night addendum of 2026-10-20, point 4).
  const noChannel = {
    cs: "nehledáš cestu, jak mu poslat zprávu nebo ho upozornit",
    en: "do not look for a way to send Buddy a message or notify Buddy",
  } as const;
  for (const locale of ["cs", "en"] as const) {
    const outputs = renderOutputs({
      preset: "hosted-personal",
      machine: gen4,
      profile: presetProfile("hosted-personal", "linux", { locale }),
    });
    for (const path of ["AGENTS.md", "manual/this-machine.md"] as const) {
      const lines = outputs[path].split("\n");
      const naming = lines.filter((line) => line.startsWith(window[locale]));
      expect(naming).toEqual([buddyWindowRouting[locale]]);
      const [line = ""] = naming;
      expect(line).toContain(
        locale === "cs"
          ? "postavička vpravo dole"
          : "the figure at the bottom right",
      );
      expect(line).toContain(
        locale === "cs" ? "Vlastní adresu nemá" : "no address of its own",
      );
      // Right after the Launchpad's lines: the Launchpad, its GitHub line on
      // the person's own sign-in and, in the manual, where AI signs in.
      const at = lines.indexOf(line);
      const ai = path === "manual/this-machine.md" ? 1 : 0;
      expect(lines[at - 2 - ai]).toStartWith(
        locale === "cs"
          ? "- Launchpad tohohle Environmentu (uživatelům mu říkej Lazurio;"
          : "- This Environment's Launchpad (call it Lazurio towards users;",
      );
      expect(lines[at - 1 - ai]).toStartWith("- GitHub: ");
      if (ai === 1) expect(lines[at - 1]).toStartWith("- AI (");
    }
    expect(outputs["AGENTS.md"]).toContain(noChannel[locale]);
    expect(outputs["AGENTS.md"]).toContain("`~/Buddy`");
  }
  // An Environment not moved to Buddy GEN4 keeps Buddy GEN3's chat routing
  // (decision F14's addendum of 2026-10-26) until its move (plan LZD-0033
  // R9): one line with his recorded address in AGENTS.md and the manual, and
  // no line about the window.
  const gen3 = [
    personalWithEntry(20000, false, false, true),
    personalWithEntry(20000, true, true, true),
    binding({
      ...personal,
      relationships: personalRelationships,
      entry: withBuddy(entries.personal),
    }),
  ];
  const origin = "https://buddy.example.lazurio.io";
  for (const machine of gen3) {
    expect(machine.entry?.buddyOrigin).toBe(origin);
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset: "hosted-personal",
        machine,
        profile: presetProfile("hosted-personal", "linux", { locale }),
      });
      for (const path of ["AGENTS.md", "manual/this-machine.md"] as const) {
        const lines = outputs[path].split("\n");
        expect(lines.filter((line) => line.includes(origin))).toEqual([
          buddyChatRouting(origin)[locale],
        ]);
      }
      for (const text of Object.values(outputs))
        expect(text).not.toContain(window[locale]);
    }
  }
  // Buddy GEN4 and every Environment without Buddy name no Buddy GEN3 address.
  const without = [
    { preset: "hosted-personal" as const, machine: gen4, os: "linux" as const },
    ...allowedPresets(tryBinding()).map((preset) => ({
      preset,
      machine: tryBinding(),
      os: "linux" as const,
    })),
    ...journeys,
  ];
  for (const { preset, machine, os } of without)
    for (const locale of ["cs", "en"] as const) {
      if (
        machine?.entry?.buddyOrigin !== undefined &&
        machine.entry.buddyFolder === undefined
      )
        continue;
      const outputs = renderOutputs({
        preset,
        machine,
        profile: presetProfile(preset, os, { locale }),
      });
      for (const text of Object.values(outputs)) {
        expect(text).not.toContain("- Chat s Buddym, jeho konverzace");
        expect(text).not.toContain("- Buddy's chat, his conversation");
        if (machine?.entry?.buddyFolder === undefined)
          expect(text).not.toContain(window[locale]);
      }
    }
});

// Decision F19 addendum 2026-10-04: the agent clones a missing module of the
// Organization's manifest after the GitHub sign-in. That is the one named
// exception to the rule on clones, in working-here and in the current
// checkouts section alike, with its checks of access, destination and remote,
// so the two never contradict each other. A personal Remote Environment mounts
// no Organization and has neither.
test("a missing module of the manifest is the one exception to the rule on clones, with its checks", () => {
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      });
      const cs = locale === "cs";
      const organizations = journey.preset !== "hosted-personal";
      expect(
        outputs["manual/working-here.md"].includes(
          cs
            ? "Jedinou výjimkou je modul deklarovaný v manifestu Organizace, který tu chybí: ten naklonuj na jeho deklarované místo. Ten i jiný vnořený repozitář, který už tu leží, řeš podle oddílu o aktuálních checkoutech v `manual/troubleshooting.md`."
            : "The one exception is a module declared in the Organization's manifest that is missing here: clone that one into its declared place. Handle it, and any other nested repository you find here, as the section on current checkouts in `manual/troubleshooting.md` describes.",
        ),
      ).toBe(organizations);
      const troubleshooting = outputs["manual/troubleshooting.md"];
      for (const sentence of cs
        ? [
            "je jedinou výjimkou z pravidla o klonech: je to namountovaný modul, ne vnořený klon.",
            "jen když uživatel k jeho repozitáři živě má přístup (`gh repo view <vlastník>/<repozitář>`) a cílová složka neexistuje nebo je prázdná.",
            "Po klonu ověř, že `git remote get-url origin` je deklarovaný repozitář a checkout stojí na jeho výchozí branchi.",
            "která není modulem z manifestu Organizace",
          ]
        : [
            "is the one exception to the rule on clones: it is a mounted module, not a nested clone.",
            "only when the user has live access to its repository (`gh repo view <owner>/<repository>`) and the destination does not exist or is empty.",
            "After the clone, verify that `git remote get-url origin` is the declared repository and that the checkout is on its default branch.",
            "that is not a module of the Organization's manifest",
          ])
        expect(troubleshooting.includes(sentence)).toBe(organizations);
    }
});

// Decision F17 addendum 2026-10-04: the Operator's request to update is the
// consent for the tools, and above all the agent pulls every Organization and
// module; a personal Remote Environment mounts none, so it updates only
// Lazurio and the tools. Chats are deleted and archived by the Operator in
// their client; the agent never deletes session files.
test("an update the Operator asks for updates the tools and pulls every module; chats are the Operator's to delete", () => {
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      });
      const cs = locale === "cs";
      const agents = outputs["AGENTS.md"];
      const troubleshooting = outputs["manual/troubleshooting.md"];
      // AGENTS.md keeps the rule: the request is the consent, and the steps
      // are in the manual (#758).
      expect(agents).toContain(
        cs
          ? "jeho žádost o aktualizaci (třeba „Aktualizuj“) je souhlas pro Lazurio"
          : "their request to update (for example „Aktualizuj“) is that consent for Lazurio",
      );
      expect(agents).toContain(
        cs
          ? "Postup a co pak uživateli říct je v `manual/troubleshooting.md`"
          : "The procedure and what to tell the user afterwards are in `manual/troubleshooting.md`",
      );
      expect(troubleshooting).toContain(
        cs
          ? "Když tě uživatel požádá o aktualizaci (třeba „Aktualizuj“), je to souhlas: spusť `lazurio update`"
          : "When the user asks for an update (for example „Aktualizuj“), that is the consent: run `lazurio update`",
      );
      expect(
        troubleshooting.includes(
          cs
            ? "a hlavně stáhni změny všech Organizací a modulů"
            : "and above all pull the changes of every Organization and module",
        ),
      ).toBe(journey.preset !== "hosted-personal");
      expect(
        agents.includes(
          cs
            ? "všem jeho uživatelům na chvíli restartuje Lazurio (Launchpad)"
            : "an update restarts Lazurio (the Launchpad) for all its users for a moment",
        ),
      ).toBe(journey.preset === "hosted-organization-team");
      for (const text of Object.values(outputs))
        expect(text).not.toMatch(
          /Vzdálený chat zatím nejde|A remote chat cannot be deleted/,
        );
    }
});

// People asked how to delete a thread. ChatGPT Desktop offers "Permanently
// delete" in a thread's menu only in Codex mode; in ChatGPT mode the menu only
// archives (observed in the Windows app 2026-10-09, F14 addendum). The chats
// bullet of a Remote Environment says so in both languages, in the personal
// and the Organization variant, unless the handover rules ChatGPT Desktop out;
// a workstation has no such section.
test("the chats bullet tells how to delete a thread in ChatGPT Desktop: only in Codex mode", () => {
  const note = {
    cs: " V ChatGPT Desktopu je v nabídce vlákna (pravé tlačítko na vláknu v postranním panelu) trvalé smazání (Permanently delete) jen v režimu Codex (přepínač vlevo nahoře); v režimu ChatGPT je tam jen archivace (Archive). Když se uživatel ptá, jak vlákno smazat, řekni mu to.",
    en: " In ChatGPT Desktop, a thread's menu (right-click the thread in the sidebar) offers Permanently delete only in Codex mode (the switcher at the top left); in ChatGPT mode it offers only Archive. When someone asks how to delete a thread, tell them.",
  } as const;
  const chats = (
    preset: (typeof journeys)[number]["preset"],
    machine: typeof bindings.related | null,
    locale: "cs" | "en",
    os: (typeof journeys)[number]["os"] = "linux",
  ) => {
    const text = renderManual({
      preset,
      machine,
      profile: presetProfile(preset, os, { locale }),
    })["manual/this-machine.md"];
    return {
      text,
      line: text
        .split("\n")
        .find((line) =>
          line.startsWith(locale === "cs" ? "- **Chaty.**" : "- **Chats.**"),
        ),
    };
  };
  for (const locale of ["cs", "en"] as const) {
    for (const journey of journeys) {
      const { text, line } = chats(
        journey.preset,
        journey.machine,
        locale,
        journey.os,
      );
      if (journey.machine === null) {
        expect(text).not.toContain(note[locale].trim());
        continue;
      }
      expect([journey.preset, locale, line?.endsWith(note[locale])]).toEqual([
        journey.preset,
        locale,
        true,
      ]);
    }
    // The handover records that the Operator connects over SSH.
    expect(
      chats("hosted-organization-personal", bindings.related, locale).line,
    ).toEndWith(note[locale]);
    // The handover records no SSH from the Operator: no ChatGPT Desktop here.
    const { team: _, ...owner } = organization.owner;
    const withoutSsh = binding({
      ...organization,
      owner,
      relationships: {
        zone: "work",
        peers: workRelationships.peers.filter((peer) => peer.ssh === null),
      },
    });
    const { text, line } = chats(
      "hosted-organization-personal",
      withoutSsh,
      locale,
    );
    expect(line).toBeDefined();
    expect(text).not.toContain(note[locale].trim());
  }
});

// Decision F29 addendum (issue #173): doctor's `app-server-outdated` means
// ChatGPT Desktop still talks to an app-server it started outside the unit.
// Replacing it is the Operator's call, never the agent whose own session runs
// under it; only a Remote Environment has the unit.
test("a Remote Environment's troubleshooting manual replaces an outdated Codex app-server only with the Operator's consent", () => {
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const troubleshooting = renderOutputs({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      })["manual/troubleshooting.md"];
      const hosted = journey.machine !== null;
      for (const sentence of locale === "cs"
        ? [
            "## Codex app-server po aktualizaci Codexu",
            "Když `lazurio doctor` hlásí u `codex-app-server` `warn app-server-outdated`, klienti ChatGPT Desktopu pořád mluví se starším app-serverem (`appServerVersion`), než je nainstalovaný Codex (`cliVersion`).",
            "Výměna na chvíli odpojí chaty ChatGPT Desktopu na tomhle Environmentu, proto je to rozhodnutí uživatele: nejdřív se ho zeptej.",
            "`find ~/.codex/sessions -type f -mmin -15` musí skončit úspěchem a nic nevypsat. Když něco vypíše, je někdo uprostřed práce, počkej; když selže, ticho neověříš, tak nic neukončuj.",
            "Pokračuj jen s právě jedním takovým procesem; když žádný není nebo jich je víc, nic neukončuj a řekni to uživateli.",
            "sám ho neukončuj: ukončil bys vlastní relaci. Řekni uživateli, ať o výměnu požádá z jiného klienta (T3 Code).",
            "- Jinak těsně před ukončením ověř, že PID pořád patří témuž procesu (`ps -o args= -p <pid>` pořád ukazuje `app-server --listen unix://` a `/proc/<pid>/exe` pořád nevede do `~/.codex/packages/app-server-daemon/`); pak ho ukonči `kill -TERM <pid>` a spusť `systemctl --user restart lazurio-codex-app-server.service`.",
            "řekni uživateli, že se ChatGPT Desktop znovu připojí při své další akci.",
          ]
        : [
            "## The Codex app-server after a Codex update",
            "When `lazurio doctor` reports `warn app-server-outdated` for `codex-app-server`, ChatGPT Desktop clients still talk to an app-server (`appServerVersion`) older than the installed Codex (`cliVersion`).",
            "Replacing it briefly disconnects ChatGPT Desktop chats in this Environment, so it is the user's call: ask them first.",
            "`find ~/.codex/sessions -type f -mmin -15` must succeed and print nothing. When it prints something, someone is mid-turn, so wait; when it fails, you cannot confirm the quiet, so end nothing.",
            "Continue only with exactly one such process; when there is none or more than one, end nothing and tell the user.",
            "do not end it yourself: you would end your own session. Tell the user to ask for the replacement from another client (T3 Code).",
            "- Otherwise, right before ending it, check that the PID still belongs to the same process (`ps -o args= -p <pid>` still shows `app-server --listen unix://` and `/proc/<pid>/exe` still does not lead into `~/.codex/packages/app-server-daemon/`); then end it with `kill -TERM <pid>` and run `systemctl --user restart lazurio-codex-app-server.service`.",
            "tell the user that ChatGPT Desktop reconnects on its next action.",
          ])
        expect([
          journey.preset,
          locale,
          sentence,
          troubleshooting.includes(sentence),
        ]).toEqual([journey.preset, locale, sentence, hosted]);
    }
});

// A missing right is escalated to a named administrator on every preset, with
// the assignment as the one exception to the issue mandate, and a refused push
// keeps the work (decision F14 addendum 2026-10-02). Only the Team Environment
// carries the rule of decision F31 (addendum 2026-10-05): the Team's identity
// belongs to no person, so a named person always approves and publishes.
test("missing rights are escalated on every preset; only the Team hands every publication to a named person", () => {
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      });
      const workingHere = outputs["manual/working-here.md"];
      expect(outputs["AGENTS.md"]).toContain(
        locale === "cs"
          ? "- Chybí-li právo nebo GitHub odmítne push, zachovej práci"
          : "- If a right is missing or GitHub refuses a push, preserve the work",
      );
      for (const sentence of locale === "cs"
        ? [
            "## Když na něco nemáš práva",
            "`gh api \"orgs/<org>/members?role=admin\" --jq '.[].login'`",
            "Přiřazení je tu výslovná výjimka z pravidla o issues výše.",
            "- **Když GitHub odmítne push,** práci nezahazuj",
          ]
        : [
            "## When you lack the rights for something",
            "`gh api \"orgs/<org>/members?role=admin\" --jq '.[].login'`",
            "Assigning is an explicit exception to the issue rule above.",
            "- **When GitHub refuses a push,** never discard the work",
          ])
        expect(workingHere).toContain(sentence);
      const team = journey.preset === "hosted-organization-team";
      for (const sentence of locale === "cs"
        ? [
            "**Na týmovém Environmentu** jednáš na GitHubu jako identita Teamu (Lazurio for GitHub)",
            "Sám nemerguj, ani na pokyn z chatu.",
            "zeptej se uživatele nástrojem na otázky: „Komu mám říct, aby tyhle změny publikoval?“",
          ]
        : [
            "**In a Team Environment** you act on GitHub as the Team's identity (Lazurio for GitHub)",
            "Never merge yourself, not even on an instruction in the chat.",
            "ask the user with the question tool: “Whom should I ask to publish these changes?”",
          ])
        expect([
          journey.preset,
          sentence,
          workingHere.includes(sentence),
        ]).toEqual([journey.preset, sentence, team]);
      // The handoff offers no Publication in the Operator's name and no
      // merge on "Publish" in a Team Environment; elsewhere it does.
      expect([
        journey.preset,
        locale,
        workingHere.includes(
          locale === "cs"
            ? "Mám změny Publikovat vaším jménem? Nebo mám požádat jiného Kolegu o kontrolu a Publikaci?"
            : "Shall I Publish the changes in your name? Or shall I ask another Kolega to review and Publish?",
        ),
        workingHere.includes(
          locale === "cs"
            ? "- Když uživatel Publikaci dovolí (volbou „Publikovat vaším jménem“ v nástroji na otázky, slovem „publikuj“, nebo předem na tento úkol či celé vlákno a neodvolal ji): mergni"
            : "- When the user allows Publication (the option “Publish in your name” in the question tool, the word “publish”, or in advance for this task or the whole thread, not taken back): merge",
        ),
        workingHere.includes(
          locale === "cs"
            ? "- Na týmovém Environmentu nemerguj ani na „Publikuj“ v threadu: předej pull request tomu, koho uživatel jmenuje, jako při každém předání níže; stálý mandát Organizace k předání Henrymu tu neplatí (decision 0222)."
            : "- In a Team Environment never merge, not even on “Publish” in the thread: hand the pull request to whoever the user names, as in every handover below; an Organization's standing mandate to hand over to Henry does not apply here (decision 0222).",
        ),
      ]).toEqual([journey.preset, locale, !team, !team, team]);
      // AGENTS.md says it too, after the Publication block every preset
      // shares.
      expect(
        outputs["AGENTS.md"].includes(
          `${publicationRules.map((line) => line[locale]).join("\n")}\n${
            locale === "cs"
              ? "- Pull request z týmového Environmentu vždy schválí a publikuje jmenovaný uživatel a odpovídá za něj; sám nemerguj, ani na „Publikuj“."
              : "- A named user always approves and publishes a pull request from a Team Environment and answers for it; never merge yourself, not even on “Publish”."
          }`,
        ),
      ).toBe(team);
      expect(
        outputs["AGENTS.md"].includes(
          locale === "cs"
            ? "Na týmovém Environmentu se aktualizací všem jeho uživatelům na chvíli restartuje Lazurio (Launchpad)"
            : "On a Team Environment an update restarts Lazurio (the Launchpad) for all its users for a moment",
        ),
      ).toBe(journey.preset === "hosted-organization-team");
    }
});

// Root decision 0211 (decision F14 addendum 2026-10-20): an agent asks a
// person through its harness's question tool, because a question left in the
// text of a message is missed while the thread looks busy. AGENTS.md states
// the rule once on every preset, public ones too, right after the line on how
// to report. The handoff block of `manual/working-here.md` stays text and ends
// before the closing question, which the agent asks with the tool: the pair
// with its two options and neither recommended, on a Team Environment “whom
// should I ask”, and without the tool in text, saying that it waits.
test("agents ask people through the harness's question tool, and the handoff's closing question goes through it (root decision 0211)", () => {
  const environments = [
    ...journeys,
    {
      preset: "hosted-organization-team",
      machine: bindings.teamPublic,
      os: "linux",
    },
    {
      preset: "hosted-organization-personal",
      machine: bindings.organizationPublic,
      os: "linux",
    },
  ] as const;
  for (const environment of environments)
    for (const locale of ["cs", "en"] as const) {
      const cs = locale === "cs";
      const outputs = renderOutputs({
        preset: environment.preset,
        machine: environment.machine,
        profile: presetProfile(environment.preset, environment.os, { locale }),
      });
      const where = [environment.preset, environment.machine?.name, locale];
      const lines = outputs["AGENTS.md"].split("\n");
      const rule = questionTool[locale];
      expect([...where, lines.filter((line) => line === rule).length]).toEqual([
        ...where,
        1,
      ]);
      expect([...where, lines[lines.indexOf(rule) - 1]]).toEqual([
        ...where,
        cs
          ? "- Začni výsledkem a vysvětluj stručně."
          : "- Lead with the outcome and explain concisely.",
      ]);
      // AGENTS.md keeps the rule in its short form (#758); the request that
      // the user does something, its details and the fallback without a tool
      // are in the manual's safe habits.
      for (const part of cs
        ? [
            "si vyžádej nástrojem svého harnessu na otázky (Claude Code `AskUserQuestion`, Codex `request_user_input`), nikdy jen textem ve zprávě",
            "(ověřovací kód, přihlášení, potvrzení)",
            "2–4 volby, doporučenou první s označením „(Doporučeno)“, kontext ve zprávě nad otázkou.",
            "Nejdřív udělej, co na odpovědi nezávisí",
            "Volba Publikace v nástroji je výslovný pokyn k Publikaci v aktuálním threadu, stejně jako „Publikuj“.",
            "Bez nástroje na otázky se zeptej textem s očíslovanými volbami a napiš, co do té doby stojí.",
            "Jako subagent, bot Lazurio MausBotu nebo automatický reviewer uživatele v relaci nemáš: nástroj nepoužij a otázku předej ve svém výstupu tomu, kdo ti práci zadal",
            "Otázky v `manual/working-here.md`",
          ]
        : [
            "through your harness's question tool (Claude Code `AskUserQuestion`, Codex `request_user_input`), never only in a message",
            "(a verification code, a sign-in, a confirmation)",
            "2–4 options, the recommended one first marked “(Recommended)”, the context in the message above.",
            "First do what does not depend on the answer",
            "A Publication choice made in the tool is an explicit instruction to Publish in the current thread, just like “Publish”.",
            "Without a question tool, ask in text with numbered options and say what is on hold.",
            "As a subagent, a Lazurio MausBot bot or an automated reviewer there is no user in your session: do not use the tool, and pass the question in your output to whoever gave you the work",
            "Questions in `manual/working-here.md`",
          ])
        expect(rule).toContain(part);
      for (const part of cs
        ? [
            "Stejně polož i žádost, aby uživatel něco udělal (zadal ověřovací kód, přihlásil se, něco potvrdil nebo zkontroloval)",
            "s odkazem, kódem a do kdy platí, a volbami se nech říct, jak to dopadlo („Hotovo“, „Nejde to“)",
            "Nemá-li harness nástroj na otázky nebo ho v aktuálním režimu nenabízí, zeptej se textem s očíslovanými volbami a napiš, že čekáš na odpověď",
          ]
        : [
            "Ask the same way when you need the user to do something (enter a verification code, sign in, confirm or check something)",
            "with the link, the code and until when it is valid, and let the options say how it went (“Done”, “It does not work”)",
            "When the harness has no question tool or does not offer it in the current mode, ask in text with numbered options and say that you are waiting for the answer",
          ])
        expect(outputs["manual/working-here.md"]).toContain(part);
      // The notification detail is in the manual's safe habits; it left
      // AGENTS.md for its budget (base-instructions-98).
      const popup = cs
        ? "v T3 Code i v Codex Desktopu otázka vyskočí jako upozornění, kdežto otázka v textu zprávy zapadne"
        : "in T3 Code and in Codex Desktop a question pops up as a notification, while a question in the text of a message gets missed";
      expect([
        ...where,
        outputs["AGENTS.md"].includes(
          cs ? "vyskočí jako upozornění" : "pops up as a notification",
        ),
        outputs["manual/working-here.md"].includes(popup),
      ]).toEqual([...where, false, true]);
      // The handoff block is text and holds no question any more.
      const workingHere = outputs["manual/working-here.md"];
      const opening = "```text\n## Handoff\n";
      const start = workingHere.indexOf(opening);
      const end = workingHere.indexOf("\n```\n", start + opening.length);
      expect([...where, start > 0, end > start]).toEqual([
        ...where,
        true,
        true,
      ]);
      expect(workingHere.slice(start, end)).toEndWith(
        cs
          ? "Lokálně nezůstává nic mimo PR."
          : "Nothing remains locally outside the PR.",
      );
      const after = workingHere.slice(end);
      const team = environment.preset === "hosted-organization-team";
      const pair = cs
        ? "Hned pod ním polož nástrojem na otázky (decision 0211) standardizovanou dvojotázku „Mám změny Publikovat vaším jménem? Nebo mám požádat jiného Kolegu o kontrolu a Publikaci?“ s volbami „Publikovat vaším jménem“ a „Požádat jiného Kolegu“. Žádnou z nich neoznačuj jako doporučenou: volbu vždy nabídni a nikdy ji nerozhoduj za uživatele. Bez nástroje na otázky napiš dvojotázku pod blok jako očíslované volby a dodej, že čekáš na odpověď."
        : "Right below it ask the standardized pair with the question tool (decision 0211): “Shall I Publish the changes in your name? Or shall I ask another Kolega to review and Publish?”, with the options “Publish in your name” and “Ask another Kolega”. Mark neither of them as recommended: always offer the choice and never decide it for the user. Without a question tool write the pair below the block as numbered options and add that you are waiting for the answer.";
      const whom = cs
        ? "Hned pod ním polož nástrojem na otázky (decision 0211) otázku „Komu mám říct, aby tyhle změny publikoval?“; bez nástroje na otázky ji napiš pod blok a dodej, že čekáš na odpověď."
        : "Right below it ask with the question tool (decision 0211): “Whom should I ask to publish these changes?”; without a question tool write it below the block and add that you are waiting for the answer.";
      expect([...where, after.includes(pair), after.includes(whom)]).toEqual([
        ...where,
        !team,
        team,
      ]);
      // The next step after a Publication is the agent's own question.
      expect(after).toContain(
        cs
          ? "- Po každé Publikaci si polož otázku „jaký je další krok a co dalšího můžeme dotáhnout?“ a odpověď stručně navrhni uživateli."
          : "- After every Publication ask yourself “what is the next step and what else can we finish?” and propose the answer to the user briefly.",
      );
      // A Team Environment's AGENTS.md asks “whom” with the tool too.
      expect([
        ...where,
        outputs["AGENTS.md"].includes(
          cs
            ? "zeptej se uživatele nástrojem na otázky „Komu mám říct, aby tyhle změny publikoval?“ a tomu uživateli předej pull request."
            : "ask the user with the question tool “Whom should I ask to publish these changes?” and hand that user the pull request.",
        ),
      ]).toEqual([
        ...where,
        team && environment.machine !== bindings.teamPublic,
      ]);
    }
});

// A chat whose client runs Codex in a sandbox without network fails every
// network call, so a connected application looks broken (issue #264). On
// every preset, Codex can be sandboxed on a workstation too, AGENTS.md has the
// agent check `CODEX_SANDBOX_NETWORK_DISABLED` right after the full-access
// rule and ask the person to switch the chat to full access, and the
// troubleshooting manual says why (decision F14 addendum 2026-10-08).
test("a chat without network asks for full access instead of reporting the application as broken, on every preset", () => {
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      });
      const cs = locale === "cs";
      const lines = outputs["AGENTS.md"].split("\n");
      const fullAccess = lines.indexOf(
        cs
          ? "- Pracuješ s plným přístupem, bez sandboxu a bez schvalování jednotlivých příkazů; hranicí je tenhle Environment (decision 0172). Je to schopnost, ne souhlas: Publikace a zápisy do napojených aplikací dál čekají na pokyn uživatele."
          : "- You work with full access, without a sandbox and without per-command approvals; this Environment is the boundary (decision 0172). It is a capability, not consent: Publication and writes to connected applications still wait for the user's instruction.",
      );
      const rule = cs
        ? "- Než použiješ cokoli, co potřebuje internet (Integrace přes Executor nebo Composio, `gh`, stahování, `git fetch` nebo `git push`), ověř proměnnou `CODEX_SANDBOX_NETWORK_DISABLED`. Když je `1`, běží chat v sandboxu bez sítě: nic nezkoušej, aplikaci nehlas jako odpojenou, nedostupnou ani s vypršeným časem a řekni uživateli srozumitelně v jeho jazyce, co má udělat; česky: „Abych se dostal k <čemu>, potřebuji plný přístup. Dole u pole pro zprávu přepněte prosím oprávnění na Plný přístup a napište mi znovu.“ Chyba sítě nebo vypršený čas v chatu s plným přístupem zůstává běžnou chybou (`manual/troubleshooting.md`)."
        : "- Before you use anything that needs the internet (Integrations through Executor or Composio, `gh`, downloads, `git fetch` or `git push`), check `CODEX_SANDBOX_NETWORK_DISABLED`. When it is `1`, the chat runs in a sandbox without network: do not try, do not report the application as disconnected, unavailable or timed out, and tell the user plainly, in their language, what to do; in English: “To reach <what>, I need full access. Please switch the permission below the message box to Full access and send me your message again.” A network error or timeout in a chat with full access stays an ordinary error (`manual/troubleshooting.md`).";
      expect([journey.preset, locale, fullAccess > 0]).toEqual([
        journey.preset,
        locale,
        true,
      ]);
      expect([journey.preset, locale, lines[fullAccess + 1]]).toEqual([
        journey.preset,
        locale,
        rule,
      ]);
      expect(lines.filter((line) => line === rule)).toHaveLength(1);
      const troubleshooting = outputs["manual/troubleshooting.md"];
      for (const sentence of cs
        ? [
            "## Chat bez sítě",
            "Agenti na Environmentu pracují s plným přístupem (decision 0172); sandbox bez sítě je volba klienta pro jednotlivý chat.",
            "Codex v něm každému příkazu nastaví `CODEX_SANDBOX_NETWORK_DISABLED=1`",
            "o přepnutí chatu na Plný přístup požádej uživatele podle `AGENTS.md`. Bez té proměnné je chyba sítě běžná chyba.",
          ]
        : [
            "## A chat without network",
            "Agents in an Environment work with full access (decision 0172); a sandbox without network is the client's choice for a single chat.",
            "In it Codex sets `CODEX_SANDBOX_NETWORK_DISABLED=1` for every command",
            "ask the user to switch the chat to Full access as `AGENTS.md` says. Without that variable a network error is an ordinary error.",
          ])
        expect([
          journey.preset,
          locale,
          troubleshooting.includes(sentence),
        ]).toEqual([journey.preset, locale, true]);
      // The section sits right before the reporting of problems.
      expect(
        troubleshooting.indexOf(
          cs ? "## Chat bez sítě" : "## A chat without network",
        ),
      ).toBeLessThan(
        troubleshooting.indexOf(
          cs ? "## Hlášení problémů" : "## Reporting problems",
        ),
      );
    }
});

// How a secret reaches the agents (root decision 0198 point 9, DEV-6631 task
// 652): never through chat or a file. On a Remote Environment the manual
// gives the order a, b, c and the enabled `bitwarden` tool the commands; this
// computer has no vault yet, so its manual names none.
test("secrets reach agents by the paths a, b and c on a Remote Environment, never through chat or a file", () => {
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
        tools: journey.preset === "local" ? [] : ["bitwarden"],
      });
      const working = outputs["manual/working-here.md"];
      const machine = outputs["manual/this-machine.md"];
      expect(working).toContain(
        locale === "cs"
          ? "**O tajemství nikdy nežádej v chatu** a neber ho ze souboru ani ze zprávy."
          : "**Never ask for a secret in chat,** and never take one from a file or a message.",
      );
      if (journey.preset === "local") {
        expect(working).not.toContain("lazurio vault");
        continue;
      }
      // The manual: the vault's state checked again, then a, b and c in
      // this order.
      const steps = [
        "`lazurio vault status`",
        locale === "cs"
          ? "rozšíření Bitwarden, požádej uživatele, ať se ke službě přihlásí tam"
          : "has the Bitwarden extension, ask the user to sign in to the service there",
        locale === "cs"
          ? "vytvořit sám v přihlášené relaci"
          : "create the secret yourself in a signed-in session",
        "`lazurio vault request`",
        "`lazurio vault request status <id>`",
      ].map((step) => working.indexOf(step));
      expect([journey.preset, locale, steps.includes(-1)]).toEqual([
        journey.preset,
        locale,
        false,
      ]);
      expect(steps).toEqual([...steps].sort((a, b) => a - b));
      // The tool: the commands of each path, the item never on argv.
      for (const command of [
        "`lazurio vault status`",
        'eval "$(lazurio vault env)"',
        "`bw create item`",
        "`lazurio vault request --item",
        "--field <",
        "`lazurio vault request status <id>`",
      ])
        expect([locale, command, machine.includes(command)]).toEqual([
          locale,
          command,
          true,
        ]);
      expect(machine).toContain(
        locale === "cs" ? "nikdy jako argument" : "never as an argument",
      );
    }
});

// Where a secret belongs on an Organization's Environment (root decision
// 0203's addendum of 2026-10-20, F54's note of the same day): the intent
// first, the three kinds of vault, collections never the boundary, the words
// for people, how an Environment joins a shared vault, and a supplier's bulk
// file as the fourth path, the one file a secret comes from, named an
// exception to the tool `bitwarden`'s same rule too, whose text stays one for
// every Environment. A Team or Automated Environment adds nobody to its
// vault, and everyone who enters it has its passwords. A personal
// Environment (its person's own Bitwarden), a public Environment (no vault)
// and this computer keep their text without the kinds.
test("an Organization's Environment asks who needs a secret before it names one of three kinds of vault; a personal or public Environment and this computer do not", () => {
  const cases = [
    { preset: "local", machine: null, os: "macos", kinds: false },
    {
      preset: "hosted-personal",
      machine: bindings.personal,
      os: "linux",
      kinds: false,
    },
    {
      preset: "hosted-organization-personal",
      machine: bindings.organization,
      os: "linux",
      kinds: true,
      agentsOnly: false,
    },
    {
      preset: "hosted-organization-team",
      machine: bindings.team,
      os: "linux",
      kinds: true,
      agentsOnly: true,
    },
    {
      preset: "hosted-organization-steward",
      machine: bindings.automated,
      os: "linux",
      kinds: true,
      agentsOnly: true,
    },
    {
      preset: "hosted-organization-personal",
      machine: bindings.organizationPublic,
      os: "linux",
      kinds: false,
    },
    {
      preset: "hosted-organization-team",
      machine: bindings.teamPublic,
      os: "linux",
      kinds: false,
    },
  ] as const;
  for (const [index, entry] of cases.entries())
    for (const locale of ["cs", "en"] as const) {
      const cs = locale === "cs";
      const outputs = renderOutputs({
        preset: entry.preset,
        machine: entry.machine,
        profile: presetProfile(entry.preset, entry.os, { locale }),
        tools: entry.preset === "local" ? [] : ["bitwarden"],
      });
      const working = outputs["manual/working-here.md"];
      const heading = cs ? "## Tajné údaje" : "## Secrets";
      const start = working.indexOf(heading);
      const section = working.slice(
        start,
        working.indexOf("\n## ", start + heading.length),
      );
      const where = [index, entry.preset, locale] as const;
      // In this order: the intent, the three kinds, the drawer, the words
      // for people, the shared vault through the Admin with the account's
      // address from the status (the page does not show it yet), what
      // removal leaves, then the paths with d last.
      const rules = cs
        ? [
            "**Kam tajemství patří: nejdřív se zeptej na záměr.**",
            "zjisti, kdo ho potřebuje (jen uživatelé, agenti tohoto Environmentu, nebo agenti víc Environmentů) a kdo ho mění",
            "**Trezor Organizace** je jen pro uživatele",
            "**Trezor Prostředí**",
            "**Sdílený trezor pro účel**",
            "Firemní ani osobní hesla do něj nepatří.",
            "**Kolekce je šuplík, ne zámek.**",
            "Přístup kolekcemi nikdy neodděluj",
            "„Není trezor jako trezor.",
            "**Do sdíleného trezoru Environment přizve jen Admin Organizace.**",
            "`lazurio vault status --json` v poli `account`; stránka Trezor ji zatím neukazuje",
            "co si agenti mezitím stáhli nebo použili, jim zůstane",
            "  - (a) ",
            "  - (b) ",
            "  - (c) ",
            "Žádost ukládá jen do Trezoru Prostředí",
            "  - (d) Dodal-li dodavatel tajemství hromadně v souboru",
            "(Apps → Soubory, uloží se do `~/Documents/`), nikdy do chatu",
            "a soubor hned smaž",
            "ber jen `id`",
            "Aplikace berou tajné údaje jen z Trezoru Prostředí, ne ze sdíleného trezoru",
          ]
        : [
            "**Where a secret belongs: ask about the intent first.**",
            "find out who needs it (users only, this Environment's agents, or the agents of several Environments) and who changes it",
            "**The Organization vault** is for users only",
            "**The Environment vault**",
            "**A shared vault for a purpose**",
            "Company and personal passwords do not belong in it.",
            "**A collection is a drawer, not a lock.**",
            "Never separate access by collections",
            "“Not every vault is the same.",
            "**Only the Organization Admin brings an Environment into a shared vault.**",
            "`lazurio vault status --json` prints the account's address as `account`; the Vault page does not show it yet",
            "what agents fetched or used meanwhile stays with them",
            "  - (a) ",
            "  - (b) ",
            "  - (c) ",
            "A request saves into the Environment vault only",
            "  - (d) When a supplier delivered secrets in bulk in a file",
            "(Apps → Files, which saves it into `~/Documents/`), never into chat",
            "and delete the file right away",
            "take only the `id`",
            "Applications take secrets only from the Environment vault, not from a shared vault",
          ];
      const exception = cs
        ? "a neber ho ze souboru ani ze zprávy. Jedinou výjimkou, i ze stejného pravidla u nástroje `bitwarden`, je hromadný soubor od dodavatele, cesta (d) níže."
        : "and never take one from a file or a message. The one exception, also to the same rule of the tool `bitwarden`, is a supplier's bulk file, path (d) below.";
      expect([...where, start > 0]).toEqual([...where, true]);
      if (!entry.kinds) {
        // The paths a, b and c stay where a vault is; nothing of the kinds.
        expect([
          ...where,
          rules.filter(
            (rule) =>
              !/^ {2}- \([abc]\) $/.test(rule) && section.includes(rule),
          ),
        ]).toEqual([...where, []]);
        expect([...where, section.includes(exception)]).toEqual([
          ...where,
          false,
        ]);
        continue;
      }
      const at = rules.map((rule) => section.indexOf(rule));
      expect([...where, rules.filter((_, i) => at[i] === -1)]).toEqual([
        ...where,
        [],
      ]);
      expect(at).toEqual([...at].sort((a, b) => a - b));
      expect([...where, section.includes(exception)]).toEqual([...where, true]);
      // Who uses this Environment's vault: its agents and the people with
      // access to it, or on a Team or Automated Environment its agents only.
      const agentsOnly = cs
        ? [
            "uživatele do něj tenhle Environment zatím nepřidává, ale jeho hesla má každý, kdo do Environmentu vstoupí",
            "Trezor tohoto Prostředí používají jeho agenti a jeho hesla vidí každý, kdo do Prostředí vstoupí.",
          ]
        : [
            "this Environment adds no users to it yet, but everyone who enters this Environment has its passwords",
            "This Environment's vault is used by its agents, and everyone who enters this Environment sees its passwords.",
          ];
      const withPeople = cs
        ? [
            "je pro agenty tohoto Environmentu a uživatele s přístupem do něj",
            "Trezor tohoto Prostředí používají jeho agenti a uživatelé, kteří do Prostředí mají přístup.",
          ]
        : [
            "is for this Environment's agents and the users with access to it",
            "This Environment's vault is used by its agents and the users who have access to this Environment.",
          ];
      expect([
        ...where,
        agentsOnly.map((text) => section.includes(text)),
        withPeople.map((text) => section.includes(text)),
      ]).toEqual([
        ...where,
        agentsOnly.map(() => entry.agentsOnly),
        withPeople.map(() => !entry.agentsOnly),
      ]);
    }
});

// Matěj's decisions of 2026-10-24 (decision F14's addendum of that day), on
// every preset and both public Environments, in both locales, over every
// generated file and Buddy's layer:
// - "Draft" is no Lazurio term (it collides with GitHub's Draft PR); only
//   GitHub's own Draft PR keeps the word, and Publication stays as defined;
// - the pull-request lifecycle: a Draft PR where the repository's GitHub plan
//   allows one, else a normal pull request that says it is in progress, then
//   marked ready after verification;
// - GitHub is the authority for source code, the Lazurio account holds entry
//   and Headscale the network (root decision 0192); no text says GitHub is
//   the only access authority;
// - "AI Kolega" and the AI seat are gone, and so is the retired name
//   "Automated Environment": an Environment with automations is an ordinary
//   work Environment named Henry, which the glossary says once (root decision
//   0170, addendum of 2026-10-19);
// - the Git and GitHub rules and the fork guidance in the manual, with one
//   pointer in AGENTS.md wherever something can be merged or pushed;
// - the safe habits: disk space only with certainty, a time from `date -u`,
//   nothing that must survive in `/tmp` (not on Windows), and on a macOS
//   workstation the missing `timeout`.
test("the agent's work is a pull request, GitHub is the authority for source code, and every agent has the Git, fork and safety rules (decisions of 2026-10-24)", () => {
  const environments = [
    ...journeys,
    {
      preset: "hosted-organization-team",
      machine: bindings.teamPublic,
      os: "linux",
    },
    {
      preset: "hosted-organization-personal",
      machine: bindings.organizationPublic,
      os: "linux",
    },
  ] as const;
  const retired = [
    // The Lazurio term "Draft", in any form; GitHub's own Draft pull request
    // and its Draft state stay ("Draft PR", "Draft pull request", „z Draftu
    // na Ready“, "from Draft to Ready" in the Publication block, F14 addendum
    // of 2026-10-28).
    /\bDraft(?!(?: PR| pull request|u na Ready| to Ready)\b)/,
    /\bAI[ -]Koleg/i,
    /\bAI colleague/i,
    /\bAI seat/i,
    /jediná autorita přístupů|only access authority/i,
    /automatizovan\p{L}* Environment|\bautomated Environment/iu,
    /přístupy určuje GitHub|GitHub decides (?:access|membership)/i,
  ];
  for (const environment of environments)
    for (const locale of ["cs", "en"] as const) {
      const cs = locale === "cs";
      const composition = {
        preset: environment.preset,
        machine: environment.machine,
        profile: presetProfile(environment.preset, environment.os, { locale }),
      };
      const outputs = renderOutputs(composition);
      const where = [environment.preset, environment.os, locale];
      const identity = githubIdentity(environment.preset, environment.machine);
      const isPublic = identity === "none";
      const clock =
        environment.os === "windows"
          ? "`[DateTime]::UtcNow.ToString('u')`"
          : "`date -u`";
      for (const [path, text] of [...Object.entries(outputs)])
        for (const pattern of retired)
          expect([...where, path, pattern.exec(text)?.[0] ?? null]).toEqual([
            ...where,
            path,
            null,
          ]);

      const agents = outputs["AGENTS.md"];
      const workingHere = outputs["manual/working-here.md"];
      // The glossary says once what a Henry Environment is.
      const henry = outputs["manual/glossary.md"]
        .split("\n")
        .filter((line) =>
          line.startsWith(
            cs ? "| Environment Henry |" : "| Henry Environment |",
          ),
        );
      expect([
        ...where,
        henry.length,
        henry.every((line) =>
          line.includes(
            cs
              ? "Obyčejný pracovní Environment Organizace s nastavenými automatizacemi"
              : "An ordinary work Environment of an Organization with automations set up",
          ),
        ),
        henry.every((line) => line.includes("0170")),
      ]).toEqual([...where, 1, true, true]);
      // Publication stays exactly as defined, and the user allows it (the
      // Publication block, F14 addendum of 2026-10-28).
      for (const sentence of cs
        ? [
            "- **Publikace** je akt, kterým se tvoje práce stává těžko vratnou nebo viditelnou navenek: merge, odeslání, nasazení;",
            "- Publikuješ, až když ti to uživatel dovolí, třeba slovem „publikuj“.",
            "e-mail uložený jako koncept",
          ]
        : [
            "- **Publication** is the act that makes your work hard to revert or visible outside: a merge, sending, deploying;",
            "- Publish only once the user allows it, for example with the word “publish”.",
            "an e-mail saved as a draft",
          ])
        expect([...where, sentence, workingHere.includes(sentence)]).toEqual([
          ...where,
          sentence,
          true,
        ]);
      // The lifecycle follows what the repository's GitHub plan allows.
      for (const sentence of cs
        ? [
            "jako GitHub Draft PR (`gh pr create --draft`), kde ho plán GitHubu pro repozitář dovoluje",
            "otevři běžný pull request a v jeho popisu napiš, že je rozpracovaný",
            "Draft PR přepneš na Ready for review (`gh pr ready`), u běžného pull requestu to napíšeš do jeho popisu",
          ]
        : [
            "as a GitHub Draft PR (`gh pr create --draft`) where the repository's GitHub plan allows one",
            "open a normal pull request and say in its description that it is in progress",
            "a Draft PR you switch to Ready for review (`gh pr ready`), and for a normal pull request you say so in its description",
          ])
        expect([...where, sentence, workingHere.includes(sentence)]).toEqual([
          ...where,
          sentence,
          true,
        ]);
      // GitHub for source code, the Lazurio account for entry, Headscale for
      // the network: in the identity line where the user's own sign-ins are
      // used, and in full in `manual/lazurio.md`.
      expect([
        ...where,
        agents.includes(ownSignInIdentity[locale]),
        outputs["manual/this-machine.md"].includes(ownSignInIdentity[locale]),
      ]).toEqual([
        ...where,
        identity === "own-sign-in",
        identity === "own-sign-in",
      ]);
      for (const sentence of cs
        ? [
            "- **Každý přístup má svou autoritu.** O zdrojovém kódu rozhoduje GitHub",
            "Vstup do Environmentů a jejich aplikací drží Lazurio účet, členství v Organizaci a konkrétní grant",
            "Žádné druhé, vymyšlené ACL neexistuje",
            "## Kdo rozhoduje o přístupu",
          ]
        : [
            "- **Every access has its own authority.** GitHub decides on source code",
            "Entry to Environments and their applications is held by the Lazurio account, membership in the Organization and the exact grant",
            "There is no second, invented ACL",
            "## Who decides access",
          ])
        expect([
          ...where,
          sentence,
          outputs["manual/lazurio.md"].includes(sentence),
        ]).toEqual([...where, sentence, true]);
      // The Git and GitHub rules and the fork guidance, in the manual.
      for (const sentence of cs
        ? [
            "## Git a GitHub",
            "Samotné `reviewDecision` není důkaz",
            "`gh pr merge <číslo> --match-head-commit <sha headu>`",
            "Na soubor v konfliktu nikdy nepoužívej `git checkout --ours` ani `--theirs`",
            "(`--body-file <soubor>`, krátce `-F <soubor>`), nikdy v uvozovkách přímo v příkazu",
            "`gh pr edit <číslo> --base <base>`",
            "### Fork",
            "- **Distribuční fork** je tenká vrstva nad přesným releasem upstreamu.",
            "- **Plný fork** jde vlastním směrem",
            "- **Nejdřív model Lazuria.**",
            "`git log --oneline <nová>..<stará>`",
          ]
        : [
            "## Git and GitHub",
            "`reviewDecision` alone is no proof",
            "`gh pr merge <number> --match-head-commit <head sha>`",
            "Never run `git checkout --ours` or `--theirs` on a conflicted file",
            "(`--body-file <file>`, short `-F <file>`), never in quotes inside the command",
            "`gh pr edit <number> --base <base>`",
            "### A fork",
            "- **A distribution fork** is a thin overlay on an exact upstream release.",
            "- **A full fork** follows its own direction",
            "- **The Lazurio model first.**",
            "`git log --oneline <new>..<old>`",
          ])
        expect([...where, sentence, workingHere.includes(sentence)]).toEqual([
          ...where,
          sentence,
          true,
        ]);
      // One pointer in AGENTS.md, wherever something can be merged or pushed.
      expect([
        ...where,
        agents.includes(
          cs
            ? "se řiď oddílem Git a GitHub v `manual/working-here.md`."
            : "follow the section Git and GitHub in `manual/working-here.md`.",
        ),
      ]).toEqual([...where, !isPublic]);
      // The safe habits: in AGENTS.md in one line, in the manual in full.
      for (const [text, sentence] of cs
        ? ([
            [agents, "- Po práci i přerušení a před předáním"],
            [
              agents,
              `Než zapíšeš čas do PR, plánu nebo poznámky, spusť ${clock}`,
            ],
            [workingHere, "- **Úklid.** Po úspěchu i selhání"],
            [workingHere, "pracovní adresáře procesů a otevřené soubory"],
            [
              workingHere,
              "Neznáš-li vlastníka, položku ponech a uveď, kdo a kdy ho dohledá.",
            ],
            [workingHere, "Cizí ani nejasné položky nepřesouvej."],
            [
              workingHere,
              "Před návrhem smazání bezpečně ulož jedinečné podklady mimo mazanou cestu a ověř shodu kopií s originály.",
            ],
            [
              workingHere,
              "Souhlas platí jen pro soupis a nenahrazuje uložení ani ověření.",
            ],
            [workingHere, "- **Čas podle hodin.**"],
          ] as const)
        : ([
            [agents, "- After work or interruption and before handoff"],
            [
              agents,
              `Before you write a time into a PR, a plan or a note, run ${clock}`,
            ],
            [workingHere, "- **Cleanup.** Clean up after success or failure"],
            [workingHere, "process working directories and open files"],
            [
              workingHere,
              "If the owner is unknown, keep the item and say who will identify the owner and when.",
            ],
            [workingHere, "Leave others’ work and uncertain items in place."],
            [
              workingHere,
              "Before proposing deletion, safely copy unique material outside the target path and verify the copies match the originals.",
            ],
            [
              workingHere,
              "Approval covers only that list and cannot replace copying or verification.",
            ],
            [workingHere, "- **Time from the clock.**"],
          ] as const))
        expect([...where, sentence, text.includes(sentence)]).toEqual([
          ...where,
          sentence,
          true,
        ]);
      expect([
        ...where,
        agents.includes("`/tmp`"),
        agents.includes(
          cs
            ? "- macOS sám příkaz `timeout` nemá"
            : "- macOS itself has no `timeout` command",
        ),
      ]).toEqual([
        ...where,
        environment.os !== "windows",
        environment.preset === "local" && environment.os === "macos",
      ]);
    }
});

// Decision F14's addendum of 2026-10-28: Publication as one block in the
// Owner's words replaces the rule and its scope line of 2026-10-27. The whole
// block is in AGENTS.md on every Environment but a public one and in the
// manual's Publication section; Buddy, who delegates and does not code, and a
// public Environment's manual get the bullets from the definition on. Each
// appears once and in one piece, a Team Environment's merge line follows the
// block, and no generated file keeps an earlier wording.
test("Publication is one block in the Owner's words in AGENTS.md, the manual and Buddy's rules, and the earlier wordings are gone (F14 addendum of 2026-10-28)", () => {
  const environments = [
    ...journeys,
    {
      preset: "hosted-organization-team",
      machine: bindings.teamPublic,
      os: "linux",
    },
    {
      preset: "hosted-organization-personal",
      machine: bindings.organizationPublic,
      os: "linux",
    },
  ] as const;
  const retired = [
    "požádal rovnou „pošli“",
    "asked you straight away to “send”",
    "jednoznačné „odešli to“",
    "an unambiguous “send it”",
    "Nejdřív připravit, pak Publikovat",
    "Prepare first, then Publication",
    "sdílení mimo Organizaci",
    "share outside the Organization",
    "bez výslovného pokynu uživatele nebo mandátu",
    "the user's explicit instruction or a mandate",
    "Nic nevratného bez „Publikuj“.",
    "Nothing irreversible without “Publish”.",
    "Příprava Publikace není",
    "Preparing is not Publication",
    "Nepublikuješ bez výslovného „Publikuj“",
    "You never publish without the user's explicit “Publish”",
    // Consumers that asked for a fresh "Publish" every time, against consent
    // given in advance (Pablo's review of #695).
    "bez výslovného „Publikuj“ uživatele k tomu konceptu",
    "without the user's explicit “Publish” for that draft",
    "jen jako rozhodnutí uživatele o tomto konkrétním PR",
    "only as the user's decision on that exact PR",
    "merguj až na jeho výslovné „Publikuj“",
    "merge only on their explicit “Publish”",
    "merguj až na výslovné „Publikuj“",
    "merge only on an explicit “Publish”",
    "dokonči až na výslovné „Publikuj“",
    "only on an explicit “Publish” (the section",
    "kterou uživatel výslovně schválil",
    "a Publication the user explicitly approved",
  ];
  const count = (text: string, part: string) => text.split(part).length - 1;
  for (const environment of environments)
    for (const locale of ["cs", "en"] as const) {
      const composition = {
        preset: environment.preset,
        machine: environment.machine,
        profile: presetProfile(environment.preset, environment.os, { locale }),
      };
      const outputs = renderOutputs(composition);
      const isPublic =
        githubIdentity(environment.preset, environment.machine) === "none";
      const team = environment.preset === "hosted-organization-team";
      const where = [environment.preset, environment.os, isPublic, locale];
      const block = `${publicationRules.map((line) => line[locale]).join("\n")}\n`;
      const consent = `${buddyPublicationRules.map((line) => line[locale]).join("\n")}\n`;
      expect([
        ...where,
        count(outputs["AGENTS.md"], block),
        count(outputs["manual/working-here.md"], block),
        count(outputs["manual/working-here.md"], consent),
      ]).toEqual([...where, isPublic ? 0 : 1, isPublic ? 0 : 1, 1]);
      // A Team Environment's named publisher right after the block.
      expect([
        ...where,
        outputs["AGENTS.md"].includes(
          `${block}${
            locale === "cs"
              ? "- Pull request z týmového Environmentu vždy schválí a publikuje jmenovaný uživatel a odpovídá za něj; sám nemerguj, ani na „Publikuj“."
              : "- A named user always approves and publishes a pull request from a Team Environment and answers for it; never merge yourself, not even on “Publish”."
          }`,
        ),
      ]).toEqual([...where, team && !isPublic]);
      // What the block says about consent: an order to write is no consent,
      // consent given in advance holds for a task or the whole thread until
      // it is taken back, and the latest word counts.
      for (const part of locale === "cs"
        ? [
            "„Napiš mu“ nebo „odpověz mu“ je zadání připravit koncept, ne souhlas s odesláním.",
            "na začátku úkolu nebo pro celé vlákno, publikuješ po dokončení sám a znovu se neptáš",
            "Platí to, dokud to neodvolá. Vždy platí jeho poslední slovo.",
          ]
        : [
            "“Write to him” or “reply to him” is a request to prepare a draft, not permission to send it.",
            "at the start of a task or for the whole thread, publish on your own when you're done and don't ask again",
            "This holds until they take it back. Their latest word always counts.",
          ])
        expect([...where, part, consent.includes(part)]).toEqual([
          ...where,
          part,
          true,
        ]);
      // The handoff asks the Publication pair only when consent was not
      // given in advance (not on a Team Environment, whose named user always
      // publishes).
      expect([
        ...where,
        outputs["manual/working-here.md"].includes(
          locale === "cs"
            ? "Když ti uživatel Publikaci dovolil předem, na tento úkol nebo pro celé vlákno, a neodvolal ji, dvojotázku nepokládej"
            : "When the user allowed Publication in advance, for this task or the whole thread, and has not taken it back, do not ask the pair",
        ),
      ]).toEqual([...where, !team]);
      for (const [path, text] of [...Object.entries(outputs)])
        for (const sentence of retired)
          expect([...where, path, sentence, text.includes(sentence)]).toEqual([
            ...where,
            path,
            sentence,
            false,
          ]);
    }
});

// The root's agent rules of 2026-10-31 in every Environment: threads do not
// coordinate with each other (root decision 0218, addendum of 2026-10-31), an
// agent never switches the Environment's own network (root decision 0217,
// addendum of 2026-10-31), and one worktree belongs to one pull request, a
// plan may own several (0218's addendum, point 2). The network line takes the
// place of the Headscale, laptop and SSH lines it absorbs; who keeps the
// order on GitHub is the Organization's, so no generated text names the
// root's coordinator.
test("threads do not coordinate, the Environment's network is never switched, and a worktree belongs to one pull request (root addenda of 2026-10-31)", () => {
  const environments = [
    ...journeys,
    {
      preset: "hosted-organization-team",
      machine: bindings.teamBrowser,
      os: "linux",
    },
    {
      preset: "hosted-organization-team",
      machine: bindings.teamPublic,
      os: "linux",
    },
    {
      preset: "hosted-organization-personal",
      machine: bindings.organizationPublic,
      os: "linux",
    },
    { preset: "hosted-organization-team", machine: tryBinding(), os: "linux" },
  ] as const;
  const retired = [
    "Při přidávání počítače do Headscale nejdřív čti",
    "When adding a computer to Headscale, first read",
    "ani aktivní tailnet sám neměň",
    "or switch its active tailnet yourself",
    "Profil Tailscale sám nepřepínej",
    "Never switch the Tailscale profile yourself",
  ];
  const count = (text: string, part: string) => text.split(part).length - 1;
  for (const environment of environments)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset: environment.preset,
        machine: environment.machine,
        profile: presetProfile(environment.preset, environment.os, { locale }),
      });
      const agents = outputs["AGENTS.md"];
      const working = outputs["manual/working-here.md"];
      const machine = outputs["manual/this-machine.md"];
      const hosted = environment.machine !== null;
      const isPublic =
        githubIdentity(environment.preset, environment.machine) === "none";
      const where = [environment.preset, environment.machine?.name, locale];
      // Threads: once in AGENTS.md right after the Publication block (after
      // a Team Environment's named publisher), and in full in the manual;
      // neither on a public Environment, which has nothing on GitHub.
      const block = publicationRules.map((line) => line[locale]).join("\n");
      const before =
        environment.preset === "hosted-organization-team"
          ? locale === "cs"
            ? "„Komu mám říct, aby tyhle změny publikoval?“ a tomu uživateli předej pull request."
            : "“Whom should I ask to publish these changes?” and hand that user the pull request."
          : block;
      expect([
        ...where,
        count(agents, threadsRule[locale]),
        agents.includes(`${before}\n${threadsRule[locale]}\n`),
        working.includes(
          locale === "cs"
            ? "## Vlákna se mezi sebou nekoordinují (rozhodnutí 0218, dodatky 2026-10-31)"
            : "## Threads do not coordinate with each other (decision 0218, addenda 2026-10-31)",
        ),
        working.includes(
          locale === "cs"
            ? "Delegace tvé vlastní práce na tvé subagenty koordinací není."
            : "Delegating your own work to your subagents is not coordination.",
        ),
      ]).toEqual([...where, isPublic ? 0 : 1, !isPublic, !isPublic, !isPublic]);
      // The network: one line in AGENTS.md on every Environment, public ones
      // included, with SSH and the laptop only where the Environment is
      // hosted; in full among the manual's boundaries, which name Lazurio
      // Machines only where the handover records the tailnet identity.
      const recordedTailnet = (environment.machine?.network ?? null) !== null;
      // SSH to another Environment only after checking the active tailnet:
      // the Environment's network may sit on the wrong tailnet even if no
      // agent switched it (Pablo's review of #754).
      expect([
        ...where,
        count(
          agents,
          networkLine(
            hosted,
            environment.preset === "hosted-personal",
            environment.preset === "hosted-organization-personal" && !isPublic,
          )[locale],
        ),
        count(agents, "`100.64.0.x`"),
        count(
          agents,
          locale === "cs"
            ? "s pinnutým host klíčem po ověření aktivního tailnetu, nikdy na holou"
            : "pinned key, active tailnet checked, never",
        ),
        machine.includes(
          locale === "cs"
            ? "- Síť: síť tohoto Environmentu je jedna pro všechna vlákna a relace tady"
            : "- Network: this Environment's network is one for every thread and session here",
        ),
        machine.includes(
          locale === "cs"
            ? "Nikdy ji nepřepínej, neodhlašuj, nepřesměrovávej na jiný login server ani nevypínej"
            : "Never switch it, sign it out, point it at another login server or stop it",
        ),
        machine.includes(
          locale === "cs"
            ? "; jeho Tailscale spravuje Lazurio Machines."
            : ", and Lazurio Machines manages its Tailscale.",
        ),
      ]).toEqual([
        ...where,
        1,
        hosted ? 1 : 0,
        hosted ? 1 : 0,
        true,
        true,
        recordedTailnet,
      ]);
      // One worktree per pull request, several per plan, each cleaned up
      // with its own pull request.
      for (const sentence of locale === "cs"
        ? [
            "Jeden worktree je jedna větev a jeden PR. Plán jich může mít víc",
            "Ukliď ji hned po ověřeném sloučení přesné revize nebo výslovném opuštění se zachovanou kopií práce, i když plán pokračuje.",
          ]
        : [
            "One worktree, one branch, one PR. A plan may have several",
            "Remove it immediately after verifying that exact revision merged or after explicit abandonment with a preserved copy of the work, even if the plan continues.",
          ])
        expect([...where, sentence, working.includes(sentence)]).toEqual([
          ...where,
          sentence,
          true,
        ]);
      for (const [path, text] of Object.entries(outputs)) {
        expect([...where, path, text.includes("Pablo")]).toEqual([
          ...where,
          path,
          false,
        ]);
        for (const sentence of retired)
          expect([...where, path, sentence, text.includes(sentence)]).toEqual([
            ...where,
            path,
            sentence,
            false,
          ]);
      }
    }
});

// That the Lazurio account holds entry to Environments is root decision 0192's
// target, not today's gate everywhere: until the move to the account's grants
// is done, the existing path still decides, a Team Environment's GitHub Team
// for one (docs/environment-access.md, Pablo's review of #621). So every line
// of a generated file, Buddy's layer included, that names the Lazurio account
// as the entry authority also names the existing path. The texts are where
// they must be: in `manual/lazurio.md` on every Environment, and in AGENTS.md
// and `manual/this-machine.md` where the user's own sign-ins are used or the
// visitors' section renders (try-01).
// The root's pull-request rules that hold for agents in every Environment
// (root decisions 0222 and 0178, the root's manual/pull-request-handoff.md
// and its public-repository boundary; Lazurio/LazurioPlatform#757): the Ready
// line names the browser check and the assignee, the manual says them in full
// with the assignment's mandate and a fresh approval, no generated text asks
// for a `/lazurio publish` comment, and the user is never sent to a terminal.
test("every pull request has an assignee and a browser check before Ready, an assignment carries the mandate, and public repositories name no customer (Lazurio/LazurioPlatform#757)", () => {
  const environments = [
    ...journeys,
    {
      preset: "hosted-organization-team",
      machine: bindings.teamBrowser,
      os: "linux",
    },
    {
      preset: "hosted-organization-steward",
      machine: bindings.automated,
      os: "linux",
    },
    {
      preset: "hosted-organization-personal",
      machine: bindings.organizationPublic,
      os: "linux",
    },
  ] as const;
  for (const environment of environments)
    for (const locale of ["cs", "en"] as const) {
      const cs = locale === "cs";
      const outputs = renderOutputs({
        preset: environment.preset,
        machine: environment.machine,
        profile: presetProfile(environment.preset, environment.os, { locale }),
      });
      const agents = outputs["AGENTS.md"];
      const working = outputs["manual/working-here.md"];
      const where = [environment.preset, environment.machine?.name, locale];
      const isPublic =
        githubIdentity(environment.preset, environment.machine) === "none";
      const ready = cs
        ? "- Když jsi hotový, ověř v prohlížeči, co lidé uvidí, přepni pull request na Ready s assignee, který ho dotáhne ke sloučení, a požádej uživatele o kontrolu a souhlas s Publikací."
        : "- When you're done, check in a browser what people will see, switch the pull request to Ready with an assignee who sees it through to merge, and ask the user to review it and allow Publication.";
      expect([...where, agents.split("\n").includes(ready)]).toEqual([
        ...where,
        !isPublic,
      ]);
      const publicRepository = cs
        ? "ve veřejném repozitáři (`Lazurio/*`) nejmenuj zákaznickou Organizaci, její moduly ani Prostředí"
        : "in a public repository (`Lazurio/*`) never name a customer Organization, its modules or Environments";
      const manual = cs
        ? [
            "Změnu, se kterou se lidé potkají (stránka, přihlášení, nasazená aplikace), před Ready sám otevři v prohlížeči",
            "vlastní účet nezakládej, jinak požádej uživatele o jedno přihlášení",
            "patří do handoffu pod „Ověřeno“ (decision 0178)",
            "Od Ready má každý pull request assignee, který ho dotáhne ke sloučení (decision 0222).",
            // The default assignee and the standing mandate (0222 amendment of 2026-12-01).
            "Výchozí je uživatel, jehož agent pull request založil: ten agent ho hlídá do sloučení",
            "nebo podle stálého mandátu, který si Organizace zapsala do svého `AGENTS.md`",
            "Pull request bez assignee je nedotažený, nemerguje se a je to chyba toho, kdo ho přepnul na Ready; žádost o review je jen kontrola.",
            "Přečti celé review a vyřeš podmínky i výhrady.",
            "- **Veřejné repozitáře.** Repozitáře produktu (`Lazurio/*`) jsou veřejné",
            "- **Žádný terminál.** Nikdy uživatele nežádej, aby otevřel terminál nebo do něj kopíroval příkazy",
            // The handover's limits (root manual/pull-request-handoff.md;
            // Pablo's review of #761).
            "- **Předáváš PR.**",
            "Jen mimo Týmové Prostředí",
            "Přiřaď mu PR a @zmínkou předej odpovědnost. Žádost o review znamená jen „zkontroluj“.",
            "- **Přebíráš PR.**",
            "Přiřazení nepřidává práva.",
            "V Týmovém Prostředí nikdy neslučuj.",
            "jen při splnění všech podmínek",
            "PR je Ready",
            "**skutečnou událost přiřazení na GitHubu**",
            "kdo komu PR přiřadil",
            "**Těsně před sloučením** znovu ověř, že přiřazení platí.",
            "Přiřazující má živé Write, Maintain nebo Admin",
            "podle pravidel repozitáře smí tuto Publikaci předat (role Triage ani samopřiřazení nestačí)",
            "Přiřazení starší než toto pravidlo ve Folderu není souhlas. Je nutná nová událost přiřazení.",
            "Odebráním přiřazení mandát končí.",
            "Nedoložíš-li původ přiřazení nebo živá práva, nahlas blokátor.",
            "Neobchází branch rules ani review (root `manual/pull-request-handoff.md`).",
            "Přiřazení nikdy nepokrývá Release, apply infrastruktury (ani ten, který by merge spustil), změnu přístupů, secrets ani jinou operaci mimo dotažení pull requestu",
          ]
        : [
            "Before Ready, open a change people will meet (a page, a sign-in, a deployed application) in a browser yourself",
            "never create one of your own, otherwise ask the user for one sign-in",
            "goes under “Verified” in the handoff (decision 0178)",
            "From Ready, every pull request has an assignee who sees it through to merge (decision 0222).",
            "By default it is the user whose agent opened the pull request: that agent watches it until it is merged",
            "or under a standing mandate the Organization recorded in its `AGENTS.md`",
            "A pull request without an assignee is unfinished, is not merged, and is the error of whoever switched it to Ready; a review request is only a check.",
            "Read the full review and resolve all conditions and reservations.",
            "- **Public repositories.** The product's repositories (`Lazurio/*`) are public",
            "- **No terminal.** Never ask the user to open a terminal or paste commands into one",
            "- **Handing over a PR.**",
            "Only outside a Team Environment",
            "Assign them the PR and hand over responsibility with an @mention. A review request only means “check”.",
            "- **Taking over a PR.**",
            "Assignment grants no rights.",
            "Never merge in a Team Environment.",
            "only if all conditions hold",
            "The PR is Ready",
            "**actual GitHub assignment event**",
            "who assigned the PR to whom",
            "**Immediately before merging**, verify the assignment still stands.",
            "The assigner has live Write, Maintain or Admin",
            "may hand over this Publication under the repository's rules (Triage or a self-assignment is not enough)",
            "An assignment predating this rule in the Folder is never consent. It needs a new assignment event.",
            "Removing the assignment ends the mandate.",
            "If you cannot verify the assignment’s origin or live rights, report the blocker.",
            "It bypasses no branch rules or reviews (root `manual/pull-request-handoff.md`).",
            "An assignment never covers a Release, an infrastructure apply (not even one the merge would start), access changes, secrets or any other operation beyond finishing the pull request",
          ];
      for (const part of manual)
        expect([...where, part, working.includes(part)]).toEqual([
          ...where,
          part,
          true,
        ]);
      // On a public Environment nothing is published or filed from here.
      if (!isPublic)
        expect([...where, agents.includes(publicRepository)]).toEqual([
          ...where,
          true,
        ]);
      // The assignment carries the mandate: no generated text asks for a
      // `/lazurio publish` comment; the handover point says it is not needed.
      const handover = cs
        ? "Pak další „Publikuj“ ani komentář `/lazurio publish` není potřeba."
        : "Then no further “Publish” or `/lazurio publish` comment is needed.";
      expect([...where, agents.includes("/lazurio publish")]).toEqual([
        ...where,
        false,
      ]);
      for (const [path, text] of Object.entries(outputs))
        expect([
          ...where,
          path,
          text.split("/lazurio publish").length - 1,
        ]).toEqual([
          ...where,
          path,
          path === "manual/working-here.md" && working.includes(handover)
            ? 1
            : 0,
        ]);
    }
});

test("every statement that the Lazurio account holds entry also names the existing path until the move", () => {
  const environments = [
    ...journeys,
    {
      preset: "hosted-organization-team",
      machine: bindings.teamPublic,
      os: "linux",
    },
    {
      preset: "hosted-organization-personal",
      machine: bindings.organizationPublic,
      os: "linux",
    },
    { preset: "hosted-organization-team", machine: tryBinding(), os: "linux" },
    {
      preset: "hosted-organization-personal",
      machine: tryBinding(),
      os: "linux",
    },
  ] as const;
  const authority = {
    cs: /vst(?:up|oup)\p{L}* do (?:Environment|Prostředí)\p{L}*.*Lazurio účet|Lazurio účet.*vst(?:up|oup)\p{L}* do (?:Environment|Prostředí)/iu,
    en: /\b(?:entry to|enters? an?) Environments?\b.*\bLazurio account\b|\bLazurio account\b.*\b(?:entry to|enters? an?) Environments?\b/i,
  };
  const existingPath = { cs: "dosavadní cesta", en: "the existing path" };
  for (const environment of environments)
    for (const locale of ["cs", "en"] as const) {
      const composition = {
        preset: environment.preset,
        machine: environment.machine,
        profile: presetProfile(environment.preset, environment.os, { locale }),
      };
      const outputs = renderOutputs(composition);
      const where = [environment.preset, environment.machine?.name, locale];
      const statements = (text: string) =>
        text.split("\n").filter((line) => authority[locale].test(line));
      for (const [path, text] of [...Object.entries(outputs)])
        for (const line of statements(text))
          expect([...where, path, line.includes(existingPath[locale])]).toEqual(
            [...where, path, true],
          );
      const named =
        githubIdentity(environment.preset, environment.machine) ===
          "own-sign-in" || visitorsOf(environment.machine) !== null;
      expect([
        ...where,
        statements(outputs["manual/lazurio.md"]).length >= 2,
        statements(outputs["AGENTS.md"]).length > 0,
        statements(outputs["manual/this-machine.md"]).length > 0,
      ]).toEqual([...where, true, named, named]);
    }
});

// What Lazurio already has (plan LZD-0002, task 6): before an agent builds
// something, the lazurio page lists the mechanisms Lazurio already offers,
// how each is used and where to read more, on every preset and in both
// languages; the section on building and the new-module skill point to it.
test("the lazurio page lists what Lazurio already has, and building and new modules point to it", () => {
  const items = {
    cs: [
      "## Co už Lazurio má",
      "- **Aplikace, nástroj, přehled nebo web:** modul.",
      "- **Data modulu:** repository-db.",
      "`LAZURIO_RUNTIME_SIBLING_<SLUG>_ORIGIN` (decision 0176)",
      "datový mount `workspace/<slug>/db` a čti je v `../<slug>/db/`",
      "`lazurio module status <Org>/<modul> --json`",
      "`LAZURIO_RUNTIME_SECRET_<NAME>` (decision F46)",
      "- **Kdo smí aplikaci otevřít:** na Remote Environmentu brána Environmentu.",
      "`node ~/.local/share/lazurio/mausbot/current/cli.js routine … --port 4102`",
      "- **Plány, úkoly a priority:** Mission Control Organizace",
      "- **Znalosti, návody a rozhodnutí:** Knowledgebase Organizace.",
      "- **Vzhled rozhraní:** Design System Organizace, pokud ho má",
      "- **Pošta, kalendář, chat, CRM:** Integrace.",
      "rejstřík rozhodnutí (`docs/decision-register.md`",
    ],
    en: [
      "## What Lazurio already has",
      "- **An app, tool, overview or website:** a module.",
      "- **A module's data:** repository-db.",
      "`LAZURIO_RUNTIME_SIBLING_<SLUG>_ORIGIN` (decision 0176)",
      "the data mount `workspace/<slug>/db` and read it at `../<slug>/db/`",
      "`lazurio module status <Org>/<module> --json`",
      "`LAZURIO_RUNTIME_SECRET_<NAME>` (decision F46)",
      "- **Who may open an app:** on a Remote Environment, the Environment's gateway.",
      "`node ~/.local/share/lazurio/mausbot/current/cli.js routine … --port 4102`",
      "- **Plans, tasks and priorities:** the Organization's Mission Control",
      "- **Knowledge, how-tos and decisions:** the Organization's Knowledgebase.",
      "- **The look of an interface:** the Organization's Design System, where it has one",
      "- **Mail, calendar, chat, CRM:** Integrations.",
      "the decision register (`docs/decision-register.md`",
    ],
  } as const;
  const pointer = {
    cs: "Co Lazurio už má a jak se to použije, je v oddílu Co už Lazurio má v `manual/lazurio.md`.",
    en: "What Lazurio already has and how to use it is in What Lazurio already has in `manual/lazurio.md`.",
  } as const;
  const skill = {
    cs: "- **Co Lazurio už má, nestav.** Než volbu uděláš, projdi oddíl Co už Lazurio má v `manual/lazurio.md`.",
    en: "- **Do not build what Lazurio already has.** Before you choose, go through What Lazurio already has in `manual/lazurio.md`.",
  } as const;
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      });
      for (const item of items[locale])
        expect(outputs["manual/lazurio.md"]).toContain(item);
      expect(outputs["manual/working-here.md"].includes(pointer[locale])).toBe(
        journey.preset !== "hosted-personal",
      );
      expect(outputs[".agents/skills/new-module/SKILL.md"]).toContain(
        skill[locale],
      );
    }
});

// The remaining agent rules of the Lazurio Root's inventory
// (Lazurio/LazurioPlatform#757, Medium and Low; decision F14's addendum of
// 2026-11-02, base-instructions-104): each in one place, on the presets it
// holds for, in both languages, and none of them in AGENTS.md except the
// formal address, which stays there under a custom voice too.
test("the remaining rules of the Root's inventory each have one place in the manual or a skill, in both languages (Lazurio/LazurioPlatform#757)", () => {
  type Rule = {
    path: OutputPath;
    on: (preset: string) => boolean;
    cs: string;
    en: string;
  };
  const every = () => true;
  const building = (preset: string) => preset !== "hosted-personal";
  const vault = (preset: string) => preset !== "local";
  const working = "manual/working-here.md";
  const rules: readonly Rule[] = [
    {
      // Fresh approval (root manual/pull-request-handoff.md).
      path: working,
      on: every,
      cs: "`commit.oid` rovným `headRefOid` a `submittedAt` po `committedDate` posledního commitu.",
      en: "`commit.oid` equal to `headRefOid` and `submittedAt` later than the last commit’s `committedDate`.",
    },
    {
      // Decision 0132, its two missing sentences.
      path: working,
      on: every,
      cs: "Nový název nebo pojem nejdřív ověř v rozhodnutích a `ARCHITECTURE.md` (Pravidla hry jsou veřejná v `manual/lazurio.md`). Konkrétní rozpor otevřeně pojmenuj, ale odborný úsudek nikdy nepoužívej k převzetí obchodní, přístupové ani publikační pravomoci uživatele.",
      en: "Check a new name or concept against the decisions and `ARCHITECTURE.md` first (The rules of the game are public in `manual/lazurio.md`). Name a concrete conflict openly, but never use expert judgement to take over the user's business, access or Publication authority.",
    },
    {
      // The check of a new proposal (the root's ARCHITECTURE.md).
      path: working,
      on: every,
      cs: "Nový návrh musí jednoduše odpovědět: kdo je Owner, který Environment tvoří společnou bezpečnostní hranici,",
      en: "A new proposal must answer simply: who is the Owner, which Environment is the shared security boundary,",
    },
    {
      path: working,
      on: every,
      cs: "Potřebují-li odpovědi další skryté autority, registry nebo identity, návrh ještě není dost jednoduchý.",
      en: "When the answers need further hidden authorities, registries or identities, the proposal is not simple enough yet.",
    },
    {
      // Decision 0162: no new ChatGPT or claude.ai connector.
      path: working,
      on: every,
      cs: "ani nový konektor ChatGPT nebo claude.ai nikdy (decision 0162).",
      en: "or a new ChatGPT or claude.ai connector (decision 0162).",
    },
    {
      // A review of someone else's pull request.
      path: working,
      on: every,
      cs: "`git fetch origin pull/<číslo>/head`, `git worktree add --detach .worktrees/review/<repo>-pr-<číslo> <sha>`",
      en: "`git fetch origin pull/<number>/head`, `git worktree add --detach .worktrees/review/<repo>-pr-<number> <sha>`",
    },
    {
      // A secret only by its structure.
      path: working,
      on: every,
      cs: "- **Strukturu, nikdy hodnotu.** Když tajemství ukazuješ nebo ověřuješ, uveď jen jeho strukturu: jméno a `id` položky, jména polí a jestli je hodnota vyplněná.",
      en: "- **Structure, never the value.** When you show or check a secret, give only its structure: the item's name and `id`, the names of its fields and whether a value is set.",
    },
    {
      path: working,
      on: vault,
      cs: "(`bw list items`, `bw get item`, `bw create item`), pošli rovnou do příkazu, který hodnotu potřebuje, nebo přes filtr, který nechá jen takové klíče (u `bw list items`: `jq '[.[] | {id, name}]'`), nikdy do svého výstupu.",
      en: "(`bw list items`, `bw get item`, `bw create item`) goes straight into the command that needs the value or through a filter that keeps only such keys (for `bw list items`: `jq '[.[] | {id, name}]'`), never into your output.",
    },
    {
      // Decision 0196, with the Module Standard.
      path: working,
      on: building,
      cs: "- **Data modulu (decision 0196).** K datům modulu dosáhne Environment, ne člověk:",
      en: "- **Module data (decision 0196).** The Environment reaches a module's data, not a person:",
    },
    {
      path: working,
      on: building,
      cs: "takže modul s omezenými právy má vždy serverovou část a prohlížeč se k jeho úložišti nedostane.",
      en: "so a module with restricted rights always has a server part and the browser never reaches its store.",
    },
    {
      // Decision 0246 (it consolidates 0243), where access is decided.
      path: "manual/lazurio.md",
      on: every,
      cs: "Do každého Environmentu se vstupuje jen přes tailnet (decision 0246, cílový model; přechod není dokončený): do Environmentů Organizace přes tailnet jejího Conglomerate se zařízením, které schválil Admin Organizace, do Osobního Prostředí mimo Conglomerate přes osobní tailnet Lazuria, kde Admin není a zařízení si cílově schvaluje jeho uživatel sám.",
      en: "Every Environment is entered only through a tailnet (decision 0246, target model; the transition is not complete): an Organization's Environments through its Conglomerate's tailnet with a device the Organization Admin approved, a Personal Environment outside a Conglomerate through Lazurio's personal tailnet, which has no Admin and where, as the target, its user approves their own devices.",
    },
    {
      path: "manual/lazurio.md",
      on: every,
      cs: "obsluhuje `<app>.<vm>.<org>.lazurio.io` dostupné z tailnetu (Kdo rozhoduje o přístupu výše);",
      en: "serves `<app>.<vm>.<org>.lazurio.io` reachable from the tailnet (Who decides access above);",
    },
    {
      // Every rewrite of a branch, not only a fork's.
      path: working,
      on: every,
      cs: "- **Před přepsáním branche** (rebase, reset nebo force push) ověř každý commit, který přepsání zahodí: `git log --oneline <nová>..<stará>` je vypíše",
      en: "- **Before you rewrite a branch** (a rebase, a reset or a force push), check every commit the rewrite drops: `git log --oneline <new>..<old>` lists them",
    },
    {
      // A Release under a standing mandate a decision records.
      path: working,
      on: every,
      cs: "a ty jen na výslovný pokyn uživatele nebo podle stálého mandátu, který pro vymezený rozsah zapsalo rozhodnutí.",
      en: "and you only on the user's explicit instruction or under a standing mandate that a decision records for a defined scope.",
    },
    {
      // When in doubt, copy nothing.
      path: working,
      on: every,
      cs: "V pochybnosti obsah nekopíruj: zapiš jen issue v jeho scope nebo odkaz na místo, kde je.",
      en: "When in doubt, copy no content: file only an issue in its scope or a pointer to where it lives.",
    },
    {
      // A fork's release tag.
      path: working,
      on: every,
      cs: "a každý publikovaný stav má neměnný release tag, který se nikdy nepoužije znovu.",
      en: "and every published state has an immutable release tag that is never used again.",
    },
    {
      // A stuck procedure of an Integration.
      path: working,
      on: every,
      cs: "- **Zaseknutý nebo zastaralý postup** Integrace oprav u jeho zdroje, ne poznámkou v chatu:",
      en: "- **A stuck or outdated procedure** of an Integration is fixed at its source, not with a note in chat:",
    },
    {
      // The plan and the tests, and the refactor, also where personal
      // modules are built.
      path: working,
      on: every,
      cs: "## Plán a testy drží záměr",
      en: "## The plan and the tests hold the intent",
    },
    {
      path: working,
      on: every,
      cs: "## Přestavbu dělá agent (decision 0173)",
      en: "## A restructuring is done by an agent (decision 0173)",
    },
    {
      // A Python service against the Module Standard.
      path: working,
      on: building,
      cs: "Služba v Pythonu (stack `python-uv`) má stejný `package.json` s `runtime: uv` v `lazurio.preparation`",
      en: "A Python service (the stack `python-uv`) has the same `package.json` with `runtime: uv` in `lazurio.preparation`",
    },
    {
      path: ".agents/skills/module-standard/SKILL.md",
      on: every,
      cs: "Služba v Pythonu (stack `python-uv`) má v `lazurio.preparation` navíc `runtime: uv` a `uv_version`",
      en: "A Python service (the stack `python-uv`) adds `runtime: uv` and `uv_version` to `lazurio.preparation`",
    },
    {
      // A subagent's report is not proof.
      path: working,
      on: every,
      cs: "Když práci deleguješ na subagenta nebo jiného agenta, jeho vlastní hlášení není důkaz: QA gate drží ten, kdo delegoval, a výsledek ověří sám.",
      en: "When you delegate to a subagent or another agent, its own report is not proof: whoever delegated holds the QA gate and checks the result.",
    },
  ];
  const formal = {
    cs: "- Uživatele oslovuj formálně, vykej jim (vy, váš, vám malým písmenem, výzvy v množném čísle, bez minulého času, který by určil rod); pravidla psaná pro agenty zůstávají v ty.",
    en: "- Address users formally; in Czech that is vykání (vy, váš, vám in lowercase, imperatives in the plural, no past tense that would fix a gender), while rules written for agents keep ty.",
  } as const;
  const environments = [
    ...journeys,
    {
      preset: "hosted-organization-personal",
      machine: bindings.organizationPublic,
      os: "linux",
    },
  ] as const;
  for (const environment of environments)
    for (const locale of ["cs", "en"] as const) {
      const composition = {
        preset: environment.preset,
        machine: environment.machine,
        profile: presetProfile(environment.preset, environment.os, { locale }),
      };
      const outputs = renderOutputs(composition);
      const where = [environment.preset, environment.machine?.name, locale];
      for (const rule of rules) {
        const text = rule[locale];
        expect([
          ...where,
          rule.path,
          text,
          Boolean(outputs[rule.path]?.includes(text)),
        ]).toEqual([...where, rule.path, text, rule.on(environment.preset)]);
        expect([...where, text, outputs["AGENTS.md"].includes(text)]).toEqual([
          ...where,
          text,
          false,
        ]);
      }
      // The formal address keeps its plural and its gender rule in AGENTS.md
      // with the default voice and with a custom one.
      const custom = renderOutputs({
        ...composition,
        agentVoice: { overrides: { [locale]: "Piš krátce." } },
      });
      for (const agents of [outputs["AGENTS.md"], custom["AGENTS.md"]])
        expect([...where, agents.split("\n").includes(formal[locale])]).toEqual(
          [...where, true],
        );
      // Only the hosted-personal plan has no Organization's Mission Control.
      const plan =
        locale === "cs"
          ? "Plán v Mission Controlu Organizace drží obrys výsledku"
          : "The plan in the Organization's Mission Control holds the outline";
      expect([...where, outputs[working].includes(plan)]).toEqual([
        ...where,
        environment.preset !== "hosted-personal",
      ]);
    }
});

// Where ChatGPT and Claude sign in (root decision 0201, F19's addendum of
// 2026-10-15): an agent that read only the gh line sent the user to Tools,
// which has no AI sign-in (2026-11-03). Every Environment with Začínáme says
// it; a Team Environment, whose hosting prepares its AI, does not.
test("the manual says AI signs in at Začínáme, never Tools, and AGENTS.md names Začínáme, where the Environment has Začínáme", () => {
  const origin = "https://launchpad.example.lazurio.io";
  for (const identity of ["own-sign-in", "persona-account"] as const) {
    const ai = aiSignInRouting(origin, identity);
    expect(ai?.cs).toContain(
      `Nastavení → Začínáme \`${origin}/settings/start\``,
    );
    expect(ai?.cs).toContain("Nástroje přihlášení k AI nenabízejí");
    expect(ai?.en).toContain(
      `Settings → Začínáme \`${origin}/settings/start\``,
    );
    expect(ai?.en).toContain("Tools offers no AI sign-in");
    const [launchpad] = launchpadRouting(
      "hosted-organization-personal",
      origin,
      identity,
    );
    expect(launchpad?.cs).toContain("(AI v Začínáme)");
    expect(launchpad?.en).toContain("(AI in Začínáme)");
  }
  // A Team Environment has no Začínáme: neither the line nor the hint.
  for (const identity of ["brokered-organization", "none"] as const) {
    expect(aiSignInRouting(origin, identity)).toBeNull();
    const [launchpad] = launchpadRouting(
      "hosted-organization-team",
      origin,
      identity,
    );
    expect(launchpad?.cs).not.toContain("Začínáme");
    expect(launchpad?.en).not.toContain("Začínáme");
  }
});

// F39's addenda of 2026-11-14 and 2026-11-15: right after the sign-in point,
// wherever the Environment has the view, agents read that a card payment is
// the user's own in the view, with the card never filled, saved or read by
// them, and then that payments through the browser and Chrome's other windows
// over the page are declined.
test("the browser section says, right after sign-in, that the user pays by card in the view, then that payments through the browser and Chrome's windows are declined, and how to save a PDF", () => {
  const heads = {
    cs: {
      card: "- **Platba kartou.**",
      cardWords: [
        "platbu dělá uživatel sám ve své záložce v pohledu: je to jeho Publikace",
        "Ověření u banky (3D Secure)",
        // Pablo's review of #994: where the bank's check shows, as measured
        // with the view, and the way out when it does not.
        "ve vyskakovacím okně, ukáže se v pohledu přes stránku",
        "lištu „Stránka otevřela novou záložku“ s tlačítkem Otevřít",
        "požádej uživatele, ať zaplatí ve vlastním prohlížeči",
        "nikdy nevyplňuj, neukládej ani nečti",
        "nežádej o ně v chatu",
        // The protection as doctor reads it, and what happens when it fails.
        "kontrola `browser-payment-cards` v `lazurio doctor`",
        "„Save card?“",
        "nikdy na ně neklikej, ani přes Computer Use",
      ],
      cardNot: [
        "Ověření u banky (3D Secure) se ukáže ve stránce",
        "Prohlížeč kartu neuloží ani nedoplní",
      ],
      point: "- **Google Pay a okna Chromu.**",
      before: "- **Přihlášení a ověření.**",
      pdf: "`agent-browser --cdp 9222 --session <sezení> pdf <soubor>`",
      // Pablo's review of #984: no site is promised to offer another way.
      may: "Stránka pak může nabídnout jiný způsob platby",
      fallback: "zaplatí ve vlastním prohlížeči",
      promise: "Stránka pak nabídne",
    },
    en: {
      card: "- **Paying by card.**",
      cardWords: [
        "the user makes it themselves in their tab in the view: it is their Publication",
        "the bank's check (3D Secure)",
        "in a pop-up, the view shows it over the page",
        'the bar "The page opened a new tab" with its Open button',
        "ask the user to pay in their own browser",
        "Never fill in, save or read",
        "never ask for them in the chat",
        "the check `browser-payment-cards` of `lazurio doctor`",
        '"Save card?"',
        "never click it, not through Computer Use either",
      ],
      cardNot: [
        "The bank's check (3D Secure) shows in the page",
        "The browser neither saves nor fills cards",
      ],
      point: "- **Google Pay and Chrome's windows.**",
      before: "- **Sign-in and verification.**",
      pdf: "`agent-browser --cdp 9222 --session <session> pdf <file>`",
      may: "The page may then offer another way to pay",
      fallback: "they pay in their own browser",
      promise: "The page then offers",
    },
  } as const;
  for (const locale of ["cs", "en"] as const) {
    const words = heads[locale];
    const manualOf = (
      preset:
        | "hosted-organization-personal"
        | "hosted-personal"
        | "hosted-organization-team",
      machine: typeof bindings.organizationBrowser,
    ) =>
      renderManual({
        preset,
        machine,
        profile: presetProfile(preset, "linux", { locale }),
      })["manual/this-machine.md"] as string;
    for (const [preset, machine] of [
      ["hosted-organization-personal", bindings.organizationBrowser],
      ["hosted-personal", bindings.personalBrowser],
      ["hosted-organization-team", bindings.teamBrowser],
    ] as const) {
      const lines = manualOf(preset, machine).split("\n");
      const card = lines.findIndex((line) => line.startsWith(words.card));
      expect(card).toBeGreaterThan(0);
      expect(lines[card - 1]?.startsWith(words.before)).toBe(true);
      for (const phrase of words.cardWords)
        expect(lines[card]).toContain(phrase);
      for (const phrase of words.cardNot)
        expect(lines[card]).not.toContain(phrase);
      const at = lines.findIndex((line) => line.startsWith(words.point));
      expect(at).toBe(card + 1);
      expect(lines[at]).toContain(words.pdf);
      expect(lines[at]).toContain(words.may);
      expect(lines[at]).toContain(words.fallback);
      expect(lines[at]).not.toContain(words.promise);
    }
    // No view, no point.
    const withoutView = manualOf(
      "hosted-organization-personal",
      bindings.organization,
    );
    expect(withoutView).not.toContain(words.card);
    expect(withoutView).not.toContain(words.point);
  }
});

// Lazurio/LazurioPlatform #1274, the issue route: every Environment with a
// GitHub identity offers the user once to file their bug or idea about
// Lazurio and has the guide to a fixable report; a public Environment, which
// has no identity to file with, offers nothing and has neither. The English
// text names the options in English, and the attribution is the identity the
// agent acts under, never "their account".
test("the offer to file the user's bug and the guide to a fixable report render only where a GitHub identity can file, in each locale's own words (#1274)", () => {
  const environments = [
    ...journeys.map((journey) => ({ ...journey, files: true })),
    {
      preset: "hosted-organization-team",
      machine: bindings.teamPublic,
      os: "linux",
      files: false,
    },
    {
      preset: "hosted-organization-personal",
      machine: bindings.organizationPublic,
      os: "linux",
      files: false,
    },
  ] as const;
  const offer = {
    cs: "Chybu Lazuria od uživatele mu jednou nabídni zapsat",
    en: "Offer once to file the user's Lazurio bug",
  };
  const guide = {
    cs: "### Hlášení, které jde opravit bez doptávání",
    en: "### A report that can be fixed without asking back",
  };
  const asked = {
    cs: "„Zapsat do Lazuria“ (Doporučeno) a „Nezapisovat“",
    en: "“File it in Lazurio” (Recommended) and “Don't file it”",
  };
  for (const environment of environments)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset: environment.preset,
        machine: environment.machine,
        profile: presetProfile(environment.preset, environment.os, { locale }),
      });
      const manual = outputs["manual/working-here.md"];
      const label = [environment.preset, environment.files, locale];
      expect([...label, outputs["AGENTS.md"].includes(offer[locale])]).toEqual([
        ...label,
        environment.files,
      ]);
      expect([...label, manual.includes(guide[locale])]).toEqual([
        ...label,
        environment.files,
      ]);
      expect([...label, manual.includes(asked[locale])]).toEqual([
        ...label,
        environment.files,
      ]);
      expect([...label, /their GitHub account/.test(manual)]).toEqual([
        ...label,
        false,
      ]);
      if (locale === "en")
        expect([
          ...label,
          /Zapsat do Lazuria|Nezapisovat/.test(manual),
        ]).toEqual([...label, false]);
    }
});

// Decision 0254 (Lazurio/LazurioPlatform#1222): the Organization's door issues
// GEN4 SSH and browser entry credentials only for an Organization's
// Environments; a Personal Environment belongs to its person and the network of
// Personal Environments stays open for a separate decision, with today's state
// kept separate from the target in both locales across Personal, Work and Team
// Environments.
test("the manual limits the Organization's door to an Organization's Environments and keeps Personal Environments open (0254)", () => {
  const cases = [
    { preset: "hosted-personal", machine: bindings.personal },
    { preset: "hosted-organization-personal", machine: bindings.organization },
    { preset: "hosted-organization-team", machine: bindings.team },
  ] as const;
  const expected = {
    cs: {
      forbidden: "každý vstup přes SSH i web krátkodobé povolení",
      orgDoor:
        "Cílově, v GEN4, je každý vstup přes SSH i web do Prostředí Organizace krátkodobé povolení, které podle záznamu Organizace vydají ve chvíli vstupu její dveře a zapíšou, zatímco Lazurio Auth dokládá jen, kdo člověk je (decision 0254)",
      personalOpen:
        "Osobní Prostředí patří svému člověku a dveře Organizace o vstupu do něj nerozhodují: síť Osobních Prostředí, která z přihlášení potřebuje jen pas (Lazurio účet), zůstává v rozhodnutí 0254 otevřená pro samostatné rozhodnutí.",
      today:
        "Dnes ještě žádná Organizace vlastní dveře nemá, Lazurio Auth rozhoduje za všechny Organizace společně a do nasazení platí dosavadní cesty a klíče.",
      personalGithub:
        "vstup do Osobního Prostředí ale dál vyžaduje připojený GitHub (rozhodnutí 0245)",
      todayGithub:
        "Dnes se do Prostředí Organizace vstupuje přihlášením přes GitHub",
    },
    en: {
      forbidden:
        "every entry by SSH or in the browser is a short-lived credential",
      orgDoor:
        "As the target, in GEN4, every entry by SSH or in the browser into an Organization's Environments is a short-lived credential that the Organization's door issues from its record at the moment of entry and records, while Lazurio Auth proves only who the person is (decision 0254)",
      personalOpen:
        "A Personal Environment belongs to its person and an Organization's door does not decide entry into it: the network of Personal Environments, which needs only the passport (the Lazurio account) from the sign-in, stays open in decision 0254 for a separate decision.",
      today:
        "Today no Organization has its own door yet, Lazurio Auth decides for all Organizations together, and until deployment entries keep their present ways and keys.",
      personalGithub:
        "entry into a Personal Environment still requires a linked GitHub account (decision 0245)",
      todayGithub:
        "Today people enter an Organization's Environments by signing in through GitHub",
    },
  } as const;
  for (const { preset, machine } of cases)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset,
        machine,
        profile: presetProfile(preset, "linux", { locale }),
      });
      const lazurio = outputs["manual/lazurio.md"];
      const mechanisms = outputs["manual/mechanisms.md"];
      const rules = expected[locale];
      expect(lazurio).not.toContain(rules.forbidden);
      expect(lazurio).toContain(rules.orgDoor);
      expect(lazurio).toContain(rules.personalOpen);
      expect(lazurio).toContain(rules.today);
      expect(mechanisms).toContain(rules.personalGithub);
      expect(mechanisms).toContain(rules.todayGithub);
    }
});

// Decision 0247 named administrative-station exception: until service entry
// and managed routes carry the exception, only an individual human Work
// Environment explicitly named in the Deployment Repo's register of exceptions
// may use the dedicated edge key and pinned host key over the handover's
// tailnet hostname, strictly within the recorded target and purpose, stopping
// on any uncertainty while all other Environment routes stay `ssh <id>` only.
test("named administrative-station route rules bind to the exception record, target, purpose, identity and stop-on-uncertainty without widening other Environments (0247)", () => {
  const cases = [
    {
      preset: "hosted-organization-personal",
      machine: bindings.organization,
      carveOutInAgents: true,
    },
    {
      preset: "hosted-organization-personal",
      machine: bindings.organizationPublic,
      carveOutInAgents: false,
    },
    {
      preset: "hosted-organization-steward",
      machine: bindings.automated,
      carveOutInAgents: false,
    },
    {
      preset: "hosted-organization-sensitive",
      machine: bindings.sensitive,
      carveOutInAgents: false,
    },
    {
      preset: "hosted-personal",
      machine: bindings.personal,
      carveOutInAgents: false,
    },
    {
      preset: "hosted-organization-team",
      machine: bindings.team,
      carveOutInAgents: false,
    },
  ] as const;

  const checks = {
    cs: {
      agentsCarveOut:
        "jedinou výjimku pojmenovaného správního stanoviště (0247) vymezuje `manual/this-machine.md`",
      manualHeading:
        "- **Pojmenované správní stanoviště (výjimka podle rozhodnutí 0247):**",
      validRecordAndScope:
        "platný záznam v registru výjimek repozitáře nasazení schválený Vlastníkem Organizace výslovně uvádí toto Pracovní Prostředí jako zdrojové stanoviště, jmenovaného člověka a jeho roli Admina Organizace, přesné cílové Prostředí téže Organizace a konkrétní účel",
      activeAdminRole:
        "ověř aktivní domovský tailnet (`tailscale status --json`), trvající jmenování daného člověka do role Admina Organizace, platný záznam výjimky schválený Vlastníkem Organizace a shodu identity tohoto stanoviště i cílového hostitele",
      ownerRoleNotStandingIn:
        "samotná role Vlastníka Organizace ji pro vstup nikdy nenahrazuje a s koncem role Admina Organizace výjimka končí",
      noWidening:
        "Tato výjimka nerozšiřuje přístupy na jiný cíl, jiný účel ani opačný směr, nikdy nemíří do Osobního Prostředí ani do jiné Organizace a nikdy se nevztahuje na Osobní, Týmové, veřejné, citlivé ani Prostředí s automatizacemi jako zdroj",
      edgeKey: "`-i <klíč hrany> -o IdentitiesOnly=yes`",
      pinnedHostKey:
        "`HostKeyAlias`, vyhrazený soubor `UserKnownHostsFile`, `StrictHostKeyChecking=yes`, nikdy `ssh-keyscan` ani obecný `~/.ssh/known_hosts`",
      stopOnUncertainty:
        "Při jakékoli nejistotě — chybějící, zrušený nebo neověřený záznam výjimky schválený Vlastníkem Organizace, chybějící, skončená, odebraná nebo neověřená jmenovaná role Admina Organizace, nebo neshoda identity stanoviště, klíče hrany, otisku hostitele, tailnetu, cíle či účelu — se zastav a nahlas to uživateli; cestu nikdy neobcházej.",
      otherRoutesUnchanged:
        "Pro všechny ostatní cesty mezi Prostředími zůstává pravidlo `ssh <id Prostředí>` z předchozí odrážky beze změny.",
    },
    en: {
      agentsCarveOut:
        "the sole named administrative-station exception (0247) is governed by `manual/this-machine.md`",
      manualHeading:
        "- **Named administrative station (decision 0247 exception):**",
      validRecordAndScope:
        "an active entry in the Deployment Repo's register of exceptions authorized by the Organization Owner explicitly names this Work Environment as the source station, the appointed person and their Organization Admin role, the exact target Environment of the same Organization and the stated purpose",
      activeAdminRole:
        "verify the active home tailnet (`tailscale status --json`), the person's still-valid appointment to the Organization Admin role, the active Owner-authorized exception entry, and that both this station's identity and the target host's identity match",
      ownerRoleNotStandingIn:
        "the Organization Owner role alone never stands in for it for entry, and the exception ends when the Organization Admin role ends",
      noWidening:
        "This exception widens no access to any other target, purpose or reverse direction, never targets a Personal Environment or another Organization, and never applies to a Personal, Team, public or sensitive Environment or an Environment with automations as the source",
      edgeKey: "`-i <edge key> -o IdentitiesOnly=yes`",
      pinnedHostKey:
        "`HostKeyAlias`, a dedicated `UserKnownHostsFile`, `StrictHostKeyChecking=yes`, never `ssh-keyscan` and never the general `~/.ssh/known_hosts`",
      stopOnUncertainty:
        "On any uncertainty — a missing, withdrawn or unverified Owner-authorized exception entry, a missing, ended, revoked or unverified appointed Organization Admin role, or any mismatch of station identity, edge key, host key fingerprint, tailnet, target or purpose — stop and report it to the user; never work around the route.",
      otherRoutesUnchanged:
        "For every other route between Environments, the `ssh <environment id>` rule in the bullet above stands unchanged.",
    },
  } as const;

  for (const { preset, machine, carveOutInAgents } of cases)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset,
        machine,
        profile: presetProfile(preset, "linux", { locale }),
      });
      const agents = outputs["AGENTS.md"];
      const thisMachine = outputs["manual/this-machine.md"];
      const expected = checks[locale];
      expect(agents.includes(expected.agentsCarveOut)).toBe(carveOutInAgents);
      expect(thisMachine).toContain(expected.manualHeading);
      expect(thisMachine).toContain(expected.validRecordAndScope);
      expect(thisMachine).toContain(expected.activeAdminRole);
      expect(thisMachine).toContain(expected.ownerRoleNotStandingIn);
      expect(thisMachine).toContain(expected.noWidening);
      expect(thisMachine).toContain(expected.edgeKey);
      expect(thisMachine).toContain(expected.pinnedHostKey);
      expect(thisMachine).toContain(expected.stopOnUncertainty);
      expect(thisMachine).toContain(expected.otherRoutesUnchanged);
    }
});

test("worktree removal depends on role and preserved PR head, even without an Organization", () => {
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const manual = renderOutputs({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      })["manual/working-here.md"];
      const work = manual.split("## Worktree ")[1]?.split("\n## ")[0];
      expect(work).toBeDefined();
      expect(work).not.toContain("origin/main");
      expect(work).not.toMatch(/worktree (?:prune|remove --force)/);
      for (const part of [
        "companiesascode.worktree.v1",
        "conversation_origin",
        "git worktree list --porcelain",
        "headRefOid",
        "git status --porcelain --ignored -uall",
        ...(locale === "cs"
          ? [
              "ponechá kopii po dobu otevřeného PR",
              "i bez verdiktu, i u otevřeného PR",
              "Od první opravy jsi autor",
              "i po squash a smazání větve",
              "plánovaná úloha ani záloha",
              "doloženě obnovitelné bez odkazů ven a zopakuj kontrolu",
              "Při odkazu ven, chybě, neshodě či pochybnosti zastav mazání a ponech sidecar i zbývající kopii.",
              "Po úspěchu ověř, že cesta nezůstala na disku ani jako neplatný odkaz a chybí v úplném, úspěšně načteném seznamu worktrees. Až obě kontroly projdou, smaž sidecar v samostatném dalším volání.",
            ]
          : [
              "keep their copy while the PR is open",
              "even without a verdict and even on an open PR",
              "The first edit makes you an author",
              "even after squash and branch deletion",
              "scheduled job or backup",
              "proven reproducibility and no outward links, then recheck",
              "On outward links, errors, mismatch or doubt, stop and keep the sidecar and any remaining copy.",
              "After success, verify the path is gone from disk (even as a dangling link) and from the complete, successfully read worktree list. Only if both checks pass, delete the sidecar in a separate follow-up call.",
            ]),
      ])
        expect(work).toContain(part);
    }
});

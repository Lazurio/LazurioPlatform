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
  buddyPublicationRules,
  buddyWindowRouting,
  launchpadRouting,
  publicationRules,
  questionTool,
  threadContact,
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
  workRelationships,
} from "./fixtures/machine-bindings";
import organization from "./fixtures/machine-context.json";
import personal from "./fixtures/machine-context-personal.json";
import { runChild } from "./fixtures/run-child";
import { tryBinding } from "./fixtures/try-environments";

const os = executionOs(process.platform);

for (const locale of ["cs", "en"] as const) {
  test(`agents distinguish Autonomous from Work even under the old label (${locale})`, () => {
    const cs = locale === "cs";
    const outputs = renderOutputs({
      preset: "hosted-organization-steward",
      machine: bindings.automated,
      profile: presetProfile("hosted-organization-steward", "linux", {
        locale,
      }),
    });
    const agents = outputs["AGENTS.md"];
    expect(agents).toContain(cs ? "Autonomní" : "Autonomous");
    const manual = outputs["manual/mechanisms.md"];
    for (const phrase of cs
      ? [
          "Osobní Prostředí",
          "Pracovní Prostředí",
          "Týmové Prostředí",
          "Autonomní Prostředí",
          "I v Pracovním Prostředí mohou běžet automatizace",
          "určený Vlastník nebo Admin Organizace",
        ]
      : [
          "Personal Environment",
          "Work Environment",
          "Team Environment",
          "Autonomous Environment",
          "A Work Environment can also run automations",
          "designated Organization Owner or Organization Admin",
        ])
      expect(manual).toContain(phrase);
    const label = cs
      ? "Pracovní Prostředí s automatizacemi"
      : "Work Environment with automations";
    // Only the two explanations of the current UI may use the old name.
    for (const path of ["AGENTS.md", ...manualPaths] as const) {
      const text = outputs[path];
      const explainsLabel = path === "manual/mechanisms.md";
      const labels = text.match(
        /(?:Pracovní )?Prostředí s automatizacemi|(?:Work )?Environments? with automations|automation Environments?/gi,
      );
      expect(labels ?? [], path).toEqual(explainsLabel ? [label] : []);
    }
    for (const text of [agents, manual]) {
      expect(text).not.toMatch(
        /jen tři|znají tři druhy|only three kinds|know three kinds|plain Work Environment/,
      );
    }
    const glossary = outputs["manual/glossary.md"];
    const row = glossary
      .split("\n")
      .filter((line) =>
        line.startsWith(
          cs ? "| Autonomní Prostředí |" : "| Autonomous Environment |",
        ),
      );
    expect(row).toHaveLength(1);
    expect(row[0]).toContain("Henry");
    expect(row[0]).toContain("hosted-organization-steward");
    expect(outputs["manual/this-machine.md"]).toContain(
      cs
        ? "Autonomní Prostředí Henryho Organizace"
        : "Autonomous Environment of the Organization's Henry",
    );
  });
}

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
    for (const text of [cs["manual/lazurio.md"], en["manual/lazurio.md"]]) {
      expect(text).toContain("CODEOWNERS");
      expect(text).toContain("pull request");
    }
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
      for (const path of [
        "AGENTS.md",
        "manual/working-here.md",
        "manual/mechanisms.md",
      ] as const) {
        expect(outputs[path]).not.toMatch(
          /select\(\.type != "Bot"\)|bez botů|no bots|vynech boty|exclude bots/i,
        );
      }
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
        expect(outputs["AGENTS.md"]).toContain("manual/this-machine.md");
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
      expect(outputs["AGENTS.md"]).not.toContain("`100.64.0.x`");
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

for (const journey of journeys)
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
test("work products go to the Documents folder", () => {
  for (const journey of journeys) {
    const agents = renderOutputs({
      preset: journey.preset,
      machine: journey.machine,
      profile: presetProfile(journey.preset, journey.os),
    })["AGENTS.md"];
    expect(agents).toContain("~/Documents/");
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
      expect(agents).toContain("lazurio files link");
      expect(agents).toContain(origin);
      expect(manual).toContain(`${origin}/files`);
      expect(manual).toContain(`${origin}/settings/tools`);
      expect(manual).toContain("127.0.0.1");
      expect(manual).toMatch(/mimo panel|outside the panel/);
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
    }
});

test("where the binding names Buddy GEN4, agents point the user to his window in Lazurio and never write to him; no file names his window's origin", () => {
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
    cs: "S Buddym nekomunikuješ ani ho neupozorňuješ",
    en: "Do not message or notify Buddy",
  } as const;
  for (const locale of ["cs", "en"] as const) {
    const outputs = renderOutputs({
      preset: "hosted-personal",
      machine: gen4,
      profile: presetProfile("hosted-personal", "linux", { locale }),
    });
    for (const path of ["manual/this-machine.md"] as const) {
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
  }
  // No Environment names an address of his, and one without him no window.
  const every = [
    { preset: "hosted-personal" as const, machine: gen4, os: "linux" as const },
    ...allowedPresets(tryBinding()).map((preset) => ({
      preset,
      machine: tryBinding(),
      os: "linux" as const,
    })),
    ...journeys,
  ];
  for (const { preset, machine, os } of every)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset,
        machine,
        profile: presetProfile(preset, os, { locale }),
      });
      for (const text of Object.values(outputs)) {
        expect(text).not.toContain("https://buddy.");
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
test("both locales route live decisions and changes without embedding the operating manual", () => {
  for (const { preset, machine, os } of journeys)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset,
        machine,
        profile: presetProfile(preset, os, { locale }),
      });
      const agents = outputs["AGENTS.md"];
      expect(agents).toContain(questionTool[locale]);
      for (const term of [
        "CODEX_SANDBOX_NETWORK_DISABLED",
        "lazurio update",
        "Linux",
        "manual/working-here.md",
        "~/Documents/",
        "/tmp",
      ])
        expect(agents.toLowerCase()).toContain(term.toLowerCase());
      expect(agents).not.toMatch(/Windows|macOS|_GEN3/);
      if (agents.includes("Draft pull request")) {
        expect(agents).toContain("assignee");
        expect(agents).toMatch(/přesného commitu|exact commit/);
        expect(agents).toMatch(/ignorovaných|ignored/);
        expect(agents).toMatch(/záloh|backups/);
        expect(agents).toMatch(/Otázky a nejistoty|questions and uncertainty/i);
        expect(agents).toMatch(/klienty|customers/);
      }
      for (const text of Object.values(outputs))
        expect(text).not.toMatch(
          /\?\/lazurio publish|AI Kolega|Automated Environment/,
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
    { preset: "local", machine: null, os: "linux", kinds: false },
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

// Decision F14's addendum of 2026-10-28: Publication as one block, in the
// Owner's meaning and since 2026-12-26 in shorter words, replaces the rule and its scope line of 2026-10-27. The whole
// block is in AGENTS.md on every Environment but a public one and in the
// manual's Publication section; Buddy, who delegates and does not code, and a
// public Environment's manual get the bullets from the definition on. Each
// appears once and in one piece, a Team Environment's merge line follows the
// block, and no generated file keeps an earlier wording.
test("Publication is one block in AGENTS.md, the manual and Buddy's rules, and the earlier wordings are gone (F14 addendum of 2026-10-28)", () => {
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
    // The advance without its exception for messages to people (#1715).
    "Když ti uživatel Publikaci dovolí předem",
    "If the user allows Publication in advance",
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
      // consent given in advance holds for a task or the thread until it is
      // taken back, never for a message to a person (#1715), and the latest
      // word counts.
      for (const part of locale === "cs"
        ? [
            "Na „napiš mu“ či „odpověz mu“ připrav jen koncept.",
            "Pro zprávy lidem platí jen jejich pravidlo. Jinak se souhlasem předem pro úkol či vlákno publikuj po dokončení bez ptaní.",
            "Trvá do odvolání. Platí poslední pokyn uživatele.",
          ]
        : [
            "“Write to them” or “reply to them” means draft only.",
            "For messages to people, use only the message rule. Otherwise, with advance consent for a task or thread, publish when done without asking again.",
            "Consent lasts until revoked. Follow the user's latest instruction.",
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
            ? "Pokud uživatel předem dovolil pro tento úkol nebo celé vlákno Publikaci změn z pull requestu a souhlas neodvolal, přeskoč dvojotázku"
            : "If the user gave advance consent to Publish the changes in the pull request for this task or the whole thread and hasn't withdrawn it, skip the pair of questions",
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

test("the network stays put and both documents require an explicit request to message another thread", () => {
  for (const journey of journeys)
    for (const locale of ["cs", "en"] as const) {
      const output = renderOutputs({
        preset: journey.preset,
        machine: journey.machine,
        profile: presetProfile(journey.preset, journey.os, { locale }),
      });
      const agents = output["AGENTS.md"];
      expect(agents).toContain(
        locale === "cs" ? "nikdy nepřepínej" : "Never switch",
      );
      if (agents.includes("Draft pull request"))
        expect(agents).toContain(threadsRule[locale]);
      for (const text of [agents, output["manual/working-here.md"]]) {
        expect(text).toContain(threadContact[locale]);
        expect(text).toMatch(
          locale === "cs"
            ? /jinému vláknu.*jen na výslovné přání uživatele/i
            : /message another thread only when the user explicitly asks/i,
        );
        expect(text).not.toMatch(
          /napiš mu přímo|contact (it|the user's other thread) directly/i,
        );
      }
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
        "Tato výjimka nerozšiřuje přístupy na jiný cíl, jiný účel ani opačný směr, nikdy nemíří do Osobního Prostředí ani do jiné Organizace a nikdy se nevztahuje na Osobní, Týmové, veřejné, citlivé ani Autonomní Prostředí jako zdroj",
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
        "This exception widens no access to any other target, purpose or reverse direction, never targets a Personal Environment or another Organization, and never applies to a Personal, Team, public, sensitive or Autonomous Environment as the source",
      edgeKey: "`-i <edge key> -o IdentitiesOnly=yes`",
      pinnedHostKey:
        "`HostKeyAlias`, a dedicated `UserKnownHostsFile`, `StrictHostKeyChecking=yes`, never `ssh-keyscan` and never the general `~/.ssh/known_hosts`",
      stopOnUncertainty:
        "On any uncertainty — a missing, withdrawn or unverified Owner-authorized exception entry, a missing, ended, revoked or unverified appointed Organization Admin role, or any mismatch of station identity, edge key, host key fingerprint, tailnet, target or purpose — stop and report it to the user; never work around the route.",
      otherRoutesUnchanged:
        "For every other route between Environments, the `ssh <environment id>` rule in the bullet above stands unchanged.",
    },
  } as const;

  for (const { preset, machine } of cases)
    for (const locale of ["cs", "en"] as const) {
      const outputs = renderOutputs({
        preset,
        machine,
        profile: presetProfile(preset, "linux", { locale }),
      });
      const agents = outputs["AGENTS.md"];
      const thisMachine = outputs["manual/this-machine.md"];
      const expected = checks[locale];
      expect(agents).toContain("manual/this-machine.md");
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

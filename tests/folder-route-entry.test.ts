import { expect, test } from "bun:test";
import type { MachineBinding } from "../src/folder/machine-binding";
import { presetProfile } from "../src/folder/presets";
import { renderOutputs } from "../src/folder/preview";
import { assignments, binding, bindings } from "./fixtures/machine-bindings";
import work from "./fixtures/machine-context.json";

function source(ids: string[]) {
  const personal = bindings.personalAssigned;
  const peer = personal.relationships?.peers.find(
    (entry) => entry.access === "assigned",
  );
  if (!peer?.ssh) throw new Error("Missing assigned fixture");
  const ssh = peer.ssh;
  const peers = ids.map((environment, i) => ({
    ...peer,
    environment,
    organization: "forge-group",
    name: `edge-${i}`,
    ssh: { ...ssh, host: `gateway-${i}.example.invalid` },
  }));
  return {
    ...personal,
    relationships: {
      zone: "personal" as const,
      peers: [
        ...peers,
        ...(bindings.personalRelated.relationships?.peers ?? []),
      ],
    },
  };
}

function targets(text: string): string[] | null {
  return text.match(/lazurio organization target [^`\n]+/gu);
}

function chapter(text: string, title: string) {
  const parts = text.split(`\n## ${title}\n`);
  expect(parts).toHaveLength(2);
  return parts[1]?.split("\n## ")[0] ?? "";
}

for (const locale of ["cs", "en"] as const) {
  const cs = locale === "cs";
  const personal = (machine: MachineBinding) =>
    renderOutputs({
      preset: "hosted-personal",
      machine,
      profile: presetProfile("hosted-personal", "linux", { locale }),
    });
  const routes = cs
    ? "Z tohohle osobního Remote Environmentu"
    : "From this personal Remote Environment";

  test(`named routes expose exact IDs and one command per assignment: ${locale}`, () => {
    const ids = [
      "desk-a.west-zone",
      "desk-b.west-zone",
      "desk-a.east-zone",
    ] as const;
    const out = personal(source([...ids, ids[0]]));
    const root = out["AGENTS.md"];
    const machine = out["manual/this-machine.md"];
    const entry = chapter(machine, routes);
    const anchor = `(manual/this-machine.md#${routes.toLowerCase().replaceAll(" ", "-")})`;
    expect(root).toContain(anchor);
    expect(root.indexOf(anchor)).toBeLessThan(
      root.indexOf("lazurio organization target <id> --json"),
    );
    expect(root).toContain(
      cs ? "síťové ID za `ssh`" : "network ID after `ssh`",
    );
    expect([...(root.match(/^- `ssh [^`]+`$/gmu) ?? [])]).toEqual(
      ids.map((id) => `- \`ssh ${id}\``),
    );
    expect(targets(entry)).toEqual(
      ids.map((id) => `lazurio organization target ${id} --json`),
    );
    for (const id of ids) {
      expect(root).toContain(`\`ssh ${id}\``);
      expect(entry).toContain(
        `\`forge-group\` · \`lazurio organization target ${id} --json\``,
      );
    }
    const single = personal(source([ids[0]]));
    const singleRoute = chapter(single["manual/this-machine.md"], routes);
    expect(targets(singleRoute)).toEqual([
      `lazurio organization target ${ids[0]} --json`,
    ]);
    expect(entry).not.toMatch(/edge-\d|gateway-\d/u);
    expect(machine.split("gateway-0.example.invalid")).toHaveLength(2);
    expect(entry).toContain("example-workspace.tailnet.example.invalid");
    expect(entry).toContain("t3_environment_links");
    expect(entry).toContain("`environmentId`");
    expect(entry).toContain("lazurio organization instructions <id> --json");
    expect(entry).toContain(
      cs ? "stejným celým síťovým ID" : "same full network ID",
    );
  });

  test(`managed routes need no recorded peer and no derived ID: ${locale}`, () => {
    for (const machine of [
      bindings.personal,
      bindings.personalRelated,
      {
        ...bindings.personal,
        accessService: { origin: "http://host.tailnet.example.invalid:8444" },
      },
    ]) {
      const o = personal(machine);
      const entry = chapter(o["manual/this-machine.md"], routes);
      expect(entry).not.toContain("lazurio organization target ");
      expect(o["AGENTS.md"]).not.toMatch(/^- `ssh [a-z0-9-]+\.[a-z0-9-]+`/mu);
      expect(o["AGENTS.md"]).toContain(
        "lazurio organization target <id> --json",
      );
      expect(entry).toContain("`Host <id>`");
      expect(entry).toContain(cs ? "bez peeru" : "without a peer");
      expect(entry).toContain(
        cs
          ? "z uzlu, hostitele, loginu, názvu Organizace ani `environmentId`"
          : "from a node, host, login, Organization name or `environmentId`",
      );
    }
  });

  test(`invalid arguments never reach generated shell commands: ${locale}`, () => {
    for (const id of [
      "-v",
      "desk.host other",
      "desk.host\n",
      "desk.$(id)",
      "a.b;c",
    ])
      expect(() => personal(source([id]))).toThrow("Invalid Machine peer");
  });

  test(`every short alias has a target as well as SSH: ${locale}`, () => {
    const ids = Array.from({ length: 80 }, (_, i) => `desk-${i}.west-zone`);
    const out = personal(source(ids));
    const entry = chapter(out["manual/this-machine.md"], routes);
    expect(targets(entry)).toEqual(
      ids.map((id) => `lazurio organization target ${id} --json`),
    );
    for (const id of ids) {
      expect(out["AGENTS.md"]).toContain(`\`ssh ${id}\``);
      expect(out["AGENTS.md"].split(id)).toHaveLength(2);
    }
  });

  for (const [preset, sensitive] of [
    ["hosted-organization-personal", false],
    ["hosted-organization-sensitive", true],
  ] as const) {
    test(`identity before local advice: ${preset} / ${locale}`, () => {
      const machine = binding({
        ...work,
        machine: { ...work.machine, name: "desk-a", id: "west-zone-desk-a" },
        owner: {
          ...work.owner,
          organization: "forge-group",
          organization_key: "DifferentKey",
          assignment: assignments.operator,
        },
        network: { ...work.network, headscale_hostname: "another-node" },
      });
      const o = renderOutputs({
        preset,
        machine: sensitive ? bindings.sensitive : machine,
        profile: presetProfile(preset, "linux", { locale }),
      });
      const root = chapter(
        o["AGENTS.md"],
        cs ? "Nejdřív dohledat kontext" : "Find the context first",
      );
      const heading = cs ? "Ověření cíle" : "Verify the destination";
      const anchor = `(manual/this-machine.md#${heading.toLowerCase().replaceAll(" ", "-")})`;
      const before = root.split("organizations/<org>/AGENTS.md")[0] ?? "";
      expect(before).toContain(anchor);
      expect(before).not.toContain("working-here.md");
      const gate = chapter(o["manual/this-machine.md"], heading);
      expect(gate).not.toMatch(
        /working-here|modules\.manifest|MAP\.md|GLOSSARY|lazurio (organization list|module)|organizations\/\*/u,
      );
      expect(gate).toContain(cs ? "ověřený export" : "verified export");
      expect(gate).toContain(
        cs ? "bez živé identity" : "without live identity",
      );
      expect(gate).toContain(
        cs
          ? "Nikdy na něj sám nepřecházej"
          : "Never switch to it automatically",
      );
      expect(gate).toContain(cs ? "radu ke změně" : "advice on a change");
      expect(root).toContain(
        cs ? "před radou i hledáním" : "before advice or research",
      );
      const next = root.indexOf(cs ? "dalším volání" : "subsequent call");
      expect(next).toBeGreaterThan(root.indexOf(anchor));
      expect(root.indexOf("manual/working-here.md")).toBeGreaterThan(next);
      expect(o["manual/working-here.md"]).not.toContain("context.machine");
      if (sensitive) {
        expect(gate).not.toContain("machine inspect");
        expect(root).not.toContain("organization instructions");
        expect(gate).toContain(
          cs ? "schváleným místním zdrojem" : "approved local source",
        );
      } else {
        expect(
          before.indexOf("organization instructions <id> --json"),
        ).toBeGreaterThan(before.indexOf(anchor));
        expect(gate).toContain("lazurio machine inspect");
        expect(gate).toContain("`-<name>`");
        expect(gate).toContain("`<name>.<zone>`");
        expect(gate).not.toMatch(/forge-group|DifferentKey|another-node/u);
        expect(root).toContain(cs ? "Předané neměň" : "Keep the handed-off ID");
      }
    });
  }

  test(`no targeted route for other profiles: ${locale}`, () => {
    for (const [preset, machine] of [
      ["hosted-organization-personal", bindings.organizationPublic],
      ["hosted-organization-team", bindings.assignedTeam],
      ["hosted-organization-steward", bindings.automated],
    ] as const) {
      const out = renderOutputs({
        preset,
        machine,
        profile: presetProfile(preset, "linux", { locale }),
      });
      for (const text of [out["AGENTS.md"], out["manual/this-machine.md"]]) {
        expect(text).not.toMatch(
          /lazurio organization (target|instructions) |context\.machine/u,
        );
        expect(text).not.toContain(
          cs ? "## Ověření cíle\n" : "## Verify the destination\n",
        );
      }
    }
  });
}

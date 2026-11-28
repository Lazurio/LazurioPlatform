import { describe, expect, test } from "bun:test";
import { brainPaths, releaseCommand } from "../src/brain/pin";
import { renderBrainUnits, unitOwnerOf } from "../src/brain/units";
import released from "./fixtures/brain-units-released.json";

// The units every released Lazurio wrote, byte for byte, rendered from the
// release tags (tests/fixtures/brain-units-released.json; the command is
// `{{command}}`). The canary of v0.1.31-rc.2 found that a release which
// adds a line to a unit read the unit every earlier release wrote as
// foreign, so the brain was left alone. Every shape here must stay
// Lazurio's, and the newest must be what this release writes: a change to
// `renderBrainUnits` fails here until the release that ships it is added
// as a new entry, with the earlier ones kept (and `brainUnitShapes` of
// `src/brain/units.ts` recognizes the earlier shape).

type Shape = Readonly<{
  releases: readonly string[];
  units: Readonly<Record<string, Readonly<Record<string, string>>>>;
}>;
const shapes = released as readonly Shape[];
const paths = brainPaths("/home/person");
const commit = "0123456789abcdef0123456789abcdef01234567";
const commands: Readonly<Record<string, string>> = {
  pinned: releaseCommand(paths, commit),
  interim: paths.interimCommand,
};
const commandOf = (kind: string) =>
  commands[kind.split("+")[0] as string] as string;
const text = (kind: string, raw: string) =>
  raw.replaceAll("{{command}}", commandOf(kind));

describe("the units every released Lazurio wrote", () => {
  test("every shape, with or without the model, is Lazurio's", () => {
    let checked = 0;
    for (const shape of shapes)
      for (const [kind, units] of Object.entries(shape.units))
        for (const [name, raw] of Object.entries(units)) {
          expect([
            shape.releases.at(-1),
            kind,
            name,
            unitOwnerOf(paths, name, text(kind, raw)),
          ]).toEqual([shape.releases.at(-1), kind, name, "lazurio"]);
          checked++;
        }
    // Two shapes, four kinds (pinned or interim, with or without the model),
    // three units.
    expect(checked).toBe(24);
  });

  test("the newest shape is what this release writes", () => {
    const newest = shapes.at(-1) as Shape;
    for (const [kind, units] of Object.entries(newest.units)) {
      const rendered = renderBrainUnits(
        commandOf(kind),
        kind.endsWith("+meaning"),
      );
      for (const [name, raw] of Object.entries(units))
        expect(rendered[name]).toBe(text(kind, raw));
    }
  });

  test("a unit Lazurio did not write stays foreign: any other line, another command, the marker alone", () => {
    for (const shape of shapes)
      for (const [kind, units] of Object.entries(shape.units))
        for (const name of [
          "gbrain.service",
          "lazurio-gbrain-refresh.service",
        ]) {
          const own = text(kind, units[name] as string);
          expect(unitOwnerOf(paths, name, `${own}Environment=OTHER=1\n`)).toBe(
            "foreign",
          );
          expect(
            unitOwnerOf(
              paths,
              name,
              own.replaceAll(commandOf(kind), "/usr/local/bin/gbrain"),
            ),
          ).toBe("foreign");
        }
    const marker = (shapes[0] as Shape).units.pinned?.["gbrain.service"]?.split(
      "\n",
    )[0] as string;
    expect(unitOwnerOf(paths, "gbrain.service", `${marker}\n[Unit]\n`)).toBe(
      "foreign",
    );
  });
});

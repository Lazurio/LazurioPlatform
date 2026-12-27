import { expect, test } from "bun:test";
import { themeAnswer } from "@lazurio/platform/launchpad/theme-routes";
import { parseThemeAnswer } from "@lazurio/platform/launchpad/theme-view";
import { stoneColour, themeOutcome, themeSaid } from "./themeView";

test("every theme of the Launchpad has a stone in both appearances", () => {
  const read = parseThemeAnswer(
    themeAnswer({ theme: "lazurio", revision: 0, setAt: null }),
  );
  const colours = (dark: boolean) =>
    (read?.choices ?? []).map((theme) => stoneColour(theme, dark));
  for (const dark of [true, false]) {
    expect(colours(dark).length).toBeGreaterThan(1);
    // Two alike could not be told apart.
    expect(new Set(colours(dark)).size).toBe(colours(dark).length);
  }
});

test("a change of the theme says who was faster", () => {
  const refused = (status: number, reason: string) =>
    themeOutcome({
      ok: false,
      status,
      value: { kind: "blocked", reason },
    });
  const answered = (value: unknown) =>
    themeOutcome({ ok: true, status: 200, value });
  expect(
    answered(themeAnswer({ theme: "lazurio", revision: 1, setAt: null })),
  ).toBe("saved");
  // Not the Launchpad's answer to it, so nobody knows it was changed.
  expect(answered({})).toBe("failed");
  expect(answered(null)).toBe("failed");
  expect(refused(409, "theme-changed")).toBe("changed");
  expect(refused(409, "theme-busy")).toBe("failed");
  expect(refused(403, "public-environment")).toBe("fixed");
  expect(themeOutcome(null)).toBe("failed");
});

test("a theme goes for saved only while it is the one that holds", () => {
  const said = (outcome: Parameters<typeof themeSaid>[0]["outcome"]) => [
    themeSaid({ theme: "jade", outcome }, "jade"),
    themeSaid({ theme: "jade", outcome }, "ruby"),
  ];
  // Somebody changed it right after.
  expect(said("saved")).toEqual(["saved", null]);
  // Only the answer was lost, or the change with it.
  expect(said("failed")).toEqual(["saved", "failed"]);
  expect(said("changed")).toEqual(["changed", "changed"]);
  expect(said("fixed")).toEqual(["fixed", "fixed"]);
});

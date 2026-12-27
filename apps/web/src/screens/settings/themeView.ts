import {
  parseThemeAnswer,
  type ThemeChoiceView,
} from "@lazurio/platform/launchpad/theme-view";
import type { Answer } from "./readings";

/** The colour a theme is recognised by, in the appearance Chat has. */
export const stoneColour = (theme: ThemeChoiceView, dark: boolean): string =>
  ((dark ? theme.dark : undefined) ?? theme.light)["--lz-accent"];

/** What a change of the theme answered. `changed`: somebody was faster, and
 * the theme read again is theirs. */
export type ThemeOutcome = "saved" | "changed" | "fixed" | "failed";

export function themeOutcome(answer: Answer | null): ThemeOutcome {
  if (answer?.ok === true)
    return parseThemeAnswer(answer.value) === null ? "failed" : "saved";
  const reason = (answer?.value as { reason?: unknown } | null | undefined)
    ?.reason;
  return reason === "theme-changed"
    ? "changed"
    : reason === "public-environment"
      ? "fixed"
      : "failed";
}

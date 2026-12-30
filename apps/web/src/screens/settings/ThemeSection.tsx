import { Radio } from "@base-ui/react/radio";
import type { ThemeView } from "@lazurio/platform/launchpad/theme-view";
import { useGT } from "gt-react";
import { type CSSProperties, useState } from "react";
import {
  SettingsRow,
  SettingsSection,
} from "~/components/settings/settingsLayout";
import { RadioGroup } from "~/components/ui/radio-group";
import { environmentChanged } from "~/host/host";
import { useHere } from "./environmentAtoms";
import { ReadingRow } from "./ReadingRow";
import { ask, readAgain, useReading } from "./readings";
import { themeAtom } from "./themeAtoms";
import {
  stoneColour,
  type ThemeOutcome,
  themeOutcome,
  themeSaid,
} from "./themeView";

/** The Environment's theme: a stone for each one it may take. The choice is
 * saved at once, at the revision that was read. */
export function ThemeSection() {
  const gt = useGT();
  const reading = useReading(themeAtom);
  return (
    <SettingsSection title={gt`Theme of the Environment`}>
      <ReadingRow title={gt`Theme of the Environment`} reading={reading}>
        {(view) => (
          <Stones
            view={view}
            stale={reading.state === "read" && reading.stale}
          />
        )}
      </ReadingRow>
    </SettingsSection>
  );
}

function Stones({
  view,
  stale,
}: Readonly<{
  view: ThemeView;
  /** The theme may be another one by now, and so may its revision. */
  stale: boolean;
}>) {
  const gt = useGT();
  const here = useHere();
  const [pending, setPending] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Readonly<{
    theme: string;
    outcome: ThemeOutcome;
    over: ThemeView | undefined;
  }> | null>(null);
  // What a save said holds over the reading that was the last one then: a
  // newer one says itself what the theme is.
  const last = answer?.over === view ? answer : null;
  const words: Readonly<Record<ThemeOutcome, string>> = {
    saved: gt`Saved.`,
    changed: stale
      ? gt`Not saved: the theme changed elsewhere meanwhile.`
      : gt`Not saved: the theme changed elsewhere meanwhile. The one chosen now is the current one.`,
    fixed: gt`Not saved: a public Environment keeps its theme.`,
    failed: stale
      ? gt`It could not be verified whether the change was saved.`
      : gt`The theme could not be changed. Try again.`,
  };
  // The one being saved is shown chosen; refused, the saved one again.
  const saved = stale && last?.outcome === "saved" ? last.theme : view.theme;
  const said = last && themeSaid(last, saved);
  const chosen = pending ?? saved;
  const label = view.choices.find(({ id }) => id === chosen)?.label ?? chosen;
  const team = here.state === "read" && here.value.environment.kind === "team";

  async function choose(theme: string) {
    if (pending !== null || stale || theme === saved) return;
    setPending(theme);
    setAnswer(null);
    const outcome = themeOutcome(
      await ask("/api/theme/set", {
        body: { theme, revision: view.revision },
      }).catch(() => null),
    );
    environmentChanged();
    const { last: over } = await readAgain(themeAtom);
    setPending(null);
    setAnswer({ theme, outcome, over });
  }

  return (
    <SettingsRow
      title={here.state === "read" ? here.value.name : gt`This Environment`}
      description={
        <>
          {team
            ? gt`This Team Environment has one theme for everybody.`
            : gt`The colours of Chat, Apps and Lazurio Bots in this Environment.`}
          <span className="block pt-1 text-foreground">{label}</span>
          <span
            role="status"
            className={`block not-empty:pt-1 ${said === "saved" ? "" : "text-destructive-foreground"}`}
          >
            {said && words[said]}
          </span>
        </>
      }
      control={
        <RadioGroup
          aria-label={gt`Theme of the Environment`}
          className="flex-row flex-wrap gap-1 rounded-xl bg-muted/60 p-1"
          value={chosen}
          onValueChange={(value) => void choose(String(value))}
        >
          {view.choices.map((theme) => (
            <Radio.Root
              key={theme.id}
              value={theme.id}
              aria-label={theme.label}
              title={theme.label}
              className="flex size-9 cursor-pointer items-center justify-center rounded-lg outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-11"
              style={
                {
                  "--stone": stoneColour(theme, false),
                  "--stone-dark": stoneColour(theme, true),
                } as CSSProperties
              }
            >
              <span className="size-4.5 rounded-full bg-(--stone) ring-offset-2 ring-offset-background in-data-checked:ring-2 in-data-checked:ring-(--stone) dark:bg-(--stone-dark) dark:in-data-checked:ring-(--stone-dark)" />
            </Radio.Root>
          ))}
        </RadioGroup>
      }
    />
  );
}

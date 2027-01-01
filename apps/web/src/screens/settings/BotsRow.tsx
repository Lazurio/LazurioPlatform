import { useGT } from "gt-react";
import { OwnTab } from "~/components/OwnTab";
import {
  SettingsRow,
  SettingsSection,
} from "~/components/settings/settingsLayout";
import { botsAtom, useLanguage } from "./environmentAtoms";
import { useReading } from "./readings";

/** How Lazurio Bots stand, only where somebody watches them: what nobody knows
 * is not said, neither as a fault nor as health. */
export function BotsRow() {
  const gt = useGT();
  const locale = useLanguage();
  const bots = useReading(botsAtom);
  if (bots.state !== "read" || !bots.value.watched) return null;
  const { fault, unsure } = bots.value;
  const title = gt`Lazurio Bots`;
  if (fault === null)
    return (
      <SettingsSection title={title}>
        <SettingsRow
          title={unsure ? gt`Being checked` : gt`Working`}
          description={
            unsure
              ? gt`The last check found something wrong. Another one follows in a moment.`
              : gt`The bots answer and begin the work they are given.`
          }
        />
      </SettingsSection>
    );
  const since = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(fault.since);
  return (
    <SettingsSection title={title}>
      <SettingsRow
        role="alert"
        title={
          fault.kind === "no-answer"
            ? gt`The bots do not answer`
            : gt`The bots do not begin their work`
        }
        description={[
          gt`Since ${{ time: since }}.`,
          fault.kind === "no-answer"
            ? gt`New work waits and goes on by itself once they answer again.`
            : gt`What they took waits, and nothing of it is lost.`,
          fault.issue === null
            ? gt`If it lasts, tell the person who looks after this Environment.`
            : gt`The person who looks after them was told.`,
        ].join(" ")}
        control={
          fault.issue === null ? undefined : (
            <OwnTab size="sm" href={fault.issue}>{gt`Open on GitHub`}</OwnTab>
          )
        }
      />
    </SettingsSection>
  );
}

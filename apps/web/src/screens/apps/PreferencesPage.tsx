import { parseOwnInstructionsView } from "@lazurio/platform/launchpad/own-instructions-view";
import { settingsPath } from "@lazurio/platform/launchpad/routes";
import { useGT } from "gt-react";
import type { ComponentProps } from "react";
import { Notice } from "~/components/Notice";
import { OwnTab } from "~/components/OwnTab";
import { SettingsSection } from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { OwnInstructions } from "../settings/OwnInstructions";
import { profileAtom } from "../settings/profileAtoms";
import type { Profile } from "../settings/profileView";
import { ReadingRow } from "../settings/ReadingRow";
import { type Reading, useReading } from "../settings/readings";
import { useSaving } from "../settings/saving";
import type { AppsPage } from "./AppsScreen";
import { Subpage } from "./Subpage";

/** How agents are to work with the person: their own instructions, the same
 * form as in Settings with the same text being written. */
export default function PreferencesPage({
  titleRef,
}: ComponentProps<AppsPage>) {
  const gt = useGT();
  const reading = useReading(profileAtom);
  return (
    <Subpage title={gt`Personal preferences`} titleRef={titleRef}>
      <div className="mt-6 space-y-8">
        {reading.state === "read" && !reading.stale ? null : (
          <SettingsSection title={gt`Your instructions for agents`}>
            <ReadingRow
              title={gt`Your instructions for agents`}
              reading={reading}
            >
              {() => null}
            </ReadingRow>
          </SettingsSection>
        )}
        {reading.state === "read" ? <Instructions reading={reading} /> : null}
      </div>
      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t pt-5">
        <p className="text-muted-foreground text-sm">
          {gt`The tone of agents and what they send only with your approval are set in Settings.`}
        </p>
        <OwnTab href={settingsPath("communication")}>
          {gt`Open Settings`}
        </OwnTab>
      </div>
    </Subpage>
  );
}

function Instructions({
  reading,
}: Readonly<{ reading: Extract<Reading<Profile>, { state: "read" }> }>) {
  const gt = useGT();
  const saving = useSaving(reading);
  const own = parseOwnInstructionsView(reading.value.ownInstructions);
  if (own?.allowed === true) return <OwnInstructions saving={saving} />;
  return own === null ? (
    <Notice
      action={
        <Button variant="outline" onClick={reading.retry}>
          {gt`Try again`}
        </Button>
      }
    >
      {gt`This could not be read.`}
    </Notice>
  ) : (
    <Notice>
      {gt`This Environment does not belong to one person, so it keeps no personal instructions for agents.`}
    </Notice>
  );
}

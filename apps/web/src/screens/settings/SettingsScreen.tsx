import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import { type ComponentType, useEffect, useRef } from "react";
import { Notice } from "~/components/Notice";
import { SettingsPageContainer } from "~/components/settings/settingsLayout";
import { placeAtom } from "~/host/host";
import { AccountSection } from "./AccountSection";
import { AgentsSection } from "./AgentsSection";
import { DevicesSection } from "./DevicesSection";
import { EnvironmentSection } from "./EnvironmentSection";
import { StartSection } from "./StartSection";
import { ThemeSection } from "./ThemeSection";
import { VaultSection } from "./VaultSection";

/** Lazurio's sections in Chat's one Settings dialog. The place names the
 * section; Chat draws the list of them, their heading and the way out. */
const sections: Readonly<Record<string, ComponentType>> = {
  account: AccountSection,
  agents: AgentsSection,
  devices: DevicesSection,
  environment: EnvironmentSection,
  start: StartSection,
  theme: ThemeSection,
  vault: VaultSection,
};

export default function SettingsScreen() {
  const gt = useGT();
  const place = useAtomValue(placeAtom);
  const page = useRef<HTMLDivElement>(null);
  const before = useRef(place);

  useEffect(() => {
    // A link here led to another section and is gone with its own: the new
    // section takes the focus. One chosen in Chat's list leaves it there.
    if (before.current !== place && document.activeElement === document.body)
      if (document.hasFocus()) page.current?.focus();
    before.current = place;
  }, [place]);

  if (place === null) return null;
  // Settings open on their first section.
  const at = place === "" ? "start" : place;
  const Section = Object.hasOwn(sections, at) ? sections[at] : undefined;
  return (
    <main className="h-full">
      <SettingsPageContainer key={place} ref={page} tabIndex={-1}>
        {Section === undefined ? (
          <Notice>{gt`Settings do not have this section.`}</Notice>
        ) : (
          <Section />
        )}
      </SettingsPageContainer>
    </main>
  );
}

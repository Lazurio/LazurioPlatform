import { useAtomValue } from "@effect/atom-react";
import { currentEnvironment } from "@lazurio/platform/shell/contract";
import type { SettingsSectionName } from "@lazurio/platform/shell/screen-protocol";
import { AsyncResult } from "effect/reactivity";
import { useGT } from "gt-react";
import type { ComponentProps, ReactNode } from "react";
import { Notice } from "~/components/Notice";
import { OwnTab } from "~/components/OwnTab";
import { Page } from "~/components/Page";
import { PlaceLink } from "~/host/PlaceLink";
import { Icon } from "~/icons/Icon";
import type { AppsPage } from "./AppsScreen";
import { shellAtom } from "./appsAtoms";
import { focusRing } from "./look";

/** The way up from a page inside Apps. */
export function BackLink({
  children,
  ...place
}: Readonly<{ at: string; page: string; children: ReactNode }>) {
  return (
    <PlaceLink
      {...place}
      className={`-ms-1 flex w-max items-center gap-1 rounded-md px-1 py-1 text-muted-foreground text-sm hover:text-foreground ${focusRing}`}
    >
      <Icon name="back" size={16} />
      {children}
    </PlaceLink>
  );
}

/** The way back from a page inside Apps, above its name. */
export function Back() {
  const gt = useGT();
  return <BackLink at="" page="/">{gt`Back to Apps`}</BackLink>;
}

/** A page inside Apps. */
export const Subpage = (props: Omit<ComponentProps<typeof Page>, "above">) => (
  <Page {...props} above={<Back />} />
);

/** Where Chat shows a section of Settings; null where the Environment does
 * not say where its Chat is. */
function useSettings(section: SettingsSectionName): string | null {
  const shell = AsyncResult.getOrElse(useAtomValue(shellAtom), () => null);
  const chat = shell === null ? null : currentEnvironment(shell)?.apps.chat;
  return chat ? new URL(`/settings/lazurio/${section}`, chat).href : null;
}

/** What once was a page of Apps and is in Settings now. Chat alone moves
 * between its own pages, so the way there opens in a tab of its own. */
function InSettings({
  section,
  title,
  titleRef,
  children,
}: ComponentProps<AppsPage> &
  Readonly<{
    section: SettingsSectionName;
    title: string;
    children: ReactNode;
  }>) {
  const gt = useGT();
  const href = useSettings(section);
  return (
    <Subpage title={title} titleRef={titleRef}>
      <Notice
        action={
          href === null ? null : (
            <OwnTab href={href}>{gt`Open Settings`}</OwnTab>
          )
        }
      >
        {children}
      </Notice>
    </Subpage>
  );
}

export const Skills: AppsPage = ({ titleRef }) => {
  const gt = useGT();
  return (
    <InSettings section="skills" title={gt`Skills`} titleRef={titleRef}>
      {gt`The skills of your Organization are in Settings now, under Skills.`}
    </InSettings>
  );
};

export const Preferences: AppsPage = ({ titleRef }) => {
  const gt = useGT();
  return (
    <InSettings
      section="agents"
      title={gt`Personal preferences`}
      titleRef={titleRef}
    >
      {gt`The language, the tone and your own instructions are in Settings, under Agent communication.`}
    </InSettings>
  );
};

export const Vault: AppsPage = ({ titleRef }) => {
  const gt = useGT();
  return (
    <InSettings section="vault" title={gt`Vault`} titleRef={titleRef}>
      {gt`The vault is in Settings now, under Vault.`}
    </InSettings>
  );
};

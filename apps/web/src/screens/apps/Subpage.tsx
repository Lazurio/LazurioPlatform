import { useGT } from "gt-react";
import type { ComponentProps, ReactNode } from "react";
import { Notice } from "~/components/Notice";
import { OwnTab } from "~/components/OwnTab";
import { Page } from "~/components/Page";
import { Unfinished } from "~/components/Unfinished";
import { PlaceLink } from "~/host/PlaceLink";
import { Icon } from "~/icons/Icon";
import type { AppsPage } from "./AppsScreen";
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

/** A page inside Apps, with the way back above its name. */
export function Subpage(props: Omit<ComponentProps<typeof Page>, "above">) {
  const gt = useGT();
  return (
    <Page
      {...props}
      above={<BackLink at="" page="/">{gt`Back to Apps`}</BackLink>}
    />
  );
}

/** Agents have their skills in files; no list of them can be read yet. */
export const Skills: AppsPage = ({ titleRef }) => {
  const gt = useGT();
  return (
    <Subpage title={gt`Skills`} titleRef={titleRef}>
      <Notice action={<Unfinished />}>
        {gt`Here you will see what your agents can do and will be able to switch it on and off. Until then, ask an agent in a conversation.`}
      </Notice>
    </Subpage>
  );
};

/** The vault's own page is built apart; the Launchpad's stands for it. */
export const Vault: AppsPage = ({ titleRef }) => {
  const gt = useGT();
  return (
    <Subpage title={gt`Vault`} titleRef={titleRef}>
      <Notice
        action={
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Unfinished />
            <OwnTab href="/vault">{gt`Open the vault`}</OwnTab>
          </div>
        }
      >
        {gt`The vault is not here yet. It opens in a tab of its own.`}
      </Notice>
    </Subpage>
  );
};

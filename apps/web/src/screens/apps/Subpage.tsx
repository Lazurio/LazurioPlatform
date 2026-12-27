import { useGT } from "gt-react";
import { type ComponentProps, lazy, type ReactNode } from "react";
import { Notice } from "~/components/Notice";
import { Page } from "~/components/Page";
import { Unfinished } from "~/components/Unfinished";
import { PlaceLink } from "~/host/PlaceLink";
import { Icon } from "~/icons/Icon";
import type { AppsPage } from "./AppsScreen";
import { focusRing } from "./look";

const VaultPage = lazy(() => import("../vault/VaultPage"));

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

/** Nothing keeps what agents learn about the person yet. What can be set
 * today is in Settings, and only there. */
export const Preferences: AppsPage = ({ titleRef }) => {
  const gt = useGT();
  return (
    <Subpage title={gt`Personal preferences`} titleRef={titleRef}>
      <Notice action={<Unfinished />}>
        {gt`Here you will see what agents learnt about how to work with you, and will be able to change it. The language, the tone and your own instructions are in Settings, under Agent communication.`}
      </Notice>
    </Subpage>
  );
};

export const Vault: AppsPage = ({ titleRef }) => (
  <VaultPage titleRef={titleRef} above={<Back />} />
);

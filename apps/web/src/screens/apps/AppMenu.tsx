import { useAtomValue } from "@effect/atom-react";
import {
  type AppsTile,
  moduleAccessTarget,
  tileShareTarget,
  workspaceTabsTarget,
} from "@lazurio/platform/launchpad/apps-view";
import type { CatalogGroupEntry } from "@lazurio/platform/launchpad/catalog-view";
import { catalogOrganizationKey } from "@lazurio/platform/organizations/catalog-selection";
import { currentEnvironment } from "@lazurio/platform/shell/contract";
import { screenPagePath } from "@lazurio/platform/shell/screen-protocol";
import { useGT } from "gt-react";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { navigate } from "~/host/host";
import { Icon } from "~/icons/Icon";
import type { IconName } from "~/icons/paths";
import { appAt } from "./appPlace";
import { maintainerAtom, setStar, starsPending } from "./appsAtoms";
import { type AppsSources, type Copy, dashboardOf, verified } from "./appsView";

type MenuProps = Readonly<{
  tile: AppsTile;
  group: CatalogGroupEntry;
  sources: AppsSources;
  copy: Copy;
  /** On the application's own page, which then is no item of its menu. */
  page?: boolean;
}>;

/** What else can be done with an application, as the Launchpad says: its
 * page is here, everything else opens in a tab of its own. */
export function AppMenu(props: MenuProps) {
  const { tile, copy } = props;
  return (
    <Menu>
      <MenuTrigger
        render={<Button variant="ghost-muted" size="icon-sm" />}
        aria-label={copy.appsMore.replace("{name}", () => tile.name)}
      >
        <Icon name="dots" strokeWidth={2.6} />
      </MenuTrigger>
      <MenuPopup align="end">
        <Items {...props} />
      </MenuPopup>
    </Menu>
  );
}

function Items({ tile, group, sources, copy, page }: MenuProps) {
  const dashboard = dashboardOf(sources.shell);
  const { owner } = sources.roles(group);
  const at = appAt(tile.info);
  // The Dashboard comes back only to the Launchpad's origin; its page of
  // this screen leads on to Chat (`main.tsx`).
  const back = { ...tile, info: screenPagePath("apps") } as AppsTile;
  const share = tileShareTarget(back, group, {
    here: sources.shell === null ? null : currentEnvironment(sources.shell),
    viewer: sources.account?.login ?? null,
    dashboard,
  });
  const tabs = workspaceTabsTarget(tile, group, dashboard, owner);
  const access = moduleAccessTarget(tile, group, dashboard, {
    owner: true,
    maintainer: true,
  });
  const key = catalogOrganizationKey(sources.catalog, group.organization);
  const development = tile.kind === "module" ? tile.development : null;
  const about =
    tile.kind === "repository" ? copy.appsInfoRepository : copy.appsInfoModule;
  return (
    <>
      {tile.kind === "module" || tile.kind === "repository" ? (
        <MenuItem
          disabled={
            starsPending(group, sources.account) ||
            sources.saving(group, tile.key)
          }
          onClick={() => void setStar(group, tile.key, !tile.favorite)}
        >
          <Icon name="star" fill={tile.favorite ? "currentColor" : "none"} />
          {tile.favorite ? copy.appsFavoriteRemove : copy.appsFavoriteAdd}
        </MenuItem>
      ) : null}
      {at !== null && !page ? (
        <MenuItem onClick={() => navigate(at)}>
          <Icon name="details" />
          {about}
        </MenuItem>
      ) : null}
      {at === null && tile.info !== null ? (
        <TabItem icon="details" href={tile.info}>
          {about}
        </TabItem>
      ) : null}
      {development?.kind === "hosted" ? (
        <TabItem
          icon="branch"
          href={development.href}
          title={copy.appsDevelopmentHint}
        >
          {copy.appsDevelopment}
        </TabItem>
      ) : development !== null && at !== null && !page ? (
        <MenuItem title={copy.appsDevelopmentHint} onClick={() => navigate(at)}>
          <Icon name="branch" />
          {copy.appsDevelopment}
        </MenuItem>
      ) : null}
      {share === null ? null : (
        <TabItem icon="people" href={share} title={copy.appsShareHint}>
          {copy.appsShare}
        </TabItem>
      )}
      {access === null ||
      key === null ||
      tile.kind !== "module" ? null : owner ? (
        <TabItem icon="key" href={access}>
          {copy.appsModuleAccess}
        </TabItem>
      ) : (
        <MaintainerItem
          at={`${key}\n${tile.entry.module.module}`}
          href={access}
          copy={copy}
        />
      )}
      {tabs === null ? null : (
        <TabItem icon="files" href={tabs}>
          {copy.appsMoveToTab}
        </TabItem>
      )}
    </>
  );
}

/** Joins the open menu once GitHub says the person maintains the module. */
function MaintainerItem({
  at,
  href,
  copy,
}: Readonly<{ at: string; href: string; copy: Copy }>) {
  const maintains = verified(useAtomValue(maintainerAtom(at)), false);
  return maintains ? (
    <TabItem icon="key" href={href}>
      {copy.appsModuleAccess}
    </TabItem>
  ) : null;
}

function TabItem({
  icon,
  href,
  title,
  children,
}: Readonly<{
  icon: IconName;
  href: string;
  title?: string;
  children: string;
}>) {
  const gt = useGT();
  return (
    <MenuItem
      title={title}
      render={<a href={href} target="_blank" rel="noopener noreferrer" />}
    >
      <Icon name={icon} />
      <span className="flex-1">{children}</span>
      <Icon name="external" className="size-3.5!" />
      <span className="sr-only">{gt`(opens in a new tab)`}</span>
    </MenuItem>
  );
}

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
import { useGT } from "gt-react";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { Icon } from "~/icons/Icon";
import type { IconName } from "~/icons/paths";
import { maintainerAtom, setStar, starsPending } from "./appsAtoms";
import { type AppsSources, type Copy, dashboardOf, verified } from "./appsView";

type MenuProps = Readonly<{
  tile: AppsTile;
  group: CatalogGroupEntry;
  sources: AppsSources;
  copy: Copy;
}>;

/** What else can be done with an application: the Launchpad's own menu of
 * it, every step in a tab of its own. */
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

function Items({ tile, group, sources, copy }: MenuProps) {
  const dashboard = dashboardOf(sources.shell);
  const { owner } = sources.roles(group);
  const share = tileShareTarget(tile, group, {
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
      {tile.info === null ? null : (
        <TabItem icon="details" href={tile.info}>
          {tile.kind === "repository"
            ? copy.appsInfoRepository
            : copy.appsInfoModule}
        </TabItem>
      )}
      {development === null ? null : (
        <TabItem
          icon="branch"
          href={
            development.kind === "hosted"
              ? development.href
              : development.overview
          }
          title={copy.appsDevelopmentHint}
        >
          {copy.appsDevelopment}
        </TabItem>
      )}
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

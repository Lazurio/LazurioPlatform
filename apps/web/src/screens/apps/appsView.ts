import type { Account } from "@lazurio/platform/launchpad/account";
import { appMessages } from "@lazurio/platform/launchpad/app-words";
import {
  type AppsTile,
  appsHeading,
  appsScopes,
  appsSections,
  appsTiles,
  groupDashboardSlug,
  guestTile,
  type NewModuleOffer,
  newModuleOffer,
  ownerApplications,
  sharedApplicationsSection,
  type TileApplications,
} from "@lazurio/platform/launchpad/apps-view";
import {
  type CatalogGroupEntry,
  catalogSelection,
} from "@lazurio/platform/launchpad/catalog-view";
import type { PublicEntry } from "@lazurio/platform/launchpad/chat";
import { toggleFavorite } from "@lazurio/platform/launchpad/favorites";
import { moduleCopy } from "@lazurio/platform/launchpad/module-view";
import type { Catalog } from "@lazurio/platform/organizations/catalog";
import {
  currentEnvironment,
  type Shell,
} from "@lazurio/platform/shell/contract";
import { AsyncResult } from "effect/reactivity";
import { searchable } from "../files/filesView";
import { appAt, appRoute } from "./appPlace";

// Pure rules of the Apps screen: how the tiles the Launchpad's own rules make
// of the catalog (src/launchpad/apps-view.ts) are laid out here. What may be
// opened, by whom and why not is decided there.

export type Copy = ReturnType<typeof appMessages>;

/** What the Launchpad says, in the words of Apps and of this Environment. */
export function appCopy(locale: string, shell: Shell | null): Copy {
  const kind =
    shell === null ? null : (currentEnvironment(shell)?.kind ?? null);
  return moduleCopy(appMessages(locale, kind), kind === "team");
}

/** Where a card leads: to the application, always in a tab of its own, or
 * to its page here. */
export type Opens = Readonly<{ href: string } | { at: string }>;

/** One application to open. */
export type AppCard = Readonly<{
  key: string;
  name: string;
  description: string;
  stone: string | null;
  opens: Opens;
  /** Its favourite key; null where it cannot be one. */
  star: string | null;
  favorite: boolean;
  /** What its menu is made of; null where it has none. */
  tile: AppsTile | null;
}>;

/** One that cannot be opened here, and why. */
export type AppRow = Readonly<{
  key: string;
  name: string;
  stone: string | null;
  reason: string;
  /** Its page here. */
  at: string | null;
}>;

/** One Organization's applications, or the personal space's. */
export type AppsGroup = Readonly<{
  key: string;
  /** Null for an Organization the Folder does not have yet. */
  group: CatalogGroupEntry | null;
  name: string;
  /** The Organization's page in the Dashboard. */
  dashboard: string | null;
  /** What is to be said of the whole: why it cannot be read, or that it is
   * empty. */
  note: string | null;
  favorites: readonly AppCard[];
  /** The others, by the Organization's own tabs where it has them. A null
   * title is the plain list of all. */
  sections: readonly Readonly<{
    key: string;
    title: string | null;
    cards: readonly AppCard[];
  }>[];
  unavailable: readonly AppRow[];
  offer: NewModuleOffer | null;
}>;

/** What the Launchpad has said so far. */
export type AppsSources = Readonly<{
  catalog: Catalog;
  entry: PublicEntry | null;
  shell: Shell | null;
  /** Undefined until it is read, null where there is none. */
  account: Account | null | undefined;
  favorites: (group: CatalogGroupEntry) => readonly string[];
  /** Whether a star's last click is still being saved. */
  saving: (group: CatalogGroupEntry, key: string) => boolean;
  roles: (group: CatalogGroupEntry) => Roles;
  /** The personal space's verified holder. */
  holder: string | null;
  /** Whether GitHub was not heard yet on what the person may do. */
  asking?: boolean;
}>;
export type Roles = Readonly<{ owner: boolean; member: boolean }>;

/** The Dashboard page of an Organization, as the shell document names it. */
export const dashboardOf =
  (shell: Shell | null) =>
  (slug: string): string | null =>
    shell?.organizations.find(
      (each) => each.slug.toLowerCase() === slug.toLowerCase(),
    )?.dashboard ?? null;

const stoneOf = (tile: AppsTile): string | null =>
  "stone" in tile ? tile.stone.src : null;

/** Where a card leads; null where there is nothing to open here. An app of a
 * workstation is started on its page and the services of a repository are
 * listed on theirs. */
function opensOf({ action, info }: AppsTile): Opens | null {
  if (action.kind === "say") return null;
  if (action.kind === "open" && action.target.kind !== "start")
    return { href: action.target.href };
  const at = appAt(info);
  return at === null ? null : { at };
}

function cardOf(tile: AppsTile, opens: Opens): AppCard {
  const starred = tile.kind === "module" || tile.kind === "repository";
  return {
    key: tile.key,
    name: tile.name,
    description: tile.description,
    stone: stoneOf(tile),
    opens,
    star: starred ? tile.key : null,
    favorite: tile.favorite,
    tile: tile.kind === "application" ? null : tile,
  };
}

function rowOf(tile: AppsTile, copy: Copy): AppRow {
  const reason =
    tile.kind === "guest"
      ? copy.appsGuestApp
      : tile.kind === "module" && tile.entry.module.defaultApp === null
        ? copy.appsNoApp
        : tile.kind === "module" && tile.entry.status.state === "blocked"
          ? tile.entry.status.text
          : tile.action.kind === "say"
            ? tile.action.text
            : "";
  return {
    key: tile.key,
    name: tile.name,
    stone: stoneOf(tile),
    reason,
    at: appAt(tile.info),
  };
}

/** What a permission's last answer allows. An answer that failed keeps the
 * one before it, which holds for what is only read; a permission nobody
 * could verify now is none. */
export const verified = <A>(
  answer: AsyncResult.AsyncResult<A, unknown>,
  none: A,
): A => (AsyncResult.isSuccess(answer) ? answer.value : none);

/** The list with the favourite in it or not, as is wanted: the list may have
 * changed elsewhere since the star was drawn. */
export const withFavorite = (
  list: readonly string[],
  key: string,
  wanted: boolean,
): readonly string[] =>
  list.includes(key) === wanted ? list : toggleFavorite(list, key);

/** The rows with the home Organization beside the name of each shared Module
 * whose name alone would not tell it from another row. */
function toldApart(
  rows: readonly Readonly<{ row: AppRow; home: string | null }>[],
): readonly AppRow[] {
  const named = Map.groupBy(rows, ({ row }) => searchable(row.name));
  return rows.map(({ row, home }) =>
    home === null || named.get(searchable(row.name))?.length === 1
      ? row
      : { ...row, name: `${row.name} (${home})` },
  );
}

/** The Applications of the Organization this Environment belongs to while
 * the Folder has none yet, so before its first checkout. */
function beforeCheckout(
  { shell, account }: AppsSources,
  copy: Copy,
): readonly AppsGroup[] {
  const own = ownerApplications(
    shell === null ? null : currentEnvironment(shell),
    account?.applications ?? null,
    dashboardOf(shell),
    copy,
  );
  if (own === null) return [];
  const { organization, section } = own;
  const cards = section.tiles.flatMap((tile) => {
    const opens = opensOf(tile);
    return opens === null ? [] : [cardOf(tile, opens)];
  });
  return [
    {
      key: organization,
      group: null,
      name:
        shell?.organizations.find(
          (each) => each.slug.toLowerCase() === organization.toLowerCase(),
        )?.name ?? organization,
      dashboard: dashboardOf(shell)(organization),
      note: null,
      favorites: [],
      sections: [{ key: "all", title: null, cards }],
      unavailable: [],
      offer: null,
    },
  ];
}

/** The Applications the person may open in a group. */
const applicationsOf = (
  { shell, account }: AppsSources,
  group: CatalogGroupEntry,
): TileApplications => ({
  slug: account ? groupDashboardSlug(group, dashboardOf(shell)) : null,
  list: account?.applications ?? [],
});

/** Everything the screen shows, group by group in the catalog's order. */
export function appsGroups(
  sources: AppsSources,
  copy: Copy,
): readonly AppsGroup[] {
  const { catalog, entry, shell, account } = sources;
  const dashboard = dashboardOf(shell);
  const current = shell === null ? null : currentEnvironment(shell);
  const groups = appsScopes(catalog, copy);
  if (groups.length === 0) return beforeCheckout(sources, copy);
  return groups.map((group): AppsGroup => {
    const offer = newModuleOffer(group, {
      ...sources.roles(group),
      holder: sources.holder,
    });
    const tiles = appsSections(
      catalog,
      group,
      copy,
      entry,
      sources.favorites(group),
      offer !== null,
      applicationsOf(sources, group),
    );
    const favorites: AppCard[] = [];
    const closed: { row: AppRow; home: string | null }[] = [];
    const cards = (list: readonly AppsTile[]) =>
      list.flatMap((tile) => {
        // A guest Module is only looked at here.
        const opens = tile.kind === "guest" ? null : opensOf(tile);
        if (opens === null) {
          // A repository without a page is no application at all.
          if (tile.kind !== "repository")
            closed.push({
              row: rowOf(tile, copy),
              home: tile.kind === "guest" ? tile.guest.homeOrganization : null,
            });
          return [];
        }
        const card = cardOf(tile, opens);
        if (!card.favorite) return [card];
        favorites.push(card);
        return [];
      });
    const plain: AppCard[] = [];
    const named: { key: string; title: string; cards: AppCard[] }[] = [];
    for (const section of tiles)
      if (section.tabs !== null)
        for (const tab of section.tabs)
          named.push({
            key: `tab:${tab.name}`,
            title: tab.name,
            cards: cards(tab.tiles),
          });
      else if (section.kind === "productionspace")
        named.push({
          key: section.kind,
          title: section.title,
          cards: cards(section.tiles),
        });
      else plain.push(...cards(section.tiles));
    const shared = sharedApplicationsSection(
      group,
      account?.sharedApplications ?? null,
      copy,
      { dashboard, current: current?.id ?? null },
    );
    if (shared !== null)
      named.push({
        key: "shared",
        title: shared.title,
        cards: shared.tiles.map((tile) => ({
          key: tile.key,
          name: tile.name,
          description: `${tile.host} · ${tile.role}`,
          stone: tile.stone.src,
          opens: { href: tile.href },
          star: null,
          favorite: false,
          tile: null,
        })),
      });
    const sections = [{ key: "all", title: null, cards: plain }, ...named];
    const unavailable = toldApart(closed);
    const heading = appsHeading(group, copy, dashboard);
    const nothing =
      favorites.length === 0 &&
      sections.every((section) => section.cards.length === 0);
    return {
      key: group.organization.directory,
      group,
      name: heading.text,
      dashboard: heading.link?.href ?? null,
      note:
        group.organization.reason !== undefined
          ? group.status.text
          : nothing && unavailable.length === 0 && offer?.variant !== "admin"
            ? group.sections === null
              ? copy.catalogPersonalspaceEmpty
              : copy.catalogNoModules
            : null,
      favorites,
      sections: sections.filter((section) => section.cards.length > 0),
      unavailable,
      offer,
    };
  });
}

/** What one application's page is about. */
export type AppShown = Readonly<{
  group: CatalogGroupEntry;
  tile: Exclude<AppsTile, { kind: "application" }>;
}>;

/** The application, the shared one or the repository of a place, as its card
 * shows it; null where the Environment does not have it. */
export function appShown(
  sources: AppsSources,
  at: string,
  copy: Copy,
): AppShown | null {
  const { catalog } = sources;
  const route = appRoute(at);
  const found = route === null ? null : catalogSelection(catalog, route);
  if (
    found?.kind !== "module" &&
    found?.kind !== "guest" &&
    found?.kind !== "repository"
  )
    return null;
  const group = appsScopes(catalog, copy).find(
    (each) => each.organization === found.organization,
  );
  if (group === undefined) return null;
  if (found.kind === "guest") {
    const tile = guestTile(catalog, found.organization, found.guest, copy);
    return tile.kind === "guest" ? { group, tile } : null;
  }
  const { modules, repositories } = appsTiles(
    catalog,
    group,
    copy,
    sources.entry,
    sources.favorites(group),
    applicationsOf(sources, group),
  );
  const tile = [...modules, ...repositories].find((each) =>
    found.kind === "module"
      ? each.kind === "module" && each.entry.module === found.module
      : each.kind === "repository" && each.repository === found.repository,
  );
  return tile === undefined || tile.kind === "application"
    ? null
    : { group, tile };
}

/** What of a group the search leaves; null where nothing. Whoever searches
 * for something is offered no new application. */
export function groupFound(group: AppsGroup, search: string): AppsGroup | null {
  const words = searchable(search).split(/\s+/).filter(Boolean);
  if (words.length === 0) return group;
  const found = (text: string) => {
    const read = searchable(text);
    return words.every((word) => read.includes(word));
  };
  const cards = (list: readonly AppCard[]) =>
    list.filter((card) => found(`${card.name} ${card.description}`));
  const favorites = cards(group.favorites);
  const sections = group.sections
    .map((section) => ({ ...section, cards: cards(section.cards) }))
    .filter((section) => section.cards.length > 0);
  const unavailable = group.unavailable.filter((row) => found(row.name));
  return favorites.length + sections.length + unavailable.length === 0
    ? null
    : { ...group, note: null, offer: null, favorites, sections, unavailable };
}

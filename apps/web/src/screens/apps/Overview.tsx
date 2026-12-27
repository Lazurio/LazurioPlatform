import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { personalspaceRereadMs } from "@lazurio/platform/launchpad/catalog-view";
import { messages } from "@lazurio/platform/launchpad/messages";
import { currentEnvironment } from "@lazurio/platform/shell/contract";
import { AsyncResult } from "effect/reactivity";
import { useGT, useLocale } from "gt-react";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Notice } from "~/components/Notice";
import { Page } from "~/components/Page";
import { SearchField } from "~/components/SearchField";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "~/components/ui/collapsible";
import { Skeleton } from "~/components/ui/skeleton";
import { PlaceLink } from "~/host/PlaceLink";
import { Icon } from "~/icons/Icon";
import type { IconName } from "~/icons/paths";
import { cn } from "~/lib/utils";
import { AppCardItem, NewAppCard, Stone } from "./AppCard";
import type { AppsPage } from "./AppsScreen";
import {
  catalogAtom,
  shellAtom,
  sourcesAtom,
  starRefusedAtom,
  vaultListed,
} from "./appsAtoms";
import {
  type AppCard,
  type AppRow,
  type AppsGroup,
  type AppsSources,
  appsGroups,
  type Copy,
  groupFound,
} from "./appsView";
import { cardGrid, cardLook, focusRing } from "./look";

/** Every application, in the Organization it belongs to. */
export const Overview: AppsPage = ({ titleRef }) => {
  const gt = useGT();
  const locale = useLocale();
  const sources = useAtomValue(sourcesAtom);
  const failed = AsyncResult.isFailure(useAtomValue(catalogAtom));
  const retry = useAtomRefresh(catalogAtom);
  const refused = useAtomValue(starRefusedAtom);
  const [search, setSearch] = useState("");
  const list = useRef<HTMLDivElement>(null);
  usePersonalspaceReread(sources, retry);

  const shell = sources?.shell ?? null;
  const copy = messages(
    locale,
    shell === null ? null : (currentEnvironment(shell)?.kind ?? null),
  );
  const groups =
    sources === null
      ? []
      : appsGroups(sources, copy).flatMap(
          (group) => groupFound(group, search) ?? [],
        );
  const searching = search.trim() !== "";
  // Before the first checkout only the account knows of any app.
  const waiting =
    sources === null ||
    (groups.length === 0 && !searching && sources.account === undefined);

  const onSearchKey = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault();
      list.current?.querySelector<HTMLElement>("a[data-app]")?.focus();
    } else if (event.key === "Escape" && search !== "") {
      // Escape the search used is not Chat's.
      event.preventDefault();
      setSearch("");
    }
  };
  const again = (
    <Button variant="outline" onClick={retry}>
      {gt`Try again`}
    </Button>
  );

  return (
    <Page
      title={gt`Apps`}
      titleRef={titleRef}
      aside={
        // biome-ignore lint/a11y/noStaticElementInteractions: the keys of the field inside
        <div onKeyDown={onSearchKey}>
          <SearchField
            label={gt`Search for an app`}
            value={search}
            onChange={setSearch}
          />
        </div>
      }
    >
      <ExtraLinks />
      {refused ? (
        <Alert variant="error" size="compact" className="mt-5" role="alert">
          <AlertDescription>{copy.appsFavoriteFailed}</AlertDescription>
        </Alert>
      ) : null}
      <div ref={list} className="@container mt-6 flex flex-1 flex-col gap-10">
        {sources === null && failed ? (
          <Notice action={again}>{gt`Your apps could not be read.`}</Notice>
        ) : waiting ? (
          <Waiting />
        ) : (
          <>
            {failed ? (
              <div
                role="status"
                className="flex flex-wrap items-center gap-3 text-muted-foreground text-sm"
              >
                {gt`Your apps could not be read again, so what you see may be out of date.`}
                {again}
              </div>
            ) : null}
            {groups.map((group) => (
              <Group
                key={group.key}
                group={group}
                sources={sources}
                copy={copy}
                searching={searching}
              />
            ))}
            {groups.length > 0 ? null : searching ? (
              <Notice
                action={
                  <Button variant="outline" onClick={() => setSearch("")}>
                    {gt`Clear the search`}
                  </Button>
                }
              >
                {gt`No app matches the search.`}
              </Notice>
            ) : (
              <Notice>
                {gt`There is no Organization here yet, so there are no apps.`}
              </Notice>
            )}
          </>
        )}
      </div>
    </Page>
  );
};

/** The personal space is checked with GitHub; while that takes, or where it
 * did not answer, the catalog is read again. */
export function usePersonalspaceReread(
  sources: AppsSources | null,
  refresh: () => void,
) {
  const attempt = useRef(0);
  const catalog = sources?.catalog ?? null;
  useEffect(() => {
    const wait =
      catalog === null ? null : personalspaceRereadMs(catalog, attempt.current);
    if (wait === null) return;
    const timer = setTimeout(() => {
      attempt.current += 1;
      refresh();
    }, wait);
    return () => clearTimeout(timer);
  }, [catalog, refresh]);
}

/** What belongs to the applications but is none. */
function ExtraLinks() {
  const gt = useGT();
  const shell = AsyncResult.getOrElse(useAtomValue(shellAtom), () => null);
  const automate =
    shell === null ? null : (currentEnvironment(shell)?.apps.automate ?? null);
  const look = cn(
    "flex min-h-10 items-center gap-1.5 rounded-md text-xs hover:text-primary sm:min-h-9 sm:gap-2 sm:px-1 sm:text-sm",
    focusRing,
  );
  const inside = (icon: IconName, text: string) => (
    <>
      <Icon name={icon} size={17} className="shrink-0 text-primary" />
      {text}
    </>
  );
  return (
    <nav
      aria-label={gt`More in Apps`}
      className="mt-6 flex flex-wrap gap-x-3.5 border-y py-1.5 sm:gap-x-6 sm:py-2"
    >
      <PlaceLink at="templates" page="/marketplace" className={look}>
        {inside("apps", gt`App templates`)}
      </PlaceLink>
      <PlaceLink at="skills" page="/" className={look}>
        {inside("route", gt`Skills`)}
      </PlaceLink>
      <PlaceLink
        at="preferences"
        page="/settings/communication"
        className={look}
      >
        {inside("personal", gt`Personal preferences`)}
      </PlaceLink>
      {vaultListed ? (
        <PlaceLink at="vault" page="/vault" className={look}>
          {inside("lock", gt`Vault`)}
        </PlaceLink>
      ) : null}
      {automate === null ? null : (
        <a
          href={automate}
          target="_blank"
          rel="noopener noreferrer"
          className={look}
        >
          {inside("external", gt`Automations`)}
          <span className="sr-only">{gt`(opens in a new tab)`}</span>
        </a>
      )}
    </nav>
  );
}

function Waiting() {
  const gt = useGT();
  return (
    <div role="status" className={cn(cardGrid, "animate-late")}>
      <span className="sr-only">{gt`Reading your apps…`}</span>
      {["a", "b", "c", "d", "e", "f"].map((key) => (
        <Skeleton key={key} className="h-41 rounded-2xl" />
      ))}
    </div>
  );
}

function Group({
  group,
  sources,
  copy,
  searching,
}: Readonly<{
  group: AppsGroup;
  sources: AppsSources;
  copy: Copy;
  searching: boolean;
}>) {
  const gt = useGT();
  const id = useId();
  const card = (each: AppCard) => (
    <AppCardItem
      key={each.key}
      card={each}
      group={group}
      sources={sources}
      copy={copy}
    />
  );
  // A list that stands alone needs no name.
  const alone =
    group.favorites.length === 0 &&
    group.sections.every((section) => section.title === null);
  const create =
    group.offer === null ? null : (
      <NewAppCard offer={group.offer} page={group.page} />
    );
  // The new one ends the list of all, or stands alone.
  const last = group.sections.findLastIndex(
    (section) => section.key === "all" || section.key.startsWith("tab:"),
  );
  return (
    <section aria-labelledby={id} className="flex flex-col gap-6">
      <div>
        <h2 id={id} className="wrap-anywhere font-semibold text-lg leading-7">
          {group.dashboard === null ? (
            group.name
          ) : (
            <a
              href={group.dashboard}
              target="_blank"
              rel="noopener"
              title={copy.appsOrganizationDashboard}
              className={cn("rounded-sm hover:underline", focusRing)}
            >
              {group.name}
              <Icon
                name="external"
                size={14}
                className="ms-1.5 inline align-baseline text-muted-foreground"
              />
              <span className="sr-only">{gt`(opens in a new tab)`}</span>
            </a>
          )}
        </h2>
        {group.note === null ? null : (
          <p className="mt-1 text-muted-foreground text-sm">{group.note}</p>
        )}
      </div>
      {group.favorites.length === 0 ? null : (
        <Cards
          title={gt`Favourites`}
          mark={
            <Icon
              name="star"
              size={14}
              fill="currentColor"
              className="text-amber-600 dark:text-amber-400"
            />
          }
        >
          {group.favorites.map(card)}
        </Cards>
      )}
      {group.sections.map((section, index) => (
        <Cards
          key={section.key}
          title={section.title ?? (alone ? null : gt`Other apps`)}
        >
          {section.cards.map(card)}
          {index === last ? create : null}
        </Cards>
      ))}
      {last === -1 && create !== null ? (
        <Cards title={null}>{create}</Cards>
      ) : null}
      {group.unavailable.length === 0 ? null : (
        <Unavailable
          key={String(searching)}
          rows={group.unavailable}
          open={searching}
        />
      )}
    </section>
  );
}

function Cards({
  title,
  mark,
  children,
}: Readonly<{ title: string | null; mark?: ReactNode; children: ReactNode }>) {
  const id = useId();
  return (
    <div>
      {title === null ? null : (
        <h3
          id={id}
          className="wrap-anywhere mb-3 flex items-center gap-1.5 font-semibold text-[0.8125rem] text-muted-foreground"
        >
          {mark}
          {title}
        </h3>
      )}
      <ul
        className={cardGrid}
        {...(title === null ? {} : { "aria-labelledby": id })}
      >
        {children}
      </ul>
    </div>
  );
}

/** What cannot be opened here, each with its reason. */
function Unavailable({
  rows,
  open,
}: Readonly<{ rows: readonly AppRow[]; open: boolean }>) {
  const gt = useGT();
  return (
    <Collapsible defaultOpen={open} className="border-t pt-2">
      <CollapsibleTrigger
        className={cn(
          "group flex min-h-10 items-center gap-2 rounded-md px-1 text-muted-foreground text-sm hover:text-foreground",
          focusRing,
        )}
      >
        <Icon name="lock" size={16} />
        {gt`Unavailable`}
        <Badge variant="secondary">{rows.length}</Badge>
        <Icon
          name="down"
          size={16}
          className="transition-transform duration-200 group-data-panel-open:rotate-180 motion-reduce:transition-none"
        />
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <ul className="grid gap-3 pt-2 pb-1 @min-[46rem]:grid-cols-2">
          {rows.map((row) => (
            <li
              key={row.key}
              className={cn(
                cardLook,
                "min-h-0! flex-row gap-3 bg-transparent p-3.5!",
              )}
            >
              <Stone src={row.stone} className="size-9 opacity-60 grayscale" />
              <div className="min-w-0">
                <h4 className="wrap-anywhere font-medium text-sm">
                  {row.info === null ? (
                    row.name
                  ) : (
                    <a
                      href={row.info}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={cn("rounded-sm hover:underline", focusRing)}
                    >
                      {row.name}
                      <span className="sr-only">
                        {gt`(opens in a new tab)`}
                      </span>
                    </a>
                  )}
                </h4>
                <p className="wrap-anywhere mt-0.5 text-muted-foreground text-xs leading-4.5">
                  {row.reason}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </CollapsiblePanel>
    </Collapsible>
  );
}

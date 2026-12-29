import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import {
  type AppsTile,
  moduleOperations,
} from "@lazurio/platform/launchpad/apps-view";
import {
  type CatalogFact,
  type CatalogGroupEntry,
  catalogStatus,
  guestFacts,
  moduleFacts,
  repositoryFacts,
  serviceFacts,
} from "@lazurio/platform/launchpad/catalog-view";
import {
  type ModuleStatusView,
  moduleStatusView,
} from "@lazurio/platform/launchpad/module-view";
import { catalogOrganizationKey } from "@lazurio/platform/organizations/catalog-selection";
import { currentEnvironment } from "@lazurio/platform/shell/contract";
import { AsyncResult } from "effect/reactivity";
import { useGT, useLocale } from "gt-react";
import type { ComponentProps, ReactNode } from "react";
import { Notice } from "~/components/Notice";
import { OwnTab } from "~/components/OwnTab";
import {
  SettingsRow,
  SettingsSection,
} from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { compose, composeAtom, placeAtom } from "~/host/host";
import { Icon } from "~/icons/Icon";
import { cn } from "~/lib/utils";
import { localeOf } from "../files/filesView";
import { ReadingRow } from "../settings/ReadingRow";
import { Stone } from "./AppCard";
import { AppMenu } from "./AppMenu";
import type { AppsPage } from "./AppsScreen";
import { appBuild, appProblem, titleVersion } from "./appPageView";
import { askAgain, catalogAtom, sourcesAtom } from "./appsAtoms";
import {
  type AppShown,
  type AppsSources,
  appCopy,
  appShown,
  type Copy,
} from "./appsView";
import { focusRing } from "./look";
import { usePersonalspaceReread } from "./Overview";
import { Subpage } from "./Subpage";
import { type AppState, useAppState } from "./useAppState";

type Shown<Kind extends AppsTile["kind"]> = Readonly<{
  titleRef: ComponentProps<AppsPage>["titleRef"];
  tile: Extract<AppsTile, { kind: Kind }>;
  group: CatalogGroupEntry;
  sources: AppsSources;
  copy: Copy;
}>;

/** One application: what it does, how it is, what starts and stops it and
 * where its source is. Also the page of an application shared from another
 * Organization and of a repository with services. */
export default function AppPage({ titleRef }: ComponentProps<AppsPage>) {
  const gt = useGT();
  const locale = localeOf(useLocale());
  const at = useAtomValue(placeAtom) ?? "";
  const sources = useAtomValue(sourcesAtom);
  const read = useAtomValue(catalogAtom);
  usePersonalspaceReread(sources, useAtomRefresh(catalogAtom));
  const copy = appCopy(locale, sources?.shell ?? null);
  const found: AppShown | null =
    sources === null ? null : appShown(sources, at, copy);
  if (sources === null || found === null) {
    const failed = AsyncResult.isFailure(read);
    return (
      <Subpage title={gt`Application`} titleRef={titleRef}>
        {!failed && (sources === null || read.waiting) ? (
          <Skeleton className="mt-6 h-41 max-w-3xl animate-late rounded-2xl" />
        ) : (
          <Notice
            action={
              <Button variant="outline" onClick={askAgain}>
                {gt`Try again`}
              </Button>
            }
          >
            {failed
              ? gt`Your apps could not be read.`
              : gt`This app is not here, or you cannot read it.`}
          </Notice>
        )}
      </Subpage>
    );
  }
  const { tile, group } = found;
  const page = { titleRef, group, sources, copy };
  switch (tile.kind) {
    case "module":
      return <Application key={at} {...page} tile={tile} />;
    case "guest":
      return <Guest key={at} {...page} tile={tile} />;
    case "repository":
      return <Repository key={at} {...page} tile={tile} />;
  }
}

/** A page of one thing: its picture and name, what it is, and what can be
 * done with it. */
function Card({
  titleRef,
  tile,
  group,
  sources,
  copy,
  action,
  children,
}: Shown<"module" | "guest" | "repository"> &
  Readonly<{ action?: ReactNode; children: ReactNode }>) {
  return (
    <Subpage
      title={tile.name}
      titleRef={titleRef}
      head={(name) => (
        <div className="flex w-full max-w-3xl flex-wrap items-center gap-x-4 gap-y-3">
          <Stone
            src={"stone" in tile ? tile.stone.src : null}
            className="size-13.5"
          />
          <div className="min-w-0 flex-1 basis-48">
            {name}
            <p className="wrap-anywhere mt-1 text-pretty text-muted-foreground text-sm">
              {tile.description}
            </p>
          </div>
          <div className="flex items-center gap-2 max-sm:w-full">
            {action}
            {tile.kind === "guest" ? null : (
              <AppMenu
                page
                tile={tile}
                group={group}
                sources={sources}
                copy={copy}
              />
            )}
          </div>
        </div>
      )}
    >
      <div className="mt-8 flex max-w-3xl flex-col gap-8">{children}</div>
    </Subpage>
  );
}

/** Where a repository is on GitHub. */
function OnGitHub({ url }: Readonly<{ url: string }>) {
  const gt = useGT();
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "wrap-anywhere rounded-sm underline underline-offset-4 hover:text-foreground",
        focusRing,
      )}
    >
      {url.replace(/^https:\/\/github\.com\//, "")}
      <Icon name="external" size={13} className="ms-1 inline align-[-0.1em]" />
      <span className="sr-only">{gt`(opens in a new tab)`}</span>
    </a>
  );
}

/** Facts, each a row: its name and one value or more. */
const Facts = ({ facts }: Readonly<{ facts: readonly CatalogFact[] }>) =>
  facts.map(([label, value]) => (
    <SettingsRow
      key={label}
      title={label}
      status={
        typeof value === "string" ? (
          <span className="wrap-anywhere">{value}</span>
        ) : (
          <ul className="wrap-anywhere">
            {value.map((each) => (
              <li key={each}>{each}</li>
            ))}
          </ul>
        )
      }
    />
  ));

/** What an agent is asked for, in a new conversation; nothing is sent. */
function AskAgent({
  children,
  text,
}: Readonly<{ children: string; text: string }>) {
  return useAtomValue(composeAtom) ? (
    <Button size="sm" variant="outline" onClick={() => compose(text)}>
      <Icon name="chat" />
      {children}
    </Button>
  ) : null;
}

/** An address or a command a person may select; a frame has no clipboard. */
const Selectable = ({ children }: Readonly<{ children: string }>) => (
  <code className="wrap-anywhere mt-1 block w-fit max-w-full select-all rounded-md bg-muted px-2 py-1 font-mono text-foreground text-xs">
    {children}
  </code>
);

function Application(props: Shown<"module">) {
  const gt = useGT();
  const { tile, group, sources, copy } = props;
  const { catalog } = sources;
  const { organization } = group;
  const { module } = tile.entry;
  const key = catalogOrganizationKey(catalog, organization);
  const name = `${key ?? organization.directory}/${module.module}`;
  // One refused only by its preparation may still run and be stopped (F25).
  const runs = module.executable || module.preparationRefused === true;
  const href =
    tile.action.kind === "open" && tile.action.target.kind !== "start"
      ? tile.action.target.href
      : null;
  const app = { ...props, name, runs };
  return (
    <Card
      {...props}
      action={
        href === null ? null : (
          <OwnTab variant="default" href={href}>
            {copy.appsOpenApp}
          </OwnTab>
        )
      }
    >
      {runs && key !== null ? (
        <Running
          {...app}
          operations={moduleOperations(key, module.module)}
          // Where the card opens the Application, this one is the version
          // of the Environment.
          title={tile.development === null ? gt`State` : copy.appsDevelopment}
        />
      ) : (
        <>
          <SettingsSection title={gt`State`}>
            <CannotRun {...app} />
          </SettingsSection>
          <About {...app} build={null} />
        </>
      )}
      {module.defaultApp === null ? null : (
        <SettingsSection title={copy.appsLog}>
          <SettingsRow
            title={copy.appsLogHint}
            status={<Selectable>{`lazurio module logs ${name}`}</Selectable>}
            control={
              <AskAgent
                text={gt`Read the log of the app ${{ app: tile.name }} (${{ command: `lazurio module logs ${name}` }}) and tell me in plain words what is happening in it.`}
              >
                {gt`Read it with an agent`}
              </AskAgent>
            }
          />
        </SettingsSection>
      )}
    </Card>
  );
}

type App = Shown<"module"> & Readonly<{ name: string; runs: boolean }>;

/** What an agent is asked to fix. */
function useFix({ tile, name }: Pick<App, "tile" | "name">) {
  const gt = useGT();
  return (problem: string) =>
    [
      gt`The app ${{ app: tile.name }} (${{ name }}) in this Environment has a problem. Lazurio says:`,
      problem,
      gt`Find out why and fix it. The log is read by ${{ command: `lazurio module logs ${name}` }}. A change of its source goes through the ordinary review.`,
    ].join("\n\n");
}

/** Why the Environment cannot run it. */
function CannotRun(app: App) {
  const gt = useGT();
  const fix = useFix(app);
  const status = catalogStatus(app.tile.entry.module, app.copy);
  const none = app.tile.entry.module.defaultApp === null;
  return (
    <SettingsRow
      title={<Dot dot={none ? "unknown" : "failed"}>{status.text}</Dot>}
      status={none ? null : <code>{status.code}</code>}
      control={
        none ? null : (
          <AskAgent
            text={fix(status.text)}
          >{gt`Fix it with an agent`}</AskAgent>
        )
      }
    />
  );
}

const dots: Readonly<Record<ModuleStatusView["dot"], string>> = {
  running: "bg-emerald-500",
  starting: "bg-amber-500",
  failed: "bg-red-500",
  stopped: "bg-muted-foreground/50",
  unknown: "bg-muted-foreground/50",
};
const Dot = ({
  dot,
  children,
}: Readonly<{ dot: ModuleStatusView["dot"]; children: string }>) => (
  <span className="flex items-start gap-2.5">
    <span
      aria-hidden="true"
      className={cn("mt-1.5 size-2 shrink-0 rounded-full", dots[dot])}
    />
    {children}
  </span>
);

/** An app of this Environment: how it is, and what starts and stops it. */
function Running({
  operations,
  title,
  ...app
}: App & Readonly<{ operations: string; title: string }>) {
  const state = useAppState(operations, app.copy);
  const { status } = state;
  return (
    <>
      <SettingsSection title={title}>
        <ReadingRow title={title} reading={status}>
          {(value) => (
            <State
              {...app}
              state={state}
              view={moduleStatusView(value, app.copy)}
            />
          )}
        </ReadingRow>
      </SettingsSection>
      <About
        {...app}
        build={appBuild(status.state === "read" ? status.value : null)}
      />
    </>
  );
}

function State({
  state,
  view,
  ...app
}: App & Readonly<{ state: AppState; view: ModuleStatusView }>) {
  const gt = useGT();
  const { copy, tile } = app;
  const { module } = tile.entry;
  const fix = useFix(app);
  const composes = useAtomValue(composeAtom);
  const problem = appProblem(
    view,
    state.refused ? state.message : null,
    module.executable ? null : catalogStatus(module, copy),
  );
  const { action } = view;
  // The page's own button already opens it.
  const link =
    tile.action.kind === "open" &&
    tile.action.target.kind !== "start" &&
    tile.action.target.href === view.link
      ? null
      : view.link;
  const development =
    state.development ||
    view.buildNote !== undefined ||
    view.development === true;
  const notes = [
    module.executable ? null : catalogStatus(module, copy).text,
    view.ownership,
    view.noLink,
    view.buildNote,
    view.syncNote,
  ].filter((note) => note != null);
  // Pressed again while it works, a button does nothing; it keeps the focus.
  const press = (action: "start" | "stop" | "development") => ({
    size: "sm" as const,
    "aria-disabled": state.busy,
    onClick: () => void state.act(action),
  });
  return (
    <>
      <SettingsRow
        data-app-state={view.dot}
        title={<Dot dot={view.dot}>{view.text}</Dot>}
        status={
          <div className="flex flex-col gap-1 empty:hidden">
            {view.code === null ? null : <code>{view.code}</code>}
            {notes.map((note) => (
              <p key={note} className="wrap-anywhere text-pretty">
                {note}
              </p>
            ))}
            <p
              role="status"
              className="wrap-anywhere text-pretty text-foreground empty:hidden"
            >
              {state.message}
            </p>
          </div>
        }
        control={
          action === null && link === null ? null : (
            <>
              {action === null ? null : (
                <Button
                  key="act"
                  variant={action === "start" ? "default" : "outline"}
                  {...press(action)}
                >
                  {action === "start" ? copy.moduleStart : copy.moduleStop}
                </Button>
              )}
              {link === null ? null : (
                <OwnTab size="sm" href={link}>
                  {copy.moduleOpen}
                </OwnTab>
              )}
            </>
          )
        }
      />
      {development ? (
        <SettingsRow
          title={gt`Until it is fixed, you can run the app in its development version.`}
          control={
            <Button variant="outline" {...press("development")}>
              {copy.moduleStartDev}
            </Button>
          }
        />
      ) : null}
      {problem === null || !composes ? null : (
        <SettingsRow
          title={gt`An agent finds out why and fixes it with you.`}
          control={
            <AskAgent text={fix(problem)}>{gt`Fix it with an agent`}</AskAgent>
          }
        />
      )}
    </>
  );
}

/** What it is and where its source is. */
function About({
  tile,
  group,
  copy,
  build,
}: App & Readonly<{ build: ReturnType<typeof appBuild> }>) {
  const gt = useGT();
  const locale = localeOf(useLocale());
  const time = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const { module } = tile.entry;
  const version = [
    titleVersion(module),
    build?.commit,
    build?.at == null
      ? null
      : gt`built ${{ time: time.format(new Date(build.at)) }}`,
  ].filter((each) => each != null);
  return (
    <SettingsSection title={copy.appsAbout}>
      {version.length === 0 ? null : (
        <SettingsRow title={gt`Version`} status={version.join(" · ")} />
      )}
      {module.url === undefined ? null : (
        <SettingsRow
          title={gt`App's repository`}
          description={gt`Where the app is changed.`}
          status={<OnGitHub url={module.url} />}
        />
      )}
      <Facts facts={moduleFacts(group.organization, module, copy)} />
    </SettingsSection>
  );
}

/** An application of another Organization: read here, never started. */
function Guest(props: Shown<"guest">) {
  const { tile, copy } = props;
  const { guest } = tile;
  return (
    <Card {...props}>
      <SettingsSection title={copy.appsAbout} description={copy.appsGuestHint}>
        <Facts facts={guestFacts(guest, copy)} />
        {guest.url === null ? null : (
          <SettingsRow
            title={copy.appsRepositoryGithub}
            status={<OnGitHub url={guest.url} />}
          />
        )}
      </SettingsSection>
    </Card>
  );
}

/** A repository whose services run in this Environment. */
function Repository(props: Shown<"repository">) {
  const gt = useGT();
  const { tile, sources, copy } = props;
  const { repository } = tile;
  const here =
    sources.shell === null
      ? null
      : (currentEnvironment(sources.shell)?.name ?? null);
  return (
    <Card {...props}>
      <SettingsSection title={copy.appsRepositoryAbout}>
        <Facts facts={repositoryFacts(repository, copy)} />
        {repository.url === null ? null : (
          <SettingsRow
            title={copy.appsRepositoryGithub}
            status={<OnGitHub url={repository.url} />}
          />
        )}
      </SettingsSection>
      {(repository.services ?? []).map((service) => (
        <SettingsSection key={service.id} title={copy.appsServiceCard}>
          <Facts facts={serviceFacts({ ...service, page: null }, here, copy)} />
          {service.page === null ? null : (
            <SettingsRow
              title={copy.appsServicePage}
              description={gt`It opens in the Environment's browser.`}
              status={<Selectable>{service.page}</Selectable>}
              control={
                <AskAgent
                  text={gt`Open the page of the service ${{ service: service.id }} in the browser of this Environment and show it to me: ${{ page: service.page }}`}
                >
                  {gt`Open it with an agent`}
                </AskAgent>
              }
            />
          )}
        </SettingsSection>
      ))}
    </Card>
  );
}

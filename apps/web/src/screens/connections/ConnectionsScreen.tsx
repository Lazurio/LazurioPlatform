import { useAtom, useAtomValue } from "@effect/atom-react";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";
import { useGT, useLocale } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Notice } from "~/components/Notice";
import { Page } from "~/components/Page";
import { SearchField } from "~/components/SearchField";
import { Alert, AlertAction, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { navigate, placeAtom } from "~/host/host";
import { Icon } from "~/icons/Icon";
import { cn } from "~/lib/utils";
import { AppView, BackToList } from "./AppView";
import { Attempts } from "./Attempts";
import {
  applicationsAtom,
  checkAgain,
  overviewAtom,
  returnedAtom,
  searchAtom,
  watchReturn,
} from "./connectionsAtoms";
import {
  connectionsList,
  connectionsPlace,
  entryOf,
  missing,
  outdated,
  type Reading,
  toolsPlace,
  troubles,
} from "./connectionsView";
import { InPlaceOutcome } from "./InPlaceNotes";
import { ListView } from "./ListView";
import { watchAttempts } from "./step/attempts";
import { ToolsView } from "./ToolsView";

/** How far a reading is. A failed one that is asked again is waited for. */
const readingOf = (
  result: AsyncResult.AsyncResult<unknown, unknown>,
): Reading =>
  AsyncResult.isInitial(result)
    ? "waits"
    : AsyncResult.isSuccess(result)
      ? "read"
      : result.waiting
        ? "waits"
        : "failed";

/** When what a result shows was read; null where it shows nothing. */
const readAt = (
  result: AsyncResult.AsyncResult<unknown, unknown>,
): number | null =>
  AsyncResult.isSuccess(result)
    ? result.timestamp
    : AsyncResult.isFailure(result)
      ? (Option.getOrNull(result.previousSuccess)?.timestamp ?? null)
      : null;

const rowOf = (id: string) =>
  document.querySelector<HTMLElement>(`[data-entry="${CSS.escape(id)}"]`);

/** Connections: the apps this Environment's agents use (decision F42), over
 * the Launchpad's `/api/integrations`. The empty place is the list, `app/<id>`
 * one app, `tools` the tools. Whatever signs in, takes a key or disconnects is a step in a tab of
 * its own (`step/`, `OwnTab`). */
export default function ConnectionsScreen() {
  const gt = useGT();
  const locale = useLocale() === "cs" ? "cs" : "en";
  const at = useAtomValue(placeAtom) ?? "";
  const place = connectionsPlace(at);
  const reading = useAtomValue(overviewAtom);
  const asked = useAtomValue(applicationsAtom);
  const [search, setSearch] = useAtom(searchAtom);
  const [returned, setReturned] = useAtom(returnedAtom);
  const [checking, setChecking] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const before = useRef(at);
  const left = useRef<Readonly<{ on: Element; id: string | null }> | null>(
    null,
  );

  const overview = Option.getOrNull(AsyncResult.value(reading));
  const applications = Option.getOrNull(AsyncResult.value(asked));
  const old = {
    overview: outdated(returned, readAt(reading)),
    applications: outdated(returned, readAt(asked)),
  };
  const list =
    overview === null
      ? null
      : connectionsList(overview, applications, locale, old);
  const busy = reading.waiting || asked.waiting;

  useEffect(() => {
    if (!busy) setChecking(false);
  }, [busy]);

  useEffect(() => {
    // The link that led here is gone: an app's name takes the focus, and on
    // the way back the app one came from.
    const from = connectionsPlace(before.current);
    if (before.current !== at) {
      const id =
        from?.kind === "app"
          ? from.id
          : from?.kind === "tools"
            ? toolsPlace
            : null;
      const found = id !== null && at === "" ? rowOf(id) : null;
      // A row still being checked takes no focus.
      const row = found?.closest("[inert]") ? null : found;
      (row ?? title.current)?.focus({ preventScroll: true });
      (row ?? title.current)?.scrollIntoView({
        block: row === null ? "end" : "center",
      });
    }
    before.current = at;
  }, [at]);

  const check = () => {
    setChecking(true);
    checkAgain();
  };
  const back = useEffectEvent(() => {
    const on = document.activeElement;
    left.current =
      on === null || on === document.body
        ? null
        : {
            on,
            id:
              on
                .closest("li")
                ?.querySelector("[data-entry]")
                ?.getAttribute("data-entry") ?? null,
          };
    setReturned(Date.now());
    check();
  });
  useEffect(() => watchReturn(() => back()), []);
  // A sign-in that ended while the person was at it in its own tab.
  const ended = useEffectEvent(() => {
    setReturned(Date.now());
    check();
  });
  useEffect(() => watchAttempts(() => ended()), []);

  // The link that led away was out of reach while its state was read again:
  // the focus returns to it, or to where it was.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once either reading is new again
  useEffect(() => {
    if (left.current === null) return;
    const { on, id } = left.current;
    if (on.isConnected && on.closest("[inert]")) return;
    left.current = null;
    if (document.activeElement !== document.body) return;
    const target = on.isConnected
      ? (on as HTMLElement)
      : ((id === null ? null : rowOf(id)) ?? title.current);
    target?.focus({ preventScroll: true });
  }, [old.overview, old.applications]);

  const retry = (
    <Button variant="outline" disabled={busy} onClick={check}>
      {gt`Try again`}
    </Button>
  );
  const readings = {
    overview: readingOf(reading),
    applications: readingOf(asked),
  };
  const failed = readings.overview === "failed";
  const status = checking ? gt`Checking the connections…` : "";
  const unread = (
    <Notice action={retry}>{gt`The connections could not be read.`}</Notice>
  );

  if (place?.kind === "tools") return <ToolsView nameRef={title} />;
  if (place?.kind !== "list") {
    const entry =
      place === null || list === null ? null : entryOf(list, place.id);
    if (entry !== null) {
      const unasked =
        entry.kind === "application" && readings.applications === "failed";
      return (
        <AppView
          entry={entry}
          nameRef={title}
          status={status}
          trouble={
            <>
              <InPlaceOutcome />
              <Attempts only={entry.id} changed={check} />
              {unasked || (entry.kind === "app" && failed) ? (
                <Troubles
                  failed={!unasked}
                  sources={[]}
                  applications={unasked}
                  retry={retry}
                />
              ) : null}
            </>
          }
        />
      );
    }
    const why = place === null ? "absent" : missing(place.id, list, readings);
    return (
      <Page title={gt`Integrations`} titleRef={title} above={<BackToList />}>
        <div className="mt-6 flex flex-1 flex-col">
          {why === "absent" ? (
            <Notice
              action={
                <Button variant="outline" onClick={() => navigate("")}>
                  {gt`Open Integrations`}
                </Button>
              }
            >
              {gt`This app is not among the integrations.`}
            </Notice>
          ) : why === "overview-failed" ? (
            unread
          ) : why === "applications-failed" ? (
            <Notice action={retry}>
              {gt`Which Applications of the Organization you may use could not be verified.`}
            </Notice>
          ) : (
            <Skeleton className="h-20 animate-late rounded-xl" />
          )}
        </div>
      </Page>
    );
  }

  const checkButton = (
    <Button
      variant="ghost-muted"
      size="icon-sm"
      aria-label={gt`Check the connections`}
      title={gt`Check the connections`}
      disabled={checking}
      onClick={check}
    >
      <Icon
        name="refresh"
        className={cn(checking && "motion-safe:animate-spin")}
      />
    </Button>
  );
  return (
    <Page
      title={gt`Integrations`}
      titleRef={title}
      aside={
        <SearchField
          label={gt`Search apps`}
          value={search}
          onChange={setSearch}
        />
      }
    >
      <p role="status" className="sr-only">
        {status}
      </p>
      <div className="mt-6 flex flex-1 flex-col">
        <InPlaceOutcome />
        <Attempts only={null} changed={check} />
        {overview === null || list === null ? (
          failed ? (
            unread
          ) : (
            <FirstReading />
          )
        ) : (
          <>
            <Troubles
              failed={failed}
              sources={troubles(overview)}
              applications={readings.applications === "failed"}
              retry={retry}
            />
            <ListView
              list={list}
              overview={overview}
              search={search}
              old={old.overview}
              check={checkButton}
            />
          </>
        )}
      </div>
    </Page>
  );
}

/** What could not be read, so that nobody takes it for not connected. */
function Troubles({
  failed,
  sources,
  applications,
  retry,
}: Readonly<{
  /** The last reading failed; an earlier one is shown. */
  failed: boolean;
  sources: ReturnType<typeof troubles>;
  applications: boolean;
  retry: React.ReactNode;
}>) {
  const gt = useGT();
  const lines = failed
    ? [
        gt`The connections could not be read again. You see how they stood before.`,
      ]
    : [
        ...sources.map((source) =>
          source === "tools"
            ? gt`The tools of this Environment could not be read.`
            : source === "executor"
              ? gt`Direct connections could not be read. New ones cannot be made now.`
              : gt`Connections through Composio could not be read.`,
        ),
        ...(applications
          ? [
              gt`Which Applications of the Organization you may use could not be verified.`,
            ]
          : []),
      ];
  if (lines.length === 0) return null;
  return (
    <Alert variant="warning">
      <Icon name="alert" />
      <AlertDescription className="gap-1">
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </AlertDescription>
      <AlertAction>{retry}</AlertAction>
    </Alert>
  );
}

/** The first reading asks several services and may take seconds. */
function FirstReading() {
  const gt = useGT();
  return (
    <div className="animate-late">
      <p role="status" className="mb-4 text-muted-foreground text-sm">
        {gt`Reading the connections…`}
      </p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-x-4 gap-y-3">
        {["a", "b", "c", "d", "e", "f"].map((each) => (
          <Skeleton key={each} className="h-11 rounded-lg" />
        ))}
      </div>
    </div>
  );
}

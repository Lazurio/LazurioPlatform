import { useAtom, useAtomValue } from "@effect/atom-react";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";
import { useGT, useLocale } from "gt-react";
import { useEffect, useRef, useState } from "react";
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
import {
  applicationsAtom,
  checkAgain,
  overviewAtom,
  searchAtom,
} from "./connectionsAtoms";
import {
  connectionsList,
  connectionsPlace,
  entryOf,
  namesApplication,
  troubles,
} from "./connectionsView";
import { ListView } from "./ListView";

/** Connections: the apps this Environment's agents use (decision F42), over
 * the Launchpad's `/api/integrations`. The empty place is the list, `app/<id>`
 * one app. Whatever signs in, takes a key or disconnects is a step of the
 * Launchpad's own page in a tab of its own. */
export default function ConnectionsScreen() {
  const gt = useGT();
  const locale = useLocale() === "cs" ? "cs" : "en";
  const at = useAtomValue(placeAtom) ?? "";
  const place = connectionsPlace(at);
  const reading = useAtomValue(overviewAtom);
  const asked = useAtomValue(applicationsAtom);
  const [search, setSearch] = useAtom(searchAtom);
  const [checking, setChecking] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const before = useRef(at);

  const overview = Option.getOrNull(AsyncResult.value(reading));
  const applications = Option.getOrNull(AsyncResult.value(asked));
  const list =
    overview === null ? null : connectionsList(overview, applications, locale);
  const busy = reading.waiting || asked.waiting;

  useEffect(() => {
    if (!busy) setChecking(false);
  }, [busy]);

  useEffect(() => {
    // The link that led here is gone: an app's name takes the focus, and on
    // the way back the app one came from.
    const from = connectionsPlace(before.current);
    if (before.current !== at) {
      const row =
        from?.kind === "app" && at === ""
          ? document.querySelector<HTMLElement>(
              `[data-entry="${CSS.escape(from.id)}"]`,
            )
          : null;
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
  const retry = (
    <Button variant="outline" disabled={busy} onClick={check}>
      {gt`Try again`}
    </Button>
  );
  const failed = AsyncResult.isFailure(reading) && !reading.waiting;
  const unread = (
    <Notice action={retry}>{gt`The connections could not be read.`}</Notice>
  );

  if (place?.kind !== "list") {
    const entry =
      place === null || list === null ? null : entryOf(list, place.id);
    if (entry !== null) return <AppView entry={entry} nameRef={title} />;
    const waits =
      place !== null &&
      (list === null ||
        (namesApplication(place.id) && AsyncResult.isInitial(asked)));
    return (
      <Page title={gt`Integrations`} titleRef={title} above={<BackToList />}>
        <div className="mt-6 flex flex-1 flex-col">
          {!waits ? (
            <Notice
              action={
                <Button variant="outline" onClick={() => navigate("")}>
                  {gt`Open Integrations`}
                </Button>
              }
            >
              {gt`This app is not among the integrations.`}
            </Notice>
          ) : failed ? (
            unread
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
        {checking ? gt`Checking the connections…` : ""}
      </p>
      <div className="mt-6 flex flex-1 flex-col">
        {overview === null || list === null ? (
          failed ? (
            unread
          ) : (
            <Reading />
          )
        ) : (
          <>
            <Troubles
              failed={failed}
              sources={troubles(overview)}
              applications={AsyncResult.isFailure(asked) && !asked.waiting}
              retry={retry}
            />
            <ListView
              list={list}
              overview={overview}
              search={search}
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
    <Alert variant="warning" className="mb-6">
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
function Reading() {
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

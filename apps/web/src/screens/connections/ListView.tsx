import { useAtom } from "@effect/atom-react";
import type { IntegrationsOverview } from "@lazurio/platform/integrations/model";
import { useGT } from "gt-react";
import { type ReactNode, useEffect, useId, useRef } from "react";
import { OwnTab } from "~/components/OwnTab";
import { Stale } from "~/components/Stale";
import { Button } from "~/components/ui/button";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { PlaceLink } from "~/host/PlaceLink";
import { ComposioCard } from "./ComposioCard";
import { ConnectionRow } from "./ConnectionRow";
import { fieldAtom, wholeAtom } from "./connectionsAtoms";
import {
  type ConnectionsList,
  type Entry,
  type Field,
  found,
  toolsPlace,
} from "./connectionsView";
import { ChatgptApps } from "./InPlaceNotes";
import { chatPlace } from "./places";
import { stepHref } from "./step/stepView";
import { useFieldNames } from "./words";

/** The unverified shown before "Show all". */
const unverifiedShown = 6;

/** What is connected here, and everything that can be. */
export function ListView({
  list,
  overview,
  search,
  old,
  check,
}: Readonly<{
  list: ConnectionsList;
  overview: IntegrationsOverview;
  search: string;
  /** Whether the overview is older than what the person did elsewhere. */
  old: boolean;
  /** The control that checks the connections again. */
  check: ReactNode;
}>) {
  const gt = useGT();
  const names = useFieldNames();
  const [field, setField] = useAtom(fieldAtom);
  const [whole, setWhole] = useAtom(wholeAtom);
  const { mine, unverified, composio, more } = list;

  if (search.trim() !== "") {
    const results = found(list, search, names.whole);
    return (
      <>
        <p role="status" className="sr-only">
          {gt`Apps found: ${{ count: results.length }}`}
        </p>
        {results.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            {gt`No app matches the search.`}
          </p>
        ) : (
          <Part name={gt`Search results`} count={results.length} aside={check}>
            <Rows entries={results} />
          </Part>
        )}
        <OwnServer overview={overview} old={old} />
        <Tools />
      </>
    );
  }

  const chosen = more.some((group) => group.field === field) ? field : null;
  const addable = composio !== null || more.length > 0;
  return (
    <>
      {mine.length === 0 ? null : (
        <Part name={gt`Your connections`} count={mine.length} aside={check}>
          <Rows entries={mine} />
        </Part>
      )}
      {unverified.length === 0 ? null : (
        <Part
          name={gt`Cannot be verified now`}
          count={unverified.length}
          aside={mine.length === 0 ? check : null}
        >
          <p className="mb-1.5 text-pretty px-2 text-muted-foreground text-xs leading-4.5">
            {gt`Whether these are connected could not be told now. What you connected stays connected.`}
          </p>
          <Rows
            entries={whole ? unverified : unverified.slice(0, unverifiedShown)}
          />
          {whole || unverified.length <= unverifiedShown ? null : (
            <Button
              size="sm"
              variant="ghost-muted"
              className="mt-1.5"
              onClick={() => setWhole(true)}
            >
              {gt`Show all (${{ count: unverified.length }})`}
            </Button>
          )}
        </Part>
      )}
      {addable ? (
        <Part
          name={mine.length === 0 ? gt`What to connect?` : gt`Add more`}
          aside={mine.length === 0 && unverified.length === 0 ? check : null}
        >
          {more.length < 2 ? null : (
            <FieldLine
              fields={more.map((group) => group.field)}
              chosen={chosen}
              choose={setField}
            />
          )}
          {composio === null ? null : (
            <ComposioCard
              entry={composio}
              apps={
                overview.apps.filter((app) => app.path.path === "composio")
                  .length
              }
            />
          )}
          {more
            .filter((group) => chosen === null || group.field === chosen)
            .map((group) => (
              <Group
                key={group.field}
                name={names.whole[group.field]}
                entries={group.entries}
              />
            ))}
        </Part>
      ) : null}
      <OwnServer overview={overview} old={old} />
      <Tools />
      <ChatgptApps reading={overview.chatgptApps} />
    </>
  );
}

const Rows = ({ entries }: Readonly<{ entries: readonly Entry[] }>) => (
  <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-x-4">
    {entries.map((entry) => (
      <li key={entry.key} className="grid min-w-0 border-b">
        <ConnectionRow entry={entry} />
      </li>
    ))}
  </ul>
);

/** A part of the page, two levels above the names of the apps. */
function Part({
  name,
  count,
  aside,
  children,
}: Readonly<{
  name: string;
  count?: number;
  aside?: ReactNode;
  children: ReactNode;
}>) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="not-first:mt-9">
      <div className="mb-1 flex min-h-8.5 items-center justify-between gap-3">
        <h2
          id={id}
          className="font-semibold text-[1.1875rem] leading-6 tracking-tight tabular-nums"
        >
          {count === undefined ? name : `${name} · ${count}`}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Group({
  name,
  entries,
}: Readonly<{ name: string; entries: readonly Entry[] }>) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="mt-7">
      <h3
        id={id}
        className="mb-1 font-semibold text-base leading-6 tabular-nums"
      >
        {`${name} · ${entries.length}`}
      </h3>
      <Rows entries={entries} />
    </section>
  );
}

/** The fields in one line: a press leaves only that one, another press brings
 * all of them back. Where they do not fit the line goes to the side and
 * fades out, so that one sees it goes on. */
function FieldLine({
  fields,
  chosen,
  choose,
}: Readonly<{
  fields: readonly Field[];
  chosen: Field | null;
  choose: (field: Field | null) => void;
}>) {
  const gt = useGT();
  const names = useFieldNames().short;
  const line = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Only the line moves: the page stays where the person has it.
    const field = line.current?.querySelector<HTMLElement>(
      `[data-field="${chosen ?? "all"}"]`,
    );
    if (!field || !line.current) return;
    const { left, width } = field.getBoundingClientRect();
    const seen = line.current.getBoundingClientRect();
    line.current.scrollLeft += left + width / 2 - seen.left - seen.width / 2;
  }, [chosen]);
  return (
    <div
      ref={line}
      className="mb-3 overflow-x-auto overscroll-x-contain pe-11 [mask-image:linear-gradient(to_right,#000_calc(100%-2.75rem),transparent)] [scrollbar-width:none] max-sm:-mx-4 max-sm:ps-4 sm:-ms-2.5"
    >
      <ToggleGroup
        variant="default"
        aria-label={gt`Field of the apps`}
        value={[chosen ?? "all"]}
        onValueChange={([value]) =>
          choose(
            value === undefined || value === "all" ? null : (value as Field),
          )
        }
      >
        {(["all", ...fields] as const).map((each) => (
          <Toggle
            key={each}
            value={each}
            data-field={each}
            className="px-2.5 font-normal text-muted-foreground text-sm hover:text-foreground"
          >
            {each === "all" ? gt`All` : names[each]}
          </Toggle>
        ))}
      </ToggleGroup>
    </div>
  );
}

/** What the catalog does not have connects as a person's own MCP server. */
function OwnServer({
  overview,
  old,
}: Readonly<{ overview: IntegrationsOverview; old: boolean }>) {
  const gt = useGT();
  const here = overview.sources.executor === "ok";
  return (
    <Stale stale={old} className="mt-9">
      <aside className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-xl border px-3.5 py-3">
        <div className="grid min-w-0 flex-[1_1_16rem] gap-0.5">
          <p className="font-medium text-[0.8125rem] leading-4.5">
            {gt`Did you not find an app?`}
          </p>
          <p className="text-pretty text-muted-foreground text-xs leading-4.5">
            {here
              ? overview.composio.apps === null
                ? gt`If it has an MCP server, you can add it.`
                : gt`Composio may have it. If it has an MCP server, you can add it.`
              : gt`An own MCP server cannot be added now: direct connections do not work in this Environment.`}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5 max-sm:w-full max-sm:*:flex-1">
          {overview.composio.apps === null ? null : (
            <OwnTab variant="ghost-muted" href={overview.composio.apps}>
              {gt`Search in Composio`}
            </OwnTab>
          )}
          {here ? (
            <OwnTab href={stepHref({ kind: "server", id: null })}>
              {gt`Add an own MCP server`}
            </OwnTab>
          ) : (
            <Button variant="outline" disabled>
              {gt`Add an own MCP server`}
            </Button>
          )}
        </div>
      </aside>
    </Stale>
  );
}

/** The way to the tools, which serve some of the apps and the agents
 * themselves. */
function Tools() {
  const gt = useGT();
  return (
    <aside className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-xl border px-3.5 py-3">
      <div className="grid min-w-0 flex-[1_1_16rem] gap-0.5">
        <p className="font-medium text-[0.8125rem] leading-4.5">
          {gt`Tools of this Environment`}
        </p>
        <p className="text-pretty text-muted-foreground text-xs leading-4.5">
          {gt`Their sign-ins and updates, and which of them agents use.`}
        </p>
      </div>
      <Button
        variant="outline"
        className="max-sm:w-full"
        render={
          <PlaceLink
            at={toolsPlace}
            page={chatPlace(toolsPlace)}
            data-entry={toolsPlace}
          >
            {gt`Open Tools`}
          </PlaceLink>
        }
      />
    </aside>
  );
}

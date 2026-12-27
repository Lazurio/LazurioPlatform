import { useAtom, useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type {
  SkillAnswer,
  SkillGroup,
  SkillHome,
  SkillsAnswer,
} from "@lazurio/platform/launchpad/skills-view";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";
import { part, plural, useGT } from "gt-react";
import { type ComponentProps, type KeyboardEvent, useId, useRef } from "react";
import { flushSync } from "react-dom";
import { Notice } from "~/components/Notice";
import { Page, SectionLabel } from "~/components/Page";
import { SearchField } from "~/components/SearchField";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { compose, composeAtom, placeAtom } from "~/host/host";
import { askLaunchpad, launchpadAtom } from "~/host/launchpad";
import { PlaceLink } from "~/host/PlaceLink";
import { Icon } from "~/icons/Icon";
import type { IconName } from "~/icons/paths";
import { cn } from "~/lib/utils";
import { Stone } from "./AppCard";
import type { AppsPage } from "./AppsScreen";
import { focusRing } from "./look";
import { BackLink, Subpage } from "./Subpage";
import { skillAt, skillPlace, skillsFound, skillsShown } from "./skillsView";

const skillsAtom = launchpadAtom("apps:skills", async (signal) => {
  const response = await askLaunchpad("/api/skills", { signal });
  if (!response.ok) throw new Error(`The Launchpad said ${response.status}`);
  return ((await response.json()) as SkillsAnswer).groups;
});

/** One skill with its text; null where there is none any more. */
const skillAtom = Atom.family((path: string) =>
  launchpadAtom(`apps:skill:${path}`, async (signal) => {
    const response = await askLaunchpad(
      `/api/skills/document?${new URLSearchParams({ path })}`,
      { signal },
    );
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`The Launchpad said ${response.status}`);
    return (await response.json()) as SkillAnswer;
  }),
);

/** What the person looked for and opened stands when they come back from one
 * skill. */
const searchAtom = Atom.make("").pipe(
  Atom.keepAlive,
  Atom.withLabel("apps:skills-search"),
);
const openedAtom = Atom.make<ReadonlySet<string>>(new Set<string>()).pipe(
  Atom.keepAlive,
  Atom.withLabel("apps:skills-opened"),
);

/** How the page names a home, and what kind of one it is. */
function useHomeWords() {
  const gt = useGT();
  return {
    name: (home: SkillHome): string =>
      home.name ?? (home.kind === "personal" ? gt`Personal space` : "Lazurio"),
    kind: (home: SkillHome): string => {
      switch (home.kind) {
        case "organization":
          return gt`Whole Organization`;
        case "module":
          return home.organization === null
            ? gt`Module of the personal space`
            : gt`Module of the Organization ${{ name: home.organization }}`;
        case "personal":
          return gt`Only yours`;
        case "folder":
          return gt`For every agent in this Environment`;
      }
    },
  };
}

const homeIcons = {
  organization: "building",
  personal: "personal",
  folder: "house",
} as const satisfies Partial<Record<SkillHome["kind"], IconName>>;

function HomeMark({ home }: Readonly<{ home: SkillHome }>) {
  return home.kind === "module" ? (
    <Stone src={home.stone} className="size-9" />
  ) : (
    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
      <Icon name={homeIcons[home.kind]} size={18} />
    </span>
  );
}

/** What the agents of this Environment can do, by where it belongs. */
export default function SkillsPage({ titleRef }: ComponentProps<AppsPage>) {
  const gt = useGT();
  const words = useHomeWords();
  const result = useAtomValue(skillsAtom);
  const retry = useAtomRefresh(skillsAtom);
  const [search, setSearch] = useAtom(searchAtom);
  const list = useRef<HTMLDivElement>(null);
  const groups = Option.getOrNull(AsyncResult.value(result));
  const failed = AsyncResult.isFailure(result);
  const searching = search.trim() !== "";
  const found = skillsFound(
    groups ?? [],
    search,
    (home) => `${words.name(home)} ${words.kind(home)}`,
  );

  const onSearchKey = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault();
      list.current?.querySelector<HTMLElement>("a[data-skill]")?.focus();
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
    <Subpage
      title={gt`Skills`}
      titleRef={titleRef}
      aside={
        // biome-ignore lint/a11y/noStaticElementInteractions: the keys of the field inside
        <div onKeyDown={onSearchKey}>
          <SearchField
            label={gt`Search for a skill or a module`}
            value={search}
            onChange={setSearch}
          />
        </div>
      }
    >
      <p className="mt-2 max-w-prose text-pretty text-muted-foreground text-sm">
        {gt`What your agents can do. They read it from the files of your Organizations and modules.`}
      </p>
      <div ref={list} className="mt-6 grid gap-4.5">
        {groups === null ? (
          failed ? (
            <Notice action={again}>{gt`The skills could not be read.`}</Notice>
          ) : (
            <div role="status" className="grid animate-late gap-4.5">
              <span className="sr-only">{gt`Reading the skills…`}</span>
              <Skeleton className="h-60 rounded-2xl" />
              <Skeleton className="h-41 rounded-2xl" />
            </div>
          )
        ) : (
          <>
            {failed ? (
              <div
                role="status"
                className="flex flex-wrap items-center gap-3 text-muted-foreground text-sm"
              >
                {gt`The skills could not be read again, so what you see may be out of date.`}
                {again}
              </div>
            ) : null}
            {found.map((group) => (
              <Group key={group.root} group={group} searching={searching} />
            ))}
            {found.length > 0 ? null : searching ? (
              <Notice
                action={
                  <Button variant="outline" onClick={() => setSearch("")}>
                    {gt`Clear the search`}
                  </Button>
                }
              >
                {gt`No skill matches the search.`}
              </Notice>
            ) : (
              <Notice>{gt`There are no skills here yet.`}</Notice>
            )}
          </>
        )}
      </div>
    </Subpage>
  );
}

const rowLook = cn(
  "flex w-full items-center gap-2.5 border-t px-4 text-start transition-colors hover:bg-accent/40 sm:ps-16",
  focusRing,
);

function Group({
  group,
  searching,
}: Readonly<{ group: SkillGroup; searching: boolean }>) {
  const gt = useGT();
  const words = useHomeWords();
  const id = useId();
  const rows = useRef<HTMLUListElement>(null);
  const [opened, setOpened] = useAtom(openedAtom);
  const shown = skillsShown(group, searching || opened.has(group.root));
  const left = group.skills.length - shown.length;
  const showRest = () => {
    flushSync(() => setOpened(new Set([...opened, group.root])));
    // The button is gone; the person goes on where it was.
    rows.current
      ?.querySelectorAll<HTMLElement>("a[data-skill]")
      [shown.length]?.focus();
  };
  return (
    <section
      aria-labelledby={id}
      className="min-w-0 overflow-hidden rounded-2xl border bg-card shadow-xs/5"
    >
      <div className="flex items-center gap-3 px-4 py-3.5">
        <HomeMark home={group} />
        <div className="min-w-0">
          <h2
            id={id}
            className="wrap-anywhere font-semibold text-base leading-5.5"
          >
            {words.name(group)}
          </h2>
          <p className="wrap-anywhere text-muted-foreground text-xs leading-4.5">
            {words.kind(group)} ·{" "}
            {gt`${plural(
              { count: group.skills.length },
              {
                one: part`${{ count: group.skills.length }} skill`,
                other: part`${{ count: group.skills.length }} skills`,
              },
            )}`}
          </p>
        </div>
      </div>
      <ul ref={rows}>
        {shown.map((skill) => (
          <li key={skill.path}>
            <PlaceLink
              data-skill
              at={skillAt(skill.path)}
              page="/"
              className={cn(rowLook, "py-2.5")}
            >
              <span className="min-w-0 flex-1">
                <span className="wrap-anywhere block font-medium text-sm leading-5">
                  {skill.name}
                </span>
                <span className="wrap-anywhere mt-0.5 line-clamp-2 text-[0.8125rem] text-muted-foreground leading-4.5">
                  {skill.description}
                </span>
              </span>
              <Icon
                name="next"
                size={15}
                className="shrink-0 text-muted-foreground"
              />
            </PlaceLink>
          </li>
        ))}
      </ul>
      {left === 0 ? null : (
        <button
          type="button"
          onClick={showRest}
          className={cn(
            rowLook,
            "min-h-11 cursor-pointer text-[0.8125rem] text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon name="down" size={15} />
          {gt`Show ${{ count: left }} more`}
        </button>
      )}
      {group.unread === 0 ? null : (
        <p className="border-t px-4 py-2.5 text-muted-foreground text-xs leading-4.5 sm:ps-16">
          {gt`${plural(
            { count: group.unread },
            {
              one: part`${{ count: group.unread }} more skill cannot be read here. Ask an agent why.`,
              other: part`${{ count: group.unread }} more skills cannot be read here. Ask an agent why.`,
            },
          )}`}
        </p>
      )}
    </section>
  );
}

/** One skill: what it does, whose it is, its text, and a message to an agent
 * that uses it or changes it. Nothing is sent or written from here. */
export function SkillPage({ titleRef }: ComponentProps<AppsPage>) {
  const gt = useGT();
  const words = useHomeWords();
  const atom = skillAtom(skillPlace(useAtomValue(placeAtom) ?? "") ?? "");
  const result = useAtomValue(atom);
  const retry = useAtomRefresh(atom);
  const composes = useAtomValue(composeAtom);
  const answer = Option.getOrUndefined(AsyncResult.value(result));
  const page = {
    titleRef,
    above: <BackLink at="skills" page="/">{gt`Back to Skills`}</BackLink>,
  };
  if (answer === undefined || answer === null)
    return (
      <Page title={gt`Skill`} {...page}>
        {answer === null ? (
          <Notice>{gt`This skill is not here any more, or it cannot be read.`}</Notice>
        ) : AsyncResult.isFailure(result) ? (
          <Notice
            action={
              <Button variant="outline" onClick={retry}>
                {gt`Try again`}
              </Button>
            }
          >
            {gt`The skill could not be read.`}
          </Notice>
        ) : (
          <Skeleton className="mt-6 h-60 max-w-3xl animate-late rounded-2xl" />
        )}
      </Page>
    );
  const { home, skill, managed, text } = answer;
  const { name, path } = skill;
  const whose = `${words.name(home)}, ${words.kind(home)}`;
  const use = gt`Use the skill “${{ name }}” (${{ whose }}). Its text: ${{ path }}`;
  const change = gt`Change the skill “${{ name }}” (${{ whose }}). Its text: ${{ path }}`;
  const show = gt`Before you save the change, show me what will be different.`;
  const wish = gt`It should do this differently:`;
  return (
    <Page title={skill.name} {...page}>
      <div className="max-w-3xl">
        <div className="mt-3 flex items-center gap-3">
          <HomeMark home={home} />
          <p className="wrap-anywhere min-w-0 text-sm leading-5">
            {words.name(home)}
            <span className="block text-muted-foreground text-xs leading-4.5">
              {words.kind(home)}
            </span>
          </p>
        </div>
        <p className="wrap-anywhere mt-4 whitespace-pre-line text-pretty text-muted-foreground text-sm leading-5.5">
          {skill.description}
        </p>
        {composes ? (
          <div className="mt-5">
            <div className="flex flex-wrap gap-2 max-sm:*:flex-[1_1_100%]">
              <Button onClick={() => compose(`${use}\n\n`)}>
                <Icon name="chat" />
                {gt`Use in Chat`}
              </Button>
              {managed ? null : (
                <Button
                  variant="outline"
                  onClick={() => compose(`${change}\n${show}\n\n${wish} `)}
                >
                  <Icon name="new" />
                  {gt`Change with an agent`}
                </Button>
              )}
            </div>
            <p className="mt-2 text-pretty text-muted-foreground text-xs leading-4.5">
              {gt`A message opens in a new conversation, not sent yet. You can still change it there.`}
              {managed
                ? ` ${gt`Lazurio writes this skill itself and changes it with its updates.`}`
                : null}
            </p>
          </div>
        ) : null}
        <section aria-labelledby="skill-text" className="mt-8">
          <SectionLabel id="skill-text">{gt`How it proceeds`}</SectionLabel>
          {text === "" ? (
            <p className="mt-2.5 text-muted-foreground text-sm">
              {gt`The skill has only its description.`}
            </p>
          ) : (
            <div className="wrap-anywhere mt-2.5 whitespace-pre-wrap rounded-2xl border bg-card px-4 py-3.5 text-sm leading-6">
              {text}
            </div>
          )}
        </section>
        <section aria-labelledby="skill-file" className="mt-6">
          <SectionLabel id="skill-file">{gt`File`}</SectionLabel>
          <p className="wrap-anywhere mt-2 text-muted-foreground text-sm">
            {skill.path}
          </p>
        </section>
      </div>
    </Page>
  );
}

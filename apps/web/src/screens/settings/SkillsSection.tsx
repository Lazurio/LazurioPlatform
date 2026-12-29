import { useAtomValue } from "@effect/atom-react";
import type {
  ListedSkill,
  SkillAnswer,
  SkillGroup,
  SkillHome,
  SkillsAnswer,
  SkillsWriteAnswer,
} from "@lazurio/platform/launchpad/skills-view";
import { Atom } from "effect/reactivity";
import { part, plural, useGT } from "gt-react";
import { type ReactNode, useRef, useState } from "react";
import { Notice } from "~/components/Notice";
import { SearchField } from "~/components/SearchField";
import {
  SettingsRow,
  SettingsSection,
} from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Skeleton } from "~/components/ui/skeleton";
import { compose, composeAtom } from "~/host/host";
import { launchpadAtom } from "~/host/launchpad";
import { Icon } from "~/icons/Icon";
import { cn } from "~/lib/utils";
import { ReadingRow } from "./ReadingRow";
import { ask, useReading } from "./readings";
import { SkillText } from "./SkillText";
import { skillsFound } from "./skillsView";

const read = async (path: string, signal: AbortSignal) => {
  const { ok, status, value } = await ask(path, { signal });
  if (!ok) throw new Error(`The Launchpad said ${status}`);
  return value;
};

const skillsAtom = launchpadAtom(
  "settings:skills",
  async (signal) =>
    ((await read("/api/skills", signal)) as SkillsAnswer).groups,
);

/** One skill with its text; null where there is none any more. */
const skillAtom = Atom.family((path: string) =>
  launchpadAtom(`settings:skill:${path}`, async (signal) => {
    const { ok, status, value } = await ask(
      `/api/skills/document?${new URLSearchParams({ path })}`,
      { signal },
    );
    if (status === 404) return null;
    if (!ok) throw new Error(`The Launchpad said ${status}`);
    return value as SkillAnswer;
  }),
);

const writeAtom = Atom.family((root: string) =>
  launchpadAtom(
    `settings:skills-write:${root}`,
    async (signal) =>
      (
        (await read(
          `/api/skills/write?${new URLSearchParams({ root })}`,
          signal,
        )) as SkillsWriteAnswer
      ).write === true,
  ),
);

/** Whether the person may change these skills. What is not known now, not
 * even whether it still holds, is no. */
function useWrites({ root }: SkillHome): boolean {
  const reading = useReading(writeAtom(root));
  return reading.state === "read" && !reading.stale && reading.value;
}

/** How the section and a message to an agent say whose a skill is. */
function useWhose() {
  const gt = useGT();
  return ({ name }: SkillHome): string =>
    name === null ? gt`Personal space` : gt`Organization ${{ name }}`;
}

/** The Organization's picture, or a sign of what the home is. */
function HomeMark({
  home,
  className,
}: Readonly<{ home: SkillHome; className: string }>) {
  const [failed, setFailed] = useState<string | null>(null);
  const look = cn("shrink-0 rounded-lg", className);
  return home.avatar === null || home.avatar === failed ? (
    <span
      className={cn(
        "grid place-items-center bg-muted text-muted-foreground",
        look,
      )}
    >
      <Icon
        name={home.kind === "personal" ? "personal" : "building"}
        size={18}
      />
    </span>
  ) : (
    <img
      src={home.avatar}
      alt=""
      decoding="async"
      referrerPolicy="no-referrer"
      className={cn("object-cover", look)}
      onError={() => setFailed(home.avatar)}
    />
  );
}

type Opened = Readonly<{ home: SkillHome; skill: ListedSkill }>;

/** The procedures agents follow for everybody in an Organization alike, each
 * in its root repository. A row opens its skill over the list. */
export function SkillsSection() {
  const gt = useGT();
  const whose = useWhose();
  const reading = useReading(skillsAtom);
  const [search, setSearch] = useState("");
  const [opened, setOpened] = useState<Opened | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const searching = search.trim() !== "";
  const groups = reading.state === "read" ? reading.value : [];
  const found = skillsFound(groups, search, whose);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-3.5 phone:px-0">
        <p className="min-w-0 flex-1 basis-70 text-pretty text-muted-foreground text-sm">
          {gt`Binding procedures. Agents follow them for everybody alike, and every change goes through a review.`}
        </p>
        <SearchField
          label={gt`Search for a skill`}
          value={search}
          onChange={setSearch}
          onEnter={() =>
            list.current
              ?.querySelector<HTMLElement>("button[data-skill]")
              ?.focus()
          }
          className="w-full sm:w-60"
        />
      </div>
      <div ref={list} className="flex flex-col gap-8">
        {reading.state !== "read" || reading.stale ? (
          <SettingsSection title={gt`Skills`}>
            <ReadingRow title={gt`Skills`} reading={reading}>
              {() => null}
            </ReadingRow>
          </SettingsSection>
        ) : null}
        {found.map((group) => (
          <Group
            key={group.root}
            group={group}
            searching={searching}
            open={(skill) => setOpened({ home: group, skill })}
          />
        ))}
        {reading.state !== "read" || found.length > 0 ? null : searching ? (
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
          <Notice>{gt`There is no Organization here yet, so there are no skills.`}</Notice>
        )}
      </div>
      <Dialog
        open={opened !== null}
        onOpenChange={(open) => {
          if (!open) setOpened(null);
        }}
      >
        <DialogPopup className="max-w-2xl">
          {opened === null ? null : <Skill {...opened} />}
        </DialogPopup>
      </Dialog>
    </>
  );
}

function Group({
  group,
  searching,
  open,
}: Readonly<{
  group: SkillGroup;
  searching: boolean;
  open: (skill: ListedSkill) => void;
}>) {
  const gt = useGT();
  const composes = useAtomValue(composeAtom);
  const writes = useWrites(group);
  const { skills, unread, listed } = group;
  const count = gt`${plural(
    { count: skills.length },
    {
      one: part`${{ count: skills.length }} skill`,
      other: part`${{ count: skills.length }} skills`,
    },
  )}`;
  const kind =
    group.kind === "personal" ? gt`Only yours` : gt`Whole Organization`;
  const create = () => {
    const what =
      group.name === null
        ? gt`Prepare a new skill for my personal space. It belongs in its own repository: ${{ path: `${group.root}/.agents/skills/` }}`
        : gt`Prepare a new skill for the Organization ${{ name: group.name }}. It belongs in the Organization's root repository, not in a module: ${{ path: `${group.root}/.agents/skills/` }}`;
    const review = gt`It goes through the ordinary review there as any other change. Before you send it for review, show me how it will proceed.`;
    const wish = gt`What the agent should be able to do:`;
    compose(`${what}\n${review}\n\n${wish} `);
  };
  return (
    <SettingsSection
      title={
        <>
          <HomeMark home={group} className="size-7" />
          <span className="wrap-anywhere min-w-0">
            {group.name ?? gt`Personal space`}
          </span>
        </>
      }
      description={listed ? `${kind} · ${count}` : kind}
      headerAction={
        writes && composes && !searching ? (
          <Button variant="outline" size="sm" onClick={create}>
            <Icon name="plus" />
            {gt`New skill`}
          </Button>
        ) : null
      }
    >
      {skills.map((skill) => (
        <button
          key={skill.path}
          type="button"
          data-skill
          onClick={() => open(skill)}
          className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-start outline-none transition-colors first:rounded-t-[inherit] last:rounded-b-[inherit] hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset phone:px-4.5"
        >
          <span className="min-w-0 flex-1">
            <span className="wrap-anywhere block font-medium text-foreground text-row phone:font-normal phone:text-base">
              {skill.name}
            </span>
            <span className="wrap-anywhere mt-0.5 line-clamp-2 text-muted-foreground text-xs leading-normal phone:text-sm">
              {skill.description}
            </span>
          </span>
          <Icon
            name="next"
            size={15}
            className="shrink-0 text-muted-foreground"
          />
        </button>
      ))}
      {listed && skills.length === 0 && unread === 0 ? (
        <SettingsRow title={gt`There are no skills here yet.`} />
      ) : null}
      {listed ? null : (
        <SettingsRow
          title={gt`These skills could not be read.`}
          description={gt`Ask an agent why.`}
        />
      )}
      {unread === 0 ? null : (
        <p className="px-4 py-2.5 text-muted-foreground text-xs phone:px-4.5 phone:text-sm">
          {gt`${plural(
            { count: unread },
            {
              one: part`${{ count: unread }} more skill cannot be read here. Ask an agent why.`,
              other: part`${{ count: unread }} more skills cannot be read here. Ask an agent why.`,
            },
          )}`}
        </p>
      )}
    </SettingsSection>
  );
}

/** One skill: whose it is, when an agent reaches for it and its text, and a
 * message to an agent that uses it or changes it. Nothing is sent or written
 * from here. */
function Skill({ home, skill }: Opened) {
  const gt = useGT();
  const whose = useWhose()(home);
  const reading = useReading(skillAtom(skill.path));
  const composes = useAtomValue(composeAtom);
  const writes = useWrites(home);
  const answer = reading.state === "read" ? reading.value : undefined;
  // What was read last is newer than the row it was opened from.
  const { name, description, path } = answer?.skill ?? skill;
  const say = (...lines: readonly string[]) => compose(lines.join("\n"));
  const text = gt`Its text: ${{ path }}`;
  const wish = gt`It should do this differently:`;
  const change = () =>
    writes
      ? say(
          gt`Change the skill “${{ name }}” (${{ whose }}). ${{ text }}`,
          gt`The change goes through the ordinary review. Before you send it for review, show me what will be different.`,
          "",
          `${wish} `,
        )
      : say(
          gt`Suggest a change of the skill “${{ name }}” (${{ whose }}). ${{ text }}`,
          gt`Do not change it yourself. Prepare the suggestion as an issue in the Organization's root repository, for those who may change the skill, and show it to me first.`,
          "",
          `${wish} `,
        );
  let body: ReactNode;
  if (reading.state === "loading")
    body = <Skeleton className="h-60 animate-late rounded-xl" />;
  else if (reading.state === "failed")
    body = (
      <Notice
        action={
          <Button variant="outline" onClick={reading.retry}>
            {gt`Try again`}
          </Button>
        }
      >
        {gt`The skill could not be read.`}
      </Notice>
    );
  else if (reading.value === null)
    body = (
      <Notice>{gt`This skill is not here any more, or it cannot be read.`}</Notice>
    );
  else if (reading.value.text.length === 0)
    body = (
      <p className="text-muted-foreground text-sm">
        {gt`The skill has only its description.`}
      </p>
    );
  else body = <SkillText nodes={reading.value.text} />;
  return (
    <>
      <DialogHeader className="pe-12">
        <div className="flex min-w-0 items-center gap-3">
          <HomeMark home={home} className="size-10" />
          <div className="min-w-0">
            <DialogTitle className="text-lg">{name}</DialogTitle>
            <p className="wrap-anywhere text-muted-foreground text-xs">
              {whose}
            </p>
          </div>
        </div>
      </DialogHeader>
      <DialogPanel>
        <p className="wrap-anywhere whitespace-pre-line text-pretty text-muted-foreground text-sm">
          {description}
        </p>
        {body}
        <p className="wrap-anywhere border-t pt-3 text-muted-foreground text-xs">
          {home.kind === "personal"
            ? gt`Only your agents have it.`
            : gt`Everybody who reads the Organization's root repository has it.`}{" "}
          <code className="font-mono">{path}</code>
        </p>
      </DialogPanel>
      {composes && answer !== null ? (
        <DialogFooter>
          <Button variant="outline" onClick={change}>
            <Icon name="new" />
            {writes ? gt`Change with an agent` : gt`Suggest a change`}
          </Button>
          <Button
            onClick={() =>
              say(
                gt`Use the skill “${{ name }}” (${{ whose }}). ${{ text }}`,
                "",
                "",
              )
            }
          >
            <Icon name="chat" />
            {gt`Use in Chat`}
          </Button>
        </DialogFooter>
      ) : null}
    </>
  );
}

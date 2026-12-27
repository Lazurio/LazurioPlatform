import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import {
  type AdoptionSeed,
  type MarketplaceOffer,
  seedsOf,
} from "@lazurio/platform/launchpad/marketplace";
import { messages } from "@lazurio/platform/launchpad/messages";
import {
  newModuleBrief,
  newModuleExamples,
} from "@lazurio/platform/launchpad/new-module-view";
import { currentEnvironment } from "@lazurio/platform/shell/contract";
import { AsyncResult } from "effect/reactivity";
import { useGT, useLocale } from "gt-react";
import {
  type ComponentProps,
  type ReactNode,
  type SubmitEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Notice } from "~/components/Notice";
import { OwnTab } from "~/components/OwnTab";
import { Page } from "~/components/Page";
import { SearchField } from "~/components/SearchField";
import { Unkept } from "~/components/Unkept";
import { Button } from "~/components/ui/button";
import { Label } from "~/components/ui/label";
import { Radio, RadioGroup } from "~/components/ui/radio-group";
import { Skeleton } from "~/components/ui/skeleton";
import { Textarea } from "~/components/ui/textarea";
import { compose, composeAtom, placeAtom } from "~/host/host";
import { PlaceLink } from "~/host/PlaceLink";
import { Icon } from "~/icons/Icon";
import type { IconName } from "~/icons/paths";
import { cn } from "~/lib/utils";
import { localeOf, searchable } from "../files/filesView";
import type { AppsPage } from "./AppsScreen";
import { askAgain, catalogAtom, sourcesAtom } from "./appsAtoms";
import { appsGroups, type Copy } from "./appsView";
import { cardLook, focusRing } from "./look";
import {
  descriptionLength,
  descriptionProblem,
  offering,
  templateBrief,
  templateWords,
} from "./newApp";
import { newAppAt, newAppPlace } from "./newAppPlace";
import { usePersonalspaceReread } from "./Overview";
import { Back, BackLink, Subpage } from "./Subpage";
import { TemplateCards, useTemplates } from "./TemplatesPage";
import { useKept } from "./useKept";

type Offering = NonNullable<ReturnType<typeof offering>>;
type TitleRef = ComponentProps<AppsPage>["titleRef"];
type Step = Readonly<{
  titleRef: TitleRef;
  target: string;
  to: Offering;
  copy: Copy;
}>;

/** New app: from a template or from the person's own words to a brief that
 * waits, unsent, in a new conversation of Chat. Nothing is created here. */
export default function NewAppPage({ titleRef }: ComponentProps<AppsPage>) {
  const gt = useGT();
  const locale = localeOf(useLocale());
  const place = newAppPlace(useAtomValue(placeAtom) ?? "");
  const sources = useAtomValue(sourcesAtom);
  const failed = AsyncResult.isFailure(useAtomValue(catalogAtom));
  const composes = useAtomValue(composeAtom);
  usePersonalspaceReread(sources, useAtomRefresh(catalogAtom));
  const shell = sources?.shell ?? null;
  const copy = messages(
    locale,
    shell === null ? null : (currentEnvironment(shell)?.kind ?? null),
  );
  const target = place?.target ?? "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: `copy` follows the language and the shell of `sources`
  const now = useMemo(
    () =>
      sources === null ? null : offering(appsGroups(sources, copy), target),
    [sources, locale, target],
  );
  // An answer that fails while the person writes does not take the page
  // from under their hands; what it cannot confirm, it does not hand over.
  const [seen, setSeen] = useState({ target, to: now });
  if ((now !== null && now !== seen.to) || seen.target !== target)
    setSeen({ target, to: now });
  const to = now ?? (seen.target === target ? seen.to : null);

  if (!composes || place === null || to === null)
    return (
      <Subpage title={gt`New app`} titleRef={titleRef}>
        {composes && !failed && (sources === null || sources.asking) ? (
          <Skeleton className="mt-6 h-41 max-w-3xl animate-late rounded-2xl" />
        ) : composes ? (
          <Notice
            action={
              <Button variant="outline" onClick={askAgain}>
                {gt`Try again`}
              </Button>
            }
          >
            {gt`You cannot start an app here, or it could not be verified now.`}
          </Notice>
        ) : (
          <Notice action={<OwnTab href="/">{gt`Open Lazurio`}</OwnTab>}>
            {gt`This Chat does not take the brief for a new app yet. Start it in Lazurio.`}
          </Notice>
        )}
      </Subpage>
    );
  const step = { titleRef, target, to, copy };
  switch (place.step) {
    case "way":
      return <Way key={target} {...step} />;
    case "describe":
      return <Describe key={target} {...step} verified={now !== null} />;
    case "template":
      return (
        <Template
          key={`${target}/${place.template}`}
          {...step}
          id={place.template ?? ""}
          verified={now !== null}
        />
      );
  }
}

/** The page of one step, with the way back and where the person is. */
function StepPage({
  step,
  title,
  titleRef,
  text,
  back,
  children,
}: Readonly<{
  step: 1 | 2;
  title: string;
  titleRef: TitleRef;
  text: string;
  back: ReactNode;
  children: ReactNode;
}>) {
  const gt = useGT();
  return (
    <Page
      title={title}
      titleRef={titleRef}
      above={
        <div className="flex max-w-3xl flex-wrap items-center justify-between gap-x-4 gap-y-2">
          {back}
          <ol
            aria-label={gt`Steps`}
            className="flex items-center gap-2 text-muted-foreground text-xs"
          >
            {[gt`Method`, gt`Brief`].map((name, index) => {
              const current = index + 1 === step;
              return (
                <li
                  key={name}
                  aria-current={current ? "step" : undefined}
                  className={cn(
                    "flex items-center gap-1.5",
                    current && "font-medium text-foreground",
                  )}
                >
                  {index === 0 ? null : (
                    <Icon name="right" size={12} className="me-0.5" />
                  )}
                  <span
                    className={cn(
                      "grid size-5 place-items-center rounded-full font-semibold text-2xs tabular-nums",
                      current ? "bg-foreground text-background" : "bg-muted",
                    )}
                  >
                    {index + 1}
                  </span>
                  {name}
                </li>
              );
            })}
          </ol>
        </div>
      }
    >
      <div className="max-w-3xl">
        <p className="wrap-anywhere mt-2 text-pretty text-muted-foreground text-sm">
          {text}
        </p>
        {children}
      </div>
    </Page>
  );
}

/** Whoever cannot start an application themselves reads it first. */
function ByAdmin({ to, copy }: Pick<Step, "to" | "copy">) {
  return to.offer.variant === "member" ? (
    <p className="mt-5 flex gap-2.5 rounded-xl border bg-muted/40 px-3.5 py-3 text-sm">
      <Icon
        name="shield"
        size={16}
        className="mt-0.5 shrink-0 text-muted-foreground"
      />
      {copy.newModuleByAdmin}
    </p>
  ) : null;
}

/** Step 1: from a template, or from scratch. */
function Way({ titleRef, target, to, copy }: Step) {
  const gt = useGT();
  const locale = localeOf(useLocale());
  const id = useId();
  const { offers, notice } = useTemplates();
  const [search, setSearch] = useState("");
  const templates = useRef<HTMLDivElement>(null);
  const { offer } = to;
  // Only those whose brief leads there.
  const fitting = (offers ?? []).filter(
    (template) => templateBrief(template, "empty", to, copy, locale) !== null,
  );
  const words = searchable(search).split(/\s+/).filter(Boolean);
  const found = fitting.filter((template) => {
    const text = searchable(
      `${template.title[locale]} ${template.summary[locale]}`,
    );
    return words.every((word) => text.includes(word));
  });
  const wayLook = cn(
    cardLook,
    "min-h-0! items-start gap-2 p-4.5! text-start shadow-xs/5 transition-[scale,border-color,background-color] duration-150 hover:border-foreground/20 hover:bg-accent/40 active:scale-[0.99] motion-reduce:transition-none",
    focusRing,
  );
  return (
    <StepPage
      step={1}
      title={gt`New app`}
      titleRef={titleRef}
      text={
        offer.variant === "personal"
          ? gt`It will be in your personal space. Choose a ready template, or describe what you need.`
          : gt`It will belong to the Organization ${{ name: offer.name ?? offer.organization }}. Choose a ready template, or describe what you need.`
      }
      back={<Back />}
    >
      <ByAdmin to={to} copy={copy} />
      <div className="mt-5 grid gap-3.5 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => templates.current?.querySelector("input")?.focus()}
          className={cn(wayLook, "cursor-pointer")}
        >
          <WayCard
            icon="apps"
            title={gt`Start from a template`}
            text={gt`Take a ready application and an agent adapts it to you.`}
            action={gt`Choose a template below`}
            next="lower"
          />
        </button>
        <PlaceLink
          at={newAppAt(target, "describe")}
          page={to.group.page}
          className={wayLook}
        >
          <WayCard
            icon="sparks"
            title={gt`Build from scratch`}
            text={
              offer.variant === "member"
                ? gt`Say in your own words what you need. An agent prepares the request with you.`
                : gt`Say in your own words what you need. An agent designs and builds it with you.`
            }
            action={gt`Describe your own app`}
            next="next"
          />
        </PlaceLink>
      </div>
      <section ref={templates} aria-labelledby={id} className="@container mt-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2
            id={id}
            className="font-semibold text-muted-foreground text-sm"
          >{gt`App templates`}</h2>
          <SearchField
            label={gt`Search for a template`}
            value={search}
            onChange={setSearch}
            className="w-full sm:w-55"
          />
        </div>
        {notice ??
          (found.length > 0 ? (
            <TemplateCards
              offers={found}
              link={(template, look, inside) => (
                <PlaceLink
                  at={newAppAt(target, "template", template.id)}
                  page={`/marketplace/${template.id}`}
                  className={look}
                >
                  {inside}
                </PlaceLink>
              )}
            />
          ) : (
            <Notice>
              {fitting.length === 0
                ? gt`No template can be added here yet.`
                : gt`No template matches the search.`}
            </Notice>
          ))}
      </section>
    </StepPage>
  );
}

function WayCard({
  icon,
  title,
  text,
  action,
  next,
}: Readonly<{
  icon: IconName;
  title: string;
  text: string;
  action: string;
  next: IconName;
}>) {
  return (
    <>
      <span className="grid size-9.5 place-items-center rounded-xl bg-primary/10 text-primary">
        <Icon name={icon} size={18} />
      </span>
      <span className="font-semibold text-base">{title}</span>
      <span className="text-[0.8125rem] text-muted-foreground leading-4.5">
        {text}
      </span>
      <span className="mt-auto flex items-center gap-1.5 pt-1 font-medium text-[0.8125rem] text-primary">
        {action}
        <Icon name={next} size={14} />
      </span>
    </>
  );
}

const formLook =
  "mt-5 flex flex-col gap-4 rounded-2xl border bg-card p-4 sm:p-5";

/** What the button does, before the person presses it. */
function HandOver({
  to,
  copy,
  verified,
  disabled = false,
}: Pick<Step, "to" | "copy"> &
  Readonly<{ verified: boolean; disabled?: boolean }>) {
  const gt = useGT();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pt-1">
      <p
        role="status"
        className="min-w-0 flex-1 basis-60 text-pretty text-muted-foreground text-xs"
      >
        {verified
          ? gt`A message opens in a new conversation, not sent yet. You can still change it there.`
          : gt`It cannot be verified now that you may start an app here. What you wrote stays.`}{" "}
        {verified && to.offer.variant === "member"
          ? copy.newModuleRequestText
          : null}
      </p>
      {verified ? null : (
        <Button variant="outline" onClick={askAgain}>
          {gt`Try again`}
        </Button>
      )}
      <Button type="submit" disabled={disabled || !verified}>
        {copy.marketHandOver}
        <Icon name="next" />
      </Button>
    </div>
  );
}

/** Step 2 from scratch: what the application is for, in the person's own
 * words. */
function Describe({
  titleRef,
  target,
  to,
  copy,
  verified,
}: Step & Readonly<{ verified: boolean }>) {
  const gt = useGT();
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useKept(`new:${target.toLowerCase()}`);
  const examples = newModuleExamples(to.offer, copy);
  const problem = descriptionProblem(text);
  // An example never takes the place of the person's own words.
  const own =
    text.trim() !== "" && !examples.some((example) => example.story === text);
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (problem === null && verified)
      compose(newModuleBrief(to.offer, text, copy));
  };
  return (
    <StepPage
      step={2}
      title={gt`What should the new app do?`}
      titleRef={titleRef}
      text={gt`A few sentences in your own words are enough. The agent asks about the rest.`}
      back={
        <BackLink
          at={newAppAt(target)}
          page={to.group.page}
        >{gt`Back to the choice`}</BackLink>
      }
    >
      <ByAdmin to={to} copy={copy} />
      <form onSubmit={submit} className={formLook}>
        <Label htmlFor={`${id}text`} className="font-semibold text-sm">
          {gt`Describe what the app is for`}
        </Label>
        <div>
          <Textarea
            ref={field}
            id={`${id}text`}
            rows={7}
            value={text}
            onChange={(event) => setText(event.currentTarget.value)}
            placeholder={gt`For example: I want to plan trips with my team. I need an overview of dates, places and people for each one.`}
            aria-invalid={problem === "long"}
            aria-describedby={`${id}long`}
          />
          <p
            id={`${id}long`}
            role="alert"
            className="mt-1.5 text-destructive-foreground text-xs empty:hidden"
          >
            {problem === "long"
              ? gt`The description is too long: ${{ count: text.trim().length }} of ${{ most: descriptionLength }} characters. Shorten it, please.`
              : null}
          </p>
        </div>
        <fieldset
          hidden={own}
          className="flex flex-wrap items-center gap-2 [&[hidden]]:hidden"
        >
          <legend className="sr-only">{copy.newModuleExamples}</legend>
          <span aria-hidden className="text-muted-foreground text-xs">
            {copy.newModuleExamples}
          </span>
          {examples.map((example) => (
            <Button
              key={example.label}
              variant="outline"
              size="sm-pill"
              onClick={() => {
                setText(example.story);
                field.current?.focus();
              }}
            >
              {example.label}
            </Button>
          ))}
        </fieldset>
        {text.trim() === "" ? null : <Unkept />}
        <HandOver
          to={to}
          copy={copy}
          verified={verified}
          disabled={problem !== null}
        />
      </form>
    </StepPage>
  );
}

/** Step 2 from a template: which one, and what it starts with. */
function Template({
  titleRef,
  target,
  to,
  copy,
  id,
  verified,
}: Step & Readonly<{ id: string; verified: boolean }>) {
  const gt = useGT();
  const locale = localeOf(useLocale());
  const { offers, notice } = useTemplates();
  const template =
    offers?.find(
      (each) =>
        each.id === id &&
        templateBrief(each, "empty", to, copy, locale) !== null,
    ) ?? null;
  return (
    <StepPage
      step={2}
      title={
        template === null
          ? gt`New app from a template`
          : gt`New app from the template ${{ title: template.title[locale] }}`
      }
      titleRef={titleRef}
      text={template?.summary[locale] ?? ""}
      back={
        <BackLink
          at={newAppAt(target)}
          page={to.group.page}
        >{gt`Back to the choice`}</BackLink>
      }
    >
      {template === null ? (
        <div className="mt-5">
          {notice ?? <Notice>{gt`This template cannot be added here.`}</Notice>}
        </div>
      ) : (
        <TemplateForm
          template={template}
          target={target}
          to={to}
          copy={copy}
          verified={verified}
        />
      )}
    </StepPage>
  );
}

function TemplateForm({
  template,
  target,
  to,
  copy,
  verified,
}: Omit<Step, "titleRef"> &
  Readonly<{ template: MarketplaceOffer; verified: boolean }>) {
  const gt = useGT();
  const locale = localeOf(useLocale());
  const id = useId();
  const [kept, setKept] = useKept(`new:${target.toLowerCase()}/${template.id}`);
  const seeds = seedsOf(template);
  const seed: AdoptionSeed = seeds.find((each) => each === kept) ?? "empty";
  const { what, taken } = templateWords(template, to, copy, locale);
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const brief = templateBrief(template, seed, to, copy, locale);
    if (brief !== null && verified) compose(brief);
  };
  return (
    <>
      <ByAdmin to={to} copy={copy} />
      <form onSubmit={submit} className={formLook}>
        {seeds.length > 1 ? (
          <div className="flex flex-col gap-3">
            <span id={id} className="font-semibold text-sm">
              {copy.marketStart}
            </span>
            <RadioGroup
              aria-labelledby={id}
              value={seed}
              onValueChange={(next) => setKept(next as AdoptionSeed)}
              className="gap-1"
            >
              {seeds.map((each) => (
                <Label
                  key={each}
                  className="flex min-h-9 items-center gap-2.5 font-normal text-sm"
                >
                  <Radio value={each} />
                  {template.seeds[each]?.label[locale]}
                </Label>
              ))}
            </RadioGroup>
          </div>
        ) : null}
        <p className="wrap-anywhere text-pretty text-sm">{what}</p>
        {taken === null ? null : (
          <p className="wrap-anywhere text-pretty text-muted-foreground text-sm">
            {taken}
          </p>
        )}
        <div>
          <OwnTab size="sm" href={`/marketplace/${template.id}`}>
            {gt`See the template in detail`}
          </OwnTab>
        </div>
        <HandOver to={to} copy={copy} verified={verified} />
      </form>
    </>
  );
}

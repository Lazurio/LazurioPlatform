import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import {
  type MarketplaceOffer,
  screenshotsFor,
  screenshotUrl,
} from "@lazurio/platform/launchpad/marketplace";
import { stoneOf } from "@lazurio/platform/shell/stones";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";
import { useGT, useLocale } from "gt-react";
import { type ReactNode, type RefObject, useId, useRef, useState } from "react";
import { Notice } from "~/components/Notice";
import { SearchField } from "~/components/SearchField";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { launchpadAtom } from "~/host/launchpad";
import { cn } from "~/lib/utils";
import { localeOf } from "../files/filesView";
import { Stone } from "./AppCard";
import { postJson } from "./appsAtoms";
import { templatesFound } from "./newApp";

const offersAtom = launchpadAtom("apps:templates", async (signal) => {
  const response = await postJson("/api/marketplace", {}, signal);
  if (!response.ok) throw new Error(`The Launchpad said ${response.status}`);
  const answer = (await response.json()) as {
    offers: readonly MarketplaceOffer[];
  };
  return answer.offers;
});

/** The Marketplace's offers as they were last read; while there are none to
 * show, the notice says why. */
export function useTemplates(): Readonly<{
  offers: readonly MarketplaceOffer[] | null;
  notice: ReactNode;
}> {
  const gt = useGT();
  const result = useAtomValue(offersAtom);
  const retry = useAtomRefresh(offersAtom);
  const offers = Option.getOrNull(AsyncResult.value(result));
  return {
    offers,
    notice:
      offers === null ? (
        AsyncResult.isFailure(result) ? (
          <Notice
            action={
              <Button variant="outline" onClick={retry}>
                {gt`Try again`}
              </Button>
            }
          >
            {gt`The templates could not be read.`}
          </Notice>
        ) : (
          <Skeleton className="h-41 animate-late rounded-2xl" />
        )
      ) : offers.length === 0 ? (
        <Notice>{gt`There are no templates yet.`}</Notice>
      ) : null,
  };
}

/** The search over the templates and what it leaves of them. The field's
 * Enter goes to the first card in `cards`. */
export function useTemplateSearch(
  offers: readonly MarketplaceOffer[],
  className?: string,
): Readonly<{
  found: readonly MarketplaceOffer[];
  field: ReactNode;
  cards: RefObject<HTMLDivElement | null>;
}> {
  const gt = useGT();
  const locale = localeOf(useLocale());
  const [search, setSearch] = useState("");
  const cards = useRef<HTMLDivElement>(null);
  return {
    found: templatesFound(offers, search, locale),
    cards,
    field: (
      <SearchField
        label={gt`Search for a template…`}
        value={search}
        onChange={setSearch}
        onEnter={() =>
          cards.current?.querySelector<HTMLElement>("a[data-template]")?.focus()
        }
        className={className}
      />
    ),
  };
}

/** A template's picture as a window of the application over the colours of
 * Chat's theme. Its stone keeps the same space until there is a picture to
 * show, and where there is none. */
function TemplateWindow({ offer }: Readonly<{ offer: MarketplaceOffer }>) {
  const shot = screenshotsFor(offer, localeOf(useLocale()))[0];
  const src = shot ? screenshotUrl(offer, shot.path) : null;
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span
      aria-hidden
      className="flex aspect-[16/10] w-full flex-col bg-card bg-linear-135 from-primary to-primary/65 px-4.5 pt-4.5 dark:from-primary/80 dark:to-primary/50"
    >
      <span className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-[0.625rem] bg-card shadow-lg">
        <span className="flex h-5 shrink-0 items-center gap-1 border-b px-2 text-[0.5625rem] text-muted-foreground">
          {[0, 1, 2].map((dot) => (
            <span
              key={dot}
              className="size-1.25 shrink-0 rounded-full bg-muted-foreground/40"
            />
          ))}
          <span className="mx-auto truncate font-medium">{offer.id}</span>
        </span>
        <span className="relative grid min-h-0 flex-1 place-items-center bg-muted">
          {src && src !== failed ? (
            <img
              src={src}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="absolute inset-0 size-full object-cover object-left-top dark:brightness-90"
              onError={() => setFailed(src)}
            />
          ) : (
            <Stone src={stoneOf(offer.stone).src} className="size-13.5" />
          )}
        </span>
      </span>
    </span>
  );
}

const templateLook =
  "flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-xs/5 outline-none transition-[scale,border-color] duration-150 hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-[0.99] motion-reduce:transition-none";

/** One card for each template a search left, or that it left none; `link` is
 * the whole card. */
export function TemplateCards({
  offers,
  link,
}: Readonly<{
  offers: readonly MarketplaceOffer[];
  link: (offer: MarketplaceOffer, look: string, inside: ReactNode) => ReactNode;
}>) {
  const gt = useGT();
  const locale = localeOf(useLocale());
  if (offers.length === 0) return <Notice>{gt`No matching template.`}</Notice>;
  return (
    <ul className="grid grid-cols-1 gap-4 @min-[38rem]:grid-cols-2">
      {offers.map((offer) => (
        <li key={offer.id} className="min-w-0">
          {link(
            offer,
            templateLook,
            <>
              <TemplateWindow offer={offer} />
              <div className="flex min-w-0 items-center gap-3 px-3.5 py-3">
                <Stone src={stoneOf(offer.stone).src} className="size-9.5" />
                <div className="min-w-0 flex-1">
                  <h3 className="wrap-anywhere font-semibold text-sm leading-5">
                    {offer.title[locale]}
                  </h3>
                  <p className="truncate text-[0.8125rem] text-muted-foreground leading-4.5">
                    {offer.summary[locale]}
                  </p>
                </div>
              </div>
            </>,
          )}
        </li>
      ))}
    </ul>
  );
}

/** What a template is: its pictures, one of them large, and what it can
 * do. */
export function TemplateDetail({
  offer,
}: Readonly<{ offer: MarketplaceOffer }>) {
  const gt = useGT();
  const id = useId();
  const locale = localeOf(useLocale());
  const [chosen, setChosen] = useState<string | null>(null);
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set<string>());
  const shots = screenshotsFor(offer, locale).filter(
    ({ path }) => !failed.has(path),
  );
  const large = shots.find(({ path }) => path === chosen) ?? shots[0];
  const picture = (path: string, alt: string, className: string) => (
    <img
      src={screenshotUrl(offer, path)}
      alt={alt}
      decoding="async"
      referrerPolicy="no-referrer"
      className={cn("w-full object-cover object-left-top", className)}
      onError={() => setFailed((before) => new Set([...before, path]))}
    />
  );
  return (
    <section
      aria-labelledby={id}
      className="@container mt-8 flex flex-col gap-3"
    >
      <h2 id={id} className="font-semibold text-muted-foreground text-sm">
        {gt`About the template`}
      </h2>
      {large === undefined ? null : (
        <div className="overflow-hidden rounded-2xl border bg-muted">
          {picture(large.path, large.alt[locale], "aspect-[16/10]")}
        </div>
      )}
      {shots.length < 2 ? null : (
        <div className="grid grid-cols-4 gap-2 @min-[38rem]:grid-cols-6">
          {shots.map(({ path, alt }) => (
            <button
              key={path}
              type="button"
              aria-label={gt`Show ${{ picture: alt[locale] }}`}
              aria-pressed={path === large?.path}
              onClick={() => setChosen(path)}
              className="cursor-pointer overflow-hidden rounded-lg border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary"
            >
              {picture(path, "", "aspect-[16/10]")}
            </button>
          ))}
        </div>
      )}
      {offer.features.length === 0 ? null : (
        <ul className="mt-2 grid gap-x-6 gap-y-4 @min-[38rem]:grid-cols-2">
          {offer.features.map(({ title, text }) => (
            <li key={title.en} className="min-w-0">
              <h3 className="wrap-anywhere font-medium text-sm">
                {title[locale]}
              </h3>
              <p className="wrap-anywhere mt-0.5 text-pretty text-[0.8125rem] text-muted-foreground leading-4.5">
                {text[locale]}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

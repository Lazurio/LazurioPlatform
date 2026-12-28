import { useAtomValue } from "@effect/atom-react";
import type { NewModuleOffer } from "@lazurio/platform/launchpad/apps-view";
import { useGT } from "gt-react";
import { useLayoutEffect, useRef } from "react";
import { Button } from "~/components/ui/button";
import { composeAtom } from "~/host/host";
import { PlaceLink } from "~/host/PlaceLink";
import { Icon } from "~/icons/Icon";
import { cn } from "~/lib/utils";
import { AppMenu } from "./AppMenu";
import { setStar, starsPending } from "./appsAtoms";
import type { AppCard, AppsGroup, AppsSources, Copy } from "./appsView";
import { appRow, cardLook, focusRing } from "./look";
import { newAppAt, targetOf } from "./newAppPlace";

/** An application's stone, or a folder where it has none. */
export function Stone({
  src,
  className,
}: Readonly<{ src: string | null; className?: string }>) {
  return src === null ? (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground",
        className,
      )}
    >
      <Icon name="files" size={22} />
    </span>
  ) : (
    <img
      src={src}
      alt=""
      decoding="async"
      className={cn("shrink-0 object-contain", className)}
    />
  );
}

/** The star whose card had the focus, on it or in the open menu, as it left
 * one list for another. */
let leftFocused: string | null = null;

/** Keeps the focus on a star whose card moves: React draws the card anew in
 * the other list, in the same commit as it takes it out of the first. */
function useFocusKept(id: string) {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const button = ref.current;
    if (leftFocused === id) button?.focus();
    return () => {
      const { activeElement } = document;
      if (
        activeElement !== button &&
        activeElement?.closest("[role=menu]") == null
      )
        return;
      leftFocused = id;
      queueMicrotask(() => {
        leftFocused = null;
      });
    };
  }, [id]);
  return ref;
}

const stoneSize =
  "size-11 [@container(max-width:30rem)]:row-span-2 [@container(max-width:30rem)]:size-[34px] @min-[46rem]:size-13.5";
const cardName =
  "wrap-anywhere line-clamp-2 font-semibold text-base leading-5.5 [@container(max-width:30rem)]:mt-0 [@container(max-width:30rem)]:block [@container(max-width:30rem)]:truncate [@container(max-width:30rem)]:text-[14px] [@container(max-width:30rem)]:font-[560] [@container(max-width:30rem)]:leading-[19px] @min-[46rem]:text-lg @min-[46rem]:leading-6";
const cardText =
  "mt-1 line-clamp-3 text-[0.8125rem] text-muted-foreground leading-4.5 [@container(max-width:30rem)]:col-start-2 [@container(max-width:30rem)]:mt-0 [@container(max-width:30rem)]:block [@container(max-width:30rem)]:truncate [@container(max-width:30rem)]:text-[12.5px] [@container(max-width:30rem)]:leading-[17px] @min-[46rem]:text-sm @min-[46rem]:leading-5";

/** One application: the whole card opens it in a tab of its own. A stopped
 * one is started by the Environment as it opens. */
export function AppCardItem({
  card,
  group,
  sources,
  copy,
}: Readonly<{
  card: AppCard;
  group: AppsGroup;
  sources: AppsSources;
  copy: Copy;
}>) {
  const gt = useGT();
  const { star, tile } = card;
  const own = group.group;
  const starRef = useFocusKept(`${group.key}\n${card.key}`);
  return (
    <li
      className={cn(
        cardLook,
        appRow,
        "group shadow-xs/5 transition-colors has-[[data-app]:focus-visible]:ring-2 has-[[data-app]:focus-visible]:ring-ring hover:border-foreground/20 hover:bg-accent/40",
      )}
    >
      <Stone src={card.stone} className={stoneSize} />
      <h4 className={cn(cardName, "mt-3.5")} title={card.name}>
        <a
          data-app
          href={card.href}
          target="_blank"
          rel="noopener noreferrer"
          className="outline-none after:absolute after:inset-0 after:rounded-2xl"
        >
          {card.name}
          <span className="sr-only">{gt`(opens in a new tab)`}</span>
        </a>
      </h4>
      <p className={cardText}>{card.description}</p>
      <div className="absolute end-2 top-2 flex [@container(max-width:30rem)]:relative [@container(max-width:30rem)]:inset-auto [@container(max-width:30rem)]:col-start-3 [@container(max-width:30rem)]:row-span-2 [@container(max-width:30rem)]:row-start-1 [@container(max-width:30rem)]:pointer-coarse:[&>button]:size-11 @min-[46rem]:end-3 @min-[46rem]:top-3">
        {star === null || own === null ? null : (
          <Button
            ref={starRef}
            variant="ghost-muted"
            size="icon-sm"
            aria-pressed={card.favorite}
            aria-label={gt`Favourite: ${{ name: card.name }}`}
            title={
              card.favorite ? copy.appsFavoriteRemove : copy.appsFavoriteAdd
            }
            disabled={starsPending(own, sources.account)}
            aria-disabled={sources.saving(own, star)}
            onClick={() => void setStar(own, star, !card.favorite)}
            className={cn(
              // Only a save that takes its time is seen.
              "aria-disabled:transition-opacity aria-disabled:delay-300",
              card.favorite
                ? "text-amber-600! dark:text-amber-400!"
                : "pointer-fine:not-group-hover:not-group-focus-within:opacity-0 [@container(max-width:30rem)]:opacity-100!",
            )}
          >
            <Icon name="star" fill={card.favorite ? "currentColor" : "none"} />
          </Button>
        )}
        {tile === null || own === null ? null : (
          <AppMenu tile={tile} group={own} sources={sources} copy={copy} />
        )}
      </div>
    </li>
  );
}

/** Where a new application begins: here, where Chat takes the brief, else on
 * the Launchpad's page, whose dialog hands the person's words to an agent. */
export function NewAppCard({
  offer,
  page,
}: Readonly<{ offer: NewModuleOffer; page: string }>) {
  const gt = useGT();
  const composes = useAtomValue(composeAtom);
  const look = cn(
    cardLook,
    appRow,
    "items-center justify-center border-foreground/20 border-dashed bg-muted/40 text-center transition-colors hover:border-foreground/40 hover:bg-accent/40",
    focusRing,
  );
  const inside = (
    <>
      <span
        className={cn(
          "grid shrink-0 place-items-center rounded-full border bg-background text-muted-foreground",
          stoneSize,
        )}
      >
        <Icon name="plus" size={22} />
      </span>
      <span className={cn(cardName, "mt-3.5")}>{gt`New app`}</span>
      <span className={cardText}>
        {offer.variant === "member"
          ? gt`Describe it to an agent, who prepares a request for an Organization Admin.`
          : gt`Describe it and an agent builds it with you.`}
      </span>
    </>
  );
  if (composes)
    return (
      <li>
        <PlaceLink at={newAppAt(targetOf(offer))} page={page} className={look}>
          {inside}
        </PlaceLink>
      </li>
    );
  return (
    <li>
      <a href={page} target="_blank" rel="noopener" className={look}>
        {inside}
        <Icon
          name="external"
          size={15}
          className="absolute end-4 top-4 text-muted-foreground [@container(max-width:30rem)]:static [@container(max-width:30rem)]:col-start-3 [@container(max-width:30rem)]:row-span-2 [@container(max-width:30rem)]:row-start-1"
        />
        <span className="sr-only">{gt`(opens in a new tab)`}</span>
      </a>
    </li>
  );
}

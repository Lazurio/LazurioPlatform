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
import { type ComponentProps, type ReactNode, useState } from "react";
import { Notice } from "~/components/Notice";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { launchpadAtom } from "~/host/launchpad";
import { Icon } from "~/icons/Icon";
import { cn } from "~/lib/utils";
import { localeOf } from "../files/filesView";
import { Stone } from "./AppCard";
import type { AppsPage } from "./AppsScreen";
import { postJson } from "./appsAtoms";
import { cardGrid, cardLook, focusRing } from "./look";
import { Subpage } from "./Subpage";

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

/** Keep the same space for the template's stone when offline. */
function TemplatePicture({ offer }: Readonly<{ offer: MarketplaceOffer }>) {
  const shot = screenshotsFor(offer, localeOf(useLocale()))[0];
  const src = shot ? screenshotUrl(offer, shot.path) : null;
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span className="grid aspect-[16/10] w-full place-items-center overflow-hidden rounded-lg bg-muted">
      {src && src !== failed ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="size-full object-cover object-left-top"
          onError={() => setFailed(src)}
        />
      ) : (
        <Stone src={stoneOf(offer.stone).src} className="size-13.5" />
      )}
    </span>
  );
}

/** One card for each template; `link` is the whole card. */
export function TemplateCards({
  offers,
  link,
}: Readonly<{
  offers: readonly MarketplaceOffer[];
  link: (offer: MarketplaceOffer, look: string, inside: ReactNode) => ReactNode;
}>) {
  const locale = localeOf(useLocale());
  return (
    <ul className={cardGrid}>
      {offers.map((offer) => (
        <li key={offer.id}>
          {link(
            offer,
            cn(
              cardLook,
              "shadow-xs/5 transition-colors hover:border-foreground/20 hover:bg-accent/40",
              focusRing,
            ),
            <>
              <TemplatePicture offer={offer} />
              <h3 className="wrap-anywhere mt-3.5 font-semibold text-base leading-5.5">
                {offer.title[locale]}
              </h3>
              <p className="wrap-anywhere mt-1 text-[0.8125rem] text-muted-foreground leading-4.5">
                {offer.summary[locale]}
              </p>
            </>,
          )}
        </li>
      ))}
    </ul>
  );
}

/** The offers of the Marketplace. What an offer holds and how it is added
 * stands on the Launchpad's page of it. */
export default function TemplatesPage({ titleRef }: ComponentProps<AppsPage>) {
  const gt = useGT();
  const { offers, notice } = useTemplates();
  return (
    <Subpage title={gt`App templates`} titleRef={titleRef}>
      <p className="mt-2 max-w-prose text-muted-foreground text-sm">
        {gt`Ready applications to start from. An agent adds the one you choose and adapts it to you.`}
      </p>
      <div className="@container mt-6">
        {notice ?? (
          <TemplateCards
            offers={offers ?? []}
            link={(offer, look, inside) => (
              <a
                href={`/marketplace/${offer.id}`}
                target="_blank"
                rel="noopener"
                className={look}
              >
                {inside}
                <Icon
                  name="external"
                  size={15}
                  className="absolute end-2 top-2 box-content rounded-full border bg-card p-1 text-muted-foreground"
                />
                <span className="sr-only">{gt`(opens in a new tab)`}</span>
              </a>
            )}
          />
        )}
      </div>
    </Subpage>
  );
}

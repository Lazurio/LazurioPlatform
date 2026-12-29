import { useAtomValue } from "@effect/atom-react";
import { useGT, useLocale } from "gt-react";
import { OwnTab } from "~/components/OwnTab";
import { Alert, AlertAction, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Icon } from "~/icons/Icon";
import { catalogOf } from "./connectionsView";
import {
  attemptsAtom,
  cancelAttempt,
  hideAttempt,
  settle,
} from "./step/attempts";
import { stepHref, stepPlace } from "./step/stepView";
import { useEndingWords } from "./step/words";

/** The sign-ins the person began in a tab of its own and that did not
 * connect: what became of each and what can be done about it. */
export function Attempts({
  only,
  changed,
}: Readonly<{
  /** The app whose page it is; null on the whole list. */
  only: string | null;
  /** Hears that a sign-in ended. */
  changed: () => void;
}>) {
  const gt = useGT();
  const locale = useLocale() === "cs" ? "cs" : "en";
  const words = useEndingWords();
  const shown = useAtomValue(attemptsAtom).filter(
    ({ app }) => only === null || app === only,
  );
  return shown.map(({ app, attempt, how }) => {
    const name = catalogOf(app)?.name[locale] ?? attempt.name;
    const place = stepPlace(attempt.at);
    const waits = how === "pending";
    return (
      <Alert
        key={attempt.session}
        variant={waits ? "info" : "warning"}
        className="mb-4"
      >
        <Icon name={waits ? "clock" : "alert"} />
        <AlertDescription role="status">
          {waits
            ? gt`The sign-in to ${{ name }} is not finished. Finish it in its tab, or start it again.`
            : words(how, name)}
        </AlertDescription>
        <AlertAction>
          {place === null ? null : (
            <OwnTab size="sm" href={stepHref(place)} aria-description={name}>
              {waits ? gt`Start again` : gt`Try again`}
            </OwnTab>
          )}
          <Button
            size="sm"
            variant="ghost-muted"
            aria-description={name}
            onClick={async () => {
              if (!waits) return hideAttempt(attempt.session);
              const ended = await cancelAttempt(attempt.session);
              if (settle(app, attempt, ended)) changed();
            }}
          >
            {waits ? gt`Cancel` : gt`Close`}
          </Button>
        </AlertAction>
      </Alert>
    );
  });
}

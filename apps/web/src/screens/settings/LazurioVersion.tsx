import { useAtomValue } from "@effect/atom-react";
import type { PillStatus } from "@lazurio/platform/launchpad/update-pill";
import {
  type CardView,
  checkAge,
  fill,
  updateCard,
} from "@lazurio/platform/launchpad/update-view";
import { pollWhileVisible } from "@lazurio/platform/launchpad/visible-poll";
import { useGT } from "gt-react";
import { useEffect, useLayoutEffect, useRef } from "react";
import {
  SettingsRow,
  SettingsSection,
} from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { readAnew } from "~/host/launchpad";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { useCopy } from "../connections/step/copy";
import { useLanguage } from "./environmentAtoms";
import {
  clickAtom,
  dismissLazurio,
  lazurioAtom,
  memoryAtom,
  restartingAtom,
  updateLazurio,
} from "./lazurioAtoms";
import { restarts, type Standing, standing } from "./lazurioView";
import { ReadingRow } from "./ReadingRow";
import { readAgain, useReading } from "./readings";

const pollMs = 10_000;
/** While an update runs it is asked sooner: its restart takes seconds. */
const updatingMs = 3_000;
/** How long after an update what fails is still tried again first. */
const settledMs = 5_000;

/** The Lazurio of this Environment: its version, a newer one, and its update
 * from the click to the version that runs after it. */
export function LazurioVersion() {
  const gt = useGT();
  const copy = useCopy();
  const reading = useReading(lazurioAtom);
  const memory = useAtomValue(memoryAtom);
  const { refused } = useAtomValue(clickAtom);
  const status = reading.state === "read" ? reading.value : null;
  const card =
    status === null
      ? null
      : updateCard({ status, memory, refused, copy, now: Date.now() });
  const updating = card?.progress === true;
  useEffect(
    () =>
      pollWhileVisible(
        async () => {
          await readAgain(lazurioAtom);
        },
        updating ? updatingMs : pollMs,
      ),
    [updating],
  );

  // The restart of an update is silence, not a failure, for every row of the
  // page (`ReadingRow`).
  const silent = reading.state === "read" && reading.stale;
  const silentSince = useRef<number | null>(null);
  const updated = useRef(false);
  useLayoutEffect(() => {
    silentSince.current = silent ? (silentSince.current ?? Date.now()) : null;
    if (updating) {
      updated.current = true;
      appAtomRegistry.set(
        restartingAtom,
        restarts(card, silentSince.current, Date.now()),
      );
      return;
    }
    if (updated.current) readAnew();
    updated.current = false;
    const over = setTimeout(
      () => appAtomRegistry.set(restartingAtom, false),
      settledMs,
    );
    return () => clearTimeout(over);
  });
  useEffect(() => () => appAtomRegistry.set(restartingAtom, false), []);

  return (
    <SettingsSection title="Lazurio">
      <ReadingRow title={copy.updateTitle} reading={reading}>
        {(value) =>
          value === null ? (
            <SettingsRow
              title={copy.updateTitle}
              description={gt`Lazurio of this Environment is not updated from here.`}
            />
          ) : (
            <Version status={value} card={card} />
          )
        }
      </ReadingRow>
    </SettingsSection>
  );
}

function Version({
  status,
  card,
}: Readonly<{ status: PillStatus; card: CardView | null }>) {
  const gt = useGT();
  const copy = useCopy();
  const locale = useLanguage();
  const { asking } = useAtomValue(clickAtom);
  const row = useRef<HTMLDivElement>(null);
  const checked =
    status.checkedAt === null
      ? null
      : new Intl.DateTimeFormat(locale, {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(status.checkedAt));
  const words: Readonly<Record<Standing, string>> = {
    current: gt`It is the newest version.`,
    checking: gt`Looking for a newer version…`,
    unchecked: gt`It has not been checked yet whether there is a newer version.`,
    "check-failed": copy.updateCheckFailed,
    stale: fill(copy.updateStale, {
      age: checkAge(status.checkedAt ?? "", Date.now()),
    }),
  };
  const stands = standing(status, card);
  const notes =
    stands === null
      ? card?.notesUrl
      : status.latest === status.running
        ? status.notesUrl
        : null;
  // The button that was pressed goes away with what it did.
  const act = (what: () => void) => () => {
    what();
    row.current?.focus();
  };
  const view = stands === null ? card : null;
  const facts = [
    stands === null
      ? card?.meta
      : stands !== "stale" && checked !== null
        ? gt`Last checked ${{ time: checked }}`
        : null,
    card?.code,
  ].filter((fact) => fact != null);
  return (
    <div ref={row} tabIndex={-1} aria-live="polite" className="outline-none">
      <SettingsRow
        title={
          view === null
            ? gt`Lazurio ${{ version: status.running }}`
            : view.title
        }
        description={stands === null ? view?.detail : words[stands]}
        status={
          facts.length === 0 && notes == null ? undefined : (
            <p className="wrap-anywhere flex select-text flex-wrap gap-x-3 gap-y-1">
              {facts.map((fact) => (
                <span key={fact}>{fact}</span>
              ))}
              {notes == null ? null : (
                <a
                  href={notes}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-sm underline decoration-muted-foreground/60 underline-offset-3 outline-none hover:decoration-current focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {copy.updateNotes}
                  <span className="sr-only"> {gt`(opens in a new tab)`}</span>
                </a>
              )}
            </p>
          )
        }
        control={
          view === null ? undefined : view.progress ? (
            <Spinner tone="muted" aria-hidden />
          ) : view.action === null && view.dismiss === null ? undefined : (
            <>
              {view.dismiss === null ? null : (
                <Button
                  size="sm"
                  variant="ghost-muted"
                  onClick={act(() => dismissLazurio(view, status.latest))}
                >
                  {view.dismiss.label}
                </Button>
              )}
              {view.action === null ? null : (
                <Button
                  size="sm"
                  disabled={asking}
                  onClick={act(
                    () =>
                      void updateLazurio(
                        status.running,
                        view.action?.version ?? "",
                      ),
                  )}
                >
                  {view.action.label}
                </Button>
              )}
            </>
          )
        }
      />
    </div>
  );
}

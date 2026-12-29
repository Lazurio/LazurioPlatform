import { viewFrameAttributes } from "@lazurio/platform/browser/contract/pure";
import { useGT, useLocale } from "gt-react";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { StepDone, StepPage, StepWaits } from "~/components/StepPage";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { keep, kept } from "~/host/tab";
import { catalogOf } from "../connectionsView";
import { ServiceMark } from "../ServiceMark";
import {
  ask,
  attemptOf,
  cancelAttempt,
  keepAttempt,
  progressOf,
} from "./attempts";
import { ComposioSignIn } from "./ComposioSignIn";
import {
  type Ending,
  needsName,
  placeText,
  readStarted,
  type StepPlace,
  stepPlace,
} from "./stepView";
import { useEndingWords, useRefusalWords } from "./words";

/** The step page of Connections: `at` says which step. */
export default function ConnectionsStep() {
  const gt = useGT();
  const place = stepPlace(new URLSearchParams(location.search).get("at"));
  if (place === null)
    return (
      <StepPage title={gt`There is nothing to do here`}>
        <p>{gt`This address leads to no step. Go back to Chat and start from Integrations.`}</p>
      </StepPage>
    );
  return place.kind === "composio" ? (
    <ComposioAlone />
  ) : (
    <ConnectApp place={place} />
  );
}

function ComposioAlone() {
  const gt = useGT();
  const [done, setDone] = useState(false);
  return (
    <StepPage
      title={done ? gt`Composio is connected` : gt`Connect Composio`}
      mark={
        <ServiceMark
          entry={{ kind: "composio", name: "Composio" }}
          className="size-10 rounded-[0.625rem]"
        />
      }
    >
      {done ? (
        <StepDone>{gt`Now you can connect apps through it.`}</StepDone>
      ) : (
        <ComposioSignIn app={null} done={() => setDone(true)} />
      )}
    </StepPage>
  );
}

/** What the tab needs to know once the service returns the person here: the
 * sign-in, and what to ask for when it is to be started again. */
type Trip = Readonly<{
  app: string;
  session: string;
  at: string;
  name: string | null;
}>;
const tripKey = "connections:step";

function readTrip(app: string): Trip | null {
  try {
    const trip = JSON.parse(kept(tripKey) ?? "null") as Trip | null;
    return trip?.app === app ? trip : null;
  } catch {
    return null;
  }
}

type Shown =
  | Readonly<{ kind: "starting" }>
  | Readonly<{ kind: "name"; taken: boolean }>
  | Readonly<{ kind: "composio" }>
  | Readonly<{ kind: "leaving"; url: string }>
  | Readonly<{ kind: "view"; session: string; view: string }>
  | Readonly<{ kind: "finishing"; session: string }>
  | Readonly<{ kind: "refused"; reason: string; provider?: unknown }>
  /** No answer came: whether it started is not known. */
  | Readonly<{ kind: "unanswered" }>
  | Readonly<{ kind: "connected" }>
  | Readonly<{ kind: "ended"; how: Ending }>
  /** Nobody here waits for this sign-in any more. */
  | Readonly<{ kind: "gone" }>;

/** The Launchpad may ask the service itself for a while. */
const startMs = 180_000;
const pollMs = 2_000;

function ConnectApp({
  place,
}: Readonly<{ place: Exclude<StepPlace, { kind: "composio" }> }>) {
  const gt = useGT();
  const locale = useLocale() === "cs" ? "cs" : "en";
  const endingWords = useEndingWords();
  const refusalWords = useRefusalWords();
  const { app } = place;
  const entry = catalogOf(app);
  const label = entry?.name[locale] ?? app;
  const [trip] = useState(() => readTrip(app));
  // Where the service returned the person, starting again is the step that
  // led there.
  const step =
    place.kind === "done" ? (stepPlace(trip?.at ?? null) ?? place) : place;
  const [name, setName] = useState(
    place.kind === "done" ? (trip?.name ?? "") : "",
  );
  const [shown, setShown] = useState<Shown>(() =>
    place.kind === "done"
      ? trip === null
        ? { kind: "gone" }
        : { kind: "finishing", session: trip.session }
      : needsName(place)
        ? { kind: "name", taken: false }
        : { kind: "starting" },
  );
  const composioAsked = useRef(false);
  const began = useRef(false);

  const start = async (inEnvironment = false) => {
    began.current = true;
    setShown({ kind: "starting" });
    try {
      // The newest attempt is the one the person is at: an earlier one of the
      // same app ends, unless it connected just now.
      const earlier = attemptOf(app);
      if (
        earlier !== null &&
        (await cancelAttempt(earlier.session))?.kind === "connected" &&
        step.kind !== "add"
      )
        return setShown({ kind: "connected" });
      const answer = readStarted(
        await ask(
          "/api/integrations/connect",
          {
            app,
            return: "step",
            ...(name.trim() === "" ? {} : { name: name.trim() }),
            ...(step.kind === "again" ? { account: step.account } : {}),
            ...(inEnvironment ? { browser: "environment" } : {}),
          },
          AbortSignal.timeout(startMs),
        ),
      );
      if (answer.kind === "connected") return setShown(answer);
      if (answer.kind === "refused") {
        const { reason } = answer;
        if (reason === "name-required" || reason === "name-taken")
          return setShown({ kind: "name", taken: reason === "name-taken" });
        const composio =
          reason === "composio-signed-out" ||
          reason === "composio-organization";
        // Once: a second refusal is said, not led round again.
        if (composio && !composioAsked.current) {
          composioAsked.current = true;
          return setShown({ kind: "composio" });
        }
        return setShown(answer);
      }
      const at = placeText(
        step.kind === "done" ? { kind: "connect", app } : step,
      );
      keepAttempt(app, { at, session: answer.session });
      keep(
        tripKey,
        JSON.stringify({
          app,
          session: answer.session,
          at,
          name: name.trim() === "" ? null : name.trim(),
        } satisfies Trip),
      );
      if (answer.kind === "view") return setShown(answer);
      setShown({ kind: "leaving", url: answer.url });
      // In place of this page: the way back from the service leads to no
      // step that would start by itself again.
      location.replace(answer.url);
    } catch {
      setShown({ kind: "unanswered" });
    }
  };

  // What needs nothing of the person begins by itself, once.
  const begin = useEffectEvent(() => {
    if (!began.current && shown.kind === "starting") void start();
  });
  useEffect(() => begin(), []);

  const waiting =
    shown.kind === "view" || shown.kind === "finishing" ? shown.session : null;
  useEffect(() => {
    if (waiting === null) return;
    let over = false;
    void (async () => {
      while (!over) {
        const progress = await progressOf(waiting);
        if (over) return;
        if (progress !== null && progress.kind !== "pending")
          return setShown(
            progress.kind === "ended"
              ? { ...progress }
              : { kind: progress.kind },
          );
        await new Promise((resolve) => setTimeout(resolve, pollMs));
      }
    })();
    return () => {
      over = true;
    };
  }, [waiting]);

  const again = (text: string, inEnvironment = false) => (
    <Button onClick={() => void start(inEnvironment)}>{text}</Button>
  );
  const nothing = gt`Nothing else changed. You can also close this tab and go back to Chat.`;

  const title =
    shown.kind === "connected"
      ? gt`${{ name: label }} is connected`
      : shown.kind === "ended" || shown.kind === "refused"
        ? gt`${{ name: label }} did not connect`
        : shown.kind === "gone"
          ? gt`Sign-in to ${{ name: label }}`
          : shown.kind === "unanswered"
            ? gt`The sign-in did not open`
            : step.kind === "again"
              ? gt`Sign in again to ${{ name: label }}`
              : step.kind === "add"
                ? gt`Add an account of ${{ name: label }}`
                : gt`Connect ${{ name: label }}`;

  const body = () => {
    switch (shown.kind) {
      case "starting":
        return (
          <StepWaits>{gt`Opening the sign-in of ${{ name: label }}…`}</StepWaits>
        );
      case "leaving":
        return (
          <>
            <StepWaits>
              {gt`Opening the sign-in of ${{ name: label }}…`}
            </StepWaits>
            <Button
              className="animate-late"
              variant="outline"
              render={<a href={shown.url}>{gt`Continue to the sign-in`}</a>}
            />
          </>
        );
      case "name":
        return (
          <AccountName
            name={name}
            change={setName}
            taken={shown.taken}
            submit={() => void start()}
          />
        );
      case "composio":
        return <ComposioSignIn app={label} done={() => void start()} />;
      case "view":
        return (
          <>
            <p>
              {gt`Sign in here, in the Environment browser. This page then says how it went.`}
            </p>
            <iframe
              title={gt`Sign-in in the Environment browser`}
              src={shown.view}
              allow={viewFrameAttributes.allow}
              sandbox={viewFrameAttributes.sandbox}
              referrerPolicy="origin"
              className="min-h-100 w-full flex-1 rounded-xl border bg-card"
            />
          </>
        );
      case "finishing":
        return (
          <StepWaits>
            {gt`Finishing the sign-in to ${{ name: label }}…`}
          </StepWaits>
        );
      case "connected":
        return (
          <StepDone>
            {gt`All agents of this Environment can use it now.`}
          </StepDone>
        );
      case "gone":
        return (
          <>
            <p role="status">
              {gt`This sign-in no longer waits here. How it went is shown in Chat, in Integrations.`}
            </p>
            {again(gt`Connect again`)}
          </>
        );
      case "unanswered":
        return (
          <>
            <p role="status">
              {gt`Lazurio did not answer, so the sign-in did not open. Check your connection and try again.`}
            </p>
            {again(gt`Try again`)}
          </>
        );
      case "refused": {
        const said = refusalWords(shown.reason, label, shown.provider);
        return (
          <>
            <p role="status">{said.text}</p>
            {said.again ? again(gt`Try again`) : null}
            <p className="text-muted-foreground">{nothing}</p>
          </>
        );
      }
      case "ended":
        return (
          <>
            <p role="status">{endingWords(shown.how, label)}</p>
            {shown.how === "mfa"
              ? again(gt`Sign in in the Environment browser`, true)
              : again(gt`Try again`)}
            <p className="text-muted-foreground">{nothing}</p>
          </>
        );
    }
  };
  return (
    <StepPage
      title={title}
      wide={shown.kind === "view"}
      mark={
        <ServiceMark
          entry={{ kind: "app", name: label, icon: entry?.icon }}
          className="size-10 rounded-[0.625rem]"
        />
      }
    >
      {body()}
    </StepPage>
  );
}

const nameMax = 64;

/** The name of a further account: the only thing that tells it from the
 * others, and nothing here can change it later. */
function AccountName({
  name,
  change,
  taken,
  submit,
}: Readonly<{
  name: string;
  change: (name: string) => void;
  taken: boolean;
  submit: () => void;
}>) {
  const gt = useGT();
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  return (
    <form
      className="grid w-full gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() !== "") submit();
      }}
    >
      <p id={`${id}-hint`}>
        {gt`Name the account so that you can tell it from the others, by its e-mail for example. The name cannot be changed later.`}
      </p>
      <div className="grid gap-2">
        <Label htmlFor={id}>{gt`Name of the account`}</Label>
        <Input
          id={id}
          ref={field}
          value={name}
          maxLength={nameMax}
          required
          autoComplete="off"
          aria-invalid={taken}
          aria-describedby={`${id}-hint ${id}-taken`}
          onChange={(event) => change(event.target.value)}
        />
        <p
          id={`${id}-taken`}
          role="status"
          className="text-destructive-foreground empty:hidden"
        >
          {taken ? gt`Another account of the app has this name.` : null}
        </p>
      </div>
      <Button type="submit" className="justify-self-start">
        {gt`Continue`}
      </Button>
    </form>
  );
}

import { viewFrameAttributes } from "@lazurio/platform/browser/contract/pure";
import type { IntegrationsOverview } from "@lazurio/platform/integrations/model";
import {
  browserSignInText,
  parseIntegrations,
} from "@lazurio/platform/launchpad/integrations-view";
import {
  appCarriesSignIns,
  lazurioAppTokens,
} from "@lazurio/platform/launchpad/lazurio-app";
import { useGT } from "gt-react";
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from "react";
import { OwnTab } from "~/components/OwnTab";
import { StepDone, StepPage, StepWaits } from "~/components/StepPage";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { askLaunchpad, sayChanged } from "~/host/launchpad";
import { keep, kept } from "~/host/tab";
import { catalogOf } from "../connectionsView";
import {
  ask,
  attemptOf,
  cancelAttempt,
  keepAttempt,
  progressOf,
} from "./attempts";
import { ComposioSignIn } from "./ComposioSignIn";
import { useCopy } from "./copy";
import {
  type Begun,
  type Ending,
  isSignIn,
  needsName,
  placeText,
  readStarted,
  type SignInPlace,
  signInRequest,
  stepPlace,
  subjectOf,
} from "./stepView";
import { useEndingWords, useRefusalWords } from "./words";

/** What the tab needs to know once the service returns the person here: the
 * sign-in, and what to ask for when it is to be started again. */
type Trip = Readonly<{
  app: string;
  session: string;
  at: string;
  label: string;
  /** The name given to a further account. */
  name: string;
}>;
const tripKey = "connections:step";

/** The sign-in the service returns the person from, for `done/<app>`: what
 * it was of, and the sign-in itself while this tab began it. */
export function readTrip(app: string): Trip | null {
  try {
    const trip = JSON.parse(kept(tripKey) ?? "null") as Trip | null;
    return trip?.app === app ? trip : null;
  } catch {
    return null;
  }
}

/** The step that starts it again. Without a trip only the service's return
 * says what it was of. */
function stepOf(place: SignInPlace, trip: Trip | null): SignInPlace {
  if (place.kind !== "done") return place;
  const again = stepPlace(trip?.at ?? null);
  return isSignIn(again)
    ? again
    : catalogOf(place.app) === undefined
      ? { kind: "server-again", id: place.app }
      : { kind: "connect", app: place.app };
}

type Shown =
  | Readonly<{ kind: "starting" }>
  | Readonly<{ kind: "name"; taken: boolean }>
  | Readonly<{ kind: "composio" }>
  | Begun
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

/** A sign-in from its start to what came of it. */
export function SignIn({
  place,
  label,
  mark,
  begun,
}: Readonly<{
  place: SignInPlace;
  /** What the person signs in to. */
  label: string;
  mark: ReactNode;
  /** The sign-in saving a server has already begun. */
  begun?: Begun;
}>) {
  const gt = useGT();
  const endingWords = useEndingWords();
  const refusalWords = useRefusalWords();
  const [trip] = useState(() =>
    place.kind === "done" ? readTrip(place.app) : null,
  );
  const step = stepOf(place, trip);
  const [name, setName] = useState(trip?.name ?? "");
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

  const connected = () => {
    sayChanged();
    setShown({ kind: "connected" });
  };
  /** The sign-in began: the person goes to it. */
  const follow = (begun: Begun) => {
    began.current = true;
    const { app, session } = begun;
    const at = placeText(step);
    keepAttempt(subjectOf(step), { at, session, name: label });
    keep(
      tripKey,
      JSON.stringify({
        app,
        session,
        at,
        label,
        name: name.trim(),
      } satisfies Trip),
    );
    setShown(begun);
    // In place of this page: the way back from the service leads to no step
    // that would start by itself again.
    if (begun.kind === "leave") location.replace(begun.url);
    // Lazurio App stops this one and the page stays.
    if (begun.kind === "app") location.assign(begun.handOver);
  };

  const start = async (inEnvironment = false) => {
    began.current = true;
    setShown({ kind: "starting" });
    try {
      // The newest attempt is the one the person is at: an earlier one of the
      // same app ends, unless it connected just now.
      const earlier = attemptOf(subjectOf(step));
      if (
        earlier !== null &&
        (await cancelAttempt(earlier.session))?.kind === "connected" &&
        step.kind !== "add"
      )
        return connected();
      const { path, body } = signInRequest(
        step,
        name.trim(),
        inEnvironment,
        navigator.userAgent,
      );
      const answer = readStarted(
        await ask(path, body, AbortSignal.timeout(startMs)),
      );
      if (answer.kind === "connected") return connected();
      if (answer.kind !== "refused") return follow(answer);
      const { reason } = answer;
      if (reason === "name-required" || reason === "name-taken")
        return setShown({ kind: "name", taken: reason === "name-taken" });
      const composio =
        reason === "composio-signed-out" || reason === "composio-organization";
      // Once: a second refusal is said, not led round again.
      if (composio && !composioAsked.current) {
        composioAsked.current = true;
        return setShown({ kind: "composio" });
      }
      setShown(answer);
    } catch {
      setShown({ kind: "unanswered" });
    }
  };

  // What needs nothing of the person begins by itself, once.
  const begin = useEffectEvent(() => {
    if (began.current) return;
    if (begun !== undefined) follow(begun);
    else if (shown.kind === "starting") void start();
  });
  useEffect(() => begin(), []);

  const finished = useEffectEvent(connected);
  // `leave` too: Lazurio App opens the service in the computer's browser, so
  // this page is still here.
  const waiting =
    shown.kind === "view" ||
    shown.kind === "finishing" ||
    shown.kind === "leave" ||
    shown.kind === "app"
      ? shown.session
      : null;
  useEffect(() => {
    if (waiting === null) return;
    let over = false;
    void (async () => {
      while (!over) {
        const progress = await progressOf(waiting);
        if (over) return;
        if (progress !== null && progress.kind !== "pending")
          return progress.kind === "connected"
            ? finished()
            : setShown(progress);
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
            : step.kind === "again" || step.kind === "server-again"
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
      case "leave":
        if (inLazurioApp)
          return (
            <InBrowser
              app={shown.app}
              setup={shown.setup}
              cancel={() => void cancelAttempt(shown.session)}
            />
          );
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
      case "app":
        return (
          <>
            <StepWaits>
              {gt`Finish the sign-in in your browser. This page then says how it went.`}
            </StepWaits>
            <Button
              variant="outline"
              onClick={() => void cancelAttempt(shown.session)}
            >
              {gt`Cancel the sign-in`}
            </Button>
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
    <StepPage title={title} wide={shown.kind === "view"} mark={mark}>
      {body()}
    </StepPage>
  );
}

const inLazurioApp = lazurioAppTokens(navigator.userAgent).length > 0;

/** Lazurio App opened the service in the computer's browser and does not carry
 * this sign-in back: whether the browser finds its way depends on that
 * computer, so the page says so and offers Composio where it has the app. */
function InBrowser({
  app,
  setup,
  cancel,
}: Readonly<{ app: string; setup: string | undefined; cancel: () => void }>) {
  const gt = useGT();
  const copy = useCopy();
  const [here, setHere] = useState<IntegrationsOverview | null>(null);
  useEffect(() => {
    void askLaunchpad("/api/integrations")
      .then((response) => response.json())
      .then((value) => setHere(parseIntegrations(value)))
      .catch(() => undefined);
  }, []);
  const direct =
    here?.apps.find((each) => each.id === app)?.path.path !== "composio";
  const composio =
    direct && catalogOf(app)?.composio !== undefined
      ? (here?.composio.apps ?? null)
      : null;
  return (
    <>
      <StepWaits>
        {browserSignInText(
          {
            direct,
            carries: appCarriesSignIns(navigator.userAgent),
            setup,
            composio,
          },
          copy,
        )}
      </StepWaits>
      <div className="flex flex-wrap gap-2">
        {composio === null ? null : (
          <OwnTab href={composio}>{copy.integrationsComposioApps}</OwnTab>
        )}
        <Button variant="outline" onClick={cancel}>
          {gt`Cancel the sign-in`}
        </Button>
      </div>
    </>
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

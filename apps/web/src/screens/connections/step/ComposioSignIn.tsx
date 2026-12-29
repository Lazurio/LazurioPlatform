import {
  type ComposioStanding,
  composioPollDelay,
  composioStanding,
  loginPollGivenUp,
  parseLoginState,
} from "@lazurio/platform/launchpad/tools-view";
import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useState } from "react";
import { OwnTab } from "~/components/OwnTab";
import { StepWaits } from "~/components/StepPage";
import { Button } from "~/components/ui/button";
import { ask } from "./attempts";
import {
  type ComposioTrouble,
  composioEnd,
  composioInstalled,
  composioStart,
} from "./composioView";

const composioDashboard = "https://dashboard.composio.dev";

type Shown =
  | Readonly<{ kind: "reading" | "installing" | "organization" | "off" }>
  /** `url` is there once Composio gave its address. */
  | Readonly<{ kind: "sign-in"; url: string | null; shared: boolean }>
  | Readonly<{ kind: "trouble"; why: ComposioTrouble }>
  | Readonly<{ kind: "standing"; standing: ComposioStanding }>;

const pollMs = 2_000;
const installMs = 660_000;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Composio's sign-in and its organization (decision F42): the person signs
 * in in another tab, as Composio's page leads nowhere back, and this one goes
 * on by itself. */
export function ComposioSignIn({
  app,
  done,
}: Readonly<{
  /** The app that connects next; null for Composio alone. */
  app: string | null;
  done: () => void;
}>) {
  const gt = useGT();
  const [shown, setShown] = useState<Shown>({ kind: "reading" });
  const [turn, setTurn] = useState(0);
  const [saving, setSaving] = useState(false);
  const finished = useEffectEvent(done);

  // biome-ignore lint/correctness/useExhaustiveDependencies: each turn starts again
  useEffect(() => {
    let over = false;
    const show = (next: Shown) => {
      if (!over) setShown(next);
    };
    const trouble = (why: ComposioTrouble) => show({ kind: "trouble", why });

    /** Whether the person is signed in; what it is otherwise is shown. */
    const signIn = async (shared: boolean): Promise<boolean> => {
      show({ kind: "sign-in", url: null, shared });
      let answer = await ask("/api/tools/login/start", { tool: "composio" });
      let expiresAt: number | null = null;
      let session: string | null = null;
      while (!over) {
        const state = parseLoginState(answer);
        if (state?.tool === "composio") {
          if (state.kind === "signed-in") return true;
          if (state.kind !== "pending") {
            trouble(composioEnd(state) ?? "failed");
            return false;
          }
          session = state.session;
          expiresAt = Date.parse(state.expiresAt) || null;
          if (state.challenge?.kind === "url")
            show({ kind: "sign-in", url: state.challenge.url, shared });
        } else if (
          session === null ||
          loginPollGivenUp(expiresAt, Date.now())
        ) {
          trouble("unread");
          return false;
        }
        await wait(pollMs);
        if (over) return false;
        answer = await ask("/api/tools/login/poll", {
          tool: "composio",
          session,
        }).catch(() => null);
      }
      return false;
    };

    void (async () => {
      show({ kind: "reading" });
      const start = composioStart(
        await ask("/api/tools/status", { signIn: true, fresh: true }),
      );
      if (over) return;
      if (start.kind === "trouble") return trouble(start.why);
      if (start.kind === "off") return show({ kind: "off" });
      if (start.kind === "install") {
        show({ kind: "installing" });
        const failed = composioInstalled(
          await ask(
            "/api/tools/install",
            { tool: "composio" },
            AbortSignal.timeout(installMs),
          ),
        );
        if (failed !== null) return trouble(failed);
      }
      if (over) return;
      if (start.kind !== "signed-in" && !(await signIn(start.shared))) return;
      show({ kind: "organization" });
      // Creating or renaming it is done in Composio; this waits for it.
      for (let attempt = 0; !over; attempt++) {
        const standing = composioStanding(
          await ask("/api/tools/composio/organizations", {}).catch(() => null),
        );
        if (over) return;
        if (standing.kind === "connected" && standing.choices === null)
          return finished();
        show({ kind: "standing", standing });
        if (standing.kind === "connected") return;
        await wait(composioPollDelay(attempt));
      }
    })().catch(() => trouble("unread"));
    return () => {
      over = true;
    };
  }, [turn]);

  const retry = (
    <Button onClick={() => setTurn(turn + 1)}>{gt`Try again`}</Button>
  );

  switch (shown.kind) {
    case "reading":
      return <StepWaits>{gt`Checking Composio…`}</StepWaits>;
    case "installing":
      return (
        <StepWaits>
          {gt`Preparing Composio in this Environment. It may take a few minutes.`}
        </StepWaits>
      );
    case "organization":
      return (
        <StepWaits>{gt`Checking your organization in Composio…`}</StepWaits>
      );
    case "off":
      return (
        <p role="status">
          {gt`Composio is connected, but agents do not use it: it is off in the tools of this Environment.`}
        </p>
      );
    case "sign-in":
      return (
        <>
          <p>
            {app === null
              ? gt`Composio is a service of another company that joins Lazurio with further apps. Sign in to it in a new tab; this page then goes on by itself.`
              : gt`${{ name: app }} connects through Composio, a service of another company. First sign in to it in a new tab, then allow ${{ name: app }}; this page leads you there by itself.`}
          </p>
          {shown.shared ? (
            <p>
              {gt`Use the Team's Composio account, not your own: all agents of this Environment will work with it.`}
            </p>
          ) : null}
          {shown.url === null ? (
            <StepWaits>{gt`Preparing the sign-in…`}</StepWaits>
          ) : (
            <>
              <OwnTab variant="default" href={shown.url}>
                {gt`Sign in to Composio`}
              </OwnTab>
              <StepWaits>{gt`Waiting for your sign-in in Composio…`}</StepWaits>
            </>
          )}
        </>
      );
    case "trouble":
      return (
        <>
          <p role="status">{troubleWords(shown.why)}</p>
          {shown.why === "not-allowed" || shown.why === "organization-absent"
            ? null
            : retry}
        </>
      );
    case "standing":
      return standingBody(shown.standing);
  }

  function troubleWords(why: ComposioTrouble): string {
    switch (why) {
      case "unread":
        return gt`Whether Composio is signed in could not be told now. Try again in a moment.`;
      case "organization-absent":
        return gt`Composio connects here in the organization that belongs to your Organization, and that one is not in this Environment yet. Download it first in Settings, or ask an Admin of the Organization to add you to its Team on GitHub.`;
      case "organization-unreadable":
        return gt`The name of the Organization of this Environment cannot be read, so nothing connects through Composio now. Ask an agent in Chat to check it.`;
      case "not-allowed":
        return gt`Composio is off here. In an Organization its Admin allows it.`;
      case "install":
        return gt`Composio could not be prepared in this Environment. Nothing that worked before has changed. Try again; if it fails again, tell an agent in Chat.`;
      case "busy":
        return gt`Composio is being prepared in this Environment already. Try again in a moment.`;
      case "expired":
        return gt`The sign-in to Composio expired before it was finished.`;
      case "over":
        return gt`This sign-in to Composio no longer runs. A newer one may have replaced it.`;
      case "failed":
        return gt`The sign-in to Composio was not finished. Try again; if it fails again, tell an agent in Chat.`;
    }
  }

  function standingBody(standing: ComposioStanding) {
    switch (standing.kind) {
      case "create":
      case "rename":
        return (
          <>
            <p>
              {standing.kind === "create"
                ? gt`You are signed in. One more step in Composio: create an organization with the name below, so that the connections of this Environment stay together.`
                : gt`You are signed in, but Composio has more organizations with the name below. Rename the ones that are extra.`}
            </p>
            <p className="wrap-anywhere w-full select-all rounded-lg border bg-card px-3 py-2 font-medium font-mono">
              {standing.name}
            </p>
            <div className="flex flex-wrap gap-2">
              <OwnTab variant="default" href={composioDashboard}>
                {gt`Open Composio`}
              </OwnTab>
              <Button variant="ghost-muted" onClick={() => finished()}>
                {gt`Continue without it`}
              </Button>
            </div>
            <StepWaits>
              {standing.kind === "create"
                ? gt`Once it exists, this page goes on by itself.`
                : gt`Once only one is left, this page goes on by itself.`}
            </StepWaits>
          </>
        );
      case "problem":
        return (
          <>
            <p role="status">
              {standing.why === "elsewhere"
                ? gt`Composio could not be switched to your organization ${{ name: standing.name }}, so nothing connects through it now.`
                : standing.why === "unread"
                  ? gt`Your organizations in Composio could not be read now.`
                  : troubleWords(
                      standing.why === "absent"
                        ? "organization-absent"
                        : "organization-unreadable",
                    )}
            </p>
            {retry}
          </>
        );
      case "connected":
        return (
          <>
            <p>{gt`In which organization of Composio should the apps connect?`}</p>
            <div className="grid w-full gap-2">
              {standing.choices?.map((choice) => (
                <Button
                  key={choice.id}
                  variant="outline"
                  size="multiline"
                  disabled={saving}
                  className="wrap-anywhere justify-start text-start"
                  onClick={() => void choose(choice)}
                >
                  {choice.label}
                </Button>
              ))}
            </div>
          </>
        );
    }
  }

  async function choose(choice: Readonly<{ id: string; current: boolean }>) {
    if (choice.current) return done();
    setSaving(true);
    const answer = (await ask("/api/tools/composio/organization", {
      id: choice.id,
    }).catch(() => null)) as Readonly<{ kind?: unknown }> | null;
    setSaving(false);
    if (answer?.kind === "composio-organization-selected") done();
    else setShown({ kind: "trouble", why: "unread" });
  }
}

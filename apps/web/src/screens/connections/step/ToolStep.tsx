import {
  ghCodeText,
  gitIdentityNote,
  installOutcome,
  type LoginView,
  loginEndMessage,
  loginLink,
  loginProgress,
  logoutOutcome,
  organizationView,
  qrImageSource,
  signedInMessage,
  signInLine,
  sshOutcome,
  toolChangeOutcome,
} from "@lazurio/platform/launchpad/tools-view";
import type { ToolOverview } from "@lazurio/platform/tools/overview";
import { useGT } from "gt-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { OwnTab } from "~/components/OwnTab";
import { StepDone, StepPage, StepWaits } from "~/components/StepPage";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Switch } from "~/components/ui/switch";
import { ask, sayChanged } from "./attempts";
import { ComposioSignIn } from "./ComposioSignIn";
import { Confirm } from "./Confirm";
import { kind, useCopy } from "./copy";
import { followLogin, installMs, type LoginPending } from "./login";
import { type ToolStart, toolStart, toolSwitch, wholly } from "./toolView";

type Shown =
  | Readonly<{ kind: "reading" | "installing" | "composio" }>
  | ToolStart
  | Readonly<{ kind: "waits"; state: LoginPending | null; ssh: boolean }>
  | Readonly<{ kind: "done"; end: LoginView; trouble: string | null }>
  | Readonly<{ kind: "failed"; text: string; retry: boolean }>
  | Readonly<{ kind: "leaving" | "signed-out"; text: string }>;

const status = () => ask("/api/tools/status", { signIn: true, fresh: true });

/** A tool that connects an app: its sign-in, and once there is one, what can
 * be done with it. */
export function ToolStep({
  tool,
  label,
  mark,
}: Readonly<{ tool: string; label: string; mark: ReactNode }>) {
  const gt = useGT();
  const copy = useCopy();
  const [shown, setShown] = useState<Shown>({ kind: "reading" });
  const [switching, setSwitching] = useState(false);
  // Only the newest thing begun says how it goes.
  const turn = useRef(0);
  const begin = () => {
    const mine = ++turn.current;
    return {
      over: () => turn.current !== mine,
      show: (next: Shown) => {
        if (turn.current === mine) setShown(next);
      },
    };
  };
  const unanswered = gt`Lazurio did not answer. Check your connection and try again.`;

  /** Lets the agents use the tool, or not; why it did not. */
  const switchTo = async (on: boolean): Promise<string | null> => {
    const next = toolSwitch(await status(), tool, on);
    if (next === null) return unanswered;
    if (next === "kept") return null;
    const outcome = toolChangeOutcome(
      await ask("/api/tools/update", next),
      { name: label, action: on ? "enable" : "disable", installed: true },
      copy,
    );
    sayChanged();
    return outcome.kind === "updated" || outcome.kind === "unchanged"
      ? null
      : outcome.message;
  };

  const read = async (then: "sign-in" | "manage" = "sign-in") => {
    const { show } = begin();
    show({ kind: "reading" });
    try {
      const start = toolStart(await status(), tool, copy);
      if (start.kind !== "sign-in") return show(start);
      if (tool === "composio") return show({ kind: "composio" });
      // What a Team shares is said first; else the press that led here is
      // enough.
      if (start.shared || then === "manage") return show(start);
      void signIn(start.install);
    } catch {
      show({ kind: "failed", text: unanswered, retry: true });
    }
  };

  const signIn = async (
    install: boolean,
    how: Readonly<{ phone?: string; sshKey?: true }> = {},
  ) => {
    const { show, over } = begin();
    const ssh = how.sshKey === true;
    try {
      if (install) {
        show({ kind: "installing" });
        const installed = installOutcome(
          await ask(
            "/api/tools/install",
            { tool },
            AbortSignal.timeout(installMs),
          ),
          label,
          copy,
        );
        if (!installed.ok)
          return show({ kind: "failed", text: installed.message, retry: true });
      }
      show({ kind: "waits", state: null, ssh });
      const end = await followLogin(
        { tool, ...how },
        (state) => show({ kind: "waits", state, ssh }),
        over,
      );
      if (over()) return;
      if (end === null)
        return show({
          kind: "failed",
          text: copy.toolsLoginNoAnswer,
          retry: true,
        });
      if (end.kind !== "signed-in") {
        const { message, retry } = loginEndMessage(end, copy);
        return show({ kind: "failed", text: message, retry });
      }
      sayChanged();
      // Connected means that the agents may use it.
      show({
        kind: "done",
        end,
        trouble: ssh ? null : await switchTo(true).catch(() => unanswered),
      });
    } catch {
      show({ kind: "failed", text: unanswered, retry: true });
    }
  };

  const started = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: it begins once
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void read();
  }, []);

  const again = <Button onClick={() => void read()}>{gt`Try again`}</Button>;
  const manages = shown.kind === "manage" || shown.kind === "leaving";
  const title =
    shown.kind === "done"
      ? gt`${{ name: label }} is connected`
      : shown.kind === "signed-out"
        ? gt`${{ name: label }} is disconnected`
        : shown.kind === "failed"
          ? gt`${{ name: label }} did not connect`
          : shown.kind === "leaving"
            ? gt`Disconnect ${{ name: label }}?`
            : manages || shown.kind === "reading"
              ? label
              : gt`Connect ${{ name: label }}`;

  const body = () => {
    switch (shown.kind) {
      case "reading":
        return <StepWaits>{gt`Checking ${{ name: label }}…`}</StepWaits>;
      case "composio":
        return (
          <ComposioSignIn
            app={null}
            done={() => {
              sayChanged();
              void read("manage");
            }}
          />
        );
      case "installing":
        return (
          <StepWaits>
            {gt`Preparing what ${{ name: label }} connects with. It may take a few minutes.`}
          </StepWaits>
        );
      case "unread":
        return (
          <>
            <p role="status">
              {gt`Whether ${{ name: label }} is connected could not be told now. Try again in a moment.`}
            </p>
            {again}
          </>
        );
      case "not-offered":
        return <p role="status">{copy.toolsNotOffered}</p>;
      case "sign-in":
        return (
          <>
            {shown.shared ? <p>{copy.toolsShared}</p> : null}
            <Button onClick={() => void signIn(shown.install)}>
              {gt`Continue`}
            </Button>
          </>
        );
      case "waits":
        return (
          <Waits
            state={shown.state}
            ssh={shown.ssh}
            signIn={(how) => void signIn(false, how)}
          />
        );
      case "done": {
        const { end, trouble } = shown;
        const ssh = sshOutcome(end, copy);
        const git = gitIdentityNote(end, copy);
        const said = [
          ssh?.message ?? signedInMessage(end, copy),
          ssh?.linked === false ? ssh.detail : null,
          git?.message ?? null,
          tool === "wacli" ? copy.toolsLoginWacliSync : null,
          trouble,
        ].filter((line) => line !== null);
        return trouble === null && wholly(end) ? (
          <StepDone>{said.join(" ")}</StepDone>
        ) : (
          <>
            {said.map((line) => (
              <p key={line} role="status">
                {line}
              </p>
            ))}
            {ssh?.linked === false ? (
              <Button onClick={() => void signIn(false, { sshKey: true })}>
                {copy.toolsLinkSshAction}
              </Button>
            ) : null}
            <p className="text-muted-foreground">
              {gt`You can close this tab and go back to Chat.`}
            </p>
          </>
        );
      }
      case "failed":
        return (
          <>
            <p role="status">{shown.text}</p>
            {shown.retry ? again : null}
          </>
        );
      case "manage": {
        const { actions } = shown;
        return (
          <>
            <Manage
              tool={shown.tool}
              busy={switching}
              change={async (on) => {
                setSwitching(true);
                const why = await switchTo(on).catch(() => unanswered);
                setSwitching(false);
                if (why === null) void read("manage");
                else setShown({ kind: "failed", text: why, retry: true });
              }}
            />
            <div className="flex flex-wrap gap-2 empty:hidden">
              {actions.linkSsh || actions.allowWorkflow ? (
                <Button
                  variant="outline"
                  onClick={() => void signIn(false, { sshKey: true })}
                >
                  {actions.linkSsh
                    ? copy.toolsLinkSshAction
                    : copy.toolsAllowWorkflowAction}
                </Button>
              ) : null}
              {actions.logout ? (
                <Button
                  variant="destructive-outline"
                  onClick={() => setShown({ kind: "leaving", text: "" })}
                >
                  {gt`Disconnect`}
                </Button>
              ) : null}
            </div>
          </>
        );
      }
      case "leaving":
        return (
          <Confirm
            action={gt`Disconnect`}
            run={async () => {
              const outcome = logoutOutcome(
                await ask(
                  "/api/tools/logout",
                  { tool },
                  AbortSignal.timeout(180_000),
                ),
                label,
                copy,
              );
              sayChanged();
              if (outcome.kind !== "updated") return outcome.message;
              setShown({ kind: "signed-out", text: outcome.message });
              return null;
            }}
          >
            <p>
              {gt`Agents of this Environment stop working with ${{ name: label }} until you connect it again.`}
            </p>
          </Confirm>
        );
      case "signed-out":
        // What stays allowed at the service is worth reading: the tab waits.
        return (
          <p role="status">
            {shown.text} {gt`You can close this tab and go back to Chat.`}
          </p>
        );
    }
  };
  return (
    <StepPage title={title} mark={mark}>
      {body()}
    </StepPage>
  );
}

function Manage({
  tool,
  busy,
  change,
}: Readonly<{
  tool: ToolOverview;
  busy: boolean;
  change: (on: boolean) => void;
}>) {
  const copy = useCopy();
  const gt = useGT();
  const id = useId();
  const team = kind === "team";
  const { locked, line } = organizationView(tool, copy);
  return (
    <>
      <p role="status">{signInLine(tool, copy, team)}</p>
      {tool.setup === "agent" ? (
        <>
          <p>
            {gt`An agent sets up and changes this sign-in with you. Copy this message to Chat:`}
          </p>
          <pre className="wrap-anywhere max-h-60 w-full select-all overflow-auto whitespace-pre-wrap rounded-lg border bg-card px-3 py-2 text-xs leading-4.5">
            {tool.prompt}
          </pre>
        </>
      ) : null}
      {tool.tier === "required" ? null : (
        <div className="flex items-center gap-2.5">
          <Switch
            id={id}
            checked={tool.enabled}
            disabled={busy || locked}
            onCheckedChange={change}
          />
          <Label htmlFor={id}>{copy.toolsSwitchLabel}</Label>
        </div>
      )}
      {locked ? <p className="text-muted-foreground">{line}</p> : null}
    </>
  );
}

/** What the sign-in waits for: a code to confirm at GitHub, or WhatsApp's
 * own to scan or to type into the phone. */
function Waits({
  state,
  ssh,
  signIn,
}: Readonly<{
  state: LoginPending | null;
  ssh: boolean;
  signIn: (how: Readonly<{ phone?: string; sshKey?: true }>) => void;
}>) {
  const gt = useGT();
  const copy = useCopy();
  const [copied, setCopied] = useState(false);
  const progress = loginProgress(state, copy);
  const challenge = state?.challenge;
  const waits = <StepWaits>{progress.status}</StepWaits>;
  if (state?.step !== undefined || challenge === undefined) return waits;
  const code = (text: string, name: string) => (
    <div className="grid gap-1">
      <p className="text-muted-foreground text-xs leading-4.5">{name}</p>
      <p className="select-all rounded-lg border bg-card px-4 py-2.5 font-medium font-mono text-xl leading-7 tracking-widest">
        {text}
      </p>
    </div>
  );
  switch (challenge.kind) {
    case "device-code": {
      const url = loginLink(challenge.url, "github.com");
      return (
        <>
          <p>{ghCodeText(copy, ssh ? "ssh" : "login", kind === "automated")}</p>
          {code(challenge.code, copy.toolsLoginCodeLabel)}
          <div className="flex flex-wrap gap-2">
            {url === null ? null : (
              <OwnTab variant="default" href={url}>
                {copy.toolsLoginGhLink}
              </OwnTab>
            )}
            <Button
              variant="outline"
              onClick={() =>
                void navigator.clipboard.writeText(challenge.code).then(
                  () => setCopied(true),
                  () => setCopied(false),
                )
              }
            >
              {copied ? copy.toolsLoginCodeCopied : copy.toolsLoginCopyCode}
            </Button>
          </div>
          <p className="text-muted-foreground">{copy.toolsLoginGhHint}</p>
          {waits}
        </>
      );
    }
    case "pair-code":
      return (
        <>
          <p>{copy.toolsLoginPairText}</p>
          {code(
            challenge.code,
            gt`Pairing code for ${{ phone: challenge.phone }}`,
          )}
          <Button variant="ghost-muted" onClick={() => signIn({})}>
            {copy.toolsLoginQrAgain}
          </Button>
          {waits}
        </>
      );
    case "qr": {
      const source = qrImageSource(state?.qrSvg);
      return (
        <>
          <p>{copy.toolsLoginQrText}</p>
          {source === null ? (
            <p role="status">{copy.toolsLoginUnreadable}</p>
          ) : (
            <img
              src={source}
              alt={copy.toolsLoginQrAlt}
              className="size-60 rounded-lg border"
            />
          )}
          {waits}
          <Phone submit={(phone) => signIn({ phone })} />
        </>
      );
    }
    default:
      return waits;
  }
}

function Phone({ submit }: Readonly<{ submit: (phone: string) => void }>) {
  const copy = useCopy();
  const id = useId();
  const [phone, setPhone] = useState("");
  const [wrong, setWrong] = useState(false);
  return (
    <form
      className="grid w-full gap-2 border-t pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        const number = phone.trim();
        if (!/^\+?[0-9 ().-]{7,24}$/.test(number)) return setWrong(true);
        submit(number.startsWith("+") ? number : `+${number}`);
      }}
    >
      <p className="font-medium">{copy.toolsLoginPhoneTitle}</p>
      <Label htmlFor={id}>{copy.toolsLoginPhoneLabel}</Label>
      <Input
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        maxLength={32}
        value={phone}
        aria-invalid={wrong}
        aria-describedby={`${id}-wrong`}
        onChange={(event) => setPhone(event.target.value)}
      />
      <p
        id={`${id}-wrong`}
        role="status"
        className="text-destructive-foreground empty:hidden"
      >
        {wrong ? copy.toolsLoginPhoneInvalid : null}
      </p>
      <Button type="submit" variant="outline" className="justify-self-start">
        {copy.toolsLoginPhoneAction}
      </Button>
    </form>
  );
}

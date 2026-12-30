import { viewFrameAttributes } from "@lazurio/platform/browser/contract/pure";
import {
  type AiSignInController,
  aiSignInPlace,
} from "@lazurio/platform/launchpad/ai-sign-in";
import { bootElementId, parseBoot } from "@lazurio/platform/launchpad/boot";
import {
  type AiAction,
  type AiRow,
  aiStep,
} from "@lazurio/platform/launchpad/start-view";
import { aiProviderName, isAiProvider } from "@lazurio/platform/tools/ai";
import { useGT } from "gt-react";
import { useId, useState } from "react";
import { OwnTab } from "~/components/OwnTab";
import { StepDone, StepPage, StepWaits } from "~/components/StepPage";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { useCopy } from "../../connections/step/copy";
import { DeviceCode } from "../../connections/step/DeviceCode";
import { aiFact, useAiSignIn } from "./aiSignIn";

const place = aiSignInPlace(
  parseBoot(document.getElementById(bootElementId)?.textContent)?.entry ?? null,
);

/** The AI agents work with: who is signed in, and the sign-in to ChatGPT or
 * Claude. What it says and offers is the Launchpad's own rule (`aiStep`). */
export function AiStep() {
  const gt = useGT();
  const copy = useCopy();
  const { signIn, reading, checking, controller, check } = useAiSignIn();
  const ai = aiFact({ reading, checking });
  const [{ status, warning }, action] = aiStep(
    {
      ai,
      aiReading: reading,
      aiSignIn: signIn,
      aiPlace: place,
      // A sign-in in Chat's own Settings has no address to lead to.
      chat: null,
    },
    copy,
  );
  const ready = ai === "connected" || ai === "organization";
  const name = "tool" in signIn ? aiProviderName[signIn.tool] : "";
  const again = (
    <Button variant="outline" disabled={checking} onClick={check}>
      {gt`Check again`}
    </Button>
  );

  if (signIn.kind === "signed-in")
    return (
      <StepPage title={gt`You are signed in to ${{ name }}`}>
        {checking ? (
          <StepWaits>{gt`Checking that agents can work with it…`}</StepWaits>
        ) : !ready ? (
          <>
            <p role="status">
              {gt`Whether agents can already work with it could not be checked now.`}
            </p>
            {again}
          </>
        ) : warning !== undefined ? (
          <>
            <p role="status">{warning}</p>
            <p className="text-muted-foreground">
              {gt`You can close this tab and go back to Chat.`}
            </p>
          </>
        ) : (
          <StepDone>
            {gt`Agents of this Environment can work with it now.`}
          </StepDone>
        )}
      </StepPage>
    );

  if (signIn.kind !== "idle" && signIn.kind !== "failed") {
    const view = signIn.kind === "waiting" ? signIn.view : undefined;
    return (
      <StepPage title={gt`Sign in to ${{ name }}`} wide={view !== undefined}>
        {view === undefined ? (
          signIn.kind === "by-code" ? (
            <p>{status}</p>
          ) : (
            <StepWaits>{status}</StepWaits>
          )
        ) : (
          <p>
            {gt`Sign in here, in the Environment browser. This page then says how it went.`}
            {signIn.tool === "codex"
              ? ` ${gt`If the page stops responding, cancel and choose “Sign in with a code”.`}`
              : null}
          </p>
        )}
        <UnderWay action={action} controller={controller} />
        {view === undefined ? null : (
          <iframe
            title={gt`Sign-in in the Environment browser`}
            src={view}
            allow={viewFrameAttributes.allow}
            sandbox={viewFrameAttributes.sandbox}
            referrerPolicy="origin"
            className="min-h-100 w-full flex-1 rounded-xl border bg-card"
          />
        )}
      </StepPage>
    );
  }

  if (ai === "loading")
    return (
      <StepPage title={gt`AI for agents`}>
        <StepWaits>{gt`Checking which AI works here…`}</StepWaits>
      </StepPage>
    );
  const rows = action.kind === "choose" ? action.rows : [];
  return (
    <StepPage title={ready ? gt`AI is connected` : gt`Connect AI`}>
      {status !== null || warning !== undefined ? (
        <p role="status">{warning ?? status}</p>
      ) : (
        <p>
          {ready
            ? gt`Agents of this Environment work with it. Signing in another account replaces the one here.`
            : gt`Agents work with the account you sign in with. One is enough.`}
        </p>
      )}
      {rows.length === 0 ? null : (
        <ul className="grid w-full divide-y rounded-xl border bg-card">
          {rows.map((row) => (
            <Provider key={row.provider} row={row} controller={controller} />
          ))}
        </ul>
      )}
      {ready ? null : again}
    </StepPage>
  );
}

function Provider({
  row,
  controller,
}: Readonly<{ row: AiRow; controller: AiSignInController }>) {
  const copy = useCopy();
  const { provider, label, codeHint } = row;
  return (
    <li className="grid gap-3 px-4 py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h2 className="font-medium">{row.name}</h2>
          {row.status === null ? null : (
            <p className="wrap-anywhere text-muted-foreground text-xs leading-4.5">
              {row.status}
            </p>
          )}
        </div>
        {label === null || !isAiProvider(provider) ? null : (
          <Button
            variant={row.primary ? "default" : "outline"}
            onClick={() =>
              void controller.start(provider, {
                byCode: row.retryByCode === true,
              })
            }
          >
            {label}
          </Button>
        )}
      </div>
      {codeHint === undefined ? null : (
        <div className="grid justify-items-start gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => void controller.start(provider, { byCode: true })}
          >
            {copy.startAiByCode}
          </Button>
          <p className="text-muted-foreground text-xs leading-4.5">
            {codeHint}
          </p>
        </div>
      )}
    </li>
  );
}

/** What the person does meanwhile: the code to type at OpenAI, the field for
 * the code of Claude's page, and the way out of it. */
function UnderWay({
  action,
  controller,
}: Readonly<{ action: AiAction; controller: AiSignInController }>) {
  const copy = useCopy();
  const id = useId();
  const [code, setCode] = useState("");
  if (action.kind !== "by-code" && action.kind !== "signing-in") return null;
  const cancel = (
    <Button variant="outline" onClick={() => void controller.cancel()}>
      {copy.startAiCancel}
    </Button>
  );
  if (action.kind === "by-code")
    return (
      <>
        <DeviceCode code={action.code}>
          <OwnTab variant="default" href={action.url}>
            {copy.startAiByCodeOpen}
          </OwnTab>
        </DeviceCode>
        {cancel}
      </>
    );
  const page =
    action.reopen !== null && "url" in action.reopen ? action.reopen.url : null;
  return (
    <>
      {action.code === null ? null : (
        <form
          className="grid w-full max-w-120 gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (code.trim() !== "") void controller.sendCode(code);
          }}
        >
          <Label htmlFor={id}>{copy.startAiCodeHint}</Label>
          <div className="flex gap-2">
            <Input
              id={id}
              name="code"
              placeholder={copy.startAiCodeLabel}
              autoComplete="off"
              spellCheck={false}
              value={code}
              aria-describedby={`${id}-note`}
              aria-invalid={action.code.note?.tone === "warn"}
              onChange={(event) => setCode(event.target.value)}
            />
            <Button type="submit" variant="outline">
              {copy.startAiCodeSend}
            </Button>
          </div>
          <p
            id={`${id}-note`}
            role="status"
            className={
              action.code.note?.tone === "warn"
                ? "text-destructive-foreground"
                : "text-muted-foreground"
            }
          >
            {action.code.note?.text}
          </p>
        </form>
      )}
      <div className="flex flex-wrap gap-2">
        {page === null ? null : (
          <OwnTab variant="default" href={page}>
            {copy.startAiOpen}
          </OwnTab>
        )}
        {cancel}
      </div>
    </>
  );
}

import { useAtomValue } from "@effect/atom-react";
import {
  addRefusal,
  computerPrompt,
  deviceAdded,
  missingTexts,
  problemText,
  type RefusalField,
} from "@lazurio/platform/launchpad/ssh-view";
import type { SshAccessOverview } from "@lazurio/platform/ssh-access/access";
import type { ComputerAnswer } from "@lazurio/platform/ssh-access/host";
import { AsyncResult } from "effect/reactivity";
import { useGT } from "gt-react";
import { type ReactNode, useId, useRef, useState } from "react";
import { StepPage } from "~/components/StepPage";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Textarea } from "~/components/ui/textarea";
import { sayChanged } from "~/host/launchpad";
import { Icon } from "~/icons/Icon";
import { useCopy } from "../../connections/step/copy";
import { keysAtom } from "../devicesAtoms";
import { accountAtom } from "../environmentAtoms";
import { ask, type Reading, useReading } from "../readings";
import { StepReading } from "./StepReading";
import { stepHref } from "./stepView";

type Ready = Extract<ComputerAnswer, { state: "ready" }>;

/** Connects the person's computer through its own agent. The agent reads
 * this page too: it adds the computer's key and takes its settings here, so
 * the page has all of it, under the names the prompt uses. */
export function ComputerStep() {
  const gt = useGT();
  const copy = useCopy();
  return (
    <Access title={copy.computerConnect} reading={useReading(keysAtom)}>
      {({ computer }) => (
        <>
          {computer.state === "ready" ? (
            <>
              <p>{gt`Copy the prompt and give it to the agent in ChatGPT Desktop on your computer. It does the rest and tells you how it went.`}</p>
              <Block
                name="prompt"
                label={copy.sshPromptTitle}
                text={computerPrompt(
                  computer,
                  {
                    url: `${location.origin}${stepHref("computer")}`,
                    place: gt`Settings → Phone and computer → Connect a computer`,
                  },
                  copy,
                )}
                action={copy.sshPromptCopy}
                primary
              />
            </>
          ) : (
            <p>{copy.sshPromptUnavailable}</p>
          )}
          <KeyForm />
          <Part title={copy.sshComputerTitle}>
            <ComputerSettings computer={computer} />
          </Part>
        </>
      )}
    </Access>
  );
}

/** Lets one device in with its key, and says what it needs then. */
export function KeyStep() {
  const copy = useCopy();
  return (
    <Access title={copy.sshAddTitle} reading={useReading(keysAtom)}>
      {({ computer }) => <KeyForm titled computer={computer} />}
    </Access>
  );
}

function Access({
  title,
  reading,
  children,
}: Readonly<{
  title: string;
  reading: Reading<SshAccessOverview>;
  children: (overview: SshAccessOverview) => ReactNode;
}>) {
  const copy = useCopy();
  if (reading.state !== "read")
    return <StepReading title={title} reading={reading} />;
  const { supported, problem } = reading.value;
  return (
    <StepPage title={title}>
      {supported ? (
        <>
          {problem === null ? null : (
            <p role="alert" className="text-destructive-foreground">
              {problemText(problem, copy)}
            </p>
          )}
          {children(reading.value)}
        </>
      ) : (
        <p>{copy.sshUnsupported}</p>
      )}
    </StepPage>
  );
}

function Part({
  title,
  children,
}: Readonly<{ title: string; children: ReactNode }>) {
  return (
    <section className="mt-4 grid w-full justify-items-start gap-4">
      <h2 className="font-medium text-base leading-6">{title}</h2>
      {children}
    </section>
  );
}

/** The device's name and its public key. */
function KeyForm({
  titled = false,
  computer = null,
}: Readonly<{
  /** The page's own title says it already. */
  titled?: boolean;
  /** What the computer needs once its key is here; null where the page shows
   * it anyway. */
  computer?: ComputerAnswer | null;
}>) {
  const gt = useGT();
  const copy = useCopy();
  const id = useId();
  const account = AsyncResult.getOrElse(useAtomValue(accountAtom), () => null);
  const [device, setDevice] = useState("");
  const [publicKey, setPublicKey] = useState("");
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<ReturnType<typeof deviceAdded>>(null);
  const [refused, setRefused] = useState<ReturnType<typeof addRefusal> | null>(
    null,
  );

  const add = async () => {
    setAdding(true);
    setRefused(null);
    setAdded(null);
    // A label of who added it, never evidence: left out where it is not known.
    const login = account?.operator.login;
    const answer = await ask("/api/ssh/add", {
      body: {
        device,
        publicKey,
        ...(login === undefined ? {} : { addedBy: login }),
      },
    }).catch(() => null);
    const done =
      answer === null
        ? null
        : deviceAdded(answer.ok, answer.value, device, copy);
    setAdded(done);
    if (done === null)
      setRefused(
        addRefusal(
          (answer?.value as Readonly<{ reason?: unknown }> | null | undefined)
            ?.reason,
          copy,
        ),
      );
    else setPublicKey("");
    sayChanged();
    setAdding(false);
  };
  const said = (field: RefusalField) =>
    refused?.field === field ? refused.text : null;
  const problem = (field: RefusalField) => (
    <p
      id={`${id}-${field}`}
      role="alert"
      className="text-destructive-foreground text-xs leading-4.5 empty:hidden"
    >
      {said(field)}
    </p>
  );

  if (added !== null && computer !== null)
    return (
      <>
        <p role="status" className="flex items-start gap-2">
          <Icon
            name="check"
            className="mt-0.5 size-4.5 shrink-0 text-success-foreground"
          />
          <span>{added.text}</span>
        </p>
        <Part title={copy.sshComputerTitle}>
          <ComputerSettings computer={added.computer ?? computer} />
        </Part>
        <p className="text-muted-foreground">
          {(added.computer ?? computer).state === "ready"
            ? gt`Once the computer has them, you can close this tab and go back to Chat.`
            : gt`You can close this tab and go back to Chat.`}
        </p>
      </>
    );
  const form = (
    <>
      <p className="text-muted-foreground">{copy.sshAddNote}</p>
      <form
        noValidate
        className="grid w-full gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!adding) void add();
        }}
      >
        <div className="grid gap-2">
          <Label htmlFor={`${id}-name`}>{copy.sshDeviceName}</Label>
          <Input
            id={`${id}-name`}
            name="device"
            autoComplete="off"
            spellCheck={false}
            maxLength={200}
            value={device}
            aria-invalid={said("device") !== null}
            aria-describedby={`${id}-hint ${id}-device`}
            onChange={(event) => setDevice(event.target.value)}
          />
          <p
            id={`${id}-hint`}
            className="text-muted-foreground text-xs leading-4.5"
          >
            {copy.sshDeviceNameHint}
          </p>
          {problem("device")}
        </div>
        <div className="grid gap-2">
          <Label htmlFor={`${id}-key`}>{copy.sshPublicKey}</Label>
          <Textarea
            id={`${id}-key`}
            name="publicKey"
            rows={3}
            autoComplete="off"
            spellCheck={false}
            placeholder="ssh-ed25519 AAAA…"
            value={publicKey}
            aria-invalid={said("publicKey") !== null}
            aria-describedby={`${id}-publicKey`}
            onChange={(event) => setPublicKey(event.target.value)}
          />
          {problem("publicKey")}
        </div>
        {problem("form")}
        <Button
          type="submit"
          variant={titled ? "default" : "outline"}
          className="justify-self-start"
          disabled={adding}
        >
          {adding ? copy.sshAdding : copy.sshAdd}
        </Button>
        <p role="status" className="empty:hidden">
          {added?.text}
        </p>
      </form>
    </>
  );
  return titled ? form : <Part title={copy.sshAddTitle}>{form}</Part>;
}

/** What the computer needs beside its key, or what is missing for it. */
function ComputerSettings({
  computer,
}: Readonly<{ computer: ComputerAnswer }>) {
  const copy = useCopy();
  return (
    <>
      {computer.state === "ready" ? (
        <ReadySettings computer={computer} />
      ) : (
        <>
          <p>{copy.sshComputerMissing}</p>
          <ul className="grid list-disc gap-1 pl-5">
            {missingTexts(computer.missing, copy).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      )}
      <p className="text-muted-foreground">{copy.sshNetworkNote}</p>
    </>
  );
}

function ReadySettings({ computer }: Readonly<{ computer: Ready }>) {
  const copy = useCopy();
  return (
    <>
      {computer.codex === undefined ? null : (
        <div className="grid justify-items-start gap-1">
          <Button
            variant="outline"
            className="h-auto! max-w-full whitespace-normal py-1.5"
            render={<a href={computer.codex.url}>{copy.sshCodexLink}</a>}
          />
          <p className="wrap-anywhere text-muted-foreground text-xs leading-4.5">
            {computer.codex.projectPath}
          </p>
        </div>
      )}
      <Block
        name="config"
        label={copy.sshConfigLabel}
        note={copy.sshConfigNote}
        text={computer.config}
        action={copy.sshCopy}
      />
      <Block
        name="known-hosts"
        label={copy.sshKnownHostsLabel}
        note={copy.sshKnownHostsNote}
        text={computer.knownHosts}
        action={copy.sshCopy}
      />
    </>
  );
}

/** A text for the computer, exactly as it is written there. An agent finds
 * it by its name, as on the Launchpad's page of SSH. */
function Block({
  name,
  label,
  note,
  text,
  action,
  primary = false,
}: Readonly<{
  name: "prompt" | "config" | "known-hosts";
  label: string;
  note?: string;
  text: string;
  action: string;
  primary?: boolean;
}>) {
  const copy = useCopy();
  const [said, setSaid] = useState<string | null>(null);
  const block = useRef<HTMLPreElement>(null);
  return (
    <div className="grid w-full justify-items-start gap-2">
      <div>
        <p className="font-medium">{label}</p>
        {note === undefined ? null : (
          <p className="text-muted-foreground text-xs leading-4.5">{note}</p>
        )}
      </div>
      <pre
        ref={block}
        data-ssh-block={name}
        className="wrap-anywhere max-h-48 w-full select-all overflow-auto whitespace-pre-wrap rounded-lg border bg-card px-3 py-2 font-mono text-xs leading-4.5"
      >
        {text}
      </pre>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant={primary ? "default" : "outline"}
          onClick={() =>
            void navigator.clipboard.writeText(text).then(
              () => setSaid(copy.sshCopied),
              () => {
                if (block.current !== null)
                  getSelection()?.selectAllChildren(block.current);
                setSaid(copy.toolsCopyFailed);
              },
            )
          }
        >
          {action}
          <span className="sr-only">{primary ? null : label}</span>
        </Button>
        <span role="status" className="text-muted-foreground">
          {said}
        </span>
      </div>
    </div>
  );
}

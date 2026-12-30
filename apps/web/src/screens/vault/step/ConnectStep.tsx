import {
  connectionFilled,
  connectionRefusalText,
  signUpLinks,
  type VaultPageModel,
  vaultPageSetupPollMs,
} from "@lazurio/platform/launchpad/vault-page-view";
import {
  parseVaultSettingUp,
  parseVaultStatus,
  vaultSetupPollMs,
} from "@lazurio/platform/launchpad/vault-view";
import type { VaultStatus } from "@lazurio/platform/vault/flow";
import { useGT } from "gt-react";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { StepDone, StepPage, StepWaits } from "~/components/StepPage";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { sayChanged } from "~/host/launchpad";
import { Icon } from "~/icons/Icon";
import { ask } from "../../settings/readings";
import { Picture } from "../Picture";
import { SecretField, typed } from "./SecretField";
import { mark, Refusal, readVault, reasonOf, Unread } from "./shared";
import { type ConnectView, connectView, vaultStepHref } from "./stepView";
import { useStepWords } from "./words";

const setupPath = "/api/tools/bitwarden/setup";
/** Checking the account asks Bitwarden several times. */
const connectMs = 180_000;

type Shown =
  | Readonly<{ kind: "reading" | "unread" }>
  | Exclude<ConnectView, { kind: "creating" }>
  /** The setup runs; `job` is its handle where this page has it. */
  | Readonly<{ kind: "creating"; job: string | null }>;

/** Connects the person's own Bitwarden: the agents' account in it, whose
 * keys go in one request to the Launchpad, and the vault it then creates. */
export function ConnectStep() {
  const gt = useGT();
  const words = useStepWords();
  const [shown, setShown] = useState<Shown>({ kind: "reading" });
  const [refusal, setRefusal] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const show = (model: VaultPageModel) => {
    const view = connectView(model, words);
    setShown(view.kind === "creating" ? { ...view, job: null } : view);
  };
  const read = async () => {
    try {
      show(await readVault());
    } catch {
      setShown({ kind: "unread" });
    }
  };
  /** How a setup ended, its own word before what the Launchpad recorded. */
  const ended = async (status: VaultStatus | null) => {
    sayChanged();
    try {
      const model = await readVault();
      show(
        status === null ||
          model.setup !== null ||
          model.status.state === "connected"
          ? model
          : { ...model, status },
      );
    } catch {
      setShown({ kind: "unread" });
    }
  };
  const follow = async (value: unknown) => {
    const running = parseVaultSettingUp(value);
    if (running !== null) setShown({ kind: "creating", job: running.job });
    else await ended(parseVaultStatus(value));
  };

  const begin = useEffectEvent(() => void read());
  useEffect(() => begin(), []);

  const job = shown.kind === "creating" ? shown.job : undefined;
  const look = useEffectEvent(
    async (job: string | null, over: () => boolean) => {
      if (job !== null) {
        const answer = await ask(setupPath, { body: { job } }).catch(
          () => null,
        );
        if (over()) return;
        if (parseVaultSettingUp(answer?.value) !== null) return;
        const status = parseVaultStatus(answer?.value);
        if (status !== null) return ended(status);
      }
      // The Launchpad knows no such setup, or did not answer: the vault says.
      const model = await readVault().catch(() => null);
      if (over() || model === null || model.setup !== null) return;
      sayChanged();
      show(model);
    },
  );
  useEffect(() => {
    if (job === undefined) return;
    let over = false;
    void (async () => {
      while (!over) {
        await new Promise((resolve) =>
          setTimeout(
            resolve,
            job === null ? vaultPageSetupPollMs : vaultSetupPollMs,
          ),
        );
        if (!over) await look(job, () => over);
      }
    })();
    return () => {
      over = true;
    };
  }, [job]);

  const connect = async (values: Readonly<Record<string, unknown>>) => {
    setSending(true);
    setRefusal(null);
    const answer = await ask("/api/vault/connect", {
      body: values,
      signal: AbortSignal.timeout(connectMs),
    })
      .catch(() => null)
      .finally(sayChanged);
    if (answer?.ok === true) await follow(answer.value);
    else {
      setRefusal(
        answer === null
          ? gt`Lazurio did not answer, so it is not known whether it connected. Try again.`
          : (connectionRefusalText(
              reasonOf(answer.value),
              words,
              (answer.value as Readonly<{ cause?: unknown }> | null)?.cause,
            ) ?? words.vaultConnectFailed),
      );
      // It may be connected meanwhile, or by an answer that was lost.
      const model = await readVault().catch(() => null);
      if (model !== null) show(model);
    }
    setSending(false);
  };
  const again = async () => {
    setShown({ kind: "creating", job: null });
    const answer = await ask(setupPath, { body: {} })
      .catch(() => null)
      .finally(sayChanged);
    if (answer === null) setShown({ kind: "unread" });
    else await follow(answer.value);
  };

  const body = (): ReactNode => {
    switch (shown.kind) {
      case "reading":
        return <StepWaits>{gt`Reading the vault…`}</StepWaits>;
      case "unread":
        return (
          <Unread again={() => void read()}>
            {gt`The vault could not be read.`}
          </Unread>
        );
      case "form":
        return (
          <ConnectForm
            vault={shown.vault}
            endsPilot={shown.endsPilot}
            refusal={refusal}
            sending={sending}
            connect={connect}
          />
        );
      case "creating":
        return (
          <>
            <StepWaits>{gt`The vault is being created in your Bitwarden…`}</StepWaits>
            <p className="text-muted-foreground">
              {gt`It takes about a minute and goes on also when you close this tab.`}
            </p>
          </>
        );
      case "connected":
        return (
          <StepDone>
            {gt`Agents of this Environment use the passwords in its vault now.`}
          </StepDone>
        );
      case "stopped":
        return (
          <>
            <p role="status">{shown.text}</p>
            {shown.next === "again" ? (
              <Button onClick={() => void again()}>{gt`Try again`}</Button>
            ) : (
              <Button
                variant="outline"
                render={
                  <a href={vaultStepHref({ kind: "disconnect" })}>
                    {gt`Disconnect Bitwarden`}
                  </a>
                }
              />
            )}
          </>
        );
      case "closed":
        return <p role="status">{shown.text}</p>;
    }
  };
  return (
    <StepPage
      mark={mark}
      title={
        shown.kind === "connected"
          ? gt`Your Bitwarden is connected`
          : shown.kind === "stopped"
            ? gt`The vault does not work yet`
            : gt`Connect your Bitwarden`
      }
    >
      {body()}
    </StepPage>
  );
}

const fields = ["clientId", "clientSecret", "masterPassword"] as const;
const valuesOf = (form: HTMLFormElement) => {
  const values = typed(form, fields);
  return Object.fromEntries(
    fields.map((name, index) => [name, values[index] ?? ""]),
  );
};

function ConnectForm({
  vault,
  endsPilot,
  refusal,
  sending,
  connect,
}: Readonly<{
  /** The name the vault gets. */
  vault: string;
  /** Connecting ends the vault of the network the agents use now. */
  endsPilot: boolean;
  refusal: string | null;
  sending: boolean;
  connect: (values: Readonly<Record<string, unknown>>) => Promise<void>;
}>) {
  const gt = useGT();
  const words = useStepWords();
  const [region, setRegion] = useState<"eu" | "us">("eu");
  const [filled, setFilled] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  // The secret fields begin anew, empty and masked, as they are sent.
  const [round, setRound] = useState(0);
  const { open, other } = signUpLinks(region, words);
  return (
    <form
      className="grid w-full gap-6"
      noValidate
      autoComplete="off"
      onInput={(event) =>
        setFilled(connectionFilled(valuesOf(event.currentTarget)))
      }
      onSubmit={(event) => {
        event.preventDefault();
        const values = valuesOf(event.currentTarget);
        if (sending || !connectionFilled(values) || (endsPilot && !confirmed))
          return;
        setRound(round + 1);
        setFilled(false);
        void connect(endsPilot ? { ...values, endPilot: true } : values);
      }}
    >
      <div className="grid gap-2">
        <p>
          {gt`The vault ${{ vault }} is created in your Bitwarden and the agents of this Environment use it. They get an account of their own and do not see into yours.`}
        </p>
        {endsPilot ? (
          <p>
            {gt`Agents of this Environment still use the network's old vault. Once you connect your Bitwarden, they use only the new one. The items stay in the old vault and the agents do not move them: copy what they should keep using into the new vault yourself.`}
          </p>
        ) : null}
      </div>
      <section className="grid justify-items-start gap-3">
        <h2 className="font-medium text-base">{gt`1. Account for the agents`}</h2>
        <p>
          {gt`Create an account in Bitwarden for your agents. For its e-mail, you can use your own with +agents: jana+agents@gmail.com`}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            render={
              <a href={open.href} target="_blank" rel="noopener noreferrer">
                <Icon name="external" />
                {open.label}
                <span className="sr-only">{gt`(opens in a new tab)`}</span>
              </a>
            }
          />
          <Button variant="ghost-muted" onClick={() => setRegion(other.region)}>
            {other.label}
          </Button>
        </div>
        <Picture name="signup" alt={words.vaultConnectSignUpPicture} />
      </section>
      <section className="grid gap-3">
        <h2 className="font-medium text-base">{gt`2. Its API key`}</h2>
        <p>
          {gt`In the new account, open Settings → Security → Keys → View API key and copy both values here.`}
        </p>
        <Picture name="api-key" alt={words.vaultConnectApiKeyPicture} />
        <SecretField
          name="clientId"
          label="client_id"
          secret={false}
          autoComplete="off"
          maxLength={200}
          placeholder="user.…"
        />
        <SecretField
          key={`secret-${round}`}
          name="clientSecret"
          label="client_secret"
          secret
          autoComplete="new-password"
          maxLength={200}
        />
        <SecretField
          key={`password-${round}`}
          name="masterPassword"
          label={gt`Master password of the agents' account`}
          secret
          autoComplete="new-password"
          maxLength={1024}
        />
        {endsPilot ? (
          // biome-ignore lint/a11y/noLabelWithoutControl: the checkbox in it is the control
          <label className="flex items-start gap-2.5">
            <Checkbox
              className="mt-0.5"
              checked={confirmed}
              onCheckedChange={(checked) => setConfirmed(checked === true)}
            />
            <span>
              {gt`I confirm the switch: the agents will use my Bitwarden, and I'll copy what I need from the old vault myself.`}
            </span>
          </label>
        ) : null}
        <Refusal>{refusal}</Refusal>
        <Button
          type="submit"
          className="justify-self-start"
          disabled={sending || !filled || (endsPilot && !confirmed)}
        >
          {sending ? gt`Connecting…` : gt`Connect`}
        </Button>
        <p className="text-muted-foreground text-xs">
          {gt`These details stay only in this Environment.`}
        </p>
      </section>
    </form>
  );
}

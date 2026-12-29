import {
  isFilled,
  itemLine,
  needTitle,
  parseRequestView,
  type RequestView,
  refusalText,
} from "@lazurio/platform/launchpad/vault-requests-view";
import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useState } from "react";
import { StepDone, StepPage, StepWaits } from "~/components/StepPage";
import { Button } from "~/components/ui/button";
import { sayChanged } from "~/host/launchpad";
import { ask } from "../../settings/readings";
import { SecretField, typed } from "./SecretField";
import { mark, Refusal, reasonOf, Unread } from "./shared";
import { useStepWords } from "./words";

/** The Launchpad saves with bw over the network. */
const saveMs = 300_000;

type Shown =
  | Readonly<{ kind: "reading" }>
  | Readonly<{ kind: "unread"; text: string }>
  | Readonly<{ kind: "request"; request: RequestView }>;

/** An agent's secret request: what the person writes goes straight to the
 * vault, and the agent only hears the item's name. */
export function RequestStep({ id }: Readonly<{ id: string }>) {
  const gt = useGT();
  const words = useStepWords();
  const path = `/api/vault/requests/${encodeURIComponent(id)}`;
  const [shown, setShown] = useState<Shown>({ kind: "reading" });
  const [refusal, setRefusal] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const read = async () => {
    const answer = await ask(path).catch(() => null);
    const request = answer?.ok ? parseRequestView(answer.value) : null;
    const failed = gt`The request could not be read.`;
    setShown(
      request !== null
        ? { kind: "request", request }
        : {
            kind: "unread",
            text:
              (typeof reasonOf(answer?.value) === "string"
                ? refusalText(reasonOf(answer?.value), words)
                : null) ?? failed,
          },
    );
  };
  const begin = useEffectEvent(() => void read());
  useEffect(() => begin(), []);

  const answer = async (
    action: "save" | "decline",
    body: Readonly<Record<string, unknown>>,
  ) => {
    setSending(true);
    setRefusal(null);
    const said = await ask(`${path}/${action}`, {
      body,
      signal: AbortSignal.timeout(saveMs),
    })
      .catch(() => null)
      .finally(sayChanged);
    const request = said?.ok ? parseRequestView(said.value) : null;
    if (request !== null) setShown({ kind: "request", request });
    else if (said === null) {
      // Saved or not, the request itself says it.
      setRefusal(
        gt`Lazurio did not answer, so what came of it is not known. Try again.`,
      );
      await read();
    } else {
      const text = refusalText(reasonOf(said.value), words);
      setRefusal(text);
      // Answered meanwhile, by another person.
      if (text === null) await read();
    }
    setSending(false);
  };

  const request = shown.kind === "request" ? shown.request : null;
  const names = request?.fields.map((_, index) => `field-${index}`) ?? [];
  /** What is typed, by the names the agent gave the fields. */
  const values = (form: HTMLFormElement): ReadonlyMap<string, string> => {
    const each = typed(form, names);
    return new Map(
      request?.fields.map(({ name }, index) => [name, each[index] ?? ""]),
    );
  };
  const [filled, setFilled] = useState(false);

  const body = () => {
    if (shown.kind === "reading")
      return <StepWaits>{gt`Reading the request…`}</StepWaits>;
    if (shown.kind === "unread")
      return <Unread again={() => void read()}>{shown.text}</Unread>;
    const { request } = shown;
    if (request.state !== "pending")
      return (
        <StepDone>
          {request.state === "saved"
            ? gt`It is saved in the vault. The agent knows only the name of the item.`
            : gt`The request is declined and nothing was saved.`}
        </StepDone>
      );
    return (
      <form
        className="grid w-full gap-4"
        noValidate
        autoComplete="off"
        onInput={(event) =>
          setFilled(isFilled(request, values(event.currentTarget)))
        }
        onSubmit={(event) => {
          event.preventDefault();
          const all = values(event.currentTarget);
          if (!sending && isFilled(request, all))
            void answer("save", { values: Object.fromEntries(all) });
        }}
      >
        <div className="wrap-anywhere grid gap-2">
          <p>{request.why}</p>
          <p>{request.where}</p>
        </div>
        {request.fields.map((field, index) => (
          <SecretField
            key={field.name}
            name={`field-${index}`}
            label={field.name}
            secret={field.secret}
            autoComplete="off"
            maxLength={10_000}
          />
        ))}
        <p className="wrap-anywhere text-muted-foreground">
          {itemLine(request, words)}
        </p>
        <Refusal>{refusal}</Refusal>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={sending || !filled}>
            {sending ? gt`Saving…` : gt`Save to the vault`}
          </Button>
          <Button
            variant="outline"
            disabled={sending}
            onClick={() => void answer("decline", {})}
          >
            {gt`Decline`}
          </Button>
        </div>
      </form>
    );
  };
  return (
    <StepPage
      mark={mark}
      title={
        request === null
          ? gt`Request of an agent`
          : request.state === "saved"
            ? gt`Saved to the vault`
            : request.state === "declined"
              ? gt`Declined`
              : needTitle(request.need)
      }
    >
      {body()}
    </StepPage>
  );
}

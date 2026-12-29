import {
  inviteRefusalText,
  parseVaultMembership,
  type VaultPageModel,
} from "@lazurio/platform/launchpad/vault-page-view";
import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useId, useState } from "react";
import { StepDone, StepPage, StepWaits } from "~/components/StepPage";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { sayChanged } from "~/host/launchpad";
import { ask } from "../../settings/readings";
import { typed } from "./SecretField";
import {
  mark,
  Refusal,
  readPerson,
  readVault,
  reasonOf,
  Unread,
} from "./shared";
import { type InviteView, inviteView } from "./stepView";
import { useStepWords } from "./words";

/** The person asks to see the agents' passwords in their own Bitwarden too:
 * their address goes to the Launchpad once and Bitwarden sends the
 * invitation. */
export function InviteStep() {
  const gt = useGT();
  const id = useId();
  const words = useStepWords();
  const [model, setModel] = useState<VaultPageModel | null>(null);
  const [shown, setShown] = useState<
    | InviteView
    | Readonly<{ kind: "reading" | "unread" }>
    /** Bitwarden has the address and did not say more. */
    | Readonly<{ kind: "kept" }>
  >({ kind: "reading" });
  const [filled, setFilled] = useState(false);
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const member = gt`You see the agents' passwords in your Bitwarden already.`;

  const read = async () => {
    setShown({ kind: "reading" });
    try {
      const model = await readVault();
      // Only a vault that works has anybody to ask about.
      const person =
        model.status.state === "connected" ? await readPerson() : null;
      setModel(model);
      setShown(inviteView(model, person, words, member));
    } catch {
      setShown({ kind: "unread" });
    }
  };
  const begin = useEffectEvent(() => void read());
  useEffect(() => begin(), []);

  const invite = async (email: string) => {
    if (sending || model === null) return;
    setSending(true);
    setRefusal(null);
    const answer = await ask("/api/vault/invitee", { body: { email } })
      .catch(() => null)
      .finally(sayChanged);
    setSending(false);
    const person = answer?.ok ? parseVaultMembership(answer.value) : null;
    if (person?.kind === "unknown") setShown({ kind: "kept" });
    else if (person !== null)
      setShown(inviteView(model, person, words, member));
    else
      setRefusal(
        answer === null
          ? gt`Lazurio did not answer, so it is not known whether the invitation went out. Try again.`
          : (inviteRefusalText(reasonOf(answer.value), words) ??
              words.vaultInviteFailed),
      );
  };

  const body = () => {
    switch (shown.kind) {
      case "reading":
        return <StepWaits>{gt`Reading the vault…`}</StepWaits>;
      case "unread":
      case "unknown":
        return (
          <Unread again={() => void read()}>
            {shown.kind === "unread"
              ? gt`The vault could not be read.`
              : gt`Bitwarden does not answer now, so it is not known whether you are invited.`}
          </Unread>
        );
      case "kept":
        return (
          <p role="status">
            {gt`Your e-mail is saved, but Bitwarden does not answer now. The invitation goes out once you open Vault in Chat again.`}
          </p>
        );
      case "said":
        return shown.sent ? (
          <StepDone>{shown.text}</StepDone>
        ) : (
          <p role="status">{shown.text}</p>
        );
      case "form":
        return (
          <form
            className="grid w-full gap-4"
            noValidate
            onInput={(event) =>
              setFilled(typed(event.currentTarget, ["email"])[0]?.trim() !== "")
            }
            onSubmit={(event) => {
              event.preventDefault();
              const [email = ""] = typed(event.currentTarget, ["email"]);
              if (email.trim() !== "") void invite(email);
            }}
          >
            <p>
              {gt`Bitwarden sends you an invitation. Once you accept it, the agents' vault is in your own Bitwarden too.`}
            </p>
            <div className="grid gap-2">
              <Label htmlFor={id}>{gt`Your Bitwarden e-mail`}</Label>
              <Input
                nativeInput
                id={id}
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="off"
                spellCheck={false}
                maxLength={254}
              />
            </div>
            <Refusal>{refusal}</Refusal>
            <Button
              type="submit"
              className="justify-self-start"
              disabled={sending || !filled}
            >
              {sending ? gt`Sending…` : gt`Invite me`}
            </Button>
          </form>
        );
    }
  };
  return (
    <StepPage mark={mark} title={gt`Agents' passwords in your Bitwarden`}>
      {body()}
    </StepPage>
  );
}

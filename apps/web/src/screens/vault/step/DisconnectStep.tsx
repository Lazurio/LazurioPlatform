import {
  connectionRefusalText,
  vaultPageView,
} from "@lazurio/platform/launchpad/vault-page-view";
import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useState } from "react";
import { StepDone, StepPage, StepWaits } from "~/components/StepPage";
import { sayChanged } from "~/host/launchpad";
import { Confirm } from "../../connections/step/Confirm";
import { ask } from "../../settings/readings";
import { mark, readVault, reasonOf, Unread } from "./shared";
import { useStepWords } from "./words";

/** Disconnects the person's own Bitwarden: this Environment forgets the
 * agents' account, and everything in Bitwarden stays. */
export function DisconnectStep() {
  const gt = useGT();
  const words = useStepWords();
  const [shown, setShown] = useState<
    "reading" | "unread" | "ask" | "waits" | "nothing" | "done"
  >("reading");

  const read = async () => {
    try {
      const model = await readVault();
      setShown(
        vaultPageView(model, null, words).disconnect
          ? "ask"
          : model.setup !== null
            ? "waits"
            : "nothing",
      );
    } catch {
      setShown("unread");
    }
  };
  const begin = useEffectEvent(() => void read());
  useEffect(() => begin(), []);

  const disconnect = async (): Promise<string | null> => {
    const answer = await ask("/api/vault/disconnect", { body: {} })
      .catch(() => null)
      .finally(sayChanged);
    if (answer?.ok === true) {
      setShown("done");
      return null;
    }
    // It may be disconnected meanwhile, or by an answer that was lost.
    await read();
    return answer === null
      ? gt`Lazurio did not answer, so what came of it is not known. Try again.`
      : (connectionRefusalText(reasonOf(answer.value), words) ??
          gt`Disconnecting did not work. Try again.`);
  };

  const body = () => {
    switch (shown) {
      case "reading":
        return <StepWaits>{gt`Reading the vault…`}</StepWaits>;
      case "unread":
        return (
          <Unread again={() => void read()}>
            {gt`The vault could not be read.`}
          </Unread>
        );
      case "waits":
        return (
          <Unread again={() => void read()}>
            {gt`The vault is just being created. It can be disconnected once that ends.`}
          </Unread>
        );
      case "nothing":
        return (
          <p role="status">
            {gt`No Bitwarden is connected to this Environment.`}
          </p>
        );
      case "done":
        return (
          <StepDone>
            {gt`The vault and the passwords stay in your Bitwarden.`}
          </StepDone>
        );
      case "ask":
        return (
          <Confirm action={gt`Disconnect`} run={disconnect}>
            <p>{gt`Agents of this Environment lose access to the passwords in the vault.`}</p>
            <p>
              {gt`The vault and the passwords in Bitwarden stay. Connect the same account again and the agents find them.`}
            </p>
          </Confirm>
        );
    }
  };
  return (
    <StepPage
      mark={mark}
      title={
        shown === "done"
          ? gt`Bitwarden is disconnected`
          : gt`Disconnect Bitwarden`
      }
    >
      {body()}
    </StepPage>
  );
}

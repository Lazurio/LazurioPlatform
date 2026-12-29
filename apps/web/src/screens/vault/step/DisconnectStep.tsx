import {
  connectionRefusalText,
  vaultPageView,
} from "@lazurio/platform/launchpad/vault-page-view";
import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useState } from "react";
import { StepDone, StepPage, StepWaits } from "~/components/StepPage";
import { Button } from "~/components/ui/button";
import { ask } from "../../settings/readings";
import { mark, Refusal, readVault, reasonOf, Unread } from "./shared";
import { useStepWords } from "./words";

/** Disconnects the person's own Bitwarden: this Environment forgets the
 * agents' account, and everything in Bitwarden stays. */
export function DisconnectStep() {
  const gt = useGT();
  const words = useStepWords();
  const [shown, setShown] = useState<
    "reading" | "unread" | "ask" | "waits" | "nothing" | "done"
  >("reading");
  const [refusal, setRefusal] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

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

  const disconnect = async () => {
    setRunning(true);
    setRefusal(null);
    const answer = await ask("/api/vault/disconnect", { body: {} }).catch(
      () => null,
    );
    if (answer?.ok === true) setShown("done");
    else {
      setRefusal(
        answer === null
          ? gt`Lazurio did not answer, so what came of it is not known. Try again.`
          : (connectionRefusalText(reasonOf(answer.value), words) ??
              gt`Disconnecting did not work. Try again.`),
      );
      await read();
    }
    setRunning(false);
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
          <>
            <div className="grid gap-2">
              <p>{gt`Agents of this Environment lose access to the passwords in the vault.`}</p>
              <p>
                {gt`The vault and the passwords in Bitwarden stay. Connect the same account again and the agents find them.`}
              </p>
            </div>
            <Refusal>{refusal}</Refusal>
            <Button
              variant="destructive"
              disabled={running}
              onClick={() => void disconnect()}
            >
              {running ? gt`Disconnecting…` : gt`Disconnect`}
            </Button>
            <p className="text-muted-foreground">
              {gt`To leave it as it is, close this tab.`}
            </p>
          </>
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

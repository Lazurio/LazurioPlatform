import { useGT } from "gt-react";
import { StepPage } from "~/components/StepPage";
import { vaultStepPlace } from "../../vault/step/stepView";
import { VaultStep } from "../../vault/step/VaultStep";
import { AiStep } from "./AiStep";
import { MessagesStep } from "./MessagesStep";
import { stepPlace } from "./stepView";

/** The step page of Settings: `at` says which step. */
export default function SettingsStep() {
  const gt = useGT();
  const at = new URLSearchParams(location.search).get("at");
  const vault = vaultStepPlace(at);
  if (vault !== null) return <VaultStep place={vault} />;
  switch (stepPlace(at)) {
    case "ai":
      return <AiStep />;
    case "messages":
      return <MessagesStep />;
    case null:
      return (
        <StepPage title={gt`There is nothing to do here`}>
          <p>{gt`This address leads to no step. Go back to Chat and start from Settings.`}</p>
        </StepPage>
      );
  }
}

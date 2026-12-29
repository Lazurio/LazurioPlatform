import { useGT } from "gt-react";
import { StepPage } from "~/components/StepPage";
import { AiStep } from "./AiStep";
import { MessagesStep } from "./MessagesStep";
import { stepPlace } from "./stepView";

/** The step page of Settings: `at` says which step. */
export default function SettingsStep() {
  const gt = useGT();
  switch (stepPlace(new URLSearchParams(location.search).get("at"))) {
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

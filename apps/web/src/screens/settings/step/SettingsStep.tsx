import { useGT } from "gt-react";
import { StepPage } from "~/components/StepPage";
import { AiStep } from "./AiStep";
import { ComputerStep, KeyStep } from "./ComputerStep";
import { MessagesStep } from "./MessagesStep";
import { PhoneStep } from "./PhoneStep";
import { ComputerRemoval, KeyRemoval, PhoneRemoval } from "./RemoveStep";
import { stepPlace } from "./stepView";

/** The step page of Settings: `at` says which step. */
export default function SettingsStep() {
  const gt = useGT();
  const place = stepPlace(new URLSearchParams(location.search).get("at"));
  switch (place?.kind) {
    case "ai":
      return <AiStep />;
    case "messages":
      return <MessagesStep />;
    case "phone":
      return <PhoneStep />;
    case "computer":
      return <ComputerStep />;
    case "key":
      return <KeyStep />;
    case "phone-remove":
      return <PhoneRemoval id={place.id} />;
    case "key-remove":
      return <KeyRemoval fingerprint={place.id} />;
    case "computer-remove":
      return <ComputerRemoval id={place.id} />;
    case undefined:
      return (
        <StepPage title={gt`There is nothing to do here`}>
          <p>{gt`This address leads to no step. Go back to Chat and start from Settings.`}</p>
        </StepPage>
      );
  }
}

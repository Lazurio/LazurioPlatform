import { messageApprovalOutcome } from "@lazurio/platform/launchpad/message-approval-panel";
import { useGT } from "gt-react";
import { useState } from "react";
import { StepDone, StepPage, StepWaits } from "~/components/StepPage";
import { Button } from "~/components/ui/button";
import { sayChanged } from "~/host/launchpad";
import { Confirm } from "../../connections/step/Confirm";
import { useCopy } from "../../connections/step/copy";
import { type Approval, approvalOf } from "../agentsView";
import { useApprovalWords } from "../approvalWords";
import { profileAtom } from "../profileAtoms";
import { ask, readAgain, useReading } from "../readings";

/** Whether agents may send a message to people without showing it first. It
 * is a standing consent: what it does is said before it is given, and what
 * is shown is what is saved. */
export function MessagesStep() {
  const gt = useGT();
  const copy = useCopy();
  const words = useApprovalWords();
  const profile = useReading(profileAtom);
  const [saved, setSaved] = useState<Approval | null>(null);

  if (saved !== null)
    return (
      <StepPage
        title={
          saved.required
            ? gt`Agents wait for your approval`
            : gt`Approval is turned off`
        }
      >
        {saved.held ? (
          <>
            <p role="status">{words(saved)}</p>
            <p className="text-muted-foreground">
              {gt`You can close this tab and go back to Chat.`}
            </p>
          </>
        ) : (
          <StepDone>{words(saved)}</StepDone>
        )}
      </StepPage>
    );

  const title = gt`Messages to people`;
  if (profile.state === "loading")
    return (
      <StepPage title={title}>
        <StepWaits>{gt`Reading what is set…`}</StepWaits>
      </StepPage>
    );
  if (profile.state === "failed" || profile.stale)
    return (
      <StepPage title={title}>
        <p role="status">
          {gt`What is set could not be read, so nothing can be changed here now.`}
        </p>
        <Button onClick={profile.retry}>{gt`Try again`}</Button>
      </StepPage>
    );
  const { revision } = profile.value;
  const now = approvalOf(profile.value.ownInstructions);
  if (now === null)
    return (
      <StepPage title={gt`There is nothing to do here`}>
        <p>{gt`Agents of this Environment have no such setting.`}</p>
      </StepPage>
    );

  /** Saves it and reads it again: only what is read then is called saved. */
  const change = async (required: boolean): Promise<string | null> => {
    const answer = await ask("/api/message-approval/update", {
      body: { expectedRevision: revision, required },
    }).catch(() => null);
    sayChanged();
    const { read, last } = await readAgain(profileAtom);
    const then = read ? approvalOf(last?.ownInstructions) : null;
    if (then === null) return copy.approvalUnknown;
    if (then.required === required) {
      setSaved(then);
      return null;
    }
    return answer === null
      ? copy.approvalFailed
      : messageApprovalOutcome(answer.ok, answer.value, copy).notice;
  };
  return (
    <StepPage
      title={
        now.required
          ? gt`Let agents send messages without your approval?`
          : gt`Approve messages before they are sent?`
      }
    >
      {now.required ? (
        <Confirm
          key="off"
          action={gt`Turn approval off`}
          run={() => change(false)}
        >
          <p>
            {gt`Agents of this Environment will send e-mails and messages to people for you without showing you the wording first. What is sent cannot be taken back.`}
          </p>
          <p>
            {gt`It holds for every agent here until you turn approval on again. It allows no merge, form, payment or access, and a stricter rule of the Organization comes first.`}
          </p>
          {now.buddy ? <p>{gt`The same holds for Buddy.`}</p> : null}
        </Confirm>
      ) : (
        <Confirm
          key="on"
          variant="default"
          action={gt`Turn approval on`}
          run={() => change(true)}
        >
          <p>{words(now)}</p>
          <p>
            {gt`With approval on, an agent shows you the exact wording and waits for your answer.`}
          </p>
        </Confirm>
      )}
    </StepPage>
  );
}

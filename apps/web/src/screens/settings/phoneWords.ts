import { useGT } from "gt-react";
import type { PhoneState } from "./devicesView";

/** What a phone can do here, or why it cannot be paired. */
export function usePhoneWords(): (state: PhoneState) => string {
  const gt = useGT();
  const words: Readonly<Record<PhoneState, string>> = {
    ready: gt`You control this Environment's chats from the ChatGPT app.`,
    "sign-in": gt`First sign in here with your ChatGPT account.`,
    "organization-ai": gt`The phone is not ready yet for Environments with the Organization's AI.`,
    team: gt`A Team Environment has no phone pairing.`,
    "old-codex": gt`Codex in this Environment cannot pair a phone yet. An agent in Chat can update it.`,
    restart: gt`Pairing is not available until Codex restarts.`,
    unavailable: gt`Pairing is not available now.`,
  };
  return (state) => words[state];
}

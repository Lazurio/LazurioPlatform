import { useAtomValue } from "@effect/atom-react";
import type { IntegrationsOverview } from "@lazurio/platform/integrations/model";
import { useGT } from "gt-react";
import { Alert, AlertAction, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Icon } from "~/icons/Icon";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  allowChatgptApps,
  doingAtom,
  type Outcome,
  outcomeAtom,
} from "./inPlace";

/** What came of the last thing done right here. */
export function InPlaceOutcome() {
  const gt = useGT();
  const outcome = useAtomValue(outcomeAtom);
  if (outcome === null) return null;
  const { kind, name } = outcome;
  const words: Readonly<Record<Outcome["kind"], string>> = {
    updated: gt`Updated: ${{ name }}.`,
    "update-failed": gt`The update did not succeed: ${{ name }}. What worked before works on. Try again; if it fails again, tell an agent in Chat.`,
    "setup-failed": gt`The setup did not finish: ${{ name }}. Try again; if it fails again, tell an agent in Chat.`,
    "change-failed": gt`The change could not be saved. Somebody may have changed the settings meanwhile, or the Organization decides it. Try again.`,
  };
  const good = kind === "updated";
  return (
    <Alert variant={good ? "success" : "warning"} className="mb-4">
      <Icon name={good ? "check" : "alert"} />
      <AlertDescription role="status">{words[kind]}</AlertDescription>
      <AlertAction>
        <Button
          size="sm"
          variant="ghost-muted"
          onClick={() => appAtomRegistry.set(outcomeAtom, null)}
        >
          {gt`Close`}
        </Button>
      </AlertAction>
    </Alert>
  );
}

/** Whether Codex offers the apps of a ChatGPT account, which connect past
 * this list, and who decides it (decision F42, addendum of 2026-10-27). */
export function ChatgptApps({
  reading,
}: Readonly<{ reading: IntegrationsOverview["chatgptApps"] }>) {
  const gt = useGT();
  const doing = useAtomValue(doingAtom);
  if (reading === undefined) return null;
  const { allowed, codex } = reading;
  const decided = reading.source === "organization";
  const lines = [
    decided
      ? allowed
        ? gt`The Organization allows the apps of ChatGPT here, for what is not among the integrations.`
        : gt`The apps of ChatGPT are off here: the Organization does not allow them. Agents use only what is connected in Integrations.`
      : allowed
        ? gt`The apps of ChatGPT are on here, for what is not among the integrations.`
        : gt`The apps of ChatGPT are off here. Agents use only what is connected in Integrations.`,
    !allowed && (codex === "on" || codex === "unreadable")
      ? gt`Codex still offers them to the agents. Ask an agent in Chat to put it right.`
      : !allowed && codex === "off" && reading.exceptions > 0
        ? gt`Some of them stay on in Codex, whose own settings turn them on by name.`
        : null,
  ];
  return (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3.5 text-muted-foreground text-xs leading-4.5">
      <p className="min-w-0 flex-[1_1_16rem] text-pretty">
        {lines.filter((line) => line !== null).join(" ")}
      </p>
      {decided ? null : (
        <Button
          size="sm"
          variant="ghost-muted"
          disabled={doing !== null}
          aria-description={gt`The apps of ChatGPT`}
          onClick={() => void allowChatgptApps(!allowed)}
        >
          {allowed ? gt`Turn off` : gt`Turn on`}
        </Button>
      )}
    </div>
  );
}

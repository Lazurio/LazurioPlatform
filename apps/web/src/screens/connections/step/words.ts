import { lastingRefusal } from "@lazurio/platform/integrations/provider-refusal";
import { providerAnswer } from "@lazurio/platform/launchpad/integrations-view";
import { useGT } from "gt-react";
import type { Ending } from "./stepView";

/** How a sign-in ended without a connection, the same on the step page and
 * in Chat. */
export function useEndingWords(): (how: Ending, name: string) => string {
  const gt = useGT();
  return (how, name) => {
    switch (how) {
      case "denied":
        return gt`${{ name }} is not connected: you did not allow the access.`;
      case "failed":
        return gt`${{ name }} is not connected: the sign-in was not finished.`;
      case "expired":
        return gt`${{ name }} is not connected: the sign-in expired before it was finished.`;
      case "cancelled":
        return gt`This sign-in no longer runs. It was cancelled, or a newer one of ${{ name }} replaced it.`;
      case "mfa":
        return gt`Microsoft wants a further verification for ${{ name }}. Sign in again in the Environment browser: Microsoft leads you through it there, or through setting it up first.`;
      case "mfa-here":
        return gt`Microsoft wants a further verification for ${{ name }}, which the sign-in did not finish. Sign in again.`;
    }
  };
}

/** Why a connection did not start and whether trying again may help. */
export function useRefusalWords(): (
  reason: string,
  name: string,
  provider: unknown,
) => Readonly<{ text: string; again: boolean }> {
  const gt = useGT();
  const retry = (text: string) => ({ text, again: true });
  const final = (text: string) => ({ text, again: false });
  return (reason, name, provider) => {
    switch (reason) {
      case "executor-unavailable":
        return retry(
          gt`${{ name }} cannot be connected now: Executor, which makes direct connections in this Environment, does not run. Try again in a moment.`,
        );
      case "registration-refused": {
        const answer = providerAnswer(provider);
        const said = lastingRefusal(provider)
          ? final(
              gt`The sign-in service of ${{ name }} refused Lazurio, so it cannot be connected directly and trying again will not help. Ask an agent in Chat to find another way.`,
            )
          : retry(
              gt`The sign-in service of ${{ name }} did not accept Lazurio this time. Try again in a moment; if it fails again, tell an agent in Chat.`,
            );
        return answer === null
          ? said
          : {
              ...said,
              text: `${said.text} ${gt`The service answered: ${{ answer }}.`}`,
            };
      }
      case "composio-organization":
        return retry(
          gt`Composio does not work in the organization of this Environment now, so nothing connects through it.`,
        );
      case "composio-signed-out":
        return retry(gt`Composio is not signed in in this Environment.`);
      case "browser-unavailable":
        return retry(
          gt`This sign-in needs the Environment browser, which does not answer now. Try again in a moment.`,
        );
      case "integration-conflict":
        return final(
          gt`Executor has another server under the name of ${{ name }}. Remove it from your own MCP servers in Chat and connect the app again.`,
        );
      case "still-failing":
        return retry(
          gt`It still does not work: ${{ name }} does not accept this account. Try again later, or disconnect the account in Chat.`,
        );
      case "account-unknown":
        return final(
          gt`This account is no longer among the connections of this Environment.`,
        );
      case "app-unknown":
      case "path-unavailable":
        return final(gt`${{ name }} cannot be connected here now.`);
      default:
        return retry(gt`The connection could not be started.`);
    }
  };
}

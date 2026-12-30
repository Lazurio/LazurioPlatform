import {
  disconnectFailure,
  disconnectText,
  parseApplications,
  parseIntegrations,
} from "@lazurio/platform/launchpad/integrations-view";
import { useGT } from "gt-react";
import { type ReactNode, useEffect, useState } from "react";
import { StepDone, StepPage, StepWaits } from "~/components/StepPage";
import { Button } from "~/components/ui/button";
import { askLaunchpad, sayChanged } from "~/host/launchpad";
import { ask } from "./attempts";
import { Confirm } from "./Confirm";
import { kind, useCopy } from "./copy";
import type { StepPlace } from "./stepView";

type Account = Readonly<{
  /** What the account belongs to. */
  name: string;
  account: string | null;
  /** What disconnecting it does. */
  text: string;
  /** Does it; why it did not. */
  run: () => Promise<string | null>;
}>;

/** Disconnects one account of an app, or of an Application. */
export function LeaveStep({
  place,
  label,
  mark,
}: Readonly<{
  place: Extract<StepPlace, { kind: "leave" | "application-leave" }>;
  /** The app's name; null for an Application, whose own is read. */
  label: string | null;
  mark: (name: string) => ReactNode;
}>) {
  const gt = useGT();
  const copy = useCopy();
  const [found, setFound] = useState<Account | "reading" | "unread" | "gone">(
    "reading",
  );
  const [turn, setTurn] = useState(0);
  const [done, setDone] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: each turn reads again
  useEffect(() => {
    let over = false;
    const find = async (): Promise<Account | "unread" | "gone"> => {
      if (place.kind === "application-leave") {
        const { id } = place;
        const read = parseApplications(
          await ask("/api/integrations/applications", { action: "list" }),
        );
        if (read === null) return "unread";
        const app = read.find((each) => each.id === id);
        const account = app?.accounts.find((each) => each.id === place.account);
        if (app === undefined || account === undefined) return "gone";
        return {
          name: app.name,
          account: account.name,
          text: copy.integrationApplicationRemoveText,
          run: async () => {
            const answer = (await ask("/api/integrations/applications", {
              action: "remove",
              id,
              account: account.id,
              confirm: true,
            })) as Readonly<{ kind?: unknown }> | null;
            return answer?.kind === "removed"
              ? null
              : copy.integrationApplicationUnverified;
          },
        };
      }
      const { app: id, path, account: selector } = place;
      const response = await askLaunchpad("/api/integrations");
      const overview = parseIntegrations(await response.json());
      if (overview === null) return "unread";
      const app = overview.apps.find((each) => each.id === id);
      const account = app?.accounts.find(
        (each) => each.path === path && each.selector === selector,
      );
      if (app === undefined || account === undefined)
        // A source that was not read does not say that the account is gone.
        return overview.sources[path === "direct" ? "executor" : "composio"] ===
          "ok"
          ? "gone"
          : "unread";
      const name = label ?? app.name;
      return {
        name,
        account: account.label,
        text: disconnectText({ ...app, name }, account, copy),
        run: async () =>
          disconnectFailure(
            await ask(
              "/api/integrations/disconnect",
              { app: id, path, account: selector, confirm: true },
              AbortSignal.timeout(120_000),
            ),
            overview,
            copy,
            kind === "team",
          ),
      };
    };
    setFound("reading");
    void find().then(
      (next) => {
        if (!over) setFound(next);
      },
      () => {
        if (!over) setFound("unread");
      },
    );
    return () => {
      over = true;
    };
  }, [turn]);

  const known = typeof found === "object" ? found : null;
  const name = known?.name ?? label ?? gt`Application`;
  return (
    <StepPage
      title={
        done ? gt`The account is disconnected` : gt`Disconnect ${{ name }}?`
      }
      mark={mark(name)}
    >
      {done ? (
        <StepDone>
          {gt`Agents no longer work with this account of ${{ name }}.`}
        </StepDone>
      ) : known !== null ? (
        <Confirm
          action={gt`Disconnect`}
          run={async () => {
            const why = await known.run().finally(sayChanged);
            if (why === null) setDone(true);
            return why;
          }}
        >
          <p className="wrap-anywhere">
            {gt`Account: ${{ account: known.account ?? gt`without a name` }}`}
          </p>
          <p>{known.text}</p>
        </Confirm>
      ) : found === "reading" ? (
        <StepWaits>{gt`Reading the connections…`}</StepWaits>
      ) : found === "gone" ? (
        <p role="status">
          {gt`This account is no longer among the connections of this Environment.`}
        </p>
      ) : (
        <>
          <p role="status">{gt`The connections could not be read.`}</p>
          <Button onClick={() => setTurn(turn + 1)}>{gt`Try again`}</Button>
        </>
      )}
    </StepPage>
  );
}

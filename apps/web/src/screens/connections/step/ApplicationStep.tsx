import type { ApplicationCard } from "@lazurio/platform/integrations/applications";
import { parseApplications } from "@lazurio/platform/launchpad/integrations-view";
import { useGT } from "gt-react";
import { type ReactNode, useEffect, useState } from "react";
import { StepPage, StepWaits } from "~/components/StepPage";
import { Button } from "~/components/ui/button";
import { ask, cancelAttempt } from "./attempts";
import { kind, useCopy } from "./copy";
import { SignIn } from "./SignIn";
import type { SignInPlace } from "./stepView";

/** Connects the agents to an Application of the Organization: the person
 * signs in to it with their Lazurio account. */
export function ApplicationStep({
  place,
  mark,
}: Readonly<{
  place: Extract<SignInPlace, { kind: "application" }>;
  mark: (name: string) => ReactNode;
}>) {
  const gt = useGT();
  const copy = useCopy();
  const [found, setFound] = useState<
    ApplicationCard | "reading" | "unread" | "gone"
  >("reading");
  const [turn, setTurn] = useState(0);
  const [agreed, setAgreed] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: each turn reads again
  useEffect(() => {
    let over = false;
    setFound("reading");
    void ask("/api/integrations/applications", { action: "list" }).then(
      (value) => {
        if (over) return;
        const read = parseApplications(value);
        setFound(
          read === null
            ? "unread"
            : (read.find((each) => each.id === place.id) ?? "gone"),
        );
      },
      () => {
        if (!over) setFound("unread");
      },
    );
    return () => {
      over = true;
    };
  }, [turn]);

  const app = typeof found === "object" ? found : null;
  const name = app?.name ?? gt`Application`;
  const again = (
    <Button onClick={() => setTurn(turn + 1)}>{gt`Try again`}</Button>
  );
  if (app !== null && app.state !== "pending" && (agreed || kind !== "team")) {
    // Once all its sign-ins expired, one of them is signed in again.
    const expired = app.accounts.filter(({ state }) => state === "expired");
    const account =
      expired.find(({ id }) => id === place.account) ??
      (app.state === "expired" ? expired[0] : undefined);
    return (
      <SignIn
        place={{ ...place, account: account?.id ?? null }}
        label={name}
        mark={mark(name)}
      />
    );
  }
  return (
    <StepPage title={gt`Connect ${{ name }}`} mark={mark(name)}>
      {found === "reading" ? (
        <StepWaits>{gt`Checking ${{ name }}…`}</StepWaits>
      ) : found === "unread" ? (
        <>
          <p role="status">
            {gt`Which Applications of the Organization you may use could not be verified.`}
          </p>
          {again}
        </>
      ) : app === null ? (
        <p role="status">
          {gt`This Application is not among those you may use here.`}
        </p>
      ) : app.state === "pending" ? (
        <>
          <p role="status">
            {gt`A sign-in to ${{ name }} waits to be finished, here or with somebody else in this Environment.`}
          </p>
          {app.session === undefined ? (
            again
          ) : (
            <Button
              onClick={async () => {
                await cancelAttempt(app.session as string);
                setTurn(turn + 1);
              }}
            >
              {gt`Cancel it and start again`}
            </Button>
          )}
        </>
      ) : (
        <>
          <p>{copy.integrationApplicationTeam}</p>
          <Button onClick={() => setAgreed(true)}>{gt`Continue`}</Button>
        </>
      )}
    </StepPage>
  );
}

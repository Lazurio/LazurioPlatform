import type { ConnectionsOverview } from "@lazurio/platform/connections/pairing";
import {
  createPairingFlow,
  type PairingView,
} from "@lazurio/platform/launchpad/connections-flow";
import {
  offersRestart,
  offersSignIn,
  pairingRefusal,
  parseConnectionsOverview,
  remaining,
} from "@lazurio/platform/launchpad/connections-view";
import { pollWhileVisible } from "@lazurio/platform/launchpad/visible-poll";
import { useGT } from "gt-react";
import { useEffect, useRef, useState } from "react";
import { StepDone, StepPage, StepWaits } from "~/components/StepPage";
import { Button } from "~/components/ui/button";
import { sayChanged } from "~/host/launchpad";
import { Confirm } from "../../connections/step/Confirm";
import { useCopy } from "../../connections/step/copy";
import { DeviceCode } from "../../connections/step/DeviceCode";
import { phonesAtom } from "../devicesAtoms";
import { phoneState } from "../devicesView";
import { useLanguage } from "../environmentAtoms";
import { usePhoneWords } from "../phoneWords";
import { ask, useReading } from "../readings";
import { StepReading } from "./StepReading";
import { stepHref } from "./stepView";

/** Pairs a phone with this Environment. A code is made as soon as the page
 * is open; where none can be made, it says why and what can be done here. */
export function PhoneStep() {
  const copy = useCopy();
  const gt = useGT();
  const words = usePhoneWords();
  const phones = useReading(phonesAtom);
  // Newer than the reading: what a refused code or a restart answered.
  const [said, setSaid] = useState<ConnectionsOverview | null>(null);
  // A code shown stays, whatever is read meanwhile.
  const [pairing, setPairing] = useState(false);
  const overview =
    said ?? (phones.state === "read" && !phones.stale ? phones.value : null);
  if (!pairing && overview?.state === "ready") setPairing(true);

  if (pairing)
    return (
      <Pairing
        cannot={(overview) => {
          setSaid(overview);
          setPairing(false);
        }}
      />
    );
  if (overview === null)
    return (
      <StepReading
        title={copy.phonePair}
        reading={
          phones.state === "read"
            ? { state: "failed", retry: phones.retry }
            : phones
        }
      />
    );
  if (offersRestart(overview))
    return (
      <StepPage title={gt`Restart Codex?`}>
        <Confirm
          action={copy.phoneRestart}
          unanswered={gt`Lazurio did not answer, so what came of it is not known. Check Settings in Chat before you try again.`}
          run={async () => {
            const { ok, value } = await ask("/api/connections/restart", {
              body: { confirm: true },
            });
            const now = parseConnectionsOverview(
              ok
                ? value
                : (value as Readonly<{ overview?: unknown }> | null)?.overview,
            );
            sayChanged();
            if (now !== null) setSaid(now);
            return ok && now !== null ? null : copy.phoneFailed;
          }}
        >
          <p>{gt`Codex has to restart before a phone can be paired. That ends the chats running in Codex now.`}</p>
        </Confirm>
      </StepPage>
    );
  return (
    <StepPage title={copy.phonePair}>
      <p>{words(phoneState(overview))}</p>
      {offersSignIn(overview) ? (
        <Button render={<a href={stepHref("ai")} />}>{copy.phoneSignIn}</Button>
      ) : (
        <Button
          variant="outline"
          onClick={() => {
            setSaid(null);
            phones.state === "read" && phones.retry();
          }}
        >
          {gt`Check again`}
        </Button>
      )}
    </StepPage>
  );
}

function Pairing({
  cannot,
}: Readonly<{
  /** No phone can be paired now, as the answer says. */
  cannot: (overview: ConnectionsOverview) => void;
}>) {
  const gt = useGT();
  const copy = useCopy();
  const locale = useLanguage();
  const [view, setView] = useState<PairingView>({ kind: "loading" });
  const [left, setLeft] = useState("");
  const flow = useRef<ReturnType<typeof createPairingFlow>>(null);
  useEffect(() => {
    const pairing = createPairingFlow({
      post: (path, body) => ask(path, { body }),
      poll: pollWhileVisible,
      show: setView,
    });
    flow.current = pairing;
    void pairing.start();
    return () => pairing.close();
  }, []);
  useEffect(() => {
    if (view.kind === "paired") sayChanged();
    if (view.kind === "refused" && view.overview !== null)
      if (view.overview.state !== "ready") cannot(view.overview);
    if (view.kind !== "code") return;
    const count = () => {
      setLeft(remaining(flow.current?.expiresAt() ?? 0, Date.now()));
      flow.current?.tick();
    };
    count();
    const timer = setInterval(count, 1_000);
    return () => clearInterval(timer);
  }, [view, cannot]);

  const again = (
    <Button onClick={() => void flow.current?.start()}>
      {copy.phoneNewCode}
    </Button>
  );
  switch (view.kind) {
    case "loading":
      return (
        <StepPage title={copy.phonePair}>
          <StepWaits>{gt`Making a code…`}</StepWaits>
        </StepPage>
      );
    case "code":
      return (
        <StepPage title={copy.phonePair}>
          <p>{copy.phoneHint}</p>
          <img
            src={view.qrSource}
            alt={copy.phoneQrAlt}
            className="size-60 rounded-lg border"
          />
          {view.manualCode === null ? null : (
            <DeviceCode code={view.manualCode}>{null}</DeviceCode>
          )}
          <p className="text-muted-foreground">
            {copy.phoneCountdown.replace("{time}", left)}
          </p>
          <p className="text-muted-foreground">{copy.phoneNeeds}</p>
        </StepPage>
      );
    case "expired":
      return (
        <StepPage title={gt`The code expired`}>
          <p>{gt`No phone was paired. Make a new code and scan it.`}</p>
          {again}
        </StepPage>
      );
    case "refused":
      return (
        <StepPage title={copy.phonePair}>
          <p role="status">{pairingRefusal(view, copy, locale)}</p>
          {again}
        </StepPage>
      );
    case "paired":
      return (
        <StepPage title={copy.phonePaired}>
          <StepDone>
            {gt`You control this Environment's chats from the ChatGPT app.`}
          </StepDone>
        </StepPage>
      );
  }
}

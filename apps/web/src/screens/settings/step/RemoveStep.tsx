import {
  deviceName,
  parseConnectionsOverview,
} from "@lazurio/platform/launchpad/connections-view";
import {
  deviceRemoved,
  removeRefusal,
} from "@lazurio/platform/launchpad/ssh-view";
import { useGT } from "gt-react";
import { type ReactNode, useState } from "react";
import { StepDone, StepPage } from "~/components/StepPage";
import { sayChanged } from "~/host/launchpad";
import { Confirm } from "../../connections/step/Confirm";
import { useCopy } from "../../connections/step/copy";
import { computersAtom, keysAtom, phonesAtom } from "../devicesAtoms";
import {
  type Answer,
  ask,
  type Reading,
  useReading,
  viewed,
} from "../readings";
import { StepReading } from "./StepReading";

/** What came of a removal: what it says once done, or why it did not. */
type Outcome = Readonly<{ done: string } | { failed: string }>;

/** Takes one device its way in, named as the Launchpad reads it now. */
function Removal({
  reading,
  action,
  children,
  run,
}: Readonly<{
  /** The device's name; null where it is not there. */
  reading: Reading<string | null>;
  action: string;
  children: ReactNode;
  run: () => Promise<Outcome>;
}>) {
  const gt = useGT();
  const [done, setDone] = useState<string | null>(null);
  if (done !== null)
    return (
      <StepPage title={gt`Removed`}>
        <StepDone>{done}</StepDone>
      </StepPage>
    );
  if (reading.state !== "read")
    return <StepReading title={gt`Remove a device`} reading={reading} />;
  const { value: name, retry } = reading;
  if (name === null)
    return (
      <StepPage title={gt`There is nothing to remove`}>
        <p>{gt`This device is not here any more. You can close this tab and go back to Chat.`}</p>
      </StepPage>
    );
  return (
    <StepPage title={gt`Remove ${{ name }}?`}>
      <Confirm
        action={action}
        unanswered={gt`Lazurio did not answer, so what came of it is not known. Check Settings in Chat before you try again.`}
        run={async () => {
          try {
            const outcome = await run();
            if ("failed" in outcome) return outcome.failed;
            setDone(outcome.done);
            return null;
          } finally {
            sayChanged();
            retry();
          }
        }}
      >
        {children}
      </Confirm>
    </StepPage>
  );
}

const reasonOf = ({ value }: Answer): unknown =>
  (value as Readonly<{ reason?: unknown }> | null)?.reason;

export function PhoneRemoval({ id }: Readonly<{ id: string }>) {
  const gt = useGT();
  const copy = useCopy();
  const phones = viewed(useReading(phonesAtom), ({ devices }) => {
    const device = devices.find((each) => each.clientId === id);
    return device === undefined ? null : deviceName(device);
  });
  return (
    <Removal
      reading={phones}
      action={copy.phoneRemove}
      run={async () => {
        const { ok, value } = await ask("/api/connections/revoke", {
          body: { clientId: id },
        });
        return ok && parseConnectionsOverview(value) !== null
          ? { done: copy.phoneRemoved }
          : { failed: copy.phoneFailed };
      }}
    >
      <p>{gt`This phone will no longer control the chats of this Environment. To control them again, it has to be paired again.`}</p>
    </Removal>
  );
}

export function KeyRemoval({ fingerprint }: Readonly<{ fingerprint: string }>) {
  const gt = useGT();
  const copy = useCopy();
  const keys = viewed(useReading(keysAtom), ({ keys }) => {
    const key = keys?.find((each) => each.fingerprint === fingerprint);
    return key?.origin === "launchpad" ? key.device : null;
  });
  return (
    <Removal
      reading={keys}
      action={gt`Remove the device`}
      run={async () => {
        const answer = await ask("/api/ssh/remove", { body: { fingerprint } });
        const done = deviceRemoved(answer.ok, answer.value, fingerprint, copy);
        return done === null
          ? { failed: removeRefusal(reasonOf(answer), copy) }
          : { done };
      }}
    >
      <p>{gt`Its key will no longer sign in to this Environment over SSH.`}</p>
      <p className="wrap-anywhere font-mono text-muted-foreground text-xs leading-4.5">
        {fingerprint}
      </p>
    </Removal>
  );
}

export function ComputerRemoval({ id }: Readonly<{ id: string }>) {
  const gt = useGT();
  const copy = useCopy();
  const computers = viewed(
    useReading(computersAtom),
    ({ computers }) =>
      computers?.find((each) => each.deviceId === id)?.name ?? null,
  );
  return (
    <Removal
      reading={computers}
      action={copy.computersRemoveYes}
      run={async () => {
        const { ok } = await ask("/api/computers/remove", {
          body: { deviceId: id },
        });
        return ok
          ? {
              done: gt`Agents of this Environment do not have the computer any more.`,
            }
          : { failed: copy.computersRemoveFailed };
      }}
    >
      <p>{gt`Agents of this Environment will not be able to work in its apps. An open connection ends within about 15 seconds.`}</p>
      <p>{gt`The computer can connect again as long as it is an approved device in the network of your Organization and control is turned on in its Lazurio App. Only removing the device from that network stops it for good.`}</p>
    </Removal>
  );
}

import { useAtomValue } from "@effect/atom-react";
import type { ComputerItem } from "@lazurio/platform/launchpad/computers-panel";
import {
  deviceDetail,
  deviceName,
} from "@lazurio/platform/launchpad/connections-view";
import { keyGroups } from "@lazurio/platform/launchpad/ssh-view";
import type { ListedKey } from "@lazurio/platform/ssh-access/keys";
import { useGT } from "gt-react";
import { OwnTab } from "~/components/OwnTab";
import {
  SettingsRow,
  SettingsSection,
} from "~/components/settings/settingsLayout";
import { Button } from "~/components/ui/button";
import { compose, composeAtom } from "~/host/host";
import { computersAtom, keysAtom, phonesAtom } from "./devicesAtoms";
import {
  type ComputerState,
  computerState,
  type PhoneState,
  phoneState,
} from "./devicesView";
import { useLanguage } from "./environmentAtoms";
import { usePhoneWords } from "./phoneWords";
import { ReadingRow } from "./ReadingRow";
import { useReading } from "./readings";
import { stepHref } from "./step/stepView";

/** What controls this Environment from outside. Pairing, adding a key and
 * every removal is a step in a tab of its own. */
export function DevicesSection() {
  return (
    <>
      <Control />
      <Keys />
      <Computers />
    </>
  );
}

function useMoment() {
  const locale = useLanguage();
  const format = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (time: number | string) => format.format(new Date(time));
}

function Control() {
  const gt = useGT();
  const phones = useReading(phonesAtom);
  const moment = useMoment();
  const words = usePhoneWords();
  const composes = useAtomValue(composeAtom);
  const steps: Readonly<
    Partial<Record<PhoneState, Readonly<{ name: string; href: string }>>>
  > = {
    ready: { name: gt`Pair a phone`, href: stepHref("phone") },
    "sign-in": { name: gt`Sign in`, href: stepHref("ai") },
    restart: { name: gt`Restart Codex`, href: stepHref("phone") },
  };
  return (
    <SettingsSection title={gt`Control this Environment`}>
      <ReadingRow title={gt`Phone`} reading={phones}>
        {(overview) => {
          const state = phoneState(overview);
          const step = steps[state];
          return (
            <>
              <SettingsRow
                title={gt`Phone`}
                description={words(state)}
                control={
                  step !== undefined ? (
                    <OwnTab size="sm" href={step.href}>
                      {step.name}
                    </OwnTab>
                  ) : state === "old-codex" && composes ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        compose(
                          gt`Codex in this Environment cannot pair my phone yet. Find out whether there is a newer version, tell me what it changes and update it once I agree.`,
                        )
                      }
                    >
                      {gt`Ask an agent`}
                    </Button>
                  ) : undefined
                }
              />
              {overview.devices.map((device) => (
                <SettingsRow
                  key={device.clientId}
                  title={deviceName(device)}
                  description={[
                    gt`Paired phone`,
                    deviceDetail(device),
                    device.lastSeenAt === null
                      ? ""
                      : gt`last seen ${moment(device.lastSeenAt)}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  control={
                    <OwnTab
                      size="sm"
                      variant="ghost"
                      href={stepHref("phone-remove", device.clientId)}
                    >
                      {gt`Remove`}
                      <span className="sr-only">{deviceName(device)}</span>
                    </OwnTab>
                  }
                />
              ))}
            </>
          );
        }}
      </ReadingRow>
      <SettingsRow
        title={gt`Computer`}
        description={gt`You control this Environment from ChatGPT Desktop on your computer.`}
        control={
          <OwnTab size="sm" href={stepHref("computer")}>
            {gt`Connect a computer`}
          </OwnTab>
        }
      />
    </SettingsSection>
  );
}

function Keys() {
  const gt = useGT();
  const ssh = useReading(keysAtom);
  const problems: Readonly<Record<string, string>> = {
    "ssh-directory-unsafe": gt`~/.ssh in this Environment is not an ordinary folder, so Lazurio does not change it.`,
    "authorized-keys-symlink": gt`~/.ssh/authorized_keys is a link, so Lazurio does not change it.`,
    "authorized-keys-not-file": gt`~/.ssh/authorized_keys is not an ordinary file, so Lazurio does not change it.`,
    "authorized-keys-foreign-owner": gt`~/.ssh/authorized_keys belongs to another account, so Lazurio does not change it.`,
    "authorized-keys-too-large": gt`~/.ssh/authorized_keys is larger than 1 MB, so Lazurio does not change it.`,
  };
  return (
    <SettingsSection
      title={gt`Your devices (SSH)`}
      headerAction={
        ssh.state === "read" && ssh.value.supported ? (
          <OwnTab size="sm" href={stepHref("key")}>
            {gt`Add a device`}
          </OwnTab>
        ) : undefined
      }
    >
      <ReadingRow title={gt`Your devices (SSH)`} reading={ssh}>
        {({ supported, keys, problem }) => {
          if (!supported)
            return (
              <SettingsRow
                title={gt`Not available here`}
                description={gt`SSH from your devices is available in Environments with Linux and macOS.`}
              />
            );
          if (keys === null)
            return (
              <SettingsRow
                title={gt`The devices could not be read`}
                description={
                  problem === null ? undefined : (problems[problem] ?? problem)
                }
              />
            );
          const { devices, outside } = keyGroups(keys);
          return (
            <>
              {devices.length === 0 ? (
                <SettingsRow
                  title={gt`No device yet`}
                  description={gt`A device you add signs in to this Environment with its key.`}
                />
              ) : null}
              {[...devices, ...outside].map((key, index) => (
                <Key
                  // biome-ignore lint/suspicious/noArrayIndexKey: a line outside Lazurio may have no name and no fingerprint
                  key={index}
                  value={key}
                />
              ))}
            </>
          );
        }}
      </ReadingRow>
    </SettingsSection>
  );
}

function Key({ value }: Readonly<{ value: ListedKey }>) {
  const gt = useGT();
  const locale = useLanguage();
  const print = [value.type, value.fingerprint].filter(Boolean).join(" · ");
  if (value.origin === "outside")
    return (
      <SettingsRow
        title={
          value.fingerprint === null
            ? gt`A line Lazurio does not understand`
            : (value.comment ?? gt`A key without a name`)
        }
        description={[gt`Added outside Lazurio`, print]
          .filter(Boolean)
          .join(" · ")}
      />
    );
  // A day without a time: read in the zone it was written in.
  const day = new Date(`${value.added}T00:00:00Z`);
  const added = Number.isNaN(day.getTime())
    ? value.added
    : new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(day);
  return (
    <SettingsRow
      title={value.device}
      description={[
        value.addedBy === "local"
          ? gt`Added ${added} without a Lazurio account`
          : gt`Added ${added} by ${value.addedBy}`,
        print,
      ].join(" · ")}
      control={
        <OwnTab
          size="sm"
          variant="ghost"
          href={stepHref("key-remove", value.fingerprint)}
        >
          {gt`Remove`}
          <span className="sr-only">{value.device}</span>
        </OwnTab>
      }
    />
  );
}

function Computers() {
  const gt = useGT();
  const reading = useReading(computersAtom);
  // Where the Environment does not use them there is no such part.
  if (reading.state === "read" && reading.value.computers === null) return null;
  return (
    <SettingsSection
      title={gt`Computers for agents`}
      description={gt`Agents can work in the apps on your computer once you allow it in the Lazurio App on that computer.`}
    >
      <ReadingRow title={gt`Computers for agents`} reading={reading}>
        {({ computers }) =>
          computers === null || computers.length === 0 ? (
            <SettingsRow
              title={gt`No computer is connected`}
              description={gt`On an approved computer with macOS or Windows open Agent Desktop in the Lazurio App and turn on control for this Environment.`}
            />
          ) : (
            computers.map((computer) => (
              <Computer key={computer.deviceId} computer={computer} />
            ))
          )
        }
      </ReadingRow>
    </SettingsSection>
  );
}

function Computer({ computer }: Readonly<{ computer: ComputerItem }>) {
  const gt = useGT();
  const moment = useMoment();
  const states: Readonly<Record<ComputerState, string>> = {
    connected: gt`Connected`,
    updating: gt`Updating, back in about a minute`,
    disconnected: gt`Disconnected`,
  };
  const systems = { macos: "macOS", windows: "Windows" };
  return (
    <SettingsRow
      title={computer.name}
      description={[
        states[computerState(computer)],
        computer.os === null ? "" : systems[computer.os],
        computer.lastActivity === null
          ? gt`no activity yet`
          : gt`last activity ${moment(computer.lastActivity)}`,
        computer.agents === "missing"
          ? gt`agents do not have it in Executor yet`
          : "",
      ]
        .filter(Boolean)
        .join(" · ")}
      control={
        <OwnTab
          size="sm"
          variant="ghost"
          href={stepHref("computer-remove", computer.deviceId)}
        >
          {gt`Remove`}
          <span className="sr-only">{computer.name}</span>
        </OwnTab>
      }
    />
  );
}

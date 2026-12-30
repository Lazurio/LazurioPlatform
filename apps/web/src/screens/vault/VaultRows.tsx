import type { VaultPageView } from "@lazurio/platform/launchpad/vault-page-view";
import { needTitle } from "@lazurio/platform/launchpad/vault-requests-view";
import { useGT } from "gt-react";
import { OwnTab } from "~/components/OwnTab";
import {
  SettingsRow,
  SettingsSection,
} from "~/components/settings/settingsLayout";
import { ReadingRow } from "../settings/ReadingRow";
import { useReading } from "../settings/readings";
import { vaultStepHref } from "./step/stepView";
import { requestsAtom } from "./vaultAtoms";

/** The state of the vault and what the person can do with it. The vault
 * itself opens at its own address, and everything that connects, invites or
 * takes a value is a step in a tab of its own. */
export function VaultRows({ view }: Readonly<{ view: VaultPageView }>) {
  const gt = useGT();
  const { note, row, hint, actions, connect, invite, disconnect } = view;
  return (
    <>
      {note === null ? null : (
        <SettingsRow title={gt`Vault`} description={note} />
      )}
      {row === null ? null : (
        <SettingsRow
          title={row.title}
          description={row.line}
          status={hint}
          control={
            actions.length === 0 ? undefined : (
              // More than one does not fit beside another on a phone.
              <div className="flex min-w-0 flex-wrap gap-2">
                {actions.map(({ control, label, href }) => (
                  <OwnTab key={control} size="sm" href={href}>
                    {label}
                  </OwnTab>
                ))}
              </div>
            )
          }
        />
      )}
      {connect === null ? null : (
        <SettingsRow
          title={gt`Connect your Bitwarden`}
          description={
            connect.endsPilot
              ? gt`Agents use the network's old vault for now. Once you connect your Bitwarden they use the new one; what stays in the old one is yours to move.`
              : gt`Agents then use the passwords you make available to them. They get an account of their own and do not see into yours.`
          }
          control={
            <OwnTab size="sm" href={vaultStepHref({ kind: "connect" })}>
              {gt`Connect`}
            </OwnTab>
          }
        />
      )}
      {invite ? (
        <SettingsRow
          title={gt`Do you want to see the agents' passwords in your Bitwarden too?`}
          description={gt`Bitwarden sends you an invitation.`}
          control={
            <OwnTab size="sm" href={vaultStepHref({ kind: "invite" })}>
              {gt`Invite me`}
            </OwnTab>
          }
        />
      ) : null}
      {disconnect ? (
        <SettingsRow
          title={gt`Disconnect Bitwarden`}
          description={gt`The vault and the passwords in Bitwarden stay.`}
          control={
            <OwnTab
              size="sm"
              variant="ghost"
              href={vaultStepHref({ kind: "disconnect" })}
            >
              {gt`Disconnect`}
            </OwnTab>
          }
        />
      ) : null}
    </>
  );
}

/** What agents wait for; nothing where nothing waits, but never where that
 * is not known. */
export function VaultRequests() {
  const gt = useGT();
  const reading = useReading(requestsAtom);
  if (reading.state === "loading") return null;
  if (reading.state === "read" && !reading.stale && reading.value.length === 0)
    return null;
  return (
    <SettingsSection
      title={gt`Requests of agents`}
      description={gt`What you fill in is saved straight to the vault. The conversation does not see it.`}
    >
      <ReadingRow title={gt`Requests of agents`} reading={reading}>
        {(requests) =>
          requests.map((request) => (
            <SettingsRow
              key={request.id}
              title={needTitle(request.need)}
              description={request.why}
              control={
                <OwnTab
                  size="sm"
                  href={vaultStepHref({ kind: "request", id: request.id })}
                >
                  {gt`Fill in`}
                </OwnTab>
              }
            />
          ))
        }
      </ReadingRow>
    </SettingsSection>
  );
}

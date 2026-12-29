import { useGT } from "gt-react";
import { SettingsSection } from "~/components/settings/settingsLayout";
import { BitwardenGuide } from "../vault/BitwardenGuide";
import { useVault } from "../vault/useVault";
import { VaultRequests, VaultRows } from "../vault/VaultRows";
import { ReadingRow } from "./ReadingRow";

/** The Environment's vault: its state, the way in and what agents
 * ask for. */
export function VaultSection() {
  const gt = useGT();
  const vault = useVault();
  const guide = vault.state === "read" ? vault.value.guide : null;
  return (
    <>
      <SettingsSection title={gt`Passwords and keys for agents`}>
        <ReadingRow title={gt`Vault`} reading={vault}>
          {(view) => <VaultRows view={view} />}
        </ReadingRow>
      </SettingsSection>
      <VaultRequests />
      {guide === null ? null : <BitwardenGuide guide={guide} />}
    </>
  );
}

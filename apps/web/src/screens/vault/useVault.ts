import { part, plural, useGT } from "gt-react";
import { type Reading, useReading } from "../settings/readings";
import { vaultAtom } from "./vaultAtoms";
import { type VaultWords, vaultView } from "./vaultView";

/** The vault as its page and its section of Settings show it. */
export function useVault(): Reading<ReturnType<typeof vaultView>> {
  const reading = useReading(vaultAtom);
  const status = reading.state === "read" ? reading.value.model.status : null;
  const words = useVaultWords(
    status?.state === "connected" ? (status.items ?? 0) : 0,
  );
  if (reading.state !== "read") return reading;
  const { model, person } = reading.value;
  return {
    state: "read",
    retry: reading.retry,
    value: vaultView(model, person, words),
  };
}

function useVaultWords(items: number): VaultWords {
  const gt = useGT();
  // The rules choose by the number; the translation has its forms already.
  const count = gt`${plural({ items }, { one: part`${{ items }} item`, other: part`${{ items }} items` })}`;
  return {
    vaultPageTitle: gt`Vault`,
    vaultPageWorkstation: gt`There is no vault on this computer.`,
    vaultPageNoVault: gt`This Environment has no vault yet. An Admin of the Organization sets it up and you will then find it here.`,
    vaultPagePublic: gt`This Organization is a public demonstration and real passwords do not belong in it, so it has no vault on purpose.`,
    vaultPageConnected: gt`Your Bitwarden is connected.`,
    vaultPageInvitationPending: gt`Accept the invitation Bitwarden sent you by e-mail.`,
    vaultPageInvitationAccepted: gt`The invitation is accepted. It is completed on your next visit.`,
    vaultPageMemberRevoked: gt`Your access to the vault was removed in Bitwarden.`,
    vaultPageRevokedPersonal: gt`Bitwarden no longer accepts the vault. Disconnect it and connect it again.`,
    vaultPageFreeLimit: gt`The account for agents is already used elsewhere. Disconnect it and connect a new one.`,
    vaultPageAccountMissing: gt`The account for agents is missing here. Disconnect Bitwarden and connect it again.`,
    vaultPageConnectionUnreadable: gt`The connection of Bitwarden cannot be read. Disconnect it and connect it again.`,
    vaultPageAgentsOnly: gt`Only the agents of this Environment use this vault.`,
    vaultPageCreating: gt`The vault is being created.`,
    vaultPageUnreachable: gt`The vault does not answer now.`,
    vaultPageItemsOne: count,
    vaultPageItemsFew: count,
    vaultPageItemsMany: count,
    vaultPageAddItem: gt`Add an item`,
    vaultPageOpen: gt`Open the vault`,
    vaultPageCreateAccount: gt`Complete the sign-in`,
    vaultPageNoUsername: gt`Your sign-in does not carry your Lazurio username yet, so this Environment cannot add you to its vault. Sign in again, please.`,
    vaultRowConnected: gt`The vault is connected.`,
    vaultRowNotSetUp: gt`The vault is not set up yet.`,
    vaultRowNotAllowed: gt`The network has not allowed the vault's account yet.`,
    vaultRowRemoved: gt`The vault was removed.`,
    vaultRowRevoked: gt`Access was removed in the vault.`,
    vaultRowFailed: gt`Setting up the vault did not finish.`,
    vaultRowNeedsConnection: gt`It waits for your Bitwarden.`,
    vaultRowUnavailable: gt`The vault is not available in this Environment.`,
  };
}

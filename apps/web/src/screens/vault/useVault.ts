import { part, plural, useGT } from "gt-react";
import { type Reading, useReading, viewed } from "../settings/readings";
import { vaultAtom } from "./vaultAtoms";
import { type VaultWords, vaultView } from "./vaultView";

/** The vault as its section of Settings shows it. */
export function useVault(): Reading<ReturnType<typeof vaultView>> {
  const reading = useReading(vaultAtom);
  const status = reading.state === "read" ? reading.value.model.status : null;
  const words = useVaultWords(
    status?.state === "connected" ? (status.items ?? 0) : 0,
  );
  return viewed(reading, ({ model, person }) =>
    vaultView(model, person, words),
  );
}

export function useVaultWords(items: number): VaultWords {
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
    vaultBitwardenAdd: gt`Open the Bitwarden extension in the Chrome Web Store and click “Add to Chrome”. In ChatGPT Desktop, do this in its browser; the extension then appears in Settings → Browser → Extensions.`,
    vaultBitwardenStore: gt`Bitwarden in the Chrome Web Store`,
    // The rule fills the service in itself.
    vaultBitwardenCloud: gt`At the bottom, next to “Accessing”, choose “${{ service: "{service}" }}” and log in with your own Bitwarden account.`,
    vaultBitwardenAddressLoading: gt`Your address is being read.`,
    vaultBitwardenAddressSignIn: gt`You will see your address here once you sign in again.`,
    vaultBitwardenAddressFailed: gt`Your address could not be read. Open this page again in a moment.`,
    vaultBitwardenAccount: gt`You have no account in the vault yet. First create it above with “Complete the sign-in”.`,
    vaultBitwardenServer: gt`At the bottom, next to “Accessing”, choose “self-hosted”. Paste this address into the “Server URL” field and click “Save”:`,
    vaultBitwardenServerPicture: gt`Bitwarden: “Accessing” with “self-hosted” chosen, and the “Server URL” field`,
    vaultBitwardenAddress: gt`Paste your address into the “Email address” field and click “Use single sign-on”:`,
    vaultBitwardenEmailPicture: gt`Bitwarden: the “Email address” field and “Use single sign-on”`,
    vaultBitwardenSignIn: gt`Sign in with Lazurio and unlock the vault with your master password.`,
    vaultBitwardenNetwork: gt`The computer must be connected to the Organization's network.`,
    toolsRefresh: gt`Try again`,
  };
}

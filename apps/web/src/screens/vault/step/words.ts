import type { MessageKey } from "@lazurio/platform/launchpad/messages";
import { useGT } from "gt-react";
import { useVaultWords } from "../useVault";
import type { VaultWords } from "../vaultView";

/** The words the Launchpad's rules of the steps choose from, beside those of
 * the vault itself (`vaultWordKeys`), under the names they have there. */
export const stepWordKeys = [
  "vaultConnectSignUpPicture",
  "vaultConnectApiKeyPicture",
  "vaultConnectOpen",
  "vaultConnectOther",
  "vaultConnectClientIdInvalid",
  "vaultConnectClientIdOrganization",
  "vaultConnectClientSecretInvalid",
  "vaultConnectPasswordInvalid",
  "vaultConnectInvalidCredentials",
  "vaultConnectAccountRefused",
  "vaultConnectAccountRefusedAnswer",
  "vaultConnectClientVersion",
  "vaultConnectWrongPassword",
  "vaultConnectOwnsOrganization",
  "vaultConnectUnsupported",
  "vaultConnectBusy",
  "vaultConnectConnected",
  "vaultConnectPilotUnconfirmed",
  "vaultConnectNotOffered",
  "vaultConnectFailed",
  "vaultInviteEmailInvalid",
  "vaultInviteSameAccount",
  "vaultInviteInvited",
  "vaultInviteNotReady",
  "vaultInviteFailed",
  "vaultRequestItem",
  "vaultRequestMissing",
  "vaultRequestFill",
  "vaultRequestBusy",
  "vaultRequestNotReady",
  "vaultRequestNone",
  "vaultRequestNoVault",
  "vaultRequestFailed",
] as const satisfies readonly MessageKey[];

export type StepWords = VaultWords &
  Readonly<Record<(typeof stepWordKeys)[number], string>>;

/** The words of the steps, for the Launchpad's rules. */
export function useStepWords(): Readonly<Record<MessageKey, string>> {
  const gt = useGT();
  const vault = useVaultWords(0);
  // A rule fills these in itself.
  const slot = {
    service: "{service}",
    answer: "{answer}",
    item: "{item}",
  };
  const words: StepWords = {
    ...vault,
    vaultConnectSignUpPicture: gt`Bitwarden: the “Email address” field of a new account`,
    vaultConnectApiKeyPicture: gt`Bitwarden: the “API Key” window with client_id and client_secret`,
    vaultConnectOpen: gt`Open ${{ service: slot.service }}`,
    vaultConnectOther: gt`Using ${{ service: slot.service }}?`,
    vaultConnectClientIdInvalid: gt`Copy the whole client_id.`,
    vaultConnectClientIdOrganization: gt`This is an organization's API key. Copy the personal API key of the agents' account from Settings → Security → Keys → View API key.`,
    vaultConnectClientSecretInvalid: gt`Copy the whole client_secret.`,
    vaultConnectPasswordInvalid: gt`Enter the master password of the agents' account.`,
    vaultConnectInvalidCredentials: gt`Bitwarden did not accept this API key. Copy it again.`,
    vaultConnectAccountRefused: gt`Bitwarden did not accept this account. Check it in Bitwarden.`,
    vaultConnectAccountRefusedAnswer: gt`Bitwarden refused to sign this account in (${{ answer: slot.answer }}). Sign in to Bitwarden's web vault with the agents' account, check that it opens without asking for anything more, and connect again.`,
    vaultConnectClientVersion: gt`Bitwarden accepted the API key but not the version Lazurio connects with. Your account is not the problem. Please report it as a Lazurio bug.`,
    vaultConnectWrongPassword: gt`That is not the master password of the agents' account. Paste the client_secret and the password again.`,
    vaultConnectOwnsOrganization: gt`This account is used elsewhere already. Create a new one for your agents.`,
    vaultConnectUnsupported: gt`This account cannot be connected. Create a new one for your agents.`,
    vaultConnectBusy: gt`Bitwarden does not answer now. Try again in a moment.`,
    vaultConnectConnected: gt`Your Bitwarden is connected already.`,
    vaultConnectPilotUnconfirmed: gt`First confirm the switch to your Bitwarden.`,
    vaultConnectNotOffered: gt`This Environment does not connect a Bitwarden of its own.`,
    vaultConnectFailed: gt`Connecting did not work. Try again.`,
    vaultInviteEmailInvalid: gt`Enter the e-mail of your Bitwarden account.`,
    vaultInviteSameAccount: gt`That is the agents' account. Enter the e-mail of your own.`,
    vaultInviteInvited: gt`An invitation went to another e-mail already.`,
    vaultInviteNotReady: gt`The vault is not ready yet. Try again in a moment.`,
    vaultInviteFailed: gt`The invitation did not go out. Try again.`,
    vaultRequestItem: gt`It goes into the vault of this Environment as the item ${{ item: slot.item }}.`,
    vaultRequestMissing: gt`This request does not exist.`,
    vaultRequestFill: gt`Fill in every field.`,
    vaultRequestBusy: gt`The vault does not answer now. Try again in a moment.`,
    vaultRequestNotReady: gt`The vault of this Environment is not ready yet.`,
    vaultRequestNone: gt`This Environment has no vault.`,
    vaultRequestNoVault: gt`This Environment has no vault yet.`,
    vaultRequestFailed: gt`Saving did not work. Try again.`,
  };
  // The rules read no other word: stepView.test.ts goes through them.
  return words as Readonly<Record<MessageKey, string>>;
}

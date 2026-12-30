import type { MessageKey } from "@lazurio/platform/launchpad/messages";
import {
  type BitwardenGuide,
  bitwardenGuide,
  type VaultPageModel,
  type VaultPagePerson,
  type VaultPageView,
  vaultPageView,
} from "@lazurio/platform/launchpad/vault-page-view";

/** The words the Launchpad's rules of the vault choose from, under the names
 * they have there; this web says them in its own translations. */
export const vaultWordKeys = [
  "vaultPageTitle",
  "vaultPageWorkstation",
  "vaultPageNoVault",
  "vaultPagePublic",
  "vaultPageConnected",
  "vaultPageInvitationPending",
  "vaultPageInvitationAccepted",
  "vaultPageMemberRevoked",
  "vaultPageRevokedPersonal",
  "vaultPageFreeLimit",
  "vaultPageAccountMissing",
  "vaultPageConnectionUnreadable",
  "vaultPageAgentsOnly",
  "vaultPageCreating",
  "vaultPageUnreachable",
  "vaultPageItemsOne",
  "vaultPageItemsFew",
  "vaultPageItemsMany",
  "vaultPageAddItem",
  "vaultPageOpen",
  "vaultPageCreateAccount",
  "vaultPageNoUsername",
  "vaultRowConnected",
  "vaultRowNotSetUp",
  "vaultRowNotAllowed",
  "vaultRowRemoved",
  "vaultRowRevoked",
  "vaultRowFailed",
  "vaultRowNeedsConnection",
  "vaultRowUnavailable",
  "vaultBitwardenAdd",
  "vaultBitwardenStore",
  "vaultBitwardenCloud",
  "vaultBitwardenAddressLoading",
  "vaultBitwardenAddressSignIn",
  "vaultBitwardenAddressFailed",
  "vaultBitwardenAccount",
  "vaultBitwardenServer",
  "vaultBitwardenServerPicture",
  "vaultBitwardenAddress",
  "vaultBitwardenEmailPicture",
  "vaultBitwardenSignIn",
  "vaultBitwardenNetwork",
  "toolsRefresh",
] as const satisfies readonly MessageKey[];

export type VaultWords = Readonly<
  Record<(typeof vaultWordKeys)[number], string>
>;

/** The Launchpad's own view of the vault, in the words of this web, with the
 * steps that add the vault to the person's Bitwarden where there are any. */
export function vaultView(
  model: VaultPageModel,
  person: VaultPagePerson | null,
  words: VaultWords,
): VaultPageView & Readonly<{ guide: BitwardenGuide | null }> {
  // The rules read no other word: vaultView.test.ts goes through the states.
  const copy = words as Readonly<Record<MessageKey, string>>;
  const view = vaultPageView(model, person, copy);
  return {
    ...view,
    guide: bitwardenGuide(
      model,
      // Both are read together: who the person is did not come.
      person ?? { kind: "unknown", reason: "failed" },
      copy,
      view,
    ),
  };
}

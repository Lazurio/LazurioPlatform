import type { MessageKey } from "@lazurio/platform/launchpad/messages";
import {
  type VaultPageModel,
  type VaultPagePerson,
  vaultPageView,
} from "@lazurio/platform/launchpad/vault-page-view";
import { stepUrl } from "@lazurio/platform/shell/screen-protocol";
import { isSecretRequestId } from "@lazurio/platform/vault/request-id";

// Pure rules of the vault's steps (`/step/settings?at=vault/…`): what a place
// asks for and, by the Launchpad's own view of the vault, whether it can be
// done now. The words are the components'.

export type VaultStepPlace =
  | Readonly<{ kind: "connect" | "invite" | "disconnect" }>
  /** An agent's request, by the id its link names. */
  | Readonly<{ kind: "request"; id: string }>;

export function vaultStepPlace(at: string | null): VaultStepPlace | null {
  const [section, kind, id, ...rest] = (at ?? "").split("/");
  if (section !== "vault" || rest.length > 0) return null;
  if (kind === "request") return isSecretRequestId(id) ? { kind, id } : null;
  return (kind === "connect" || kind === "invite" || kind === "disconnect") &&
    id === undefined
    ? { kind }
    : null;
}

export const vaultStepHref = (place: VaultStepPlace): string =>
  stepUrl(
    "settings",
    `vault/${place.kind}${place.kind === "request" ? `/${place.id}` : ""}`,
  );

type Copy = Readonly<Record<MessageKey, string>>;

/** How connecting the person's own Bitwarden stands. */
export type ConnectView =
  | Readonly<{ kind: "form"; vault: string; endsPilot: boolean }>
  /** The setup that creates the vault runs. */
  | Readonly<{ kind: "creating" }>
  | Readonly<{ kind: "connected" }>
  /** Connected, but the vault does not work: what is wrong and what helps. */
  | Readonly<{ kind: "stopped"; text: string; next: "again" | "disconnect" }>
  /** This Environment connects none. */
  | Readonly<{ kind: "closed"; text: string }>;

export function connectView(model: VaultPageModel, copy: Copy): ConnectView {
  const { status, setup } = model;
  if (setup !== null) return { kind: "creating" };
  const { connect, disconnect, note, hint, row } = vaultPageView(
    model,
    null,
    copy,
  );
  if (connect !== null)
    return {
      kind: "form",
      vault: connect.vault,
      endsPilot: connect.endsPilot === true,
    };
  if (!disconnect)
    return { kind: "closed", text: note ?? copy.vaultConnectNotOffered };
  if (status.state === "connected") return { kind: "connected" };
  const why = note ?? hint;
  return {
    kind: "stopped",
    text: why ?? row?.line ?? copy.vaultRowFailed,
    next: why === null ? "again" : "disconnect",
  };
}

/** Whether the person may ask for an invitation, or what stands instead. */
export type InviteView =
  | Readonly<{ kind: "form" }>
  | Readonly<{ kind: "unknown" }>
  /** `sent`: they are invited, or in the vault already. */
  | Readonly<{ kind: "said"; text: string; sent: boolean }>;

export function inviteView(
  model: VaultPageModel,
  person: VaultPagePerson | null,
  copy: Copy,
  /** The words for a person who is in the vault. */
  member: string,
): InviteView {
  const { invite, note, hint, row } = vaultPageView(model, person, copy);
  if (invite) return { kind: "form" };
  const { status } = model;
  const own = "region" in status && status.region !== undefined;
  if (own && status.state === "connected" && person?.kind !== "known")
    return { kind: "unknown" };
  const state = own && person?.kind === "known" ? person.state : null;
  return state === "member"
    ? { kind: "said", text: member, sent: true }
    : {
        kind: "said",
        text:
          note ??
          hint ??
          (own ? row?.line : null) ??
          copy.vaultConnectNotOffered,
        sent: state === "invitation-pending" || state === "accepted",
      };
}

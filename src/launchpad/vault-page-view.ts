import type {
  VaultEnvironmentKind,
  VaultUnsupportedReason,
} from "../vault/context";
import type { BitwardenRegion } from "../vault/endpoints";
import type { VaultPhase, VaultStatus, vaultAnswer } from "../vault/flow";
import type { VaultMemberState, VaultMemberUnknown } from "../vault/members";
import {
  isTokenError,
  isTokenSign,
  type TokenSign,
} from "../vault/token-answer";
import { pluralKey } from "./apps-view";
import type { MessageKey } from "./messages";
import { fill } from "./update-view";
import { parseVaultStatus } from "./vault-view";

// Apps → Vault, Apps → Trezor (root decision 0198 point 5, the wireframe's
// EnvVault of prototypes-lazurio#33; a page of the Apps column since F53's
// addendum of 2026-10-18): the page's pure part. What the server's answers
// say, in the page's words, and where each action leads. The vault itself is
// Lazurio Vaultwarden's web vault on its own address; the Launchpad never
// lists items or shows a value. Every server value is accepted only in its
// exact form, and everything returned is text for `textContent` or an https
// link into the network's vault.

type Copy = Readonly<Record<MessageKey, string>>;

/** Why an Environment has no vault, as the vault core answers it, on which
 * the Apps column does not list Trezor: it has none by design (a public
 * Organization's, `no-tailnet`) or not yet (`no-vault`), or it is this
 * computer (`workstation`, the second wave of root decision 0193). Every
 * other reason is a fault the page says, so it stays listed. */
const unlisted: readonly VaultUnsupportedReason[] = [
  "workstation",
  "no-vault",
  "no-tailnet",
];

/** Whether the Apps column lists Trezor (root decision 0185's addendum of
 * 2026-10-18; F53's addendum of 2026-10-18 (3)), by the vault
 * core's answer for this Environment as `lazurio vault status` resolves it
 * (`vaultAnswer`, read by `vaultInAppsOf` in boot-document.ts): where the
 * Environment has a vault, also a personal Environment's that waits for its
 * person and a connected 0197 pilot's, and where the core could not read why
 * it has none; not where it has none, nor on this computer. Its address
 * answers either way.
 *
 * On a public Environment (`isPublic`, decision F55 as plan DEV-6668 slice 6
 * amends it, #499) only where the core answers this Environment's own vault,
 * which is the handover's `vault`: a fault there is no reason to show a
 * visitor the page, and without its vault Trezor's page and API answer as
 * absent (`withheldInPublic`), as before. */
export const vaultListed = (
  answer: Awaited<ReturnType<typeof vaultAnswer>>,
  isPublic = false,
): boolean =>
  isPublic
    ? answer.kind === "own"
    : answer.kind !== "unsupported" || !unlisted.includes(answer.reason);

/** Whether the page lists Trezor in its Apps column: as the server decided
 * for its first paint (`vaultListed`, carried by the boot document); a page
 * that carries no decision, a workstation's, which is served without one,
 * or a hosted page whose boot document was late, by its preset: not on this
 * computer (`local`, whose answer is `workstation`), listed elsewhere, also
 * while the preset is not known, so that a Remote Environment never shows
 * it late. A public Environment's page (`isPublic` true) that carries no
 * decision does not list it: there Trezor is only where the server read its
 * vault (`vaultListed`), and its page and API answer as absent otherwise.
 * Nor does a page that does not know yet whether it is a public
 * Environment's (`isPublic` null: no boot document, and `GET /api/entry`
 * not answered yet or failed), so that a public Environment never shows it
 * on its way (plan DEV-6668 slice 6, the review of #562). */
export const vaultInApps = (
  carried: boolean | null,
  preset: string | null,
  isPublic: boolean | null = false,
): boolean => carried ?? (isPublic === false && preset !== "local");

const kinds: readonly VaultEnvironmentKind[] = [
  "personal",
  "work",
  "team",
  "automated",
];
const phases: readonly VaultPhase[] = [
  "install",
  "account",
  "vault",
  "sign-in",
];
const memberStates: readonly VaultMemberState[] = [
  "no-account",
  "awaiting-password",
  "not-invited",
  "invitation-pending",
  "accepted",
  "member",
  "revoked",
];
const unknownReasons: readonly VaultMemberUnknown[] = [
  "no-identity",
  "no-username",
  "no-vault",
  "not-connected",
  "not-managed",
  "sign-in-not-required",
  "busy",
  "unreachable",
  "failed",
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** `GET /api/vault`, in its exact form. */
export type VaultPageModel = Readonly<{
  status: VaultStatus;
  setup: VaultPhase | null;
  environment: VaultEnvironmentKind | null;
  /** The name a personal Environment's own Bitwarden vault gets once its
   * person connects it (`Osobní <login>`), while it waits for them or reads
   * its 0197 pilot (`endsPilot`); null otherwise. */
  name: string | null;
  /** A personal Environment's 0197 pilot, whose person may end it by
   * connecting their own Bitwarden (F53's proposed addendum of
   * 2026-12-03); absent otherwise. */
  endsPilot?: true;
}>;

/** A vault's name as Bitwarden takes one: 1 to 50 characters on one
 * line. */
const isVaultName = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length >= 1 &&
  value.length <= 50 &&
  !/\p{Cc}/u.test(value);

export function parseVaultPage(input: unknown): VaultPageModel | null {
  if (!isRecord(input) || input.kind !== "vault-page") return null;
  const status = parseVaultStatus(input.status);
  if (status === null) return null;
  if (input.setup !== null && !phases.includes(input.setup as VaultPhase))
    return null;
  if (
    input.environment !== null &&
    !kinds.includes(input.environment as VaultEnvironmentKind)
  )
    return null;
  const name = input.name ?? null;
  if (name !== null && !isVaultName(name)) return null;
  const endsPilot = input.endsPilot ?? false;
  if (typeof endsPilot !== "boolean") return null;
  return {
    status,
    setup: input.setup as VaultPhase | null,
    environment: input.environment as VaultEnvironmentKind | null,
    name,
    ...(endsPilot ? { endsPilot: true as const } : {}),
  };
}

/** Where the person at the browser stands, as `POST /api/vault/membership`
 * answers, and their own address in a Lazurio Vaultwarden where the answer
 * carries it. */
export type VaultPagePerson = (
  | Readonly<{ kind: "known"; state: VaultMemberState; signIn: boolean }>
  | Readonly<{ kind: "unknown"; reason: VaultMemberUnknown }>
) &
  Readonly<{ address?: string }>;

/** A person's address in a Lazurio Vaultwarden, exactly: a Lazurio username
 * (3 to 39 lowercase letters and digits, single dashes between them) at
 * account.lazurio.ai (root decision 0203 points 4 and 5). */
const isPersonAddress = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[a-z0-9]+(?:-[a-z0-9]+)*@account\.lazurio\.ai$/.test(value) &&
  value.indexOf("@") >= 3 &&
  value.indexOf("@") <= 39;

export function parseVaultMembership(input: unknown): VaultPagePerson | null {
  if (!isRecord(input)) return null;
  if (input.address !== undefined && !isPersonAddress(input.address))
    return null;
  const address = isPersonAddress(input.address)
    ? { address: input.address }
    : {};
  if (input.kind === "vault-member-unknown")
    return unknownReasons.includes(input.reason as VaultMemberUnknown)
      ? {
          kind: "unknown",
          reason: input.reason as VaultMemberUnknown,
          ...address,
        }
      : null;
  if (
    input.kind !== "vault-member" ||
    !memberStates.includes(input.state as VaultMemberState) ||
    (input.signIn !== undefined && typeof input.signIn !== "boolean")
  )
    return null;
  return {
    kind: "known",
    state: input.state as VaultMemberState,
    signIn: input.signIn === true,
    ...address,
  };
}

const id = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);

/** The network vault's own origin: https and a host, nothing else. */
function origin(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.port === "" &&
      url.username === "" &&
      url.password === "" &&
      url.origin === value
      ? url.origin
      : null;
  } catch {
    return null;
  }
}

/** Where each action leads, in the web vault's own addresses (the DEV-6631
 * study, REPORT.md §0 point 8 and §11c):
 *
 * - `add`: the vault filtered to its collection Agenti, where the web
 *   vault's New preselects the vault and the collection (phase 1; our web
 *   vault build opens New itself in phase 2);
 * - `open`: the vault (a 0197 pilot: its collection in the person's
 *   organization);
 * - `account`: the vault's Lazurio sign-in, where the person's first
 *   sign-in creates their account. With the person's own address, as their
 *   membership answer carries it (`address`), it is
 *   `#/sso?email=<address>`: the vault starts its sign-in from the address,
 *   so the link leads straight to the Lazurio sign-in, past the vault's own
 *   sign-in page and its "SSO identifier". Without the address it is that
 *   sign-in page (`#/login`), which asks for the address first (F53's
 *   addendum of 2026-10-22). */
export type VaultPageLinks = Readonly<{
  add: string | null;
  open: string | null;
  account: string | null;
}>;

export function vaultPageLinks(
  status: VaultStatus | null,
  address: string | null = null,
): VaultPageLinks {
  const none = { add: null, open: null, account: null };
  if (
    status === null ||
    status.state === "unsupported" ||
    status.state === "needs-connection"
  )
    return none;
  const base = origin(status.vault);
  if (base === null) return none;
  // Encoded as a query value: the web vault's router reads a bare "+" as a
  // space, and "&" or "#" would end the value.
  const account =
    address === null
      ? `${base}/#/login`
      : `${base}/#/sso?email=${encodeURIComponent(address)}`;
  if (
    status.state !== "connected" ||
    !id(status.organizationId) ||
    !id(status.collectionId)
  )
    return { ...none, account };
  const vault = `${base}/#/vault?organizationId=${status.organizationId}`;
  const collection = `${vault}&collectionId=${status.collectionId}`;
  return status.origin === "pilot-0197"
    ? { add: null, open: collection, account }
    : { add: collection, open: vault, account };
}

export type VaultPageAction = Readonly<{
  control: "add" | "open" | "account";
  label: string;
  href: string;
  /** The ink button of the row: the way in. */
  primary: boolean;
}>;

/** The vault's state in a few words, and its colour: `ok` (success),
 * `busy` and `quiet` (muted), `warn`. */
type RowState = Readonly<{
  line: string;
  tone: "ok" | "busy" | "warn" | "quiet";
}>;

/** What the page shows. The rule ("Kdo má přístup do Prostředí, má i jeho
 * hesla") and how a vault works in an Organization are its "?"'s (decision
 * F56's addendum of 2026-10-18, guides.ts), not the page's; no sentence
 * stands under its title (F56's addendum (6) of 2026-10-24). */
export type VaultPageView = Readonly<{
  /** One short line instead of the vault: this computer, or why this
   * Environment has no vault. */
  note: string | null;
  /** The vault's row: its name and its state. */
  row: (RowState & Readonly<{ title: string }>) | null;
  actions: readonly VaultPageAction[];
  /** One line under the row (a Team or Automated Environment, a sign-in
   * without the person's Lazurio username). */
  hint: string | null;
  /** The section that connects a personal Environment's own Bitwarden,
   * while its person has not connected it (root decision 0203 point 7):
   * `vault` is the name its vault gets, which its picture shows. On a
   * personal Environment's 0197 pilot `endsPilot`: the section says that
   * the pilot ends and its items stay in the old vault, and connects only
   * once the person confirms it (F53's addendum of 2026-12-03). */
  connect: Readonly<{ vault: string; endsPilot?: true }> | null;
  /** "Chcete hesla agentů vidět i ve svém Bitwardenu?": the invitation the
   * person of a connected personal Environment's own Bitwarden may ask for,
   * while they have not (F53's amendment of 2026-10-16, (2)). */
  invite: boolean;
  /** "Odpojit Bitwarden": a personal Environment's own Bitwarden, once
   * connected (or its record unreadable), while no setup runs. */
  disconnect: boolean;
}>;

/** The vault's state in a few words: the items, the creation, no answer. */
function rowLine(
  status: VaultStatus,
  setup: VaultPhase | null,
  copy: Copy,
): RowState {
  if (setup !== null) return { line: copy.vaultPageCreating, tone: "busy" };
  switch (status.state) {
    case "connected":
      return status.items === null
        ? { line: copy.vaultRowConnected, tone: "ok" }
        : {
            line: fill(
              copy[
                pluralKey(status.items, {
                  one: "vaultPageItemsOne",
                  few: "vaultPageItemsFew",
                  many: "vaultPageItemsMany",
                })
              ],
              { count: String(status.items) },
            ),
            tone: "ok",
          };
    // A creation asked for and not confirmed yet: the next setup (at the
    // Launchpad's start, or the Tools row's "Zkusit znovu") finds it.
    case "creating":
      return { line: copy.vaultPageCreating, tone: "busy" };
    case "unreachable":
      return { line: copy.vaultPageUnreachable, tone: "warn" };
    case "not-set-up":
      return { line: copy.vaultRowNotSetUp, tone: "quiet" };
    case "not-allowed":
      return { line: copy.vaultRowNotAllowed, tone: "warn" };
    case "revoked":
      return {
        line:
          status.origin === "own" ? copy.vaultRowRemoved : copy.vaultRowRevoked,
        tone: "warn",
      };
    case "failed":
      return { line: copy.vaultRowFailed, tone: "warn" };
    // Every state has its words: a new one fails to compile here.
    case "needs-connection":
      return { line: copy.vaultRowNeedsConnection, tone: "quiet" };
    case "unsupported":
      return { line: copy.vaultRowUnavailable, tone: "quiet" };
  }
}

/**
 * The page from its model (`null` while it is read), the person's
 * membership (`null` while it is asked) and the vault's own answer
 * (`fresh`, the Tools row's refresh; `null` until it came), which is newer
 * than the state recorded here; while the vault does not answer, its links
 * still come from the recorded state:
 *
 * - this computer: one short line;
 * - an Environment without a vault: why, in place of the vault (how a vault
 *   works in an Organization is the "?"'s video). A public Organization's
 *   Environment (`no-tailnet`) has none on purpose; any other's (`no-vault`)
 *   is not set up yet, and an Organization Admin sets it up;
 * - otherwise the vault's row: its name and the item count,
 *   "Zakládání trezoru…" while a setup runs, "Neodpovídá" when the vault
 *   does not answer;
 * - the actions follow the person: with an account in the network's vault
 *   "Přidat položku" and "Otevřít trezor"; without one (or without a master
 *   password yet) only "Vytvořit účet v trezoru", and only where the vault
 *   takes the Lazurio sign-in, which it starts with the person's own address
 *   where their answer carries it; not known, "Otevřít trezor", and when the
 *   sign-in did not carry the person's Lazurio username, a line that says
 *   so and asks them to sign in again. A 0197 pilot has "Otevřít trezor" to
 *   its collection; a personal Environment's pilot also the section that
 *   connects the person's own Bitwarden, which ends the pilot once they
 *   confirm it (`endsPilot`). A Team or Automated Environment, or a network whose
 *   vault does not require the Lazurio sign-in of people yet, adds nobody: a
 *   line says so, and the row has no action.
 */
export function vaultPageView(
  model: VaultPageModel | null,
  person: VaultPagePerson | null,
  copy: Copy,
  fresh: VaultStatus | null = null,
): VaultPageView {
  const view = (fields: Partial<VaultPageView>): VaultPageView => ({
    note: null,
    row: null,
    actions: [],
    hint: null,
    connect: null,
    invite: false,
    disconnect: false,
    ...fields,
  });
  if (model === null) return view({});
  const { setup } = model;
  const status = fresh ?? model.status;
  // A personal Environment whose record of its own Bitwarden does not read:
  // one line, and the way out (root decision 0203 point 7).
  if (
    status.state === "unsupported" &&
    status.reason === "connection-unreadable"
  )
    return view({
      note: copy.vaultPageConnectionUnreadable,
      disconnect: setup === null,
    });
  if (status.state === "unsupported") {
    const why =
      status.reason === "no-tailnet"
        ? copy.vaultPagePublic
        : status.reason === "no-vault"
          ? copy.vaultPageNoVault
          : null;
    return view({
      note:
        why ??
        (status.reason === "workstation"
          ? copy.vaultPageWorkstation
          : copy.vaultRowUnavailable),
    });
  }
  // A personal Environment whose person has not connected their own
  // Bitwarden yet: the section that connects it, with the vault it gets.
  if (status.state === "needs-connection")
    return view({
      connect: { vault: model.name ?? copy.vaultPageTitle },
    });
  // The vault's name; a 0197 pilot has none: the organization bw names.
  const named =
    status.name ??
    (status.state === "connected" ? status.organization : null) ??
    copy.vaultPageTitle;
  const row = { title: named, ...rowLine(status, setup, copy) };
  if (model.environment === "team" || model.environment === "automated")
    return view({ row, hint: copy.vaultPageAgentsOnly });
  const links = vaultPageLinks(
    status.state === "unreachable" ? model.status : status,
    person?.address ?? null,
  );
  if (status.region !== undefined)
    return personalBitwardenView(status, setup, person, links, copy, {
      row,
      view,
    });
  // A personal Environment's 0197 pilot: its collection as before, and the
  // section that ends it by connecting the person's own Bitwarden, whatever
  // state the pilot is in (one that no longer syncs too).
  const ending: Partial<VaultPageView> =
    model.endsPilot === true && status.origin === "pilot-0197"
      ? {
          connect: {
            vault: model.name ?? copy.vaultPageTitle,
            endsPilot: true,
          },
        }
      : {};
  if (setup !== null || links.open === null) return view({ row, ...ending });
  const open: VaultPageAction = {
    control: "open",
    label: copy.vaultPageOpen,
    href: links.open,
    primary: true,
  };
  if (status.origin === "pilot-0197")
    return view({ row, actions: [open], ...ending });
  if (person === null) return view({ row });
  // Nobody is added here yet (a Team or Automated Environment, or a network
  // whose vault does not require the Lazurio sign-in of people yet): only
  // the agents use the vault. A person whose sign-in carried no Lazurio
  // username has no address in it yet: the vault opens, and a line says
  // why they are not added.
  if (person.kind === "unknown") {
    const agentsOnly =
      person.reason === "not-managed" ||
      person.reason === "sign-in-not-required";
    return view({
      row,
      actions: agentsOnly ? [] : [open],
      hint: agentsOnly
        ? copy.vaultPageAgentsOnly
        : person.reason === "no-username"
          ? copy.vaultPageNoUsername
          : null,
    });
  }
  if (person.state === "no-account" || person.state === "awaiting-password")
    return view({
      row,
      actions:
        person.signIn && links.account !== null
          ? [
              {
                control: "account",
                label: copy.vaultPageCreateAccount,
                href: links.account,
                primary: true,
              },
            ]
          : [],
    });
  if (person.state === "revoked") return view({ row, actions: [open] });
  return view({
    row,
    actions:
      links.add === null
        ? [open]
        : [
            {
              control: "add",
              label: copy.vaultPageAddItem,
              href: links.add,
              primary: false,
            },
            open,
          ],
  });
}

/**
 * A personal Environment's own Bitwarden (root decision 0203 point 7): the
 * row and "Odpojit Bitwarden", and what the person does next. Not invited
 * yet: one line that it is connected and the invitation they may ask for
 * (F53's amendment of 2026-10-16, (2)). A member adds and opens; an
 * invitation not accepted yet, or accepted and not confirmed yet, says so in
 * one line; a person removed in Bitwarden is told so. A vault Bitwarden no
 * longer accepts, and a failure the person resolves (the agents' account
 * owns another Free organization, its file is gone), says what to do.
 * Nobody else is added here: the person is whom they asked to invite.
 * While their answer is not there yet, the vault offers nothing to open: it
 * opens only for a member.
 */
function personalBitwardenView(
  status: VaultStatus,
  setup: VaultPhase | null,
  person: VaultPagePerson | null,
  links: VaultPageLinks,
  copy: Copy,
  shown: Readonly<{
    row: NonNullable<VaultPageView["row"]>;
    view: (fields: Partial<VaultPageView>) => VaultPageView;
  }>,
): VaultPageView {
  const { row, view } = shown;
  const disconnect = setup === null;
  // What the person does about a vault that stopped: disconnect and connect
  // again (a fresh agents' account where the old one owns another Free
  // organization).
  const problem =
    status.state === "revoked"
      ? copy.vaultPageRevokedPersonal
      : status.state === "failed"
        ? status.reason === "free-organization-limit"
          ? copy.vaultPageFreeLimit
          : status.reason === "account-missing"
            ? copy.vaultPageAccountMissing
            : null
        : null;
  if (setup !== null || problem !== null || links.open === null)
    return view({ row, hint: problem, disconnect });
  const open: VaultPageAction = {
    control: "open",
    label: copy.vaultPageOpen,
    href: links.open,
    primary: true,
  };
  if (person === null) return view({ row, disconnect });
  if (person.kind === "unknown")
    return view({ row, actions: [open], disconnect });
  switch (person.state) {
    case "not-invited":
      return view({
        row,
        hint: copy.vaultPageConnected,
        invite: true,
        disconnect,
      });
    case "invitation-pending":
      return view({
        row,
        hint: copy.vaultPageInvitationPending,
        disconnect,
      });
    case "accepted":
      return view({
        row,
        hint: copy.vaultPageInvitationAccepted,
        disconnect,
      });
    case "revoked":
      return view({
        row,
        hint: copy.vaultPageMemberRevoked,
        disconnect,
      });
    case "member":
      return view({
        row,
        actions:
          links.add === null
            ? [open]
            : [
                {
                  control: "add",
                  label: copy.vaultPageAddItem,
                  href: links.add,
                  primary: false,
                },
                open,
              ],
        disconnect,
      });
    // A Lazurio Vaultwarden's states: never a personal Bitwarden's.
    case "no-account":
    case "awaiting-password":
      return view({ row, actions: [open], disconnect });
  }
}

/** Where this Environment's vault is for the Bitwarden extension in Codex
 * Desktop and the person's own browser (F53's addendum of 2026-10-16): an
 * Organization's Lazurio Vaultwarden at its own address, added as a
 * self-hosted server (root decision 0203 point 1), or a personal
 * Environment's own Bitwarden in its region's service (point 7). */
export type BitwardenTarget =
  | Readonly<{ kind: "server"; server: string }>
  | Readonly<{ kind: "cloud"; service: string }>;

/** The services Bitwarden's extension offers under „Přistupujete na“
 * ("Accessing"), by the region of a personal Environment's own Bitwarden. */
const bitwardenServices: Readonly<Record<BitwardenRegion, string>> = {
  eu: "bitwarden.eu",
  us: "bitwarden.com",
};

/**
 * Where the person adds this Environment's vault to Bitwarden: a personal or
 * work Environment whose vault is its Organization's Lazurio Vaultwarden, in
 * any state, since the person's account there does not depend on this
 * Environment's own vault, or its person's own Bitwarden once connected. Null
 * on this computer, without a vault, while a personal Environment waits for
 * its person's Bitwarden, on a Team or Automated Environment, and where the
 * person's membership answer says that only the agents use the vault (a
 * network that does not require the Lazurio sign-in of people yet). The
 * person is null while not known.
 */
export function bitwardenTarget(
  model: VaultPageModel | null,
  person: VaultPagePerson | null = null,
): BitwardenTarget | null {
  if (
    model === null ||
    (model.environment !== "personal" && model.environment !== "work") ||
    (person?.kind === "unknown" &&
      (person.reason === "not-managed" ||
        person.reason === "sign-in-not-required"))
  )
    return null;
  const { status } = model;
  if (status.state === "unsupported" || status.state === "needs-connection")
    return null;
  if (status.region !== undefined)
    return { kind: "cloud", service: bitwardenServices[status.region] };
  const server = origin(status.vault);
  return server === null ? null : { kind: "server", server };
}

/**
 * Whether Začínáme shows "Trezor v Bitwardenu": exactly where Nastavení →
 * Trezor gives the steps. A Lazurio Vaultwarden's steps depend on the
 * person's membership answer, so its row waits for that answer; a personal
 * Environment's own Bitwarden needs none.
 */
export function offersBitwarden(
  model: VaultPageModel | null,
  person: VaultPagePerson | null,
): boolean {
  const target = bitwardenTarget(model, person);
  return target !== null && (target.kind === "cloud" || person !== null);
}

/**
 * What a pending "Návod" of Začínáme does now (the steps brought into view
 * and focus on Nastavení → Trezor): reveal them, wait for the answer that
 * decides whether they show, or forget it. Forgotten once the page is left or
 * the steps will not show; a Lazurio Vaultwarden's wait for the person's
 * membership answer, so a heading never gets the focus just before an
 * answer hides it.
 */
export function bitwardenReveal(
  input: Readonly<{
    /** Whether Nastavení → Trezor is the page shown now. */
    shown: boolean;
    /** Whether the page's model is being read. */
    loading: boolean;
    model: VaultPageModel | null;
    person: VaultPagePerson | null;
    /** Whether the steps are drawn now. */
    steps: boolean;
  }>,
): "reveal" | "wait" | "forget" {
  if (!input.shown) return "forget";
  if (input.model === null) return input.loading ? "wait" : "forget";
  const target = bitwardenTarget(input.model);
  if (target === null) return "forget";
  if (target.kind === "server" && input.person === null) return "wait";
  return input.steps ? "reveal" : "forget";
}

/** The Bitwarden extension in the Chrome Web Store, where step 1 leads. */
export const bitwardenStoreUrl =
  "https://chromewebstore.google.com/detail/bitwarden-password-manager/nngceckbapebfimnlniiiahkandclblb";

/** The extension's own screens the steps show, with the place to fill in
 * ringed (`src/launchpad/images/bitwarden-<name>-<locale>.webp`): `server`,
 * "Přistupujete na" with "vlastní server" chosen above "URL serveru"; `email`,
 * the login's "E-mailová adresa" and "Použít jednotné přihlášení". */
export type BitwardenPicture = "server" | "email";

/** One step of the guide: its sentence, the value it asks for with a Copy
 * button where the page has it, or the line said in its place while the page
 * does not have it (`missing`), the link it opens, and the extension's own
 * screen it shows. */
export type BitwardenStep = Readonly<{
  text: string;
  value: string | null;
  missing: string | null;
  link: Readonly<{ label: string; href: string }> | null;
  picture: Readonly<{ name: BitwardenPicture; alt: string }> | null;
}>;

/** "V ChatGPT Desktopu a ve vašem prohlížeči" on Nastavení → Trezor. */
export type BitwardenGuide = Readonly<{
  kind: BitwardenTarget["kind"];
  /** Before the steps: create the account first, while the page offers
   * "Vytvořit účet v trezoru". */
  first: string | null;
  steps: readonly BitwardenStep[];
  /** After the steps: a Lazurio Vaultwarden answers only on its network. */
  note: string | null;
}>;

/**
 * The steps that add this Environment's vault to the Bitwarden extension in
 * ChatGPT Desktop (Nastavení → Prohlížeč → Rozšíření) and in the person's own
 * browser (F53's addendum of 2026-10-16), in the extension's own words. First
 * the extension, with its page in the Chrome Web Store. Then an
 * Organization's Lazurio Vaultwarden: "vlastní server" under "Přistupujete
 * na" and the vault's address in "URL serveru", to copy; the person's own
 * address in "E-mailová adresa", to copy, and "Použít jednotné přihlášení",
 * since the vault takes people's accounts only through the Lazurio sign-in
 * (root decisions 0197 point 2 and 0203 point 5); the master password last;
 * each of the two with the extension's screen. The person is never asked to
 * compose their address: until the membership answer carries it, one line in
 * its place says that it is loading, that it shows after signing in again
 * (`no-username`), or that it could not be loaded, with the page's own
 * refresh. A line first while the page (`view`)
 * offers "Vytvořit účet v trezoru", and the network under the steps. A
 * personal Environment's own Bitwarden: its region's service under
 * "Přistupujete na" and the person's own account. None where
 * `bitwardenTarget` has none for the person.
 */
export function bitwardenGuide(
  model: VaultPageModel | null,
  person: VaultPagePerson | null,
  copy: Copy,
  view: Pick<VaultPageView, "actions"> | null = null,
): BitwardenGuide | null {
  const target = bitwardenTarget(model, person);
  if (target === null) return null;
  const step = (text: string, fields: Partial<BitwardenStep> = {}) => ({
    text,
    value: null,
    missing: null,
    link: null,
    picture: null,
    ...fields,
  });
  const add = step(copy.vaultBitwardenAdd, {
    link: { label: copy.vaultBitwardenStore, href: bitwardenStoreUrl },
  });
  if (target.kind === "cloud")
    return {
      kind: "cloud",
      first: null,
      steps: [
        add,
        step(fill(copy.vaultBitwardenCloud, { service: target.service })),
      ],
      note: null,
    };
  const address = person?.address ?? null;
  const missing =
    address !== null
      ? null
      : person === null
        ? copy.vaultBitwardenAddressLoading
        : person.kind === "unknown" && person.reason === "no-username"
          ? copy.vaultBitwardenAddressSignIn
          : fill(copy.vaultBitwardenAddressFailed, {
              refresh: copy.toolsRefresh,
            });
  return {
    kind: "server",
    first:
      view?.actions.some((action) => action.control === "account") === true
        ? copy.vaultBitwardenAccount
        : null,
    steps: [
      add,
      step(copy.vaultBitwardenServer, {
        value: target.server,
        picture: { name: "server", alt: copy.vaultBitwardenServerPicture },
      }),
      step(copy.vaultBitwardenAddress, {
        value: address,
        missing,
        picture: { name: "email", alt: copy.vaultBitwardenEmailPicture },
      }),
      step(copy.vaultBitwardenSignIn),
    ],
    note: copy.vaultBitwardenNetwork,
  };
}

/** What the page says once the person disconnected a personal
 * Environment's own Bitwarden (`disconnected`: a disconnect that succeeded
 * in this page, which it forgets when they connect again or the page is
 * loaded anew): that the vault and its passwords stay in their Bitwarden,
 * while the section that connects it shows; null otherwise. */
export function disconnectedLine(
  view: Pick<VaultPageView, "connect">,
  disconnected: boolean,
  copy: Copy,
): string | null {
  return disconnected && view.connect !== null ? copy.vaultDisconnected : null;
}

/** What Bitwarden answered a refused connection, as the page shows it:
 * "HTTP <status>", and the OAuth error where it is one of the allow-list's
 * (`tokenErrors`); null for a cause that is not one (connection.ts
 * `ConnectionCause`), read from the answer, so nothing else ever shows. */
export function connectionAnswerText(cause: unknown): Readonly<{
  answer: string;
  sign: TokenSign | null;
}> | null {
  if (typeof cause !== "object" || cause === null) return null;
  const { status, error, sign } = cause as Record<string, unknown>;
  if (
    typeof status !== "number" ||
    !Number.isInteger(status) ||
    status < 100 ||
    status > 599 ||
    !(error === null || isTokenError(error)) ||
    !(sign === null || isTokenSign(sign))
  )
    return null;
  return {
    answer:
      error === null || error === "other"
        ? `HTTP ${status}`
        : `HTTP ${status}, ${error}`,
    sign,
  };
}

/** Why a connection was refused, in the page's words: one sentence that
 * says what to do, and for a wrong master password a second one that names
 * both values to paste again, since the form empties the secret ones as
 * they are sent. An organization's key and a refusal whose answer is known
 * (`cause`, #959) say what Bitwarden answered and what to do by it: a
 * client version it refuses is Lazurio's, never the account's; any other
 * refusal names the status and the error and sends the person to the
 * agents' account in Bitwarden. Null for none. */
export function connectionRefusalText(
  reason: unknown,
  copy: Copy,
  cause: unknown = null,
): string | null {
  switch (reason) {
    case "client-id-invalid":
      return copy.vaultConnectClientIdInvalid;
    case "client-id-organization":
      return copy.vaultConnectClientIdOrganization;
    case "client-secret-invalid":
      return copy.vaultConnectClientSecretInvalid;
    case "password-invalid":
      return copy.vaultConnectPasswordInvalid;
    case "invalid-credentials":
      return copy.vaultConnectInvalidCredentials;
    case "account-refused": {
      const known = connectionAnswerText(cause);
      if (known === null) return copy.vaultConnectAccountRefused;
      return fill(
        known.sign === "client-version"
          ? copy.vaultConnectClientVersion
          : copy.vaultConnectAccountRefusedAnswer,
        { answer: known.answer },
      );
    }
    case "wrong-password":
      return copy.vaultConnectWrongPassword;
    case "owns-organization":
      return copy.vaultConnectOwnsOrganization;
    case "unsupported-kdf":
    case "unsupported-keys":
      return copy.vaultConnectUnsupported;
    case "rate-limited":
    case "unreachable":
    case "busy":
    case "setting-up":
      return copy.vaultConnectBusy;
    case "connected":
      return copy.vaultConnectConnected;
    // Only a personal Environment's pilot shows the form: the person has not
    // confirmed that it ends.
    case "pilot-0197":
      return copy.vaultConnectPilotUnconfirmed;
    case "not-offered":
    case "not-connected":
      return copy.vaultConnectNotOffered;
    case "failed":
      return copy.vaultConnectFailed;
    default:
      return null;
  }
}

/** Why the invitation the person asked for was refused, in the page's
 * words: one sentence that says what to do; null for none. */
export function inviteRefusalText(reason: unknown, copy: Copy): string | null {
  switch (reason) {
    case "email-invalid":
      return copy.vaultInviteEmailInvalid;
    case "same-account":
      return copy.vaultInviteSameAccount;
    case "invited":
      return copy.vaultInviteInvited;
    // No vault yet, or a setup that still creates it.
    case "not-connected":
    case "setting-up":
      return copy.vaultInviteNotReady;
    case "rate-limited":
    case "unreachable":
    case "busy":
      return copy.vaultConnectBusy;
    case "not-offered":
    case "pilot-0197":
      return copy.vaultConnectNotOffered;
    case "failed":
      return copy.vaultInviteFailed;
    default:
      return null;
  }
}

/** The form's values as the person typed them: every field filled in. */
export const connectionFilled = (
  values: Readonly<Record<string, string>>,
): boolean =>
  ["clientId", "clientSecret", "masterPassword"].every(
    (field) => (values[field] ?? "").trim() !== "",
  );

/** Bitwarden's own account creation of each region, where step 1 leads:
 * the EU's first, the US's for a person who uses bitwarden.com. */
export const bitwardenSignUps: Readonly<Record<BitwardenRegion, string>> = {
  eu: "https://vault.bitwarden.eu/#/signup",
  us: "https://vault.bitwarden.com/#/signup",
};

/** Step 1's way to Bitwarden: the button to the sign-up of the region
 * chosen (the EU unless the person asked for the other), and the small
 * switch to the other region's. */
export function signUpLinks(
  region: BitwardenRegion,
  copy: Copy,
): Readonly<{
  open: Readonly<{ label: string; href: string }>;
  other: Readonly<{ label: string; region: BitwardenRegion }>;
}> {
  const other: BitwardenRegion = region === "eu" ? "us" : "eu";
  return {
    open: {
      label: fill(copy.vaultConnectOpen, {
        service: bitwardenServices[region],
      }),
      href: bitwardenSignUps[region],
    },
    other: {
      label: fill(copy.vaultConnectOther, {
        service: bitwardenServices[other],
      }),
      region: other,
    },
  };
}

/** Bitwarden's own screens the connection's steps show, with the place to
 * fill in ringed (`src/launchpad/images/bitwarden-<name>-<locale>.webp`):
 * `signup`, the e-mail of a new account; `api-key`, the "API key" window's
 * client_id and client_secret. */
export type ConnectionPicture = "signup" | "api-key";

/** The connection's words that depend on what the page knows: the picture
 * of the vault between the person's Bitwarden and the agents, by the name
 * the vault gets (its accessible name), and the alternative texts of
 * Bitwarden's screens, by step. */
export function connectionPictures(
  vault: string,
  copy: Copy,
): Readonly<{
  label: string;
  steps: readonly Readonly<{ name: ConnectionPicture; alt: string }>[];
}> {
  return {
    label: fill(copy.vaultConnectPicture, { name: vault }),
    steps: [
      { name: "signup", alt: copy.vaultConnectSignUpPicture },
      { name: "api-key", alt: copy.vaultConnectApiKeyPicture },
    ],
  };
}

/** How soon the page is read again while a setup creates the vault. */
export const vaultPageSetupPollMs = 2_000;

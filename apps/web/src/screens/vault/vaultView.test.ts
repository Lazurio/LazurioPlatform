import { expect, test } from "bun:test";
import {
  parseVaultMembership,
  parseVaultPage,
} from "@lazurio/platform/launchpad/vault-page-view";
import { type VaultWords, vaultView, vaultWordKeys } from "./vaultView";

const id = "e24b6fb3-f677-4621-8028-d0aa6645ff4d";
const facts = {
  vault: "https://vault.example.lazurio.io",
  account: "agents@vault.example.lazurio.io",
  name: "Vault",
  team: false,
};
const connected = {
  state: "connected",
  organizationId: id,
  collectionId: id,
  organization: "Vault",
};
const statuses = [
  ...[
    "workstation",
    "folder-unreadable",
    "handover-missing",
    "handover-unreadable",
    "not-operator",
    "no-vault",
    "no-tailnet",
    "connection-unreadable",
  ].map((reason) => ({ state: "unsupported", reason })),
  { state: "needs-connection" },
  ...["own", "pilot-0197"].flatMap((origin) =>
    [{}, { region: "eu" }].flatMap((region) =>
      [
        { state: "not-set-up", next: "vault" },
        { state: "creating" },
        { state: "not-allowed" },
        ...[0, 1, 2, 5, null].map((items) => ({ ...connected, items })),
        { state: "revoked" },
        { state: "unreachable", reason: "timeout" },
        ...["free-organization-limit", "account-missing", "other"].map(
          (reason) => ({
            state: "failed",
            stage: "vault",
            reason,
            fallback: "agent",
          }),
        ),
      ].map((state) => ({ ...facts, origin, ...region, ...state })),
    ),
  ),
];
const people = [
  null,
  ...[
    "no-account",
    "awaiting-password",
    "not-invited",
    "invitation-pending",
    "accepted",
    "member",
    "revoked",
  ].map((state) => ({ kind: "vault-member", state, signIn: true })),
  ...["no-username", "not-managed", "unreachable"].map((reason) => ({
    kind: "vault-member-unknown",
    reason,
  })),
];

const page = (status: object, environment = "work", setup: unknown = null) => {
  const read = parseVaultPage({
    kind: "vault-page",
    status: { kind: "vault-status", ...status },
    setup,
    environment,
  });
  if (read === null) throw new Error(`not read: ${JSON.stringify(status)}`);
  return read;
};

test("every state of the vault finds its words in this web", () => {
  const missing = new Set<string>();
  const words = new Proxy({} as VaultWords, {
    get: (_, key) => {
      if (!(vaultWordKeys as readonly unknown[]).includes(key))
        missing.add(String(key));
      return String(key);
    },
  });
  for (const status of statuses)
    for (const person of people)
      for (const environment of ["personal", "work", "team"])
        for (const setup of [null, "vault"])
          vaultView(
            page(status, environment, setup),
            person === null ? null : parseVaultMembership(person),
            words,
          );
  expect([...missing]).toEqual([]);
});

test("a person without an account is led to finish it, a member to the vault", () => {
  const words = Object.fromEntries(
    vaultWordKeys.map((key) => [key, key]),
  ) as VaultWords;
  const model = page({ ...facts, origin: "own", ...connected, items: 3 });
  const actions = (state: string) =>
    vaultView(
      model,
      parseVaultMembership({ kind: "vault-member", state, signIn: true }),
      words,
    ).actions.map(({ control }) => control);
  expect(actions("no-account")).toEqual(["account"]);
  expect(actions("member")).toEqual(["add", "open"]);
  // Who the person is there did not come: nothing to open is claimed.
  expect(vaultView(model, null, words).actions).toEqual([]);
});

test("the steps of the Bitwarden extension go with a vault that works", () => {
  const words = Object.fromEntries(
    vaultWordKeys.map((key) => [key, key]),
  ) as VaultWords;
  const member = parseVaultMembership({
    kind: "vault-member",
    state: "member",
    signIn: true,
  });
  const guide = (status: object) =>
    vaultView(page(status), member, words).guide;
  const steps = guide({ ...facts, origin: "own", ...connected, items: 1 });
  expect(steps?.steps.map(({ value }) => value)).toContain(facts.vault);
  expect(guide({ state: "unsupported", reason: "no-vault" })).toBeNull();
});

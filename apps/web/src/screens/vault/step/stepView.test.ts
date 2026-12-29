import { expect, test } from "bun:test";
import type { MessageKey } from "@lazurio/platform/launchpad/messages";
import {
  connectionRefusalText,
  inviteRefusalText,
  parseVaultMembership,
  parseVaultPage,
  signUpLinks,
} from "@lazurio/platform/launchpad/vault-page-view";
import {
  itemLine,
  parseRequestView,
  refusalText,
} from "@lazurio/platform/launchpad/vault-requests-view";
import { vaultWordKeys } from "../vaultView";
import {
  connectView,
  inviteView,
  vaultStepHref,
  vaultStepPlace,
} from "./stepView";
import { stepWordKeys } from "./words";

const id = "e24b6fb3-f677-4621-8028-d0aa6645ff4d";
const request = "abcdefghijklmnopqrstuvwx";
const facts = {
  vault: "https://vault.bitwarden.eu",
  account: "agents@example.com",
  name: "Example",
  team: false,
  origin: "own",
  region: "eu",
};
const connected = {
  ...facts,
  state: "connected",
  organizationId: id,
  collectionId: id,
  organization: "Example",
  items: 2,
};
const page = (status: object, setup: unknown = null) => {
  const read = parseVaultPage({
    kind: "vault-page",
    status: { kind: "vault-status", ...status },
    setup,
    environment: "personal",
  });
  if (read === null) throw new Error(`not read: ${JSON.stringify(status)}`);
  return read;
};
const copy = new Proxy({} as Readonly<Record<MessageKey, string>>, {
  get: (_, key) => String(key),
});
const person = (state: string) =>
  parseVaultMembership({ kind: "vault-member", state, signIn: true });

test("an address leads to a step of the vault only when it names one", () => {
  for (const place of [
    { kind: "connect" },
    { kind: "invite" },
    { kind: "disconnect" },
    { kind: "request", id: request },
  ] as const) {
    const url = new URL(vaultStepHref(place), "https://launchpad.example");
    expect(url.pathname).toBe("/step/settings");
    expect(vaultStepPlace(url.searchParams.get("at"))).toEqual(place);
  }
  for (const at of [
    null,
    "",
    "vault",
    "vault/",
    "vault/open",
    "vault/connect/",
    "vault/connect/more",
    "vault/request",
    "vault/request/",
    "vault/request/../../x",
    `vault/request/${request}/save`,
    `chat/request/${request}`,
  ])
    expect(vaultStepPlace(at)).toBeNull();
});

test("connecting offers what the vault's own rules offer", () => {
  expect(connectView(page({ state: "needs-connection" }), copy)).toMatchObject({
    kind: "form",
    endsPilot: false,
  });
  expect(
    connectView(page({ state: "needs-connection" }, "vault"), copy),
  ).toEqual({ kind: "creating" });
  expect(connectView(page(connected), copy)).toEqual({ kind: "connected" });
  expect(connectView(page({ ...facts, state: "revoked" }), copy)).toMatchObject(
    { kind: "stopped", next: "disconnect" },
  );
  expect(
    connectView(page({ state: "unsupported", reason: "no-vault" }), copy).kind,
  ).toBe("closed");
});

test("an invitation is offered to who has none, and claimed of nobody unknown", () => {
  const view = (state: string) =>
    inviteView(page(connected), person(state), copy, "member");
  expect(view("not-invited")).toEqual({ kind: "form" });
  expect(view("member")).toEqual({ kind: "said", text: "member", sent: true });
  expect(view("invitation-pending")).toMatchObject({
    kind: "said",
    sent: true,
  });
  expect(inviteView(page(connected), null, copy, "member")).toEqual({
    kind: "unknown",
  });
  expect(
    inviteView(page({ state: "needs-connection" }), null, copy, "member"),
  ).toMatchObject({ kind: "said", sent: false });
});

/** Every reason the Launchpad's own rules know. */
const refusals = (
  await Promise.all(
    ["vault-page-view", "vault-requests-view"].map((name) =>
      Bun.file(
        new URL(`../../../../../../src/launchpad/${name}.ts`, import.meta.url),
      ).text(),
    ),
  )
).flatMap((source) =>
  [...source.matchAll(/case "([a-z\d-]+)":/g)].map(([, reason]) => reason),
);

test("every refusal and line of a step finds its words in this web", () => {
  const known: readonly string[] = [...vaultWordKeys, ...stepWordKeys];
  const missing = new Set<string>();
  const words = new Proxy({} as Readonly<Record<MessageKey, string>>, {
    get: (_, key) => {
      if (!known.includes(String(key))) missing.add(String(key));
      return String(key);
    },
  });
  expect(refusals).toContain("client-id-invalid");
  expect(refusals).toContain("values-invalid");
  for (const reason of [...refusals, "something-new"]) {
    connectionRefusalText(reason, words);
    connectionRefusalText(reason, words, "invalid_grant");
    inviteRefusalText(reason, words);
    refusalText(reason, words);
  }
  signUpLinks("eu", words);
  signUpLinks("us", words);
  const asked = parseRequestView({
    id: request,
    item: "Shop",
    need: "sign-in to the shop",
    why: "To read orders.",
    where: "In the shop's settings.",
    fields: [{ name: "Password", secret: true }],
    state: "pending",
  });
  if (asked === null) throw new Error("the request was not read");
  itemLine(asked, words);
  for (const status of [
    { state: "needs-connection" },
    connected,
    { ...facts, state: "revoked" },
    { ...facts, state: "not-set-up", next: "vault" },
    { ...facts, state: "unreachable", reason: "timeout" },
    { ...facts, origin: "pilot-0197", region: undefined, state: "revoked" },
  ])
    for (const setup of [null, "vault"]) {
      connectView(page(status, setup), words);
      for (const state of ["not-invited", "accepted", "revoked"])
        inviteView(page(status, setup), person(state), words, "member");
    }
  expect([...missing]).toEqual([]);
});

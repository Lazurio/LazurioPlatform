import { expect, test } from "bun:test";
import { parseConnectionsOverview } from "@lazurio/platform/launchpad/connections-view";
import { parseSshOverview } from "@lazurio/platform/launchpad/ssh-view";
import {
  parseVaultMembership,
  parseVaultPage,
} from "@lazurio/platform/launchpad/vault-page-view";
import { basicSteps, devicesStep, onboarding, vaultStep } from "./startView";

test("a basic nothing could read is not done", () => {
  expect(basicSteps(undefined)).toBeNull();
  expect(basicSteps({ github: "connected" })).toEqual([
    { step: "ai", state: "unknown" },
    { step: "github", state: "done" },
    { step: "content", state: "unknown" },
  ]);
  expect(
    basicSteps({
      buddy: "missing",
      ai: "ready",
      github: "missing",
      content: "failed",
    }),
  ).toEqual([
    { step: "buddy", state: "missing" },
    { step: "ai", state: "done" },
    { step: "github", state: "missing" },
    { step: "content", state: "failed" },
  ]);
});

const id = "e24b6fb3-f677-4621-8028-d0aa6645ff4d";
const vault = (status: object, environment = "work") => {
  const read = parseVaultPage({
    kind: "vault-page",
    status: {
      kind: "vault-status",
      vault: "https://vault.example.lazurio.io",
      account: "a@example.com",
      name: null,
      team: false,
      origin: "own",
      organizationId: id,
      collectionId: id,
      organization: null,
      items: 0,
      ...status,
    },
    setup: null,
    environment,
  });
  if (read === null) throw new Error("not read");
  return read;
};
const person = (state: string) =>
  parseVaultMembership({ kind: "vault-member", state, signIn: true });

test("the vault is done once the person can enter it", () => {
  const connected = { state: "connected" };
  expect(vaultStep(vault(connected), person("no-account"))).toBe("missing");
  expect(vaultStep(vault(connected), person("member"))).toBe("done");
  expect(vaultStep(vault(connected), null)).toBe("unknown");
  expect(vaultStep(vault(connected, "team"), null)).toBe("done");
  expect(vaultStep(vault({ state: "revoked" }), null)).toBe("failed");
  expect(
    vaultStep(vault({ state: "unreachable", reason: "timeout" }), null),
  ).toBe("unknown");
  // Where there is no vault there is no step.
  const without = { state: "unsupported", reason: "no-vault" };
  expect(vaultStep(vault(without), null)).toBeNull();
});

test("a phone or a key sets the devices, a failed reading does not unset them", () => {
  const phones = (devices: object[], state = "ready", reason?: string) =>
    parseConnectionsOverview({
      kind: "connections",
      state,
      reason,
      devices,
      restart: false,
    });
  const ssh = (keys: object[] | null) =>
    parseSshOverview({
      kind: "ssh-access",
      supported: true,
      keys,
      problem: null,
      computer: { state: "unavailable", missing: [] },
    });
  const outside = {
    origin: "outside",
    type: null,
    fingerprint: null,
    comment: null,
  };
  expect(devicesStep(phones([{ clientId: "a" }]), null)).toBe("done");
  expect(devicesStep(phones([]), ssh([]))).toBe("missing");
  // A key somebody added outside Lazurio is not the person's device.
  expect(devicesStep(phones([]), ssh([outside]))).toBe("missing");
  expect(devicesStep(phones([]), ssh(null))).toBe("unknown");
  expect(devicesStep(null, ssh([]))).toBe("unknown");
  // Codex did not answer, so its phones are not known to be none.
  const silent = phones([], "no-remote-control", "no-daemon");
  expect(devicesStep(silent, ssh([]))).toBe("unknown");
  const old = phones([], "no-remote-control", "unsupported");
  expect(devicesStep(old, ssh([]))).toBe("missing");
});

test("only an Environment with first steps of its own offers them", () => {
  expect(onboarding({}, "hosted-organization-personal")).toBe("basics");
  expect(onboarding({}, "hosted-organization-team")).toBe("none");
  expect(onboarding({ audience: "public" }, null)).toBe("demo");
  expect(
    onboarding({ audience: "public" }, "hosted-organization-personal"),
  ).toBe("demo");
});

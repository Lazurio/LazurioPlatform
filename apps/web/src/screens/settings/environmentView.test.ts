import { expect, test } from "bun:test";
import { messages } from "@lazurio/platform/launchpad/messages";
import { buddyState, supportFacts } from "./environmentView";

test("support is told what the Environment's record says, and nothing of a record it does not know", () => {
  const copy = messages("en");
  const binding = {
    kind: "workspace-vm",
    name: "example",
    owner: { kind: "organization", organization: "example-org", team: null },
    host: { kind: "virtualization-host", id: "host-1" },
  } as unknown as Parameters<typeof supportFacts>[0]["binding"];
  const preset = "hosted-organization-personal";
  expect(supportFacts({ preset, binding }, copy)).toContainEqual([
    copy.machineOwner,
    "example-org",
  ]);
  const other = { owner: {} } as unknown as typeof binding;
  expect(supportFacts({ preset, binding: other }, copy)).toEqual([]);
  expect(supportFacts({ preset, binding: null }, copy)).toEqual([]);
});

test("Buddy is the Environment's own, else the one the account names, and is never claimed when he does not answer", () => {
  const own = { signIn: "not-needed", persona: null } as const;
  const account = (buddy: boolean) => ({ read: true, buddy });
  expect([
    buddyState(null, account(false)),
    buddyState(null, account(true)),
    buddyState({ ...own, state: "works" }, account(false)),
    buddyState(
      { ...own, state: "unknown", reason: "not-running" },
      account(true),
    ),
    buddyState({ ...own, state: "unknown" }, account(true)),
    // The account did not answer: nobody knows whether it names one.
    buddyState(null, { read: false, buddy: false }),
  ]).toEqual([
    "none",
    "available",
    "available",
    "not-running",
    "unknown",
    "unknown",
  ]);
});

import { expect, test } from "bun:test";
import { messages } from "@lazurio/platform/launchpad/messages";
import { basicSteps, type StepReadings, stepFacts } from "./firstSteps";
import type { Profile } from "./profileView";
import type { Reading } from "./readings";

const copy = messages("en");
const retry = () => {};
const read = <A>(value: A, stale = false): Reading<A> => ({
  state: "read",
  value,
  stale,
  asking: false,
  retry,
});
const failed = { state: "failed", retry } as const;
const loading = { state: "loading" } as const;
const none: StepReadings = {
  buddy: read(null),
  ai: failed,
  tools: failed,
  content: failed,
};
const profile = {
  preset: "hosted-organization-personal",
  revision: 7,
  binding: null,
} as unknown as Profile;
const tools = (signIn: object, revision = 7) =>
  read({
    revision,
    sharedEnvironment: false,
    tools: [{ name: "gh", installed: true, signIn }],
  }) as unknown as StepReadings["tools"];
const steps = (
  readings: Partial<StepReadings>,
  buddyHere = false,
  shell: Parameters<typeof stepFacts>[1] = {},
) => {
  const all = { ...none, ...readings };
  return basicSteps(stepFacts(profile, shell, all, buddyHere, "en"), all, copy);
};
const states = (...asks: Parameters<typeof steps>) =>
  Object.fromEntries(
    steps(...asks)?.steps.map(({ basic, state }) => [basic, state]) ?? [],
  );

test("what could not be read is unknown, never missing and never done", () => {
  expect(states({})).toEqual({
    ai: "unknown",
    github: "unknown",
    content: "unknown",
  });
  expect(states({ ai: loading, tools: loading, content: loading })).toEqual({
    ai: "loading",
    github: "loading",
    content: "loading",
  });
  // The last answer known is not what holds now.
  const ai = { state: "connected", providers: [] } as const;
  expect(states({ ai: read(ai) }).ai).toBe("done");
  expect(states({ ai: read(ai, true) }).ai).toBe("unknown");
});

test("Buddy has a step where he lives, also while he does not answer", () => {
  expect(states({ buddy: failed }).buddy).toBeUndefined();
  expect(states({ buddy: failed }, true).buddy).toBe("unknown");
  expect(states({ buddy: loading }, true).buddy).toBe("loading");
});

test("GitHub says what it lacks and waits for the AI", () => {
  const missing = read({ state: "missing", providers: [] } as const);
  const connected = read({ state: "connected", providers: [] } as const);
  const signedOut = tools({ state: "signed-out" });
  expect(steps({ ai: missing, tools: signedOut })?.github?.enabled).toBe(false);
  expect(steps({ ai: connected, tools: signedOut })?.github?.enabled).toBe(
    true,
  );
  const half = steps({
    ai: connected,
    tools: tools({
      state: "signed-in",
      account: "ada",
      ssh: { state: "not-linked" },
    }),
  });
  expect(half?.github?.kind).toBe("reconnect");
  expect(half?.steps.find(({ basic }) => basic === "github")).toMatchObject({
    state: "missing",
    status: copy.startGithubBroken,
  });
});

test("a preparation that stopped is a stop", () => {
  const content = read({
    list: {
      allowed: true,
      items: [
        { kind: "personalspace", login: "ada", state: "absent" } as const,
      ],
    },
    job: {
      id: "1",
      state: "failed",
      steps: [],
      failure: {
        item: { kind: "personalspace", login: "ada" } as const,
        key: "clone",
        code: "x",
        detail: "",
      },
    } as const,
    preparers: [],
  });
  expect(states({ content }).content).toBe("failed");
});

test("a public Environment has none", () => {
  expect(steps({}, false, { audience: "public" })).toBeNull();
});

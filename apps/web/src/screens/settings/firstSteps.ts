import {
  type BuddyReading,
  buddyFact,
  unknownBuddyReading,
} from "@lazurio/platform/launchpad/buddy-view";
import {
  type Basic,
  basicState,
  githubAccount,
  githubFact,
  githubLimitKind,
  githubLimitReset,
  githubRefused,
  responsibleLogin,
} from "@lazurio/platform/launchpad/first-run";
import type { MessageKey } from "@lazurio/platform/launchpad/messages";
import {
  type GithubAction,
  type StartFacts,
  startView,
} from "@lazurio/platform/launchpad/start-view";
import {
  clockTime,
  type parseToolsOverview,
} from "@lazurio/platform/launchpad/tools-view";
import type { Shell } from "@lazurio/platform/shell/contract";
import type { AiReading } from "@lazurio/platform/tools/ai";
import { type ContentReading, contentFactOf } from "./contentView";
import type { Profile } from "./profileView";
import type { Reading } from "./readings";

type Copy = Readonly<Record<MessageKey, string>>;
type Tools = NonNullable<ReturnType<typeof parseToolsOverview>>;

/** Everything the first steps are told from, each as it was read. */
export type StepReadings = Readonly<{
  buddy: Reading<BuddyReading | null>;
  ai: Reading<AiReading>;
  tools: Reading<Tools>;
  content: Reading<ContentReading>;
}>;

/** What holds now, as far as it could be read. */
export const answerOf = <A>(reading: Reading<A>): A | null =>
  reading.state === "read" && !reading.stale ? reading.value : null;

/** The facts of the Launchpad's own first steps (`first-run.ts`). What could
 * not be read is unknown, never missing. */
export function stepFacts(
  { preset, revision, binding }: Profile,
  shell: Pick<Shell, "audience">,
  { buddy, ai, tools, content }: StepReadings,
  /** Whether Buddy lives here, where he himself could not be asked. */
  buddyHere: boolean,
  locale: "cs" | "en",
): StartFacts {
  const overview = answerOf(tools);
  const reading = answerOf(ai);
  const what = answerOf(content);
  const reset = githubLimitReset(overview);
  const kind = githubLimitKind(overview);
  const his =
    buddy.state === "read"
      ? buddy.value
      : buddyHere
        ? unknownBuddyReading
        : null;
  return {
    preset,
    ...(shell.audience === undefined ? {} : { audience: shell.audience }),
    ai: reading?.state ?? (ai.state === "loading" ? "loading" : "unknown"),
    aiReading: reading,
    github: githubFact(overview, revision, responsibleLogin(preset, binding)),
    githubLogin: githubAccount(overview),
    githubRefused: githubRefused(overview),
    githubLimitReset: reset,
    ...(reset === undefined
      ? {}
      : { githubLimitTime: reset === null ? null : clockTime(reset, locale) }),
    ...(kind === undefined ? {} : { githubLimitKind: kind }),
    content:
      what === null
        ? { state: content.state === "loading" ? "loading" : "unknown" }
        : contentFactOf(what),
    list: what?.list ?? null,
    ...(his === null
      ? {}
      : {
          buddy: buddyFact(buddy.state === "loading" ? null : his),
          buddyStep: { reading: his },
        }),
  };
}

/** `unknown` is said as such: a step nothing could read is never done. */
export type StepState = "done" | "missing" | "failed" | "unknown" | "loading";
export type BasicStep = Readonly<{
  basic: Basic;
  state: StepState;
  /** What the Launchpad says of it beside its state. */
  status: string | null;
}>;

/** The required steps in the Launchpad's order, and what GitHub's offers;
 * null where the Environment has none. */
export function basicSteps(
  facts: StartFacts,
  readings: StepReadings,
  copy: Copy,
): Readonly<{ steps: readonly BasicStep[]; github: GithubAction }> | null {
  const view = startView(facts, copy);
  if (view === null) return null;
  const read = {
    buddy: readings.buddy,
    ai: readings.ai,
    github: readings.tools,
    content: readings.content,
  };
  return {
    github: view.github,
    steps: view.steps.map(({ basic, mark, status, warning }) => {
      const state = basicState(facts, basic);
      return {
        basic,
        state:
          state === "missing" && basic === "content" && mark === "failed"
            ? "failed"
            : state === "unknown" && read[basic].state === "loading"
              ? "loading"
              : state,
        // Of an unknown step it says only that it is being checked, except
        // where GitHub itself refuses the connection.
        status:
          state !== "unknown" || (basic === "github" && facts.githubRefused)
            ? (warning ?? status)
            : null,
      };
    }),
  };
}

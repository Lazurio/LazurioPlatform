import { useAtomValue } from "@effect/atom-react";
import { parseAgentEntryAnswer } from "@lazurio/platform/launchpad/agent-entry-view";
import {
  type BuddyReading,
  parseBuddyReading,
} from "@lazurio/platform/launchpad/buddy-view";
import {
  type ContentJob,
  type ContentList,
  parseContentJob,
  parseContentList,
} from "@lazurio/platform/launchpad/content-client";
import { jobStops } from "@lazurio/platform/launchpad/content-view";
import {
  type GithubFact,
  githubFact,
} from "@lazurio/platform/launchpad/first-run";
import { parseToolsOverview } from "@lazurio/platform/launchpad/tools-view";
import {
  readFrameAccount,
  readShellAccount,
} from "@lazurio/platform/shell/account";
import {
  currentEnvironment,
  parseShell,
  type Shell,
  type ShellEnvironment,
} from "@lazurio/platform/shell/contract";
import { mergeAccount } from "@lazurio/platform/shell/merge";
import { shellMessages } from "@lazurio/platform/shell/messages";
import { environmentIdentity } from "@lazurio/platform/shell/view";
import { AsyncResult } from "effect/reactivity";
import { useLocale } from "gt-react";
import { launchpadAtom } from "~/host/launchpad";
import { ask, type Reading, taken, useReading } from "./readings";

/** The Environment's own document, the one Chat's panel is drawn from. */
export async function readShell(signal: AbortSignal): Promise<Shell> {
  const { ok, value } = await ask("/.lazurio/shell.json", { signal });
  return taken(ok ? parseShell(value) : null);
}
export const shellAtom = launchpadAtom("settings:shell", readShell);

/** The person's account; null where this Environment has no way to it or it
 * did not answer. It adds names and other Environments, so nothing waits
 * for it. */
export const accountAtom = launchpadAtom("settings:account", () =>
  readShellAccount(() =>
    readFrameAccount(document.documentElement.lang === "cs" ? "cs" : "en"),
  ),
);

export type Here = Readonly<{
  /** The document with the person's account in it. */
  shell: Shell;
  environment: ShellEnvironment;
  /** Its name as Chat's panel says it. */
  name: string;
  /** Whether the person's account is in the document: without it, what the
   * document does not say is not known. */
  account: boolean;
}>;

/** This Environment as Chat's panel names it. */
export function useHere(): Reading<Here> {
  const locale = useLanguage();
  const reading = useReading(shellAtom);
  const account = AsyncResult.getOrElse(useAtomValue(accountAtom), () => null);
  if (reading.state !== "read") return reading;
  const shell = mergeAccount(reading.value, account);
  const environment = currentEnvironment(shell);
  if (environment === null) return { state: "failed", retry: reading.retry };
  return {
    ...reading,
    value: {
      shell,
      environment,
      account: account !== null,
      name:
        environmentIdentity(shell, environment.id, shellMessages(locale))
          ?.name ?? environment.id,
    },
  };
}

export const useLanguage = (): "cs" | "en" =>
  useLocale() === "cs" ? "cs" : "en";

/** Buddy of this Environment; null where he has none of his own. */
export const buddyAtom = launchpadAtom(
  "settings:buddy",
  async (signal): Promise<BuddyReading | null> => {
    const { ok, status, value } = await ask("/api/buddy", { signal });
    return status === 404 ? null : taken(ok ? parseBuddyReading(value) : null);
  },
);

export const contentAtom = launchpadAtom(
  "settings:content",
  async (
    signal,
  ): Promise<
    Readonly<{ list: ContentList; job: ContentJob | null; github: GithubFact }>
  > => {
    const [list, latest] = await Promise.all([
      ask("/api/content", { signal }),
      ask("/api/content/jobs/latest", { signal }),
    ]);
    const job = latest.ok ? parseContentJob(latest.value) : null;
    return {
      list: taken(list.ok ? parseContentList(list.value) : null),
      job,
      github: await limitOf(job, signal),
    };
  },
);

/** Whether GitHub's limit still lasts: asked only where it stopped the
 * preparation, for nothing else here needs GitHub's own answer. */
async function limitOf(
  job: ContentJob | null,
  signal: AbortSignal,
): Promise<GithubFact> {
  if (job === null || !jobStops(job).some((stop) => stop.cause !== undefined))
    return "unknown";
  const { ok, value } = await ask("/api/tools/status", {
    body: { signIn: true, allowStale: true },
    signal,
  }).catch(() => ({ ok: false, value: null }));
  const tools = ok ? parseToolsOverview(value) : null;
  return githubFact(tools, tools?.revision ?? null);
}

export const agentEntryAtom = launchpadAtom(
  "settings:agent-entry",
  async (signal) => {
    const { ok, value } = await ask("/api/agent-entry", { body: {}, signal });
    return taken(ok ? parseAgentEntryAnswer(value) : null);
  },
);

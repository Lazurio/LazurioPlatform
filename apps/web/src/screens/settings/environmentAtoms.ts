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
import {
  accountDocumentPath,
  accountReadHeaders,
} from "@lazurio/platform/shell/account";
import {
  currentEnvironment,
  parseShell,
  parseShellAccount,
  type Shell,
  type ShellAccount,
  type ShellEnvironment,
} from "@lazurio/platform/shell/contract";
import { mergeAccount } from "@lazurio/platform/shell/merge";
import { shellMessages } from "@lazurio/platform/shell/messages";
import { environmentIdentity } from "@lazurio/platform/shell/view";
import { AsyncResult } from "effect/reactivity";
import { useLocale } from "gt-react";
import { askLaunchpad, launchpadAtom } from "~/host/launchpad";
import { ask, type Reading, taken, useReading } from "./readings";

/** The Environment's own document, the one Chat's panel is drawn from. */
export const shellAtom = launchpadAtom(
  "settings:shell",
  async (signal): Promise<Shell> => {
    const { ok, value } = await ask("/.lazurio/shell.json", { signal });
    return taken(ok ? parseShell(value) : null);
  },
);

/** The person's account; null where this Environment has no way to it or it
 * did not answer. It adds names and other Environments, so nothing waits
 * for it. */
export const accountAtom = launchpadAtom(
  "settings:account",
  async (signal): Promise<ShellAccount | null> => {
    const response = await askLaunchpad(accountDocumentPath, {
      signal,
      headers: accountReadHeaders(
        document.documentElement.lang === "cs" ? "cs" : "en",
      ),
    });
    if (!response.ok) return null;
    try {
      return parseShellAccount(await response.json());
    } catch {
      return null;
    }
  },
);

export type Here = Readonly<{
  /** The document with the person's account in it. */
  shell: Shell;
  environment: ShellEnvironment;
  /** Its name as Chat's panel says it. */
  name: string;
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
    state: "read",
    retry: reading.retry,
    value: {
      shell,
      environment,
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
  ): Promise<Readonly<{ list: ContentList; job: ContentJob | null }>> => {
    const [list, job] = await Promise.all([
      ask("/api/content", { signal }),
      ask("/api/content/jobs/latest", { signal }),
    ]);
    return {
      list: taken(list.ok ? parseContentList(list.value) : null),
      job: job.ok ? parseContentJob(job.value) : null,
    };
  },
);

export const agentEntryAtom = launchpadAtom(
  "settings:agent-entry",
  async (signal) => {
    const { ok, value } = await ask("/api/agent-entry", { body: {}, signal });
    return taken(ok ? parseAgentEntryAnswer(value) : null);
  },
);

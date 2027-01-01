import { useAtomValue } from "@effect/atom-react";
import { parseAgentEntryAnswer } from "@lazurio/platform/launchpad/agent-entry-view";
import { parseBotsAnswer } from "@lazurio/platform/launchpad/bots-view";
import {
  type BuddyReading,
  parseBuddyReading,
} from "@lazurio/platform/launchpad/buddy-view";
import {
  type ContentJob,
  parseContentJob,
  parseContentList,
} from "@lazurio/platform/launchpad/content-client";
import {
  jobStops,
  unpreparedCodes,
} from "@lazurio/platform/launchpad/content-view";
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
import { parseAiAnswer } from "@lazurio/platform/tools/ai";
import { AsyncResult } from "effect/reactivity";
import { useLocale } from "gt-react";
import { launchpadAtom } from "~/host/launchpad";
import type { ContentReading } from "./contentView";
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

/** Lazurio Bots as the intake of work sees them. */
export const botsAtom = launchpadAtom("settings:bots", async (signal) => {
  const { ok, value } = await ask("/api/bots", { signal });
  return taken(ok ? parseBotsAnswer(value) : null);
});

/** The AI as Codex and Claude answer it. */
export const aiAtom = launchpadAtom("settings:ai", async (signal) => {
  const { ok, value } = await ask("/api/ai", { signal });
  return taken(ok ? parseAiAnswer(value) : null);
});

/** The tools with who is signed in to them, GitHub's `gh` among them. */
export const toolsAtom = launchpadAtom("settings:tools", async (signal) => {
  const { ok, value } = await ask("/api/tools/status", {
    body: { signIn: true, allowStale: true },
    signal,
  });
  return taken(ok ? parseToolsOverview(value) : null);
});

export const contentAtom = launchpadAtom(
  "settings:content",
  async (signal): Promise<ContentReading> => {
    const [list, latest] = await Promise.all([
      ask("/api/content", { signal }),
      ask("/api/content/jobs/latest", { signal }),
    ]);
    // Only 404 says that nothing was prepared yet. A preparation that cannot
    // be read may have stopped, and then nothing may start it by itself.
    const job =
      latest.status === 404
        ? null
        : taken(latest.ok ? parseContentJob(latest.value) : null);
    return {
      list: taken(list.ok ? parseContentList(list.value) : null),
      job,
      preparers: await preparersOf(job, signal),
    };
  },
);

const mayPrepare = new Map<string, boolean>();

/** The Organizations that stopped because their root is not prepared, and
 * that the person's GitHub account may prepare. Asked once for each stop. */
async function preparersOf(
  job: ContentJob | null,
  signal: AbortSignal,
): Promise<readonly string[]> {
  if (job === null) return [];
  const logins = jobStops(job).flatMap(({ item, code }) =>
    item.kind === "organization" && unpreparedCodes.includes(code)
      ? [item.login]
      : [],
  );
  const may = await Promise.all(
    logins.map(async (login) => {
      const key = `${job.id}:${login}`;
      const known = mayPrepare.get(key);
      if (known !== undefined) return known;
      const { ok, value } = await ask(
        `/api/content/root-access?org=${encodeURIComponent(login)}`,
        { signal },
      ).catch(() => ({ ok: false, value: null }));
      const write = ok && (value as { write?: unknown } | null)?.write === true;
      if (ok) mayPrepare.set(key, write);
      return write;
    }),
  );
  return logins.filter((_, index) => may[index]);
}

export const agentEntryAtom = launchpadAtom(
  "settings:agent-entry",
  async (signal) => {
    const { ok, value } = await ask("/api/agent-entry", { body: {}, signal });
    return taken(ok ? parseAgentEntryAnswer(value) : null);
  },
);

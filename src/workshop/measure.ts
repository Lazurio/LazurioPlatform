import type { Chat, ChatTask } from "./chat";
import type { WorkshopRun } from "./git";
import { type TaskFacts, type Verdict, verdictOf } from "./model";
import {
  type HeldPath,
  heldPaths,
  type MergedHeads,
  mountPoints,
  type Starts,
  type Surroundings,
  startTexts,
  taskFacts,
} from "./scan";

/** A folder to judge: a task of the workshop, or an older worktree. */
export type Place = Readonly<{ name: string; path: string }>;
export type Measured = Place & Readonly<{ facts: TaskFacts; verdict: Verdict }>;

export type Look = Surroundings &
  Readonly<{ processesUnread: readonly string[] }>;

/** What runs, starts and is mounted around the tasks, at this moment. */
export async function lookAround(
  input: Readonly<{
    host: WorkshopRun;
    home: string;
    chat: Chat;
    mergedHeads: MergedHeads;
    existing: boolean;
    proc?: string | undefined;
  }>,
): Promise<Look> {
  const { host, home, chat, mergedHeads, existing, proc } = input;
  const [processes, starts, chatTasks, mounts]: [
    Readonly<{ held: readonly HeldPath[]; unread: readonly string[] }>,
    Starts,
    readonly ChatTask[] | null,
    readonly string[],
  ] = await Promise.all([
    heldPaths(proc),
    startTexts(host, home),
    chat.tasks(),
    mountPoints(proc),
  ]);
  return {
    host,
    held: processes.held,
    processesUnread: processes.unread,
    starts,
    chat,
    chatTasks,
    mounts,
    mergedHeads,
    existing,
  };
}

/** Null when the folder went away while it was being read. */
export async function measure(
  place: Place,
  look: Look,
  now: number,
  days: number,
): Promise<Measured | null> {
  const facts = await taskFacts(place.path, look).catch(() => null);
  return facts === null
    ? null
    : { ...place, facts, verdict: verdictOf(facts, now, days) };
}

/** The largest first. */
export async function measureAll(
  places: readonly Place[],
  look: Look,
  now: number,
  days: number,
): Promise<readonly Measured[]> {
  const measured: Measured[] = [];
  const queue = [...places];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const one = await measure(next, look, now, days);
        if (one !== null) measured.push(one);
      }
    }),
  );
  return measured.sort((a, b) => b.facts.bytes - a.facts.bytes);
}

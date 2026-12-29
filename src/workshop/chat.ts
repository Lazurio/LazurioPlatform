import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { userT3 } from "../t3-links/live";
import { openChatT3Rpc, type T3StreamRpc } from "../t3-links/rpc";
import { chatT3Home } from "../t3-links/settings";
import { ask, type WorkshopRun } from "./git";

// What the workshop asks the Chat (T3 Code) of this Environment: whether a
// thread is at work, and what its scheduled tasks say. It reads through T3
// Code's own command and API, never its database, and changes nothing.

/** `unknown` is never read as "not running". */
export type ThreadState = Readonly<{
  kind: "running" | "resting" | "gone" | "unknown";
  lastChange: number;
}>;

/** An enabled scheduled task: its title and prompt as one text, and the
 * thread it goes on in. */
export type ChatTask = Readonly<{
  id: string;
  text: string;
  thread: string | null;
}>;

export type Chat = Readonly<{
  thread(id: string): Promise<ThreadState>;
  /** Null when the Chat did not answer. */
  tasks(): Promise<readonly ChatTask[] | null>;
}>;

/** States in which a thread does nothing until somebody writes to it. Any
 * other, also one a later T3 Code adds, counts as running. */
const resting: ReadonlySet<string> = new Set([
  "idle",
  "completed",
  "interrupted",
  "failed",
  "cancelled",
  "rolled_back",
]);

const isThreadId = (id: string) =>
  /^[A-Za-z0-9][A-Za-z0-9:_-]{0,127}$/.test(id);
const unknown: ThreadState = { kind: "unknown", lastChange: 0 };
const gone: ThreadState = { kind: "gone", lastChange: 0 };

type Json = Readonly<Record<string, unknown>>;
const object = (value: unknown): Json | null =>
  value !== null && typeof value === "object" ? (value as Json) : null;
const parsed = (text: string): Json | null => {
  try {
    return object(JSON.parse(text));
  } catch {
    return null;
  }
};

/** What `t3 thread read --json` printed. */
export function threadState(stdout: string): ThreadState {
  const answer = parsed(stdout);
  if (object(answer?.error)?.code === "thread_not_found") return gone;
  const thread = object(answer?.thread);
  if (thread === null || typeof thread.status !== "string") return unknown;
  const lastChange = Date.parse(String(thread.updatedAt));
  const { blockedOnThreadWait: waits, pendingBackgroundTasks: background } =
    thread;
  // T3 Code always says both. An answer without them is not one about rest.
  if (
    Number.isNaN(lastChange) ||
    typeof waits !== "boolean" ||
    !Array.isArray(background)
  )
    return unknown;
  return {
    kind:
      resting.has(thread.status) && !waits && background.length === 0
        ? "resting"
        : "running",
    lastChange,
  };
}

/** The enabled tasks of one `scheduledTasks.subscribe` answer; null when it
 * is not one, or when a task in it cannot be understood. */
export function chatTasks(value: unknown): readonly ChatTask[] | null {
  const tasks = object(value)?.tasks;
  if (!Array.isArray(tasks)) return null;
  const found: ChatTask[] = [];
  for (const one of tasks) {
    const task = object(one);
    if (
      task === null ||
      typeof task.id !== "string" ||
      typeof task.title !== "string" ||
      typeof task.prompt !== "string" ||
      typeof task.enabled !== "boolean" ||
      // Null is a task without a thread; a missing one is not an answer.
      (task.threadId !== null &&
        (typeof task.threadId !== "string" || !isThreadId(task.threadId)))
    )
      return null;
    if (task.enabled)
      found.push({
        id: task.id,
        text: `${task.title}\n${task.prompt}`,
        thread: task.threadId as string | null,
      });
  }
  return found;
}

/** An Environment without T3 Code has no Chat to ask. */
const noChat: Chat = {
  thread: async () => gone,
  tasks: async () => [],
};
const silentChat: Chat = {
  thread: async () => unknown,
  tasks: async () => null,
};

export async function openChat(host: WorkshopRun, home: string): Promise<Chat> {
  const t3 = await userT3(home, host.env.PATH);
  if (t3 === undefined) {
    const used = await lstat(join(home, chatT3Home)).then(
      () => true,
      (error: NodeJS.ErrnoException) => error.code !== "ENOENT",
    );
    // Its data without its program: something is broken, not absent.
    return used ? silentChat : noChat;
  }
  const env = {
    HOME: home,
    ...(host.env.PATH === undefined ? {} : { PATH: host.env.PATH }),
  };
  const open = openChatT3Rpc({
    home,
    uid: process.getuid?.(),
    t3,
    run: host.run,
    env,
    scopes: ["orchestration:read"],
    label: "Lazurio workshop",
    requestTimeoutMs: 30_000,
  });
  const known = new Map<string, Promise<ThreadState>>();
  return {
    thread(id) {
      if (!isThreadId(id)) return Promise.resolve(unknown);
      const state =
        known.get(id) ??
        ask({ run: host.run, env }, [
          t3,
          "thread",
          "read",
          "--limit",
          "1",
          "--max-chars",
          "1",
          "--json",
          id,
        ]).then((answer) => threadState(answer.stdout));
      known.set(id, state);
      return state;
    },
    async tasks() {
      let rpc: T3StreamRpc | string;
      try {
        rpc = await open();
      } catch {
        return null;
      }
      if (typeof rpc === "string") return null;
      try {
        const answer = await rpc.first("scheduledTasks.subscribe", {});
        return answer.ok ? chatTasks(answer.value) : null;
      } finally {
        await rpc.close();
      }
    },
  };
}

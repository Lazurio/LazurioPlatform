// Lazurio Bots as the intake reaches it: the contract of lazurio/work.md in Lazurio/lazurio-bots, over HTTP on this computer.
// A poll opens the source and reads how all its work stands; until the next poll the intake judges by that reading.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { RunReceipt } from "./github/recovery";
import {
  type WorkDoor,
  WorkRefusal,
  type WorkRefusalCode,
  type WorkSource,
} from "./work";

const CONTRACT = 1;
const TIMEOUT_MS = 30_000;

const viewSchema = z.object({
  id: z.string(),
  run: z.string(),
  state: z.enum(["queued", "running", "waiting", "held", "ended"]),
  waitsFor: z.enum(["person", "team"]).optional(),
  /** Bots starts it again by itself, so it waits on purpose. */
  retries: z.boolean().optional(),
  outcome: z.enum(["completed", "failed", "cancelled"]).optional(),
  createdAt: z.number(),
  startedAt: z.number().optional(),
  finishedAt: z.number().optional(),
  progressAt: z.number().optional(),
  report: z.string().optional(),
  cause: z.string().optional(),
  result: z.object({ kind: z.string(), url: z.string().optional() }).optional(),
});
export type WorkView = z.infer<typeof viewSchema>;
const openedSchema = z.object({
  bot: z.object({ id: z.string(), name: z.string() }),
  /** Whether the bot's AI is signed in, where Bots knows it. */
  ai: z.enum(["ready", "signed-out"]).optional().catch(undefined),
});
const listSchema = z.object({ work: z.array(viewSchema) });
const takenSchema = z.object({ duplicate: z.boolean(), work: viewSchema });
const stoppedSchema = z.object({ work: viewSchema });
const healthSchema = z.object({ contract: z.number() });
const refusedSchema = z.object({ error: z.string(), code: z.string() });

const KNOWN: ReadonlySet<string> = new Set<WorkRefusalCode>([
  "paused",
  "full",
  "busy",
  "changed",
  "not-open",
  "bot-missing",
  "bot-ambiguous",
]);

/** The address the running server wrote into its data folder, once the process that wrote it answers there. */
export async function botsAddress(dataDir: string): Promise<string | null> {
  try {
    const recorded = z
      .object({ url: z.url(), pid: z.number() })
      .parse(
        JSON.parse(await readFile(join(dataDir, "listen-url.json"), "utf8")),
      );
    const health = z.object({ pid: z.number() }).parse(
      await (
        await fetch(`${recorded.url}/api/health`, {
          signal: AbortSignal.timeout(2_000),
          redirect: "error",
        })
      ).json(),
    );
    return health.pid === recorded.pid ? recorded.url : null;
  } catch {
    return null;
  }
}

/** A run as the intake's rules read it. Its conversation is Bots' own matter: what the rules ask of it goes by the run. */
const receiptOf = (view: WorkView): RunReceipt & { id: string } => ({
  id: view.run,
  threadId: view.run,
  status:
    view.state === "held"
      ? "completed"
      : view.state === "ended"
        ? (view.outcome ?? "failed")
        : view.state,
  createdAt: view.createdAt,
  startedAt: view.startedAt,
  finishedAt: view.finishedAt,
  asked: view.waitsFor === "person" ? true : undefined,
  output: view.report,
  cause: view.cause,
  result: view.result,
});

export function botsDoor(options: {
  /** The source's name in Bots, such as `github`. */
  source: string;
  address: () => Promise<string | null>;
}) {
  const base = `/api/lazurio/work/${options.source}`;
  let views = new Map<string, WorkView>();
  let ai: "ready" | "signed-out" | undefined;

  const call = async <T>(
    path: string,
    schema: z.ZodType<T>,
    method = "GET",
    body?: unknown,
    signal: AbortSignal = AbortSignal.timeout(TIMEOUT_MS),
  ): Promise<T> => {
    const address = await options.address();
    if (!address)
      throw new WorkRefusal("unreachable", "Lazurio Bots does not run");
    let response: Response;
    let answer: unknown;
    try {
      response = await fetch(address + path, {
        method,
        redirect: "error",
        signal,
        ...(body === undefined
          ? {}
          : {
              headers: { "content-type": "application/json" },
              body: JSON.stringify(body),
            }),
      });
      answer = await response.json();
    } catch (error) {
      throw new WorkRefusal(
        "unreachable",
        `Lazurio Bots does not answer: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!response.ok) {
      const refused = refusedSchema.safeParse(answer).data;
      const code = refused?.code ?? "failed";
      throw new WorkRefusal(
        KNOWN.has(code) ? (code as WorkRefusalCode) : "failed",
        refused?.error ?? `Lazurio Bots answered ${response.status}`,
      );
    }
    const parsed = schema.safeParse(answer);
    if (!parsed.success)
      throw new WorkRefusal(
        "failed",
        `Lazurio Bots answered ${method} ${path} with something else than the contract says`,
      );
    return parsed.data;
  };

  /** Throws unless a server answers that takes work by this contract. Lazurio MausBot, with an intake of its own, does not. */
  const speaks = async (signal?: AbortSignal): Promise<void> => {
    const { contract } = await call(
      "/api/lazurio/work",
      healthSchema,
      "GET",
      undefined,
      signal,
    );
    if (contract !== CONTRACT)
      throw new WorkRefusal(
        "failed",
        `Lazurio Bots speaks contract ${contract} of handing work over, this intake ${CONTRACT}`,
      );
  };

  const opened = async (wanted: WorkSource) => {
    await speaks();
    return call(base, openedSchema, "PUT", {
      bot: wanted.bot,
      instructions: wanted.instructions,
      maxPending: wanted.maxPending,
    });
  };

  const door: WorkDoor = {
    async open(wanted) {
      const { bot, ai: now } = await opened(wanted);
      ai = now;
      const { work } = await call(base, listSchema);
      views = new Map(work.map((view) => [view.run, view]));
      return { bot };
    },
    async take(work) {
      if (ai === "signed-out")
        throw new WorkRefusal(
          "signed-out",
          "the bot's AI is signed out; the work waits until somebody signs it in",
        );
      const { duplicate, work: view } = await call(
        base,
        takenSchema,
        "POST",
        work,
      );
      views.set(view.run, view);
      return { run: view.run, duplicate };
    },
  };
  const live = (run: string): false | "live" | "asked" => {
    const view = views.get(run);
    if (!view || view.state === "ended" || !view.waitsFor) return false;
    return view.waitsFor === "person" ? "asked" : "live";
  };
  return {
    work: door,
    speaks,
    /** When the oldest work Bots took and has not begun was handed over; throws when all of it, finding Bots included, gave no real answer in that time. */
    async oldestWaiting(withinMs: number): Promise<number | undefined> {
      const signal = AbortSignal.timeout(withinMs);
      const late = new Promise<never>((_, reject) =>
        signal.addEventListener("abort", () =>
          reject(
            new WorkRefusal(
              "unreachable",
              `Lazurio Bots did not answer within ${withinMs} ms`,
            ),
          ),
        ),
      );
      const asked = (async () => {
        await speaks(signal);
        return call(base, listSchema, "GET", undefined, signal);
      })();
      const { work } = await Promise.race([asked, late]);
      const waiting = work.filter(
        (view) => view.state === "queued" && !view.retries,
      );
      return waiting.length
        ? Math.min(...waiting.map((view) => view.createdAt))
        : undefined;
    },
    /** Undefined where Bots does not know. */
    aiReady: () => (ai === undefined ? undefined : ai === "ready"),
    runState: (run: string): RunReceipt | null => {
      const view = views.get(run);
      return view ? receiptOf(view) : null;
    },
    runs: () =>
      [...views.values()].map((view) => ({
        ...receiptOf(view),
        deliveryId: view.id,
      })),
    progressAt: (run: string) => views.get(run)?.progressAt,
    workLive: live,
    /** Asks Bots to end the run and all it handed on. Whether it ended is for the next reading to say. */
    async cancelRun(run: string, reason: string): Promise<void> {
      const view = views.get(run);
      if (!view) return;
      await call(`${base}/stop`, stoppedSchema, "POST", {
        id: view.id,
        reason: reason.slice(0, 300),
      });
    },
  };
}

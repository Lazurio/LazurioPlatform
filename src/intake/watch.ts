// Watches Lazurio Bots from outside: whether they answer a real request and
// whether work they took begins. What stays wrong is kept on the disk, and what
// lasts is told to one person in one issue. Bots is never started or stopped
// here (docs/intake.md, "Watching Bots").
import { mkdir, readFile } from "node:fs/promises";
import { hostname } from "node:os";
import { basename, dirname } from "node:path";
import { z } from "zod";
import { writeDurableFile } from "../update/durable-file";
import { type GhRunner, ghFailure } from "./github/gh";

export const WATCH_EVERY_MS = 30_000;
/** A fault is kept and shown once it lasts this long, and is over once nothing was wrong for as long; told once it lasts WATCH_TOLD_MS. */
export const WATCH_KEPT_MS = 2 * 60_000;
export const WATCH_TOLD_MS = 10 * 60_000;
/** Work Bots took and did not begin for this long. */
export const WATCH_LATE_MS = 30 * 60_000;
const RETELL_MS = 5 * 60_000;
const PAST = 20;
const ISSUE_PAGES = 50;

export type BotsFaultKind = "no-answer" | "work-waits";

const faultSchema = z.object({
  kind: z.enum(["no-answer", "work-waits"]),
  since: z.number(),
  /** The issue that told it. */
  issue: z.string().optional(),
  /** Why nobody could be told yet. */
  untold: z.string().optional(),
});
const reportSchema = z.object({
  version: z.literal(1),
  at: z.number(),
  /** The last answer and how long Bots took for it. */
  answered: z.object({ at: z.number(), ms: z.number() }).optional(),
  /** Since when the oldest work Bots has not begun waits. */
  oldestWaiting: z.number().optional(),
  /** Lazurio MausBot answers in the place of Bots, so how Bots would stand is not asked. */
  mausbot: z.boolean().optional(),
  /** The last look found something wrong that is not worth keeping yet: neither a fault nor health. */
  unsure: z.boolean().optional(),
  fault: faultSchema.optional(),
  past: z.array(
    faultSchema.extend({
      until: z.number(),
      /** Its issue does not say yet that it is over, or, without one, nobody was told of it yet though it lasted. */
      endUntold: z.boolean().optional(),
      /** It ended because Lazurio MausBot answers in their place. */
      mausbot: z.boolean().optional(),
    }),
  ),
});
export type BotsWatchReport = z.output<typeof reportSchema>;

/** Null where nothing was written yet, or nothing that can be read. */
export async function readWatch(path: string): Promise<BotsWatchReport | null> {
  try {
    return (
      reportSchema.safeParse(JSON.parse(await readFile(path, "utf8"))).data ??
      null
    );
  } catch {
    return null;
  }
}

/** Where a lasting fault is told, and whom. */
export interface WatchAlert {
  repository: string;
  person: string;
}

const WORDS: Readonly<Record<BotsFaultKind, string>> = {
  "no-answer": "Lazurio Bots does not answer",
  "work-waits": "Lazurio Bots takes work and does not begin it",
};
const PAST_WORDS: Readonly<Record<BotsFaultKind, string>> = {
  "no-answer": "Lazurio Bots did not answer",
  "work-waits": "Lazurio Bots took work and did not begin it",
};
const utc = (at: number) => new Date(at).toISOString();

const issuesSchema = z.array(
  z.object({
    html_url: z.string(),
    number: z.number().int(),
    body: z.string().nullable().optional(),
    pull_request: z.unknown().optional(),
  }),
);
const issueSchema = z.object({ html_url: z.string() });

/** One open issue of this Environment for every fault: found again by its marker, so neither a restart nor a lost file opens a second one. */
export function issueTeller(
  gh: GhRunner,
  alert: WatchAlert,
  environment: string = hostname(),
) {
  const marker = `<!-- lazurio-bots-watch: ${environment} -->`;
  const call = async <T>(
    path: string,
    schema: z.ZodType<T>,
    fields?: Readonly<Record<string, string>>,
  ): Promise<T> => {
    const result = await gh([
      "api",
      ...(fields ? ["--method", "POST"] : []),
      ...Object.entries(fields ?? {}).flatMap(([name, value]) => [
        "-f",
        `${name}=${value}`,
      ]),
      path,
    ]);
    if (!result.ok) throw ghFailure(path, result);
    return schema.parse(JSON.parse(result.stdout));
  };
  const find = async (login: string) => {
    for (let page = 1; page <= ISSUE_PAGES; page++) {
      const open = await call(
        `repos/${alert.repository}/issues?state=open&creator=${encodeURIComponent(login)}&per_page=100&page=${page}`,
        issuesSchema,
      );
      const found = open.find(
        (issue) => !issue.pull_request && issue.body?.startsWith(marker),
      );
      if (found || open.length < 100) return found;
    }
    throw new Error(
      `${alert.repository} has too many open issues to tell whether one of them is this fault's`,
    );
  };
  /** Every write asks first: a repository may have become public since the last one, and a name of an Environment is nobody else's matter. */
  const write = async (
    path: string,
    fields: Readonly<Record<string, string>>,
  ) => {
    const { private: hidden } = await call(
      `repos/${alert.repository}`,
      z.object({ private: z.boolean() }),
    );
    if (!hidden) throw new Error(`${alert.repository} is public`);
    return call(`repos/${alert.repository}/${path}`, issueSchema, fields);
  };
  const minutes = (since: number, until: number) =>
    Math.round((until - since) / 60_000);
  return {
    /** Resolves with the address of the issue that says it; with `until`, of a fault that is over before anybody could be told. */
    async began(
      kind: BotsFaultKind,
      since: number,
      until?: number,
      mausbot = false,
    ): Promise<string> {
      const when =
        until === undefined
          ? `since ${utc(since)}.`
          : `from ${utc(since)} to ${utc(until)}, ${minutes(since, until)} minutes, and nobody could be told then. ${mausbot ? "Lazurio MausBot answers in their place now" : "They work again"}. Why it happened is still open.`;
      const what = until === undefined ? WORDS[kind] : PAST_WORDS[kind];
      const { login } = await call("user", z.object({ login: z.string() }));
      if (login.toLowerCase() === alert.person.toLowerCase())
        throw new Error(
          `${login} is the intake's own account, which GitHub tells nothing of its own issues`,
        );
      const known = await find(login);
      if (known) {
        await write(`issues/${known.number}/comments`, {
          body: `@${alert.person} ${what} again, ${when}`,
        });
        return known.html_url;
      }
      const { html_url } = await write("issues", {
        title: `Lazurio Bots on ${environment} need a look`,
        body: [
          marker,
          `@${alert.person} ${what} on ${environment} ${when}`,
          "",
          "The intake of work watches Bots from outside and never restarts them. Work it has not handed over stays owed and goes on by itself once Bots work again. `lazurio intake status` in that Environment says how they stand.",
          "",
          "A later fault is added here as long as this issue is open.",
        ].join("\n"),
        "assignees[]": alert.person,
      });
      return html_url;
    },
    async ended(
      issue: string,
      since: number,
      until: number,
      mausbot = false,
    ): Promise<void> {
      const number = /\/issues\/(\d+)$/.exec(issue)?.[1];
      if (!number) return;
      await write(`issues/${number}/comments`, {
        body: `${mausbot ? "Lazurio MausBot answers in the place of Lazurio Bots" : "Lazurio Bots work again"} since ${utc(until)}, after ${minutes(since, until)} minutes. Why it happened is still open.`,
      });
    },
  };
}

export class BotsWatch {
  private report: BotsWatchReport = { version: 1, at: 0, past: [] };
  private loaded = false;
  /** What is wrong now and since when, also before it is worth keeping. */
  private wrong: { kind: BotsFaultKind; since: number } | undefined;
  /** Since when nothing is wrong any more, while a kept fault is not over yet. */
  private goodSince: number | undefined;
  private triedAt = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly options: {
      file: string;
      /** A real answer of Bots; resolves with when the oldest work it has not begun was handed over, and with null while it is not Bots' turn here yet. */
      ask: () => Promise<number | undefined | null>;
      tell?: ReturnType<typeof issueTeller> | undefined;
      log: (line: string) => void;
      now?: (() => number) | undefined;
    },
  ) {}

  private now = () => (this.options.now ?? Date.now)();

  /** One look. It never throws: what it could not write or tell, the next one tries again. */
  async look(): Promise<void> {
    if (!this.loaded) {
      this.report = (await readWatch(this.options.file)) ?? this.report;
      if (this.report.fault) this.wrong = { ...this.report.fault };
      this.loaded = true;
    }
    const began = this.now();
    let kind: BotsFaultKind | undefined;
    let since = began;
    let waiting: number | undefined;
    try {
      const answer = await this.options.ask();
      waiting = answer ?? undefined;
      const at = this.now();
      if (answer === null) {
        // Bots gave no answer, so none is claimed, now or from before.
        this.report.mausbot = true;
        delete this.report.answered;
      } else {
        delete this.report.mausbot;
        this.report.answered = { at, ms: at - began };
      }
      if (waiting !== undefined && at - waiting >= WATCH_LATE_MS) {
        kind = "work-waits";
        since = waiting + WATCH_LATE_MS;
      }
    } catch {
      kind = "no-answer";
      delete this.report.mausbot;
    }
    if (kind !== "no-answer") {
      if (waiting === undefined) delete this.report.oldestWaiting;
      else this.report.oldestWaiting = waiting;
    }
    const now = this.now();
    if (kind) this.goodSince = undefined;
    else if (this.wrong) this.goodSince ??= began;
    if (
      this.wrong &&
      (kind
        ? this.wrong.kind !== kind
        : // Bots that answer now and then are not well: an end has to last too.
          !this.report.fault || now - (this.goodSince ?? now) >= WATCH_KEPT_MS)
    )
      this.end(this.goodSince ?? now);
    if (kind && !this.wrong) this.wrong = { kind, since };
    if (
      this.wrong &&
      !this.report.fault &&
      now - this.wrong.since >= WATCH_KEPT_MS
    ) {
      this.report.fault = { ...this.wrong };
      this.options.log(
        `[bots-watch] ${WORDS[this.wrong.kind]} since ${utc(this.wrong.since)}`,
      );
    }
    if (this.wrong && !this.report.fault) this.report.unsure = true;
    else delete this.report.unsure;
    await this.tell(now);
    this.report.at = now;
    await this.write();
  }

  private end(until: number): void {
    this.wrong = undefined;
    this.goodSince = undefined;
    const { fault } = this.report;
    if (!fault) return;
    delete this.report.fault;
    const owed =
      fault.issue !== undefined ||
      (this.options.tell !== undefined && until - fault.since >= WATCH_TOLD_MS);
    this.report.past = [
      {
        ...fault,
        until,
        ...(owed ? { endUntold: true } : {}),
        ...(this.report.mausbot ? { mausbot: true } : {}),
      },
      ...this.report.past,
    ].slice(0, PAST);
    this.triedAt = Number.NEGATIVE_INFINITY;
    this.options.log(
      `[bots-watch] over after ${Math.round((until - fault.since) / 60_000)} min`,
    );
  }

  private async tell(now: number): Promise<void> {
    const { tell } = this.options;
    const { fault } = this.report;
    if (!tell || now - this.triedAt < RETELL_MS) return;
    /** What is being told: why it could not be stays with it. */
    let about: { untold?: string | undefined } | undefined;
    try {
      for (const past of this.report.past) {
        if (!past.endUntold) continue;
        about = past;
        this.triedAt = now;
        if (past.issue)
          await tell.ended(past.issue, past.since, past.until, past.mausbot);
        else
          past.issue = await tell.began(
            past.kind,
            past.since,
            past.until,
            past.mausbot,
          );
        delete past.untold;
        delete past.endUntold;
        this.triedAt = Number.NEGATIVE_INFINITY;
      }
      if (fault && !fault.issue && now - fault.since >= WATCH_TOLD_MS) {
        about = fault;
        this.triedAt = now;
        fault.issue = await tell.began(fault.kind, fault.since);
        delete fault.untold;
        this.options.log(`[bots-watch] told in ${fault.issue}`);
      }
    } catch (error) {
      const why = (
        error instanceof Error ? error.message : String(error)
      ).slice(0, 300);
      if (about) about.untold = why;
      this.options.log(`[bots-watch] could not tell: ${why}`);
    }
  }

  private async write(): Promise<void> {
    try {
      await mkdir(dirname(this.options.file), { recursive: true, mode: 0o700 });
      await writeDurableFile(
        dirname(this.options.file),
        basename(this.options.file),
        new TextEncoder().encode(`${JSON.stringify(this.report, null, 2)}\n`),
      );
    } catch (error) {
      this.options.log(`[bots-watch] could not be written: ${String(error)}`);
    }
  }

  /** Looks until the signal ends it, one look after another. */
  async run(signal: AbortSignal, everyMs = WATCH_EVERY_MS): Promise<void> {
    while (!signal.aborted) {
      await this.look();
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          signal.removeEventListener("abort", done);
          resolve();
        };
        const timer = setTimeout(done, everyMs);
        signal.addEventListener("abort", done);
        if (signal.aborted) done();
      });
    }
  }
}

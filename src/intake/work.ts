// How the intake hands work to the bots of this Environment: the contract of Lazurio Bots (lazurio/work.md in Lazurio/lazurio-bots),
// as the intake's own rules see it. `bots.ts` speaks it over HTTP; the tests stand in for it.
import type { JsonValue } from "./github/json";

export interface WorkSource {
  /** Id or exact name of the bot that receives the work. */
  bot: string;
  instructions: string;
  maxPending: number;
  /** Asks Bots to tell what an ended run did (`RunTrace`). */
  trace?: boolean;
}

/** What Bots says when it takes nothing. Nobody knows after `failed`; everything else was certainly not taken. */
export type WorkRefusalCode =
  | "paused"
  | "full"
  | "busy"
  | "changed"
  | "not-open"
  | "bot-missing"
  | "bot-ambiguous"
  | "unreachable"
  /** The bot's AI is signed out, so work would only fail. */
  | "signed-out"
  | "failed";

export class WorkRefusal extends Error {
  readonly code: WorkRefusalCode;
  constructor(code: WorkRefusalCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface WorkDoor {
  /** Opens the source for this poll and reads how everything handed over stands. Throws a `WorkRefusal`. */
  open(source: WorkSource): Promise<{ bot: { id: string; name: string } }>;
  /** Hands work over once under its id. Throws a `WorkRefusal`. */
  take(work: {
    id: string;
    event: string;
    payload: JsonValue;
  }): Promise<{ run: string; duplicate: boolean }>;
}

import { Atom } from "effect/reactivity";
import { askLaunchpad } from "~/host/launchpad";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  type Attempt,
  type Ending,
  type Progress,
  readAttempts,
  readProgress,
} from "./stepView";

// The sign-ins under way, by what they are of, in the storage the step pages and the
// screen in Chat share. It says that one runs, never how it went: that is the
// Launchpad's to say, and only while it remembers the sign-in.

const key = "lazurio:connections:attempts";
/** When a step last changed the connections, for the screen in Chat. */
const changedKey = "lazurio:connections:changed";

/** Says to the screen in Chat that a step changed the connections. */
export function sayChanged() {
  try {
    localStorage.setItem(changedKey, String(Date.now()));
  } catch {
    // The screen reads them again when the person comes back to it.
  }
}

const attempts = () => {
  try {
    return readAttempts(localStorage.getItem(key));
  } catch {
    return {};
  }
};

export const attemptOf = (app: string): Attempt | null =>
  attempts()[app] ?? null;

function write(change: (all: Record<string, Attempt>) => void) {
  const all = { ...attempts() };
  change(all);
  try {
    if (Object.keys(all).length === 0) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(all));
  } catch {
    // The screen then shows what came of it once it reads the connections.
  }
}

export const keepAttempt = (app: string, attempt: Attempt) =>
  write((all) => {
    all[app] = attempt;
  });

/** Forgets that attempt, not a newer one of the same app. */
export const forgetAttempt = (app: string, session: string) =>
  write((all) => {
    if (all[app]?.session === session) delete all[app];
  });

/** Asks the Launchpad; fails where the answer is not its own (a gateway
 * without it answers too). */
export async function ask(
  path: string,
  body: Readonly<Record<string, unknown>>,
  signal?: AbortSignal,
): Promise<unknown> {
  const response = await askLaunchpad(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    ...(signal === undefined ? {} : { signal }),
  });
  return response.json();
}

const say = (path: string) => (session: string) =>
  ask(path, { session }).then(readProgress, () => null);
/** How a sign-in goes; null where that could not be told now. */
export const progressOf: (session: string) => Promise<Progress | null> = say(
  "/api/integrations/poll",
);
/** Ends it, unless it ended by itself. */
export const cancelAttempt: (session: string) => Promise<Progress | null> = say(
  "/api/integrations/cancel",
);

export type AttemptShown = Readonly<{
  app: string;
  attempt: Attempt;
  how: "pending" | Ending;
}>;

/** What the screen in Chat says of the sign-ins: those that wait, and those
 * that ended without a connection until the person has seen it. */
export const attemptsAtom = Atom.make<readonly AttemptShown[]>([]).pipe(
  Atom.keepAlive,
  Atom.withLabel("connections:attempts"),
);

export const hideAttempt = (session: string) =>
  appAtomRegistry.set(
    attemptsAtom,
    appAtomRegistry
      .get(attemptsAtom)
      .filter((each) => each.attempt.session !== session),
  );

function show(shown: AttemptShown) {
  const others = appAtomRegistry
    .get(attemptsAtom)
    .filter((each) => each.app !== shown.app);
  appAtomRegistry.set(attemptsAtom, [...others, shown]);
}

/** Takes what the Launchpad said of an attempt; whether the connections may
 * have changed by it. */
export function settle(
  app: string,
  attempt: Attempt,
  progress: Progress | null,
): boolean {
  if (progress === null) return false;
  if (progress.kind === "pending") {
    show({ app, attempt, how: "pending" });
    return false;
  }
  forgetAttempt(app, attempt.session);
  // One cancelled here or replaced by a newer one needs no word.
  if (progress.kind === "ended" && progress.how !== "cancelled")
    show({ app, attempt, how: progress.how });
  else hideAttempt(attempt.session);
  return true;
}

const roundMs = 3_000;

/** Follows the attempts while the screen is seen. `changed` hears that one
 * ended, however it did, and that another step changed the connections. */
export function watchAttempts(changed: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let over = false;
  let running = false;
  const round = async () => {
    clearTimeout(timer);
    if (running || over || document.visibilityState === "hidden") return;
    running = true;
    const known = attempts();
    // A sign-in started again elsewhere ends what is said of the one before.
    for (const { app, attempt } of appAtomRegistry.get(attemptsAtom))
      if (known[app] && known[app].session !== attempt.session)
        hideAttempt(attempt.session);
    let ended = false;
    for (const [app, attempt] of Object.entries(known))
      ended = settle(app, attempt, await progressOf(attempt.session)) || ended;
    running = false;
    if (over) return;
    if (ended) changed();
    timer = setTimeout(round, roundMs);
  };
  const now = () => void round();
  const stored = (event: StorageEvent) => {
    if (event.key === changedKey) changed();
    else now();
  };
  void round();
  document.addEventListener("visibilitychange", now);
  window.addEventListener("focus", now);
  window.addEventListener("storage", stored);
  return () => {
    over = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", now);
    window.removeEventListener("focus", now);
    window.removeEventListener("storage", stored);
  };
}

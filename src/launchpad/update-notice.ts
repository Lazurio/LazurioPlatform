/** What this browser remembers about the Lazurio update card, on this
 * Environment's origin (Lazurio/LazurioPlatform#1530): Later for one
 * version, a closed failure and the update this page started. The server
 * owns the update's state; this only decides how loudly the card speaks.
 * Without storage the card is shown in full and "done" is never claimed.
 */
export type Preferences = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type UpdateMemory = Readonly<{
  /** Later on the offer of `version`: quiet until `until`. */
  later: Readonly<{ version: string; until: number }> | null;
  /** Close on a failure (its `key`): quiet until `until`. */
  closed: Readonly<{ key: string; until: number }> | null;
  /** The update this browser started, from `from` to `to`, at `at`. */
  started: Readonly<{ from: string; to: string; at: number }> | null;
}>;

/** Later and Close quiet the card for a day; then it speaks again, so it
 * never nags on every load and never hides an update for good. */
export const quietForMs = 24 * 60 * 60_000;
/** A started update says "done" once it runs, at most a day after the
 * click; a start that never lands is forgotten after that. */
export const startedForMs = 24 * 60 * 60_000;

const key = "lazurio.apps.update";
/** The notice before #1530 kept the last offered version here. */
const previousKey = "lazurio.apps.update-notice";

export const noMemory: UpdateMemory = Object.freeze({
  later: null,
  closed: null,
  started: null,
});

const text = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 256;
const time = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** Pure: what is still remembered at `now`; anything malformed or expired
 * is nothing. */
export function parseMemory(raw: string | null, now: number): UpdateMemory {
  if (raw === null) return noMemory;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return noMemory;
  }
  if (typeof value !== "object" || value === null) return noMemory;
  const { later, closed, started } = value as Record<string, unknown>;
  const record = (item: unknown) =>
    typeof item === "object" && item !== null
      ? (item as Record<string, unknown>)
      : null;
  const l = record(later);
  const c = record(closed);
  const s = record(started);
  return Object.freeze({
    later:
      l && text(l.version) && time(l.until) && l.until > now
        ? Object.freeze({ version: l.version, until: l.until })
        : null,
    closed:
      c && text(c.key) && time(c.until) && c.until > now
        ? Object.freeze({ key: c.key, until: c.until })
        : null,
    started:
      s &&
      text(s.from) &&
      text(s.to) &&
      time(s.at) &&
      s.at <= now &&
      now - s.at < startedForMs
        ? Object.freeze({ from: s.from, to: s.to, at: s.at })
        : null,
  });
}

export function readMemory(
  storage: () => Preferences,
  now: number,
): UpdateMemory {
  try {
    return parseMemory(storage().getItem(key), now);
  } catch {
    return noMemory;
  }
}

function write(
  storage: () => Preferences,
  now: number,
  change: (memory: UpdateMemory) => UpdateMemory,
): void {
  try {
    const preferences = storage();
    const next = change(parseMemory(preferences.getItem(key), now));
    if (next.later === null && next.closed === null && next.started === null)
      preferences.removeItem(key);
    else preferences.setItem(key, JSON.stringify(next));
    preferences.removeItem(previousKey);
  } catch {
    // Without storage the card stays in full: louder, never wrong.
  }
}

export function rememberLater(
  storage: () => Preferences,
  version: string,
  now: number,
): void {
  write(storage, now, (memory) => ({
    ...memory,
    later: { version, until: now + quietForMs },
  }));
}

export function rememberClosed(
  storage: () => Preferences,
  failure: string,
  now: number,
): void {
  write(storage, now, (memory) => ({
    ...memory,
    closed: { key: failure, until: now + quietForMs },
  }));
}

export function rememberStarted(
  storage: () => Preferences,
  from: string,
  to: string,
  now: number,
): void {
  write(storage, now, (memory) => ({
    ...memory,
    started: { from, to, at: now },
    closed: null,
  }));
}

export function forgetStarted(storage: () => Preferences, now: number): void {
  write(storage, now, (memory) => ({ ...memory, started: null }));
}

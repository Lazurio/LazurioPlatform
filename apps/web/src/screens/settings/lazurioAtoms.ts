import {
  forgetStarted,
  readMemory,
  rememberStarted,
} from "@lazurio/platform/launchpad/update-notice";
import type { PillStatus } from "@lazurio/platform/launchpad/update-pill";
import {
  applyRefusal,
  type CardView,
  dismissCard,
  parsePillStatus,
} from "@lazurio/platform/launchpad/update-view";
import { Atom } from "effect/reactivity";
import { environmentChanged } from "~/host/host";
import { launchpadAtom } from "~/host/launchpad";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { ask, readAgain, taken } from "./readings";

/** A Launchpad that restarts may leave a request open: the next one asks. */
const statusMs = 8_000;

/** How Lazurio's own version stands; null where this installation is not
 * updated from here. The Launchpad reads it from the disk and checks for a
 * newer one by itself. */
export const lazurioAtom = launchpadAtom<PillStatus | null>(
  "settings:lazurio",
  async (signal) => {
    const { ok, value } = await ask("/api/update/status", {
      signal: AbortSignal.any([signal, AbortSignal.timeout(statusMs)]),
    });
    if (
      !ok &&
      (value as { error?: unknown } | null)?.error === "update-unavailable"
    )
      return null;
    return taken(ok ? parsePillStatus(value) : null);
  },
);

const storage = () => localStorage;

/** What this browser remembers of the update, one with the Launchpad's own
 * card: Later, Close and the update it started. */
export const memoryAtom = Atom.make((get) => {
  const read = () => readMemory(storage, Date.now());
  const heard = ({ key }: StorageEvent) => {
    if (key === null || key.startsWith("lazurio.apps.update"))
      get.setSelf(read());
  };
  window.addEventListener("storage", heard);
  get.addFinalizer(() => window.removeEventListener("storage", heard));
  return read();
}).pipe(Atom.withLabel("settings:lazurio:memory"));

/** The click that is being asked for, and why the last one was refused. */
export const clickAtom = Atom.make<
  Readonly<{
    asking: boolean;
    refused: Readonly<{ version: string; code: string }> | null;
  }>
>({ asking: false, refused: null }).pipe(
  Atom.keepAlive,
  Atom.withLabel("settings:lazurio:click"),
);

/** Whether an update may be restarting the Launchpad now: what cannot be read
 * meanwhile is read again, and for a while not said to be a failure. */
export const restartingAtom = Atom.make(false).pipe(
  Atom.keepAlive,
  Atom.withLabel("settings:lazurio:restarting"),
);

const remembered = () => appAtomRegistry.refresh(memoryAtom);

/** Starts the update to `version`. That it is done is said only by the
 * Lazurio that runs then (`updateCard`). */
export async function updateLazurio(from: string, version: string) {
  if (appAtomRegistry.get(clickAtom).asking) return;
  rememberStarted(storage, from, version, Date.now());
  remembered();
  appAtomRegistry.set(clickAtom, { asking: true, refused: null });
  const refusal = await ask("/api/update/apply", { body: { version } }).then(
    ({ ok, value }) => applyRefusal(ok, value),
    () => ({ code: "internal" }),
  );
  if (refusal !== null) forgetStarted(storage, Date.now());
  // The notice of it in Chat's panel goes with it.
  else environmentChanged();
  remembered();
  await readAgain(lazurioAtom);
  appAtomRegistry.set(clickAtom, {
    asking: false,
    refused:
      refusal === null || refusal.code === null
        ? null
        : { version, code: refusal.code },
  });
}

/** Later or Close. */
export function dismissLazurio(view: CardView, latest: string | null) {
  dismissCard(storage, view, latest, Date.now());
  remembered();
  if (view.failure !== null)
    appAtomRegistry.set(clickAtom, { asking: false, refused: null });
}

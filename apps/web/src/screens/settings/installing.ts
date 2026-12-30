import {
  type ContentRef,
  createContentClient,
  type InstallAnswer,
} from "@lazurio/platform/launchpad/content-client";
import {
  type AutoStart,
  autoStartStep,
  idleAutoStart,
  type TourFacts,
} from "@lazurio/platform/launchpad/first-run";
import { Atom } from "effect/reactivity";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { contentAtom } from "./environmentAtoms";
import { ask, readAgain } from "./readings";

/** The start of the content's preparation: whether one is being asked for
 * now, and what the last ask came to. */
export const installingAtom = Atom.make<
  Readonly<{ starting: boolean; answer: InstallAnswer | null }>
>({ starting: false, answer: null }).pipe(
  Atom.keepAlive,
  Atom.withLabel("settings:installing"),
);

const client = createContentClient((_method, path, body) =>
  ask(path, { body }),
);

/** Prepares everything that is missing, or `items` alone. Its progress is
 * the Launchpad's: another tab sees the same run. */
export async function install(items?: readonly ContentRef[]): Promise<void> {
  if (appAtomRegistry.get(installingAtom).starting) return;
  appAtomRegistry.set(installingAtom, { starting: true, answer: null });
  const answer = await client.install(items);
  await readAgain(contentAtom);
  appAtomRegistry.set(installingAtom, { starting: false, answer });
}

let auto: AutoStart = idleAutoStart;

/** The content starts by itself once the person connected the last thing it
 * waited for, by the Launchpad's own rule (`autoStartStep`): never after a
 * stop, and never for what was connected already. */
export function startByItself(facts: TourFacts, running: boolean) {
  const { state, start, items } = autoStartStep(
    auto,
    facts,
    running || appAtomRegistry.get(installingAtom).starting,
  );
  auto = state;
  if (start) void install(items);
}

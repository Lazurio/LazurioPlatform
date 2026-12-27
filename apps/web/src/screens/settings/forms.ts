import { Atom } from "effect/reactivity";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { refusal } from "./agentsView";
import {
  answered,
  type Draft,
  type Form,
  type Forms,
  parseDrafts,
} from "./formsView";
import { profileAtom } from "./profileAtoms";
import type { Profile } from "./profileView";
import { ask, readAgain } from "./readings";

// The forms of the profile, by name, wherever they are drawn: what is being
// written, saved and was answered stays while the person looks elsewhere.
// The texts also outlast the frame, which ends with every way to another
// part of Chat: they are kept for as long as the tab is open.

const storageKey = "lazurio.settings.drafts";

/** Null where the browser keeps nothing for this page. */
function storedDrafts(): Record<string, Draft> | null {
  try {
    return parseDrafts(sessionStorage.getItem(storageKey));
  } catch {
    return null;
  }
}

export const formsAtom = Atom.make<Forms>(
  Object.fromEntries(
    Object.entries(storedDrafts() ?? {}).map(([name, draft]) => [
      name,
      { draft },
    ]),
  ),
).pipe(Atom.keepAlive, Atom.withLabel("settings:forms"));

// Settings may stand over a page of Apps with the same form: what is written
// in one frame is in the other.
window.addEventListener("storage", (event) => {
  if (event.key !== storageKey) return;
  const drafts = storedDrafts();
  if (drafts === null) return;
  appAtomRegistry.update(formsAtom, (forms) => {
    const next: Record<string, Form | undefined> = {};
    for (const name of new Set([...Object.keys(forms), ...Object.keys(drafts)]))
      next[name] = { ...forms[name], draft: drafts[name] };
    return next;
  });
});

export function changeForm(name: string, next: (form: Form) => Form) {
  appAtomRegistry.update(formsAtom, (forms) => ({
    ...forms,
    [name]: next(forms[name] ?? {}),
  }));
  const drafts = Object.entries(appAtomRegistry.get(formsAtom)).flatMap(
    ([each, form]) => (form?.draft === undefined ? [] : [[each, form.draft]]),
  );
  try {
    if (drafts.length === 0) sessionStorage.removeItem(storageKey);
    else
      sessionStorage.setItem(
        storageKey,
        JSON.stringify(Object.fromEntries(drafts)),
      );
  } catch {}
}

export const isSending = (forms: Forms) =>
  Object.values(forms).some((form) => form?.sending !== undefined);

/** Drops what earlier saves said. */
export const quiet = () =>
  appAtomRegistry.update(formsAtom, (forms) =>
    Object.fromEntries(
      Object.entries(forms).map(([name, form]) => [
        name,
        { ...form, said: undefined },
      ]),
    ),
  );

/** Saves one change of the profile at a time and reads the profile again
 * after each, saved or refused: what is shown afterwards is what is saved. */
export async function saveForm(
  name: string,
  value: string,
  profile: Profile,
  path: string,
  body: Readonly<Record<string, unknown>>,
): Promise<void> {
  if (isSending(appAtomRegistry.get(formsAtom))) return;
  quiet();
  changeForm(name, (form) => ({ ...form, sending: value }));
  const refused = refusal(
    await ask(path, {
      body: { ...body, expectedRevision: profile.revision },
    }).catch(() => null),
  );
  const read = await readAgain(profileAtom);
  changeForm(name, (form) =>
    answered(form, refused, read ? undefined : profile),
  );
}

import { Atom } from "effect/reactivity";
import { environmentChanged } from "~/host/host";
import { keep, kept } from "~/host/tab";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { refusal } from "./agentsView";
import { answered, type Form, type Forms, parseDrafts } from "./formsView";
import { profileAtom } from "./profileAtoms";
import type { Profile } from "./profileView";
import { ask, readAgain } from "./readings";

// The forms of the profile, by name: what is being written, saved and was
// answered stays while the person looks elsewhere. The texts also stay in
// the tab.

const storageKey = "lazurio.settings.drafts";

export const formsAtom = Atom.make<Forms>(
  Object.fromEntries(
    Object.entries(parseDrafts(kept(storageKey))).map(([name, draft]) => [
      name,
      { draft },
    ]),
  ),
).pipe(Atom.keepAlive, Atom.withLabel("settings:forms"));

export function changeForm(name: string, next: (form: Form) => Form) {
  appAtomRegistry.update(formsAtom, (forms) => ({
    ...forms,
    [name]: next(forms[name] ?? {}),
  }));
  const drafts = Object.entries(appAtomRegistry.get(formsAtom)).flatMap(
    ([each, form]) => (form?.draft === undefined ? [] : [[each, form.draft]]),
  );
  keep(
    storageKey,
    drafts.length === 0 ? null : JSON.stringify(Object.fromEntries(drafts)),
  );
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
  environmentChanged();
  const { read, last } = await readAgain(profileAtom);
  changeForm(name, (form) => answered(form, refused, read ? undefined : last));
}

import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { useEffect } from "react";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { refusal } from "./agentsView";
import {
  answered,
  type Draft,
  type Form,
  type Forms,
  parseDrafts,
  savedValue,
} from "./formsView";
import { profileAtom } from "./profileAtoms";
import type { Profile } from "./profileView";
import { ask, type Reading, readAgain } from "./readings";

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

const formsAtom = Atom.make<Forms>(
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

function change(name: string, next: (form: Form) => Form) {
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

const isSending = (forms: Forms) =>
  Object.values(forms).some((form) => form?.sending !== undefined);

/** Drops what earlier saves said. */
const quiet = () =>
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
async function save(
  name: string,
  value: string,
  profile: Profile,
  path: string,
  body: Readonly<Record<string, unknown>>,
): Promise<void> {
  if (isSending(appAtomRegistry.get(formsAtom))) return;
  quiet();
  change(name, (form) => ({ ...form, sending: value }));
  const refused = refusal(
    await ask(path, {
      body: { ...body, expectedRevision: profile.revision },
    }).catch(() => null),
  );
  const read = await readAgain(profileAtom);
  change(name, (form) => answered(form, refused, read ? undefined : profile));
}

/** The forms over the profile as it was read. Nothing is saved while one
 * change is on its way (`busy`), or over a profile that could not be read
 * again (`stale`): its revision may be another by now. */
export function useSaving(
  reading: Extract<Reading<Profile>, { state: "read" }>,
) {
  const forms = useAtomValue(formsAtom);
  useEffect(() => quiet, []);
  const { value: profile, stale, retry } = reading;
  return {
    profile,
    stale,
    retry,
    busy: isSending(forms),
    form: (name: string): Form => forms[name] ?? {},
    /** What is saved under the name; `read` is what the profile says. */
    saved: (name: string, read: string) =>
      savedValue(forms[name], profile, read),
    /** Writes the draft; what a save said of the text before is over. */
    write: (name: string, draft: Draft | undefined) =>
      change(name, (form) => ({ ...form, draft, said: undefined })),
    /** A draft that is the saved text by now is none. */
    settle: (name: string) =>
      change(name, (form) => ({ ...form, draft: undefined })),
    save: (
      name: string,
      value: string,
      path: string,
      body: Readonly<Record<string, unknown>>,
    ) => save(name, value, profile, path, body),
  };
}

export type Saving = ReturnType<typeof useSaving>;

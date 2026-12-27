import { useAtomValue } from "@effect/atom-react";
import { useEffect } from "react";
import {
  changeForm,
  formsAtom,
  isSending,
  keptAtom,
  quiet,
  saveForm,
} from "./forms";
import { type Draft, type Form, savedValue } from "./formsView";
import type { Profile } from "./profileView";
import type { Reading } from "./readings";

/** The forms over the profile as it was read. Nothing is saved while one
 * change is on its way (`busy`), or over a profile that could not be read
 * again (`stale`): its revision may be another by now. */
export function useSaving(
  reading: Extract<Reading<Profile>, { state: "read" }>,
) {
  const forms = useAtomValue(formsAtom);
  const kept = useAtomValue(keptAtom);
  useEffect(() => quiet, []);
  const { value: profile, stale, retry } = reading;
  return {
    profile,
    stale,
    retry,
    busy: isSending(forms),
    /** Whether the browser keeps what is being written. */
    kept,
    form: (name: string): Form => forms[name] ?? {},
    /** What is saved under the name; `read` is what the profile says. */
    saved: (name: string, read: string) =>
      savedValue(forms[name], profile, read),
    /** Writes the draft; what a save said of the text before is over. */
    write: (name: string, draft: Draft | undefined) =>
      changeForm(name, (form) => ({ ...form, draft, said: undefined })),
    save: (
      name: string,
      value: string,
      path: string,
      body: Readonly<Record<string, unknown>>,
    ) => saveForm(name, value, profile, path, body),
  };
}

export type Saving = ReturnType<typeof useSaving>;

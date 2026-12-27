import type { Refusal } from "./agentsView";

// Pure rules of a form in Settings: a text being written against the saved
// one, and what a save makes of it.

/** A text the person is writing: `base` is the saved text it was started
 * from. */
export type Draft = Readonly<{ base: string; text: string }>;

/** What a form shows of a draft. The saved text can change while the person
 * writes, in another tab or by an agent's own hand; the draft is then in
 * `conflict` and is not saved before the person chooses, so a save never
 * replaces a text they have not seen. The rule is that of the Launchpad's
 * form (`reconcileOwnInstructions`, formsView.test.ts holds them together). */
export type Written = Readonly<{
  text: string;
  base: string;
  dirty: boolean;
  conflict: boolean;
}>;
export function written(saved: string, draft: Draft | undefined): Written {
  if (draft === undefined || draft.text === saved)
    return { text: saved, base: saved, dirty: false, conflict: false };
  return { ...draft, dirty: true, conflict: draft.base !== saved };
}

/** The draft once the person changed the text: none where they are back at
 * the saved one. In a conflict there is still a choice to make. */
export const edited = (
  { base, conflict }: Written,
  text: string,
): Draft | undefined =>
  text === base && !conflict ? undefined : { base, text };

/** One form: a text, or a choice that saves at once. */
export type Form = Readonly<{
  draft?: Draft | undefined;
  /** The value on its way to the Launchpad. */
  sending?: string | undefined;
  /** What the last save said, of which value; null went through. */
  said?: Readonly<{ value: string; refused: Refusal | null }> | undefined;
  /** What the Launchpad took although it could not be read since: it holds
   * over the reading `over`, and any newer one replaces it. */
  taken?: Readonly<{ value: string; over: unknown }> | undefined;
}>;
export type Forms = Readonly<Record<string, Form | undefined>>;

/** What is saved, as far as it is known. */
export const savedValue = (
  form: Form | undefined,
  reading: unknown,
  value: string,
): string =>
  form?.taken !== undefined && form.taken.over === reading
    ? form.taken.value
    : value;

/** The form once its save was answered. Of a text that was taken only the
 * one that left goes; a newer one goes on from it. */
export function answered(
  form: Form,
  refused: Refusal | null,
  /** The reading that is still the last one, where no newer one came. */
  over: unknown,
): Form {
  const { sending, draft } = form;
  if (sending === undefined) return form;
  const said = { value: sending, refused };
  if (refused !== null) return { draft, said, taken: form.taken };
  return {
    draft:
      draft === undefined || draft.text === sending
        ? undefined
        : { base: sending, text: draft.text },
    said,
    taken: over === undefined ? undefined : { value: sending, over },
  };
}

/** What there is to say of the last save where the form shows `saved` as the
 * saved value, or null where it shows a text that is not. A save goes for
 * done while its value is the saved one, also where its answer was lost and
 * only reading again told. */
export function saidOf(
  said: Form["said"],
  saved: string | null,
): Refusal | "saved" | null {
  if (said === undefined) return null;
  const { value, refused } = said;
  return value === saved && (refused === null || refused.why === "failed")
    ? "saved"
    : refused;
}

/** The drafts a page before this one left; anything else is none. */
export function parseDrafts(stored: string | null): Record<string, Draft> {
  const drafts: Record<string, Draft> = {};
  try {
    const read: unknown = JSON.parse(stored ?? "{}");
    if (typeof read !== "object" || read === null) return drafts;
    for (const [name, draft] of Object.entries(read))
      if (typeof draft?.base === "string" && typeof draft.text === "string")
        drafts[name] = { base: draft.base, text: draft.text };
  } catch {}
  return drafts;
}

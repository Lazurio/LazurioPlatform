import { useGT } from "gt-react";
import { useEffect, useId, useRef } from "react";
import { SettingsRow } from "~/components/settings/settingsLayout";
import { Unkept } from "~/components/Unkept";
import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";
import type { Refusal } from "./agentsView";
import { changeForm } from "./forms";
import { type Draft, edited, saidOf, written } from "./formsView";
import type { Saving } from "./saving";

/** The text saved under `at` with what the person writes over it; `read` is
 * what the profile says of it. */
export function useText(saving: Saving, at: string, read: string) {
  const saved = saving.saved(at, read);
  const { draft, sending } = saving.form(at);
  const state = written(saved, draft);
  // A text that is the saved one is no draft any more, whoever saved it: a
  // later change elsewhere is then nothing to choose about.
  const over = draft?.text === saved && sending === undefined && !saving.stale;
  useEffect(() => {
    if (over) changeForm(at, (form) => ({ ...form, draft: undefined }));
  }, [over, at]);
  return {
    ...state,
    at,
    saved,
    saving,
    edit: (text: string) => saving.write(at, edited(state, text)),
    write: (draft: Draft | undefined) => saving.write(at, draft),
    save: (path: string, body: Readonly<Record<string, unknown>>) =>
      saving.save(at, state.text, path, body),
  };
}

/** A text with its own Save. What the person wrote stays whatever the save
 * answered, and also while they look elsewhere. */
export function TextForm({
  name,
  hint,
  count,
  rows,
  lang,
  text: { text, dirty, conflict, saved, at, saving, edit, write },
  problem,
  save,
  preset,
}: Readonly<{
  name: string;
  hint: string;
  count: string;
  rows: number;
  lang?: string;
  text: ReturnType<typeof useText>;
  problem: string | null;
  save: () => Promise<void>;
  /** A text the person may put in place of theirs. */
  preset: Readonly<{ text: string; label: string }>;
}>) {
  const gt = useGT();
  const ids = { hint: useId(), problem: useId() };
  const field = useRef<HTMLTextAreaElement>(null);
  const { busy, stale } = saving;
  // Over a text that may not be the saved one there is nothing to save or to
  // go back to; what is being written stays.
  const locked = busy || stale;
  // A button that has done its work goes grey: the text takes the focus.
  const done = () => field.current?.focus();
  const take = (next: Draft | undefined) => {
    write(next);
    done();
  };
  const said = saving.form(at).said !== undefined;
  return (
    <SettingsRow title={name} description={<span id={ids.hint}>{hint}</span>}>
      <form
        className="space-y-2 pt-2 pb-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (locked || !dirty || conflict || problem !== null) return;
          void save().then(done);
        }}
      >
        <Textarea
          ref={field}
          aria-label={name}
          aria-describedby={`${ids.hint} ${ids.problem}`}
          aria-invalid={problem !== null}
          rows={rows}
          lang={lang}
          readOnly={busy}
          value={text}
          onChange={(event) => edit(event.target.value)}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="submit"
            size="sm"
            disabled={locked || !dirty || conflict || problem !== null}
          >
            {gt`Save`}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={locked || !dirty}
            onClick={() => take(undefined)}
          >
            {gt`Discard changes`}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy || conflict || text === preset.text}
            onClick={() => {
              edit(preset.text);
              done();
            }}
          >
            {preset.label}
          </Button>
          <span className="ms-auto text-xs text-muted-foreground">{count}</span>
        </div>
        <div
          id={ids.problem}
          role="status"
          className="text-xs text-muted-foreground empty:hidden"
        >
          {saving.form(at).sending !== undefined ? (
            gt`Saving…`
          ) : problem !== null ? (
            <span className="text-destructive-foreground">{problem}</span>
          ) : conflict ? null : (
            <SaidWords
              at={at}
              saving={saving}
              saved={dirty ? null : saved}
              otherwise={dirty ? gt`Unsaved changes` : null}
            />
          )}
        </div>
        {dirty ? <Unkept /> : null}
        {stale && (dirty || said) ? (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-2 text-xs"
          >
            <span className="text-warning-foreground">
              {gt`The current state could not be read. Until it is, nothing can be saved here.`}
            </span>
            <Button size="sm" variant="outline" onClick={saving.retry}>
              {gt`Try again`}
            </Button>
          </div>
        ) : null}
        {conflict ? (
          <div
            role="alert"
            className="space-y-2 rounded-lg border border-warning/40 bg-warning/8 p-3 text-xs"
          >
            <p>{gt`The saved text changed elsewhere meanwhile, for example an agent added to it. Choose which one holds before you save.`}</p>
            {saved === "" ? (
              <p className="text-muted-foreground">{gt`The saved text was removed.`}</p>
            ) : (
              <Textarea
                readOnly
                size="sm"
                rows={3}
                aria-label={gt`The saved text`}
                value={saved}
              />
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => take(undefined)}
              >
                {gt`Use the saved text`}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => take({ base: saved, text })}
              >
                {gt`Keep my text`}
              </Button>
            </div>
          </div>
        ) : null}
      </form>
    </SettingsRow>
  );
}

/** What the last save of a choice said. In the page before its words, so
 * that a screen reader hears them. */
export function Said(
  props: Readonly<{ at: string; saving: Saving; saved: string }>,
) {
  return (
    <span role="status" className="block not-empty:pt-1">
      <SaidWords {...props} otherwise={null} />
    </span>
  );
}

function SaidWords({
  at,
  saving,
  saved,
  otherwise,
}: Readonly<{
  at: string;
  saving: Saving;
  /** The saved value that is shown; null where another one is. */
  saved: string | null;
  /** The words where there is nothing to say of a save. */
  otherwise: string | null;
}>) {
  const gt = useGT();
  const said = saidOf(saving.form(at).said, saved);
  if (said === null) return otherwise;
  if (said === "saved") return gt`Saved. New conversations will use it.`;
  return (
    <span className="text-destructive-foreground">
      <RefusalWords refused={said} stale={saving.stale} />
    </span>
  );
}

function RefusalWords({
  refused,
  stale,
}: Readonly<{ refused: Refusal; stale: boolean }>) {
  const gt = useGT();
  switch (refused.why) {
    case "stale":
      return gt`Not saved: the settings changed elsewhere meanwhile. Check them and try again.`;
    case "context":
      return gt`Not saved: the whole instructions for agents would be too long. Shorten the tone, your instructions or the notes on tools and try again.`;
    case "together":
      return gt`Not saved: the shared instructions and those for one role are too long together. Shorten one of the two texts.`;
    case "unavailable":
      return gt`Not saved: this Environment does not have these instructions.`;
    case "budget":
      return gt`Not saved: the custom tone and your instructions share one limit of ${refused.maxBytes} bytes. The tone takes ${refused.voiceBytes} and the instructions ${refused.instructionsBytes}. Shorten one of them.`;
    case "failed":
      return stale
        ? gt`It could not be verified whether the change was saved.`
        : gt`The change could not be saved. Try again.`;
  }
}

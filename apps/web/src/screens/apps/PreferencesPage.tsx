import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { messages } from "@lazurio/platform/launchpad/messages";
import {
  type OwnInstructionsDraft,
  type OwnInstructionsView,
  ownInstructionsDirty,
  ownInstructionsForm,
  ownInstructionsOutcome,
  parseOwnInstructionsView,
  reconcileOwnInstructions,
} from "@lazurio/platform/launchpad/own-instructions-view";
import { currentEnvironment } from "@lazurio/platform/shell/contract";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";
import { useGT, useLocale } from "gt-react";
import { type ComponentProps, type FormEvent, useId, useState } from "react";
import { Notice } from "~/components/Notice";
import { OwnTab } from "~/components/OwnTab";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Label } from "~/components/ui/label";
import { Skeleton } from "~/components/ui/skeleton";
import { Textarea } from "~/components/ui/textarea";
import { launchpadAtom } from "~/host/launchpad";
import { cn } from "~/lib/utils";
import { localeOf } from "../files/filesView";
import type { AppsPage } from "./AppsScreen";
import { postJson, shellAtom } from "./appsAtoms";
import { Subpage } from "./Subpage";

type Saved = Readonly<{ revision: number; own: OwnInstructionsView | null }>;

const savedAtom = launchpadAtom(
  "apps:preferences",
  async (signal): Promise<Saved> => {
    const response = await postJson("/api/profile", {}, signal);
    if (!response.ok) throw new Error(`The Launchpad said ${response.status}`);
    const profile = (await response.json()) as {
      revision: number;
      ownInstructions?: unknown;
    };
    return {
      revision: profile.revision,
      own: parseOwnInstructionsView(profile.ownInstructions),
    };
  },
);

/** How agents are to work with the person: their own instructions for all of
 * them. The rules of the form are the Launchpad's
 * (src/launchpad/own-instructions-view.ts). */
export default function PreferencesPage({
  titleRef,
}: ComponentProps<AppsPage>) {
  const gt = useGT();
  const result = useAtomValue(savedAtom);
  const retry = useAtomRefresh(savedAtom);
  const saved = Option.getOrNull(AsyncResult.value(result));
  return (
    <Subpage title={gt`Personal preferences`} titleRef={titleRef}>
      {saved === null ? (
        AsyncResult.isFailure(result) ? (
          <Notice
            action={
              <Button variant="outline" onClick={retry}>
                {gt`Try again`}
              </Button>
            }
          >
            {gt`Your preferences could not be read.`}
          </Notice>
        ) : (
          <Skeleton className="mt-6 h-60 max-w-2xl animate-late rounded-2xl" />
        )
      ) : saved.own?.allowed === true ? (
        <Instructions revision={saved.revision} own={saved.own} />
      ) : (
        <Notice>
          {gt`This Environment does not belong to one person, so it keeps no personal instructions for agents.`}
        </Notice>
      )}
      <div className="mt-8 flex max-w-2xl flex-wrap items-center justify-between gap-3 border-t pt-5">
        <p className="text-muted-foreground text-sm">
          {gt`The tone of agents and what they send only with your approval are set in Settings.`}
        </p>
        <OwnTab href="/settings/communication">{gt`Open Settings`}</OwnTab>
      </div>
    </Subpage>
  );
}

function Instructions({
  revision,
  own,
}: Readonly<{ revision: number; own: OwnInstructionsView }>) {
  const gt = useGT();
  const tag = useLocale();
  const locale = localeOf(tag);
  const shell = AsyncResult.getOrElse(useAtomValue(shellAtom), () => null);
  const copy = messages(
    locale,
    shell === null ? null : (currentEnvironment(shell)?.kind ?? null),
  );
  const reload = useAtomRefresh(savedAtom);
  const id = useId();
  const [seen, setSeen] = useState(own);
  const [draft, setDraft] = useState<OwnInstructionsDraft>(() =>
    reconcileOwnInstructions(own),
  );
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Readonly<{
    text: string;
    saved: boolean;
    needsRefresh: boolean;
  }> | null>(null);
  // Read anew: what is being written stays, and where the saved text is
  // another by now, the person chooses.
  if (seen !== own) {
    setSeen(own);
    setDraft(reconcileOwnInstructions(own, draft));
    if (said?.needsRefresh === true) setSaid(null);
  }

  const form = ownInstructionsForm(
    draft,
    { busy, needsRefresh: said?.needsRefresh ?? false },
    locale,
    copy,
  );
  if (form === null) return null;

  const write = (text: string) => {
    setDraft({ ...draft, text });
    if (said?.needsRefresh !== true) setSaid(null);
  };
  async function save(event: FormEvent) {
    event.preventDefault();
    if (form?.save !== true) return;
    const { text } = draft;
    setBusy(true);
    try {
      const response = await postJson("/api/own-instructions/update", {
        expectedRevision: revision,
        text: text === "" ? null : text,
      });
      const outcome = ownInstructionsOutcome(
        response.ok,
        await response.json(),
        text === "",
        draft.saved.maxBytes,
        copy,
      );
      setSaid({ ...outcome, text: outcome.notice });
      if (outcome.saved) {
        setDraft((now) => ({ ...now, saved: { ...now.saved, text } }));
        reload();
      }
    } catch {
      setSaid({ text: copy.voiceFailed, saved: false, needsRefresh: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="mt-6 max-w-2xl">
      <Label htmlFor={`${id}text`} className="font-semibold text-base">
        {form.title}
      </Label>
      <p id={`${id}hint`} className="mt-1.5 text-muted-foreground text-sm">
        {form.hint}
        {form.notice === null ? null : ` ${form.notice}`}
      </p>
      {form.conflict === null ? null : (
        <Alert variant="warning" className="mt-4" role="alert">
          <AlertDescription>
            <p>{copy.ownConflict}</p>
            <p className="wrap-anywhere whitespace-pre-wrap rounded-md border bg-background p-2.5 text-foreground">
              {form.conflict === "" ? copy.ownConflictRemoved : form.conflict}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={() => setDraft(reconcileOwnInstructions(draft.saved))}
              >
                {copy.ownConflictUseSaved}
              </Button>
              <Button
                variant="outline"
                onClick={() => setDraft({ ...draft, conflict: null })}
              >
                {copy.ownConflictKeepMine}
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}
      <Textarea
        id={`${id}text`}
        rows={9}
        value={draft.text}
        onChange={(event) => write(event.currentTarget.value)}
        readOnly={busy}
        aria-invalid={form.problem !== null}
        aria-describedby={`${id}hint ${id}count`}
        className="mt-4"
      />
      <div
        id={`${id}count`}
        className="mt-1.5 flex flex-wrap justify-between gap-x-4 text-muted-foreground text-xs"
      >
        <span role="alert" className="text-destructive-foreground">
          {form.problem}
        </span>
        <span
          className={cn(
            "ms-auto tabular-nums",
            form.over && "text-destructive-foreground",
          )}
        >
          {form.count}
        </span>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={!form.save}>
          {copy.voiceSave}
        </Button>
        <Button
          variant="outline"
          disabled={!form.cancel}
          onClick={() => {
            setDraft(reconcileOwnInstructions(draft.saved));
            if (said?.needsRefresh !== true) setSaid(null);
          }}
        >
          {copy.voiceCancel}
        </Button>
        {said?.needsRefresh === true ? (
          <Button variant="outline" onClick={reload}>
            {gt`Load what is saved`}
          </Button>
        ) : null}
        <p role="status" className="text-muted-foreground text-sm">
          {said?.text ?? (ownInstructionsDirty(draft) ? copy.voiceDirty : "")}
        </p>
      </div>
    </form>
  );
}

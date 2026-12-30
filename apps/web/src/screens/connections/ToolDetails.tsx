import { useAtomValue } from "@effect/atom-react";
import {
  organizationDetails,
  organizationView,
  sourceLink,
  takesNote,
  toolStatusView,
} from "@lazurio/platform/launchpad/tools-view";
import type {
  ToolOverview,
  ToolsOverview,
} from "@lazurio/platform/tools/overview";
import { useGT, useLocale } from "gt-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { TextConflict } from "~/components/TextConflict";
import { Unkept } from "~/components/Unkept";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Label } from "~/components/ui/label";
import { Textarea } from "~/components/ui/textarea";
import { Icon } from "~/icons/Icon";
import { edited, written } from "../settings/formsView";
import { HandOver } from "./HandOver";
import { doingAtom, saveNote } from "./inPlace";
import { useCopy } from "./step/copy";
import { noteSaid, noteView, savedNote } from "./toolNote";
import { changeNote, notesAtom } from "./toolNotes";
import { readTools } from "./toolsAtoms";

type Shown = Readonly<{
  tool: ToolOverview;
  /** What people call it. */
  name: string;
  overview: ToolsOverview;
}>;

/** What Lazurio knows of a tool and tells agents about it, and the person's
 * own note on it for them. */
export function ToolDetails(props: Shown) {
  const gt = useGT();
  const copy = useCopy();
  const [open, setOpen] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  return (
    <>
      <Button
        size="sm"
        variant="ghost-muted"
        aria-description={props.name}
        onClick={() => setOpen(true)}
      >
        {copy.toolsDetails}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        {/* Its first link may be far below: it opens at its start. */}
        <DialogPopup initialFocus={title}>
          <DialogHeader>
            <DialogTitle ref={title} tabIndex={-1} className="outline-none">
              {props.name}
            </DialogTitle>
          </DialogHeader>
          <DialogPanel className="space-y-5 text-pretty text-sm">
            <Facts {...props} />
            {takesNote(props.tool) ? (
              <NoteField {...props} />
            ) : (
              <NoteLater tool={props.tool} />
            )}
            <ByAgent {...props} />
          </DialogPanel>
          <DialogFooter variant="bare">
            <Button variant="outline" onClick={() => setOpen(false)}>
              {gt`Close`}
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </>
  );
}

function Part({
  title,
  children,
}: Readonly<{ title: string; children: ReactNode }>) {
  return (
    <section className="space-y-1">
      <h3 className="font-medium">{title}</h3>
      {children}
    </section>
  );
}

function Facts({ tool, overview }: Shown) {
  const gt = useGT();
  const copy = useCopy();
  const locale = useLocale();
  const { hosted, sharedEnvironment, organizationSettings } = overview;
  const status = toolStatusView(tool, copy, hosted, sharedEnvironment);
  const source = sourceLink(tool.source);
  const muted = "wrap-anywhere text-muted-foreground";
  const at = (iso: string) =>
    new Date(iso).toLocaleString(locale, {
      day: "numeric",
      month: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  return (
    <>
      <Part title={copy.toolsInstallLabel}>
        <p className={muted}>{status.headline}</p>
        {status.notes.map((note) => (
          <p key={note} className="wrap-anywhere text-warning-foreground">
            {note}
          </p>
        ))}
      </Part>
      {status.path === null ? null : (
        <Part title={copy.toolsPathLabel}>
          <p className="wrap-anywhere font-mono text-muted-foreground text-xs">
            {status.path}
          </p>
        </Part>
      )}
      {tool.organization === undefined ? null : (
        <Part title={copy.toolsOrganizationDetails}>
          {organizationDetails(organizationSettings, copy, at).map((line) => (
            <p key={line} className={muted}>
              {line}
            </p>
          ))}
        </Part>
      )}
      <Part title={copy.toolsUsage}>
        <p className={muted}>{tool.usage}</p>
        {source === null ? null : (
          <p>
            <a
              href={source}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-sm underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {copy.toolsSource}
              <Icon name="external" size={14} />
              <span className="sr-only">{gt`(opens in a new tab)`}</span>
            </a>
          </p>
        )}
      </Part>
    </>
  );
}

/** The agent's way to connect a tool that also has a sign-in of its own. */
function ByAgent({ tool, name }: Shown) {
  const gt = useGT();
  const copy = useCopy();
  if (
    tool.setup !== "launchpad" ||
    !tool.offered ||
    organizationView(tool, copy).locked
  )
    return null;
  return (
    <Part title={copy.toolsAgentAction}>
      <p className="text-muted-foreground">{copy.toolsAgentFallback}</p>
      <div className="pt-1">
        <HandOver
          label={copy.toolsAgentAction}
          about={name}
          title={`${name}: ${copy.toolsAgentAction}`}
          text={async () => tool.prompt}
        >
          <p>
            {gt`An agent does it with you. You type no password or key into Chat.`}
          </p>
        </HandOver>
      </div>
    </Part>
  );
}

/** The person's note on the tool. What they write stays in the tab until it
 * is saved, and no save replaces a note they have not seen. */
function NoteField({ tool, name, overview }: Shown) {
  const gt = useGT();
  const copy = useCopy();
  const doing = useAtomValue(doingAtom);
  const { draft, known, said } = useAtomValue(notesAtom)[tool.name] ?? {};
  const field = useRef<HTMLTextAreaElement>(null);
  const ids = { field: useId(), hint: useId(), count: useId(), said: useId() };

  const saved = savedNote(tool, overview.revision, known);
  const view = noteView(saved, draft, copy);
  const says = noteSaid(said, saved, view, name, copy);
  const busy = doing !== null;
  const saving = doing === `note ${tool.name}`;
  // A text that is the saved one is no draft any more, whoever saved it.
  const over = draft?.text === saved && !saving;
  useEffect(() => {
    if (over) changeNote(tool.name, { draft: undefined });
  }, [over, tool.name]);

  // What came of a save may be below the edge on a phone.
  const outcome = useRef<HTMLDivElement>(null);
  const seen = useRef(said);
  useEffect(() => {
    if (saving) return;
    if (view.conflict || (said !== undefined && said !== seen.current))
      outcome.current?.scrollIntoView({ block: "nearest" });
    seen.current = said;
  }, [said, saving, view.conflict]);

  // A button that has done its work goes away: the text takes the focus.
  const done = () => field.current?.focus({ preventScroll: true });
  const write = (next: typeof draft) => changeNote(tool.name, { draft: next });
  const save = (before: string, note: string, undo = false) =>
    void saveNote(tool.name, name, before, note, undo).then(done);

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (view.savable && !busy) save(saved, view.note);
      }}
    >
      <Label htmlFor={ids.field} className="text-sm">
        {copy.toolsNoteLabel}
      </Label>
      <p id={ids.hint} className="text-muted-foreground">
        {copy.toolsNoteHint}
      </p>
      <Textarea
        ref={field}
        id={ids.field}
        aria-describedby={`${ids.hint} ${ids.count} ${ids.said}`}
        aria-invalid={view.problem !== null}
        rows={3}
        readOnly={saving}
        value={view.text}
        onChange={(event) =>
          write(edited(written(saved, draft), event.target.value))
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={busy || !view.savable}>
          {copy.toolsNoteSave}
        </Button>
        {view.dirty ? (
          <Button
            size="sm"
            variant="outline"
            disabled={saving}
            onClick={() => {
              write(undefined);
              done();
            }}
          >
            {gt`Discard changes`}
          </Button>
        ) : saved === "" ? null : (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => save(saved, "")}
          >
            {copy.toolsNoteClear}
          </Button>
        )}
        <span
          id={ids.count}
          className="ms-auto text-muted-foreground text-xs tabular-nums"
        >
          {view.count}
        </span>
      </div>
      <div ref={outcome} className="scroll-my-10 space-y-2 empty:hidden">
        <div
          id={ids.said}
          role="status"
          className="space-y-1 text-muted-foreground text-xs empty:hidden"
        >
          {saving ? (
            gt`Saving…`
          ) : view.problem !== null ? (
            <p className="text-destructive-foreground">{view.problem}</p>
          ) : says === null ? null : says.kind === "unsaved" ? (
            gt`Unsaved changes`
          ) : says.kind === "unsent" ? (
            <p className="text-destructive-foreground">
              {gt`The change could not be saved. Try again.`}
            </p>
          ) : says.kind === "saved" ? (
            says.outcome.message
          ) : (
            <>
              <p className="text-destructive-foreground">
                {says.outcome.message}
              </p>
              {says.outcome.detail === undefined ? null : (
                <p className="wrap-anywhere">{says.outcome.detail}</p>
              )}
            </>
          )}
        </div>
        {saving || said === undefined ? null : says?.kind === "saved" &&
          says.undo ? (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => save(said.note, said.before, true)}
          >
            {copy.toolsUndo}
          </Button>
        ) : says?.kind === "refused" && says.outcome.reload ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              changeNote(tool.name, { said: undefined });
              readTools();
              done();
            }}
          >
            {copy.toolsReload}
          </Button>
        ) : null}
        {view.dirty ? <Unkept /> : null}
        {view.conflict ? (
          <TextConflict
            saved={saved}
            takeSaved={() => {
              write(undefined);
              done();
            }}
            keepMine={() => {
              write({ base: saved, text: view.text });
              done();
            }}
          />
        ) : null}
      </div>
    </form>
  );
}

/** In place of the note while agents do not use the tool. */
function NoteLater({ tool }: Readonly<{ tool: ToolOverview }>) {
  const gt = useGT();
  const copy = useCopy();
  const { draft, held } = useAtomValue(notesAtom)[tool.name] ?? {};
  return (
    <Part title={copy.toolsNoteLabel}>
      <p className="text-muted-foreground">
        {draft === undefined && held === undefined
          ? copy.toolsNoteAfterEnable
          : gt`The note you wrote comes back here once agents use this tool again.`}
      </p>
    </Part>
  );
}

/** Says in the row that the note written in the details is not saved. */
export function NoteWaits({
  tool,
  revision,
}: Readonly<{ tool: ToolOverview; revision: number }>) {
  const gt = useGT();
  const copy = useCopy();
  const { draft, known } = useAtomValue(notesAtom)[tool.name] ?? {};
  return takesNote(tool) &&
    noteView(savedNote(tool, revision, known), draft, copy).dirty ? (
    <p className="text-warning-foreground text-xs leading-4.5">
      {gt`Your note is not saved yet. You find it in the details.`}
    </p>
  ) : null;
}

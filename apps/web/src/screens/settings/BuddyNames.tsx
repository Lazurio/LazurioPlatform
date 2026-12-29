import {
  type BuddyReading,
  draftChanged,
  draftOf,
  draftReady,
  introduceScreen,
  type PersonaDraft,
  type PersonaSaveResult,
  personaBody,
  personaSaved,
  saveLine,
  withForm,
  withYourName,
} from "@lazurio/platform/launchpad/buddy-view";
import { useGT } from "gt-react";
import { useEffect, useId, useState } from "react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { useCopy } from "../connections/step/copy";
import { buddyAtom, useLanguage } from "./environmentAtoms";
import { ask, type Reading, readAgain } from "./readings";

/** The longest name his persona takes. */
const nameMax = 60;

/** How often a change that waits for Buddy is read again. */
const pendingMs = 10_000;

/** His name, the person's and how he addresses them. A save also confirms
 * them, which is what his first step waits for. */
export function BuddyNames({
  reading,
}: Readonly<{
  reading: Extract<Reading<BuddyReading | null>, { state: "read" }>;
}>) {
  const gt = useGT();
  const copy = useCopy();
  const locale = useLanguage();
  const id = useId();
  const persona = reading.value?.persona ?? null;
  // What is being written, and over which names it began: a save over other
  // ones is refused, and they are shown instead.
  const [written, setWritten] = useState<Readonly<{
    draft: PersonaDraft;
    over: string | null;
  }> | null>(null);
  const [fixing, setFixing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<PersonaSaveResult | null>(null);
  const draft = written?.draft ?? draftOf(persona, locale);
  const view = introduceScreen(draft, locale, copy);
  const confirmed = persona?.confirmed === true;

  const { retry } = reading;
  const pending = persona?.pending === true;
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") retry();
    }, pendingMs);
    return () => clearInterval(timer);
  }, [pending, retry]);

  const write = (draft: PersonaDraft) => {
    setResult(null);
    setWritten((last) => ({
      draft,
      over: last === null ? (persona?.revision ?? null) : last.over,
    }));
  };
  const save = async () => {
    setSaving(true);
    setResult(null);
    const over = written === null ? (persona?.revision ?? null) : written.over;
    const { result } = await ask("/api/buddy/persona", {
      body: personaBody(draft, over, !confirmed, locale),
    }).then(
      ({ ok, value }) => personaSaved(ok, value),
      () => ({ result: { kind: "failed" } as const }),
    );
    const { read } = await readAgain(buddyAtom);
    if (read && (result.kind === "saved" || result.kind === "changed")) {
      setWritten(null);
      setFixing(false);
    }
    setResult(result);
    setSaving(false);
  };

  const field = (
    name: string,
    label: string,
    value: string,
    change: (value: string) => void,
  ) => (
    <div className="grid gap-1.5">
      <Label htmlFor={`${id}-${name}`}>{label}</Label>
      <Input
        id={`${id}-${name}`}
        value={value}
        maxLength={nameMax}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => change(event.target.value)}
      />
    </div>
  );
  const quoted = (text: string) =>
    locale === "cs" ? `„${text}“` : `“${text}”`;
  const said =
    result?.kind === "saved" && !pending && result.unapplied !== true
      ? copy.buddySaved
      : result !== null
        ? saveLine(result, copy)
        : pending
          ? copy.buddyPending
          : null;

  return (
    <form
      className="grid max-w-120 gap-4 pt-3 pb-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {field("buddy", copy.buddyNameLabel, draft.buddyName, (buddyName) =>
        write({ ...draft, buddyName }),
      )}
      {field("you", copy.buddyYouLabel, draft.user.nominative, (name) =>
        write(withYourName(draft, name, locale)),
      )}
      {view.askAddress === null ? null : (
        <div className="grid justify-items-start gap-1.5">
          <Label render={<p id={`${id}-address`} />}>
            {copy.buddyAddressRow}
          </Label>
          <ToggleGroup
            aria-labelledby={`${id}-address`}
            value={draft.address === null ? [] : [draft.address]}
            onValueChange={([address]) => {
              if (address === "ty" || address === "vy")
                write({ ...draft, address });
            }}
          >
            <ToggleGroupItem value="vy">
              {copy.buddyAddressVyLabel}
            </ToggleGroupItem>
            <ToggleGroupItem value="ty">
              {copy.buddyAddressTyLabel}
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      )}
      {draft.user.nominative.trim() === "" ? null : (
        <div className="grid justify-items-start gap-2 text-xs leading-4.5">
          <p className="text-muted-foreground">
            {gt`How Buddy writes your name:`}{" "}
            <span className="wrap-anywhere text-foreground">
              {view.traces.map(quoted).join(" · ")}
            </span>
          </p>
          {fixing ? (
            <div className="grid w-full gap-3 sm:grid-cols-2">
              {(["accusative", "dative"] as const).map((form) => (
                <div key={form}>
                  {field(
                    form,
                    (form === "accusative"
                      ? copy.buddyTraceFor
                      : copy.buddyTraceSend
                    )
                      .replace("{name}", "…")
                      .trim(),
                    draft.user[form],
                    (value) => write(withForm(draft, form, value)),
                  )}
                </div>
              ))}
            </div>
          ) : null}
          {view.fixable ? (
            <Button
              size="sm"
              variant="outline"
              aria-expanded={fixing}
              onClick={() => setFixing(!fixing)}
            >
              {fixing ? copy.buddyFixDone : copy.buddyFix}
            </Button>
          ) : null}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button
          type="submit"
          size="sm"
          disabled={
            saving ||
            reading.stale ||
            !draftReady(draft, locale) ||
            (confirmed && !draftChanged(draft, persona))
          }
        >
          {copy.buddySave}
        </Button>
        <p
          role="status"
          className={`text-xs ${result === null || result.kind === "saved" ? "text-muted-foreground" : "text-destructive-foreground"}`}
        >
          {said}
        </p>
      </div>
    </form>
  );
}

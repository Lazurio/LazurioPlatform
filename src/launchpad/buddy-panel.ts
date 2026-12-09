import type { BuddyPersonaShown } from "../buddy/persona-save";
import { drawnKey, faceNode } from "./buddy-dialog";
import {
  type BuddyStepFacts,
  buddyNameOf,
  buddyStateView,
  draftChanged,
  draftOf,
  draftReady,
  introduceScreen,
  type PersonaDraft,
  type PersonaSaveResult,
  saveLine,
  withForm,
  withYourName,
} from "./buddy-view";
import type { MessageKey } from "./messages";

type Copy = Readonly<Record<MessageKey, string>>;

// Nastavení → Buddy (decision F65; the wireframe's BuddySettings.tsx,
// prototypes-lazurio #90), only on an Osobní Prostředí with Buddy: what
// Začínáme's "Seznamte se s Buddym" set, changed here.
//
//   Stav               his name and whether he works or does not run, and
//                      his introduction to play again; Buddy GEN4 has no
//                      sign-in of his own.
//   Jméno a oslovení   his name, Vyká vám / Tyká vám, the person's name with
//                      how he writes it and Opravit; Uložit saves it, and
//                      while it waits for him to be idle one quiet line
//                      says so.
//
// No model, no reason code. Every value is drawn with textContent; the form
// is built again only for another persona, so a field keeps its caret.

const element = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text?: string,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

export function createBuddyPanel(
  options: Readonly<{
    copy: () => Copy;
    locale: () => "cs" | "en";
    /** Whether the Environment has Buddy; the section shows nothing else. */
    here: () => boolean;
    facts: () => BuddyStepFacts;
    /** His picture (`<origin>/assets/avatar.webp`); null without it. */
    avatar: () => string | null;
    save: (draft: PersonaDraft) => Promise<PersonaSaveResult>;
    /** Buddy GEN4's introduction again, its beats alone (the guide to
     * Buddy). */
    introduce: () => void;
  }>,
) {
  const find = <T extends HTMLElement>(selector: string): T => {
    const node = document.querySelector<T>(selector);
    if (!node) throw new Error("Missing Buddy settings");
    return node;
  };
  const groups = [
    ...document.querySelectorAll<HTMLElement>("#section-buddy [data-buddy]"),
  ];
  const notHere = find<HTMLElement>("#buddy-not-here");
  const stateCard = find<HTMLElement>("#buddy-state");
  const form = find<HTMLFormElement>("#buddy-persona");

  let stateDrawn: string | null = null;
  // The persona the form was built for (with the page's language), and
  // what the person typed since.
  let formFor: string | null = null;
  let formPersona: BuddyPersonaShown | null = null;
  let draft: PersonaDraft = draftOf(null, "cs");
  let fixing = false;
  let saving = false;
  let lastSave: PersonaSaveResult | null = null;

  const button = (
    label: string,
    action: () => void,
    className = "",
  ): HTMLButtonElement => {
    const node = element("button", className, label);
    node.type = "button";
    node.addEventListener("click", action);
    return node;
  };

  // ---- Stav ----

  function drawState(copy: Copy) {
    const facts = options.facts();
    const state = buddyStateView(facts.reading, copy);
    const name = buddyNameOf(facts.reading);
    const key = drawnKey([state, name, options.avatar()]);
    if (key === stateDrawn) return;
    stateDrawn = key;

    const who = element("div", "row buddy-who");
    const main = element("div", "row-main buddy-who-main");
    const face = faceNode(options.avatar(), name, true);
    const named = element("p", "row-title", name);
    const word = element("p", "buddy-state");
    word.dataset.tone = state.tone;
    const dot = element("span", "buddy-dot");
    dot.setAttribute("aria-hidden", "true");
    word.append(dot, state.word);
    main.append(face, named, word);
    who.append(main);
    // His introduction can be played again from here.
    const again = element("div", "row-control");
    again.append(button(copy.buddyTourAgain, options.introduce));
    who.append(again);
    stateCard.replaceChildren(who);
  }

  // ---- Jméno a oslovení ----

  /** The line under the names: the last save, or that a change waits. */
  function statusLine(copy: Copy): string {
    const pending = options.facts().reading?.persona?.pending === true;
    if (lastSave?.kind === "saved") {
      if (lastSave.unapplied === true) return copy.buddyNotApplied;
      return pending ? copy.buddyPending : copy.buddySaved;
    }
    if (lastSave !== null) return saveLine(lastSave, copy) ?? "";
    return pending ? copy.buddyPending : "";
  }

  function buildForm(copy: Copy) {
    const locale = options.locale();
    const row = (label: string, control: HTMLElement, id?: string) => {
      const node = element("div", "row");
      const main = element("div", "row-main buddy-row-main");
      const text = element(
        id === undefined ? "p" : "label",
        "row-title",
        label,
      );
      if (id !== undefined) (text as HTMLLabelElement).htmlFor = id;
      main.append(text, control);
      node.append(main);
      return node;
    };
    const name = element("input", "buddy-input");
    name.id = "buddy-name";
    name.value = draft.buddyName;
    name.maxLength = 60;
    name.autocomplete = "off";
    name.spellcheck = false;

    const segmented = element("div", "buddy-segmented");
    segmented.setAttribute("role", "group");
    segmented.setAttribute("aria-label", copy.buddyAddressRow);
    const choices = (["vy", "ty"] as const).map((value) => {
      const choice = button(
        value === "vy" ? copy.buddyAddressVyLabel : copy.buddyAddressTyLabel,
        () => {
          draft = { ...draft, address: value };
          changed();
        },
      );
      choice.dataset.address = value;
      return choice;
    });
    segmented.append(...choices);

    const you = element("input", "buddy-input");
    you.id = "buddy-you";
    you.value = draft.user.nominative;
    you.maxLength = 60;
    you.autocomplete = "off";
    const forms = element("div", "buddy-forms");
    const youControl = element("div", "buddy-you");
    youControl.append(you, forms);

    const status = element("p", "row-status buddy-line");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    const save = element("button", "primary", copy.buddySave);
    save.type = "submit";
    const saveRow = element("div", "row");
    const saveMain = element("div", "row-main buddy-save-row");
    saveMain.append(status, save);
    saveRow.append(saveMain);

    function drawForms() {
      const view = introduceScreen(draft, locale, copy);
      if (fixing && view.fixable) {
        const field = (form: "accusative" | "dative", template: string) => {
          const quote = element("span", "buddy-trace");
          const [before = "", after = ""] = template.split("{name}");
          const input = element("input", "buddy-input buddy-input-word");
          input.value = draft.user[form];
          input.maxLength = 60;
          input.autocomplete = "off";
          input.setAttribute("aria-label", before.trim() || template);
          input.addEventListener("input", () => {
            draft = withForm(draft, form, input.value);
            changed(false);
          });
          quote.append(`„${before}`, input, `${after}“`);
          return quote;
        };
        forms.replaceChildren(
          field("accusative", copy.buddyTraceFor),
          field("dative", copy.buddyTraceSend),
        );
      } else
        forms.replaceChildren(
          ...view.traces.map((trace) =>
            element(
              "span",
              "buddy-trace",
              locale === "cs" ? `„${trace}“` : `“${trace}”`,
            ),
          ),
        );
      if (view.fixable) {
        const fix = button(fixing ? copy.buddyFixDone : copy.buddyFix, () => {
          fixing = !fixing;
          drawForms();
        });
        fix.className = "link-button buddy-fix";
        forms.append(fix);
      }
    }

    /** What follows the draft: the choice, the forms, Uložit. */
    function sync(redrawForms = true) {
      for (const choice of choices)
        choice.setAttribute(
          "aria-pressed",
          String(choice.dataset.address === draft.address),
        );
      if (redrawForms) drawForms();
      drawSave();
    }
    /** The person changed something: the last save's line goes. */
    function changed(redrawForms = true) {
      lastSave = null;
      sync(redrawForms);
    }
    function drawSave() {
      const persona = options.facts().reading?.persona ?? null;
      save.disabled =
        saving ||
        !draftReady(draft, options.locale()) ||
        !draftChanged(draft, persona);
      status.textContent = statusLine(options.copy());
    }
    name.addEventListener("input", () => {
      draft = { ...draft, buddyName: name.value };
      changed(false);
    });
    you.addEventListener("input", () => {
      draft = withYourName(draft, you.value, locale);
      changed(!fixing);
    });
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (save.disabled) return;
      saving = true;
      drawSave();
      const result = await options.save(draft);
      saving = false;
      lastSave = result;
      // The form of now (a save that moved the persona built it again).
      drawSaveNow?.();
    };
    form.replaceChildren(
      row(copy.buddyNameRow, name, name.id),
      ...(locale === "cs" ? [row(copy.buddyAddressRow, segmented)] : []),
      row(copy.buddyYouRow, youControl, you.id),
      saveRow,
    );
    sync();
    return drawSave;
  }

  let drawSaveNow: (() => void) | null = null;

  /** The form for the persona of now: built again for another persona or
   * language, keeping what the person typed and has not saved. */
  function drawPersona(copy: Copy) {
    const persona = options.facts().reading?.persona ?? null;
    const id = JSON.stringify([
      persona?.revision ?? null,
      options.locale(),
      copy.buddySave,
    ]);
    if (id === formFor) {
      drawSaveNow?.();
      return;
    }
    const edited =
      formFor !== null &&
      JSON.stringify(draft) !==
        JSON.stringify(draftOf(formPersona, options.locale()));
    const typed = edited ? draft : null;
    formFor = id;
    formPersona = persona;
    draft = typed ?? draftOf(persona, options.locale());
    fixing = false;
    drawSaveNow = buildForm(copy);
  }

  function render() {
    const copy = options.copy();
    const here = options.here();
    notHere.hidden = here;
    for (const group of groups) group.hidden = !here;
    if (!here) return;
    drawState(copy);
    drawPersona(copy);
  }

  return Object.freeze({ render });
}

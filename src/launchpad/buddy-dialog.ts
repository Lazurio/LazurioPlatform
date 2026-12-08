import {
  type BeatDrawing,
  type BuddyPart,
  type BuddyStepFacts,
  beatsOf,
  beatView,
  buddyNoticesView,
  draftOf,
  type GuideNoticesState,
  type IntroduceScreen,
  introduceNav,
  introduceScreen,
  keepTogether,
  type MeetScreen,
  type PersonaDraft,
  type PersonaSaveResult,
  saveLine,
  withForm,
  withYourName,
} from "./buddy-view";
import type { MessageKey } from "./messages";

type Copy = Readonly<Record<MessageKey, string>>;

// "Seznamte se s Buddym" (decision F65; the wireframe's BuddyMeet.tsx,
// prototypes-lazurio #90): the first step of an Osobní Prostředí with Buddy.
// He introduces himself (decision F60's addendum of 2026-10-26;
// prototypes-lazurio #92): short beats in his own words, each with his
// figure and one small drawing (he waves on the first; on the one that shows
// where he is, the real launcher of his bubble rises over this dialog with a
// ring), then his questions: what to call him, what to call the person and
// how he will write their name, with Opravit, and ty or vy, which nobody
// chooses for the person. Pokračovat waits for that choice and saves it all
// with the person's confirmation, which ends the meeting: the dialog closes
// and his window opens. Buddy GEN4 needs no sign-in of his own, so the
// sign-in screen of Buddy GEN3 is gone with him (plan LZD-0033 R9). Every
// value is drawn with textContent.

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

const icon = (name: string) => {
  const node = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  node.setAttribute("class", "icon");
  node.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#i-${name}`);
  node.append(use);
  return node;
};

const spinner = () => {
  const node = element("span", "spinner");
  node.setAttribute("aria-hidden", "true");
  return node;
};

/** His waving figure, the design system's own frames of him (one strip of
 * three, bundled with the page): it waves twice and stays; without motion
 * it stands still. `size` is a frame's width on screen. Null where the page
 * carries no strip. */
function waveNode(size: number, still = false): HTMLElement | null {
  const source = document.querySelector<HTMLImageElement>(
    "#buddy-wave-pictures img",
  );
  if (source === null) return null;
  const frame = element("span", still ? "buddy-wave is-still" : "buddy-wave");
  frame.setAttribute("aria-hidden", "true");
  frame.style.setProperty("--frame", `${size}px`);
  const strip = source.cloneNode() as HTMLImageElement;
  strip.removeAttribute("loading");
  strip.alt = "";
  frame.append(strip);
  return frame;
}

/** His figure on a beat or beside his questions: his picture from his
 * origin (the launcher's), or the design system's still of him where it
 * does not load. */
function figureNode(avatar: string | null, size: number): HTMLElement {
  const figure = element("span", "buddy-figure");
  figure.setAttribute("aria-hidden", "true");
  figure.style.setProperty("--frame", `${size}px`);
  const still = () => {
    const wave = waveNode(size, true);
    figure.replaceChildren(...(wave === null ? [] : [wave]));
  };
  if (avatar === null) still();
  else {
    const picture = element("img");
    picture.alt = "";
    picture.decoding = "async";
    picture.draggable = false;
    picture.addEventListener("error", still, { once: true });
    picture.src = avatar;
    figure.append(picture);
  }
  return figure;
}

/** Buddy's face: his picture from his origin (the launcher's), or the
 * first letter of his name where it does not load. */
export function faceNode(
  avatar: string | null,
  name: string,
  small = false,
): HTMLElement {
  const face = element(
    "span",
    small ? "buddy-face buddy-face-small" : "buddy-face",
  );
  face.setAttribute("aria-hidden", "true");
  const letter = () => {
    face.replaceChildren(name.trim().charAt(0).toLocaleUpperCase() || "B");
  };
  if (avatar === null) letter();
  else {
    const picture = element("img");
    picture.alt = "";
    picture.decoding = "async";
    picture.draggable = false;
    picture.addEventListener("error", letter, { once: true });
    picture.src = avatar;
    face.append(picture);
  }
  return face;
}

/** One quiet part of Buddy's step: its mark, its name, its state. */
export function buddyPartNode(part: BuddyPart, copy: Copy): HTMLLIElement {
  const node = element("li", "buddy-part");
  node.dataset.part = part.id;
  node.dataset.mark = part.mark;
  const mark = element("span", "buddy-part-mark");
  mark.setAttribute("aria-hidden", "true");
  if (part.mark === "done") mark.append(icon("check"));
  if (part.mark === "warn") mark.append(icon("warning"));
  const title = element("span", "buddy-part-title", part.title);
  if (part.mark === "done")
    title.append(element("span", "sr-only", ` ${copy.startDoneMark}`));
  const status = element("span", "buddy-part-status");
  status.append(element("span", "", part.status));
  node.append(mark, title, status);
  return node;
}

/** What a view draws: drawn again only when it says something else, so a
 * focused button keeps its focus. */
export const drawnKey = (value: unknown): string => JSON.stringify(value);

export function createBuddyDialog(
  options: Readonly<{
    copy: () => Copy;
    locale: () => "cs" | "en";
    facts: () => BuddyStepFacts;
    /** His picture (`<origin>/assets/avatar.webp`); null without it. */
    avatar: () => string | null;
    /** The names, with the person's confirmation from the introduction. */
    save: (draft: PersonaDraft, confirm: boolean) => Promise<PersonaSaveResult>;
    /** The Environment's apps as its switch names them, the ones it has,
     * and its name of Automate, where his bots work: for the beats that
     * show them. */
    apps: () => Readonly<{ apps: readonly string[]; automate: string }>;
    /** Lifts the launcher of his bubble over this dialog (true) while the
     * beat that shows where he is stands, and lets it back (false). */
    spotlight: (on: boolean) => void;
    /** The meeting ended with "Teď ne": his window opens. */
    finished: () => void;
    /** The dialog closed: the page draws again (its tour comes back). */
    closed: () => void;
    /** His notices on this origin (the guide's `readGuideNoticesState` and the shell's
     * `enableBuddyNotices`); without it his signs beat says nothing of
     * them. `enable` is called right in the click, as the browser asks, and
     * gives the state after it. */
    /** His own address on the web (`buddy.<slug>.lazurio.io`), shown on
     * his phone beat; null where the page has none (no phone beat). */
    buddyHost?: () => string | null;
    /** His recorded origin (the entry's `buddyOrigin`), which the address on
     * the phone beat links to; null without one. */
    buddyOrigin?: () => string | null;
    notices?: Readonly<{
      state: () => Promise<GuideNoticesState>;
      enable: () => Promise<GuideNoticesState>;
    }>;
  }>,
) {
  const find = <T extends HTMLElement>(selector: string): T => {
    const node = document.querySelector<T>(selector);
    if (!node) throw new Error("Missing Buddy dialog");
    return node;
  };
  const dialog = find<HTMLDialogElement>("#buddy-meet");
  const title = find<HTMLElement>("#buddy-meet-title");
  const body = find<HTMLElement>("#buddy-meet-body");
  const dots = find<HTMLElement>("#buddy-meet-dots");
  const nav = find<HTMLElement>("#buddy-meet-nav");
  const close = find<HTMLButtonElement>("#buddy-meet-close");

  let screen: MeetScreen = "introduce";
  // `tour`: Buddy GEN4's beats alone, for a person who already met him
  // (moved over from the older Buddy, or Nastavení → Buddy), ending in his
  // window.
  let tour = false;
  /** Buddy GEN4's beats: the older Buddy's are for Buddy GEN3, who is gone
   * (plan LZD-0033 R9). */
  const gen4 = () => true;
  /** Where his questions stand: after the beats; a tour has none. */
  const host = () => options.buddyHost?.() ?? null;
  const questionsAt = () => beatsOf(gen4(), host() !== null).length;
  // Where the introduction stands: a beat, then his questions.
  let beat = 0;
  let draft: PersonaDraft = draftOf(null, "cs");
  let fixing = false;
  let saving = false;
  let line: string | null = null;
  let drawn: string | null = null;

  const button = (
    label: string,
    action: () => void,
    primary = false,
  ): HTMLButtonElement => {
    const node = element("button", primary ? "primary" : "", label);
    node.type = "button";
    node.addEventListener("click", action);
    return node;
  };

  /** Another beat of his introduction, or his questions: drawn anew, the
   * focus on what goes on (his questions' first field, else Další). */
  function toBeat(next: number) {
    const end = tour ? questionsAt() - 1 : questionsAt();
    beat = Math.max(0, Math.min(end, next));
    drawn = null;
    render();
    const target =
      beat === questionsAt()
        ? body.querySelector<HTMLElement>("#buddy-meet-name")
        : nav.querySelector<HTMLElement>("button.primary");
    target?.focus({ preventScroll: true });
  }

  // ---- 2. He introduces himself ----

  /** One beat: his figure and one or two of his speech bubbles, which come
   * one after another, a small drawing, and the five bars of where it
   * stands. */
  function beatBody(copy: Copy): HTMLElement[] {
    const view = beatView(
      beat,
      {
        buddyName: draft.buddyName,
        address: draft.address,
        ...options.apps(),
        // Buddy GEN4 has no Telegram of his own (#1137).
        telegram: false,
        buddyHost: host(),
      },
      copy,
    );
    const stage = element("div", "buddy-beat");
    stage.dataset.beat = view.beat;
    const talk = element("div", "buddy-beat-talk");
    const size = view.waves ? 144 : 96;
    const figure =
      (view.waves ? waveNode(size) : null) ??
      figureNode(options.avatar(), size);
    const says = element("div", "buddy-beat-says");
    says.setAttribute("aria-live", "polite");
    view.lines.forEach((text, n) => {
      const bubble = element("p", "buddy-bubble buddy-beat-line");
      bubble.textContent = keepTogether(text);
      bubble.style.setProperty("--n", String(n));
      says.append(bubble);
    });
    talk.append(figure, says);
    stage.append(talk);
    const drawing = drawingNode(view.drawing);
    if (drawing !== null) stage.append(drawing);
    const progress = element("span", "buddy-beat-progress");
    progress.setAttribute("role", "img");
    progress.setAttribute("aria-label", view.progress);
    beatsOf(gen4(), host() !== null).forEach((_, n) => {
      const bar = element("i");
      if (n === view.index) bar.dataset.state = "on";
      else if (n < view.index) bar.dataset.state = "done";
      progress.append(bar);
    });
    stage.append(progress);
    return [stage];
  }

  /** The drawing of a beat, from the design system's parts: no lines
   * between things, position and nesting carry the relation. */
  function drawingNode(drawing: BeatDrawing | null): HTMLElement | null {
    if (drawing === null) return null;
    const delayed = (node: HTMLElement, n: number) => {
      node.style.setProperty("--n", String(n));
      return node;
    };
    switch (drawing.kind) {
      case "does": {
        const cards = element("ul", "buddy-beat-cards");
        drawing.cards.forEach((card, n) => {
          const item = delayed(element("li", "buddy-beat-card"), n);
          item.append(icon(card.icon), keepTogether(card.text));
          cards.append(item);
        });
        return cards;
      }
      case "bots": {
        const panel = element("div", "buddy-beat-panel");
        const head = element("span", "buddy-beat-panel-title");
        head.append(icon("bot"), drawing.title);
        const rows = element("ul", "buddy-beat-bots");
        drawing.rows.forEach((row, n) => {
          const item = delayed(element("li", "buddy-beat-bot"), n);
          const face = element("span", "buddy-beat-bot-face");
          face.append(icon("bot"));
          const state = element("span", "buddy-beat-bot-state");
          if (row.done) {
            state.dataset.done = "";
            state.append(icon("check"));
          } else state.append(spinner());
          state.append(row.status);
          item.append(
            face,
            element("span", "buddy-beat-bot-task", row.task),
            state,
          );
          rows.append(item);
        });
        panel.append(head, rows);
        return panel;
      }
      case "memory": {
        const panel = element("div", "buddy-beat-panel");
        const head = element("span", "buddy-beat-panel-title");
        head.append(icon("book"), drawing.title);
        const chips = element("ul", "buddy-beat-chips");
        drawing.items.forEach((text, n) => {
          chips.append(
            delayed(element("li", "buddy-beat-chip", keepTogether(text)), n),
          );
        });
        panel.append(head, chips);
        return panel;
      }
      case "chats": {
        const panel = element("div", "buddy-beat-panel");
        const head = element("span", "buddy-beat-panel-title");
        head.append(icon("chat"), drawing.title);
        const rows = element("ul", "buddy-beat-bots");
        drawing.rows.forEach((row, n) => {
          const item = delayed(element("li", "buddy-beat-bot"), n);
          item.dataset.state = row.state;
          const state = element("span", "buddy-beat-bot-state");
          if (row.state === "asks") {
            state.dataset.asks = "";
            state.append(element("span", "buddy-beat-sign", "?"), row.status);
          } else if (row.state === "done") {
            state.dataset.done = "";
            state.append(icon("check"), row.status);
          } else if (row.state === "finish" && row.finished !== undefined) {
            // At work, then done: both words stand in one place, the second
            // takes over (without motion it is done at once).
            const working = element("span", "buddy-beat-then-from");
            working.append(spinner(), row.status);
            const done = element("span", "buddy-beat-then-to");
            done.append(icon("check"), row.finished);
            state.classList.add("buddy-beat-then");
            state.append(working, done);
          } else state.append(spinner(), row.status);
          item.append(
            element("span", "buddy-beat-bot-task", keepTogether(row.task)),
            state,
          );
          rows.append(item);
        });
        panel.append(head, rows);
        return panel;
      }
      case "handoff": {
        const box = element("div", "buddy-beat-handoff");
        const mine = element(
          "p",
          "buddy-bubble buddy-beat-mine",
          keepTogether(drawing.ask),
        );
        const panel = element("div", "buddy-beat-panel");
        const head = element("span", "buddy-beat-panel-title");
        head.append(icon("chat"), drawing.title);
        const rows = element("ul", "buddy-beat-bots");
        const item = delayed(element("li", "buddy-beat-bot"), 0);
        item.dataset.state = "finish";
        const state = element("span", "buddy-beat-bot-state buddy-beat-then");
        const working = element("span", "buddy-beat-then-from");
        working.append(spinner(), drawing.working);
        const done = element("span", "buddy-beat-then-to");
        done.append(icon("check"), drawing.done);
        state.append(working, done);
        item.append(
          element("span", "buddy-beat-bot-task", keepTogether(drawing.task)),
          state,
        );
        rows.append(item);
        panel.append(head, rows);
        box.append(mine, panel);
        return box;
      }
      case "place": {
        const tiles = element("ul", "buddy-beat-where buddy-beat-place");
        const avatar = options.avatar();
        drawing.apps.forEach((app, n) => {
          const tile = delayed(element("li", "buddy-beat-tile"), n);
          const screen = element("span", "buddy-beat-tile-screen");
          const corner = element("span", "buddy-beat-tile-bubble");
          if (avatar !== null) {
            const picture = element("img");
            picture.alt = "";
            picture.decoding = "async";
            picture.addEventListener("error", () => picture.remove(), {
              once: true,
            });
            picture.src = avatar;
            corner.append(picture);
          }
          // The mark of the page his window carries: the pin and the app.
          const mark = element("span", "buddy-beat-pin");
          mark.append(icon("map-pin"), app);
          screen.append(
            element("span", "buddy-beat-tile-rail"),
            element("span", "buddy-beat-tile-line"),
            element("span", "buddy-beat-tile-line buddy-beat-tile-short"),
            mark,
            corner,
          );
          tile.append(screen, element("span", "buddy-beat-tile-name", app));
          tiles.append(tile);
        });
        return tiles;
      }
      case "signs": {
        const list = element("ul", "buddy-beat-signs");
        const avatar = options.avatar();
        drawing.signs.forEach((sign, n) => {
          const item = delayed(element("li", "buddy-beat-signs-item"), n);
          item.dataset.sign = sign.sign;
          const face = element("span", "buddy-beat-signs-face");
          if (avatar !== null) {
            const picture = element("img");
            picture.alt = "";
            picture.decoding = "async";
            picture.addEventListener("error", () => picture.remove(), {
              once: true,
            });
            picture.src = avatar;
            face.append(picture);
          }
          face.append(element("span", "buddy-beat-sign", sign.mark));
          item.append(
            face,
            element("span", "buddy-beat-signs-label", keepTogether(sign.label)),
          );
          list.append(item);
        });
        const notices = noticesNode();
        if (notices === null) return list;
        const box = element("div", "buddy-beat-signs-box");
        box.append(list, notices);
        return box;
      }
      case "phone": {
        // His window on a phone: his address at the top, as the phone's
        // browser shows it, then his chat.
        const phone = element("div", "buddy-beat-handset");
        const bar = element("span", "buddy-beat-handset-address");
        // A long address breaks after its dots, never inside a word. It is a
        // link: a tap opens his window there, a long press copies it.
        const origin = options.buddyOrigin?.() ?? null;
        let words: HTMLElement = element("span", "buddy-beat-handset-host");
        if (origin !== null) {
          const link = element("a", "buddy-beat-handset-host");
          link.href = origin;
          link.target = "_blank";
          link.rel = "noopener";
          words = link;
        }
        drawing.host.split(".").forEach((part, n) => {
          if (n > 0) words.append(".", element("wbr"));
          words.append(part);
        });
        bar.append(icon("lock"), words);
        const head = element("span", "buddy-beat-handset-head");
        const avatar = options.avatar();
        if (avatar !== null) {
          const picture = element("img");
          picture.alt = "";
          picture.decoding = "async";
          picture.addEventListener("error", () => picture.remove(), {
            once: true,
          });
          picture.src = avatar;
          head.append(picture);
        }
        const chat = element("span", "buddy-beat-handset-chat");
        chat.append(
          element("span", "buddy-beat-msg buddy-beat-msg-mine"),
          element("span", "buddy-beat-msg"),
          element("span", "buddy-beat-msg buddy-beat-msg-short"),
        );
        phone.append(bar, head, chat);
        return phone;
      }
      case "where": {
        const tiles = element("ul", "buddy-beat-where");
        const avatar = options.avatar();
        drawing.apps.forEach((app, n) => {
          const tile = delayed(element("li", "buddy-beat-tile"), n);
          const screen = element("span", "buddy-beat-tile-screen");
          const corner = element("span", "buddy-beat-tile-bubble");
          if (avatar !== null) {
            const picture = element("img");
            picture.alt = "";
            picture.decoding = "async";
            picture.addEventListener("error", () => picture.remove(), {
              once: true,
            });
            picture.src = avatar;
            corner.append(picture);
          }
          screen.append(
            element("span", "buddy-beat-tile-rail"),
            element("span", "buddy-beat-tile-line"),
            element("span", "buddy-beat-tile-line buddy-beat-tile-short"),
            corner,
          );
          tile.append(screen, element("span", "buddy-beat-tile-name", app));
          tiles.append(tile);
        });
        if (drawing.phone === null) return tiles;
        const phone = delayed(
          element("li", "buddy-beat-tile buddy-beat-phone"),
          drawing.apps.length,
        );
        const screen = element("span", "buddy-beat-tile-screen");
        screen.append(
          element("span", "buddy-beat-msg"),
          element("span", "buddy-beat-msg buddy-beat-msg-mine"),
        );
        phone.append(
          screen,
          element("span", "buddy-beat-tile-name", drawing.phone),
        );
        tiles.append(phone);
        return tiles;
      }
    }
  }

  /** The notices' row under his signs: Zapnout oznámení where the browser
   * is still to ask, and how to turn them off; drawn again in place after
   * the click. */
  function noticesNode(): HTMLElement | null {
    const notices = options.notices;
    if (notices === undefined) return null;
    const row = element("div", "buddy-beat-notices");
    const draw = (state: GuideNoticesState) => {
      const view = buddyNoticesView(state, options.copy());
      const nodes: HTMLElement[] = [];
      if (view.button !== null) {
        const turnOn = button(view.button, () => {
          turnOn.disabled = true;
          void notices
            .enable()
            .catch(() => notices.state())
            .then(draw, () => draw("unknown"));
        });
        nodes.push(turnOn);
      }
      if (view.line !== null)
        nodes.push(element("p", "buddy-beat-notices-line", view.line));
      row.replaceChildren(...nodes);
      row.hidden = nodes.length === 0;
    };
    row.setAttribute("aria-live", "polite");
    // Nothing until the state is read: no button that might be wrong.
    row.hidden = true;
    void notices.state().then(draw, () => draw("unknown"));
    return row;
  }

  /** His questions after the beats, built once per visit: typing changes
   * only their lines in place, so a field keeps its focus and its caret.
   * Each is his speech bubble with its answer under it: his name, the
   * person's name and how he writes it, then ty or vy, neither chosen. */
  function questionsBody(copy: Copy): HTMLElement[] {
    const locale = options.locale();
    const view = (): IntroduceScreen => introduceScreen(draft, locale, copy);
    const first = view();
    const stage = element("div", "buddy-q");
    const face = figureNode(options.avatar(), 48);
    face.classList.add("buddy-q-face");
    const talk = element("div", "buddy-q-talk");

    const ask = (id: string, text: string, control: HTMLElement) => {
      const row = element("div", "buddy-q-ask");
      const label = element("label", "buddy-bubble", keepTogether(text));
      label.htmlFor = id;
      row.append(label, control);
      return { row, label };
    };
    const nameInput = element("input", "buddy-input");
    nameInput.id = "buddy-meet-name";
    nameInput.value = draft.buddyName;
    nameInput.maxLength = 60;
    nameInput.autocomplete = "off";
    nameInput.spellcheck = false;
    nameInput.setAttribute("aria-label", copy.buddyNameLabel);
    const name = ask(nameInput.id, first.askName, nameInput);

    const yourInput = element("input", "buddy-input");
    yourInput.id = "buddy-meet-you";
    yourInput.value = draft.user.nominative;
    yourInput.maxLength = 60;
    yourInput.autocomplete = "off";
    yourInput.setAttribute("aria-label", copy.buddyYouLabel);
    const you = ask(yourInput.id, first.askYou, yourInput);

    const formsRow = element("div", "buddy-q-forms");
    const formsAsk = element("span", "buddy-q-forms-say", first.forms);
    const forms = element("div", "buddy-forms");
    formsRow.append(formsAsk, forms);

    let addressRow: HTMLElement | null = null;
    let addressLabel: HTMLElement | null = null;
    const choices: HTMLButtonElement[] = [];
    if (first.askAddress !== null) {
      // Two answers, neither chosen until the person chooses one.
      const group = element("div", "buddy-answers");
      group.setAttribute("role", "group");
      for (const value of ["vy", "ty"] as const) {
        const choice = button(first.answers[value], () => {
          draft = { ...draft, address: value };
          update();
        });
        choice.dataset.address = value;
        choices.push(choice);
        group.append(choice);
      }
      addressRow = element("div", "buddy-q-ask");
      addressLabel = element(
        "p",
        "buddy-bubble",
        keepTogether(first.askAddress),
      );
      addressLabel.id = "buddy-meet-address";
      group.setAttribute("aria-labelledby", addressLabel.id);
      addressRow.append(addressLabel, group);
    }
    const status = element("p", "buddy-line");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");

    function drawForms() {
      const current = view();
      if (fixing && current.fixable) {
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
            update(false);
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
          ...current.traces.map((trace) =>
            element(
              "span",
              "buddy-trace",
              options.locale() === "cs" ? `„${trace}“` : `“${trace}”`,
            ),
          ),
        );
      if (current.fixable) {
        const fix = button(fixing ? copy.buddyFixDone : copy.buddyFix, () => {
          fixing = !fixing;
          drawForms();
        });
        fix.className = "link-button buddy-fix";
        forms.append(fix);
      }
    }

    /** Every line follows his address at once ("Tykej mi"). */
    function update(redrawForms = true) {
      const current = view();
      name.label.textContent = keepTogether(current.askName);
      you.label.textContent = keepTogether(current.askYou);
      formsAsk.textContent = current.forms;
      if (addressLabel !== null && current.askAddress !== null)
        addressLabel.textContent = keepTogether(current.askAddress);
      for (const choice of choices) {
        const chosen = choice.dataset.address === current.chosen;
        choice.setAttribute("aria-pressed", String(chosen));
        choice.classList.toggle("primary", chosen);
      }
      if (redrawForms) drawForms();
      drawNav();
    }
    nameInput.addEventListener("input", () => {
      draft = { ...draft, buddyName: nameInput.value };
      update(false);
    });
    yourInput.addEventListener("input", () => {
      draft = withYourName(draft, yourInput.value, options.locale());
      update(!fixing);
    });
    talk.append(
      name.row,
      you.row,
      formsRow,
      ...(addressRow === null ? [] : [addressRow]),
    );
    stage.append(face, talk);
    update();
    status.textContent = line ?? "";
    return [stage, status];
  }

  async function confirm() {
    if (saving) return;
    saving = true;
    drawNav();
    const result = await options.save(draft, true);
    saving = false;
    // Names saved but not brought to Buddy (`unapplied`): the meeting stays,
    // with the line that says so, rather than greeting as if he had them.
    if (result.kind === "saved" && result.unapplied !== true) {
      finish();
      return;
    }
    line = saveLine(result, options.copy());
    const status = body.querySelector<HTMLElement>(".buddy-line");
    if (status) status.textContent = line ?? "";
    drawNav();
  }

  // ---- The frame ----

  function drawNav() {
    const copy = options.copy();
    const items: HTMLElement[] = [];
    // Zpět from the second beat on; Další through the beats, then
    // Pokračovat, which waits for the names and for ty or vy.
    const way =
      screen === "introduce"
        ? introduceNav(beat, draft, options.locale(), {
            gen4: gen4(),
            tour,
            phone: host() !== null,
          })
        : null;
    if (way !== null) {
      if (way.back)
        items.push(button(copy.buddyBeatBack, () => toBeat(beat - 1)));
      if (way.next === "beat")
        items.push(button(copy.buddyBeatNext, () => toBeat(beat + 1), true));
      else if (way.next === "finish")
        items.push(button(copy.buddyTourOpen, () => finish(), true));
      else {
        const next = button(copy.buddyContinue, () => void confirm(), true);
        next.disabled = saving || !way.ready;
        if (saving) next.prepend(spinner());
        items.push(next);
      }
    }
    nav.replaceChildren(...items);
    // The launcher rises over this dialog while it shows where he is.
    options.spotlight(dialog.open && way?.spotlight === true);
    // Buddy GEN4's meeting is his names alone: no steps to count.
    dots.hidden = true;
  }

  function render() {
    if (!dialog.open) return;
    const copy = options.copy();
    title.textContent = copy.buddyStepTitle;
    close.setAttribute("aria-label", copy.toolsClose);
    if (drawn === null) {
      drawn = screen;
      body.replaceChildren(
        ...(tour || beat < questionsAt()
          ? beatBody(copy)
          : questionsBody(copy)),
      );
    }
    drawNav();
  }

  function hide() {
    if (dialog.open) dialog.close();
  }

  /** The meeting is over ("Teď ne"): the dialog goes and his window
   * opens, where his first message comes. */
  function finish() {
    hide();
    options.finished();
  }

  close.addEventListener("click", () => hide());
  dialog.addEventListener("close", () => {
    drawn = null;
    options.spotlight(false);
    options.closed();
  });

  return Object.freeze({
    /** Opens at `start`; `tour` plays Buddy GEN4's beats alone and ends in
     * his window. */
    open(start: MeetScreen, mode: "meet" | "tour" = "meet") {
      tour = mode === "tour";
      screen = start;
      line = null;
      fixing = false;
      beat = 0;
      if (screen === "introduce")
        draft = draftOf(
          options.facts().reading?.persona ?? null,
          options.locale(),
        );
      drawn = null;
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") dialog.showModal();
        else dialog.setAttribute("open", "");
      }
      render();
      title.focus({ preventScroll: true });
    },
    /** Something changed: the first screen follows it. */
    render,
    isOpen: () => dialog.open,
  });
}

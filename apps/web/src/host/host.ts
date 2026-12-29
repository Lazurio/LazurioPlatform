import { parseShell, type Shell } from "@lazurio/platform/shell/contract";
import {
  acceptScreenHostMessage,
  type ScreenHostMessage,
  screenHostOrigins,
  screenMessage,
  screenThemeRoles,
  screenVersion,
} from "@lazurio/platform/shell/screen-protocol";
import { Atom } from "effect/reactivity";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { composing } from "./keys";
import { type Look, rememberLook } from "./look";

// A screen's side of `<lazurio-screen>` (decision F36's addendum of
// 2026-12-26), the same for every screen: it answers the element, takes
// Chat's look and hands the screen its place. Chat keeps the address: a
// screen asks it to go somewhere and draws a place only once Chat says it.

/** The place Chat says; null before it has. */
export const placeAtom = Atom.make<string | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("host:place"),
);

/** Whether Chat opens a new conversation with a text it is given. An older
 * one does not: a screen then leads where it did without it. */
export const composeAtom = Atom.make(false).pipe(
  Atom.keepAlive,
  Atom.withLabel("host:compose"),
);

/** Whether the screen is one part of a page of Chat: it draws no margins and
 * no scrolling of its own and says how tall it is (`sayHeight`). Only a
 * screen of `screenFits` ever hears it. */
export const fitAtom = Atom.make(false).pipe(
  Atom.keepAlive,
  Atom.withLabel("host:fit"),
);

let origins: readonly string[] = [];

function post(message: Readonly<Record<string, unknown>>) {
  for (const origin of origins) window.parent.postMessage(message, origin);
}

/** Asks Chat to show another place of this screen. */
export function navigate(at: string): void {
  post({ type: screenMessage.navigate, at });
}

/** Asks Chat for a new conversation with this text in its field. Nothing is
 * sent: the person reads it there and sends it. Only where `composeAtom`. */
export function compose(text: string): void {
  post({ type: screenMessage.compose, text });
}

/** Says that the Environment's document tells every app something else since
 * this save: its theme, its language or that it is being updated. Chat then takes it at once, not only
 * when it is shown again. */
export function environmentChanged(): void {
  post({ type: screenMessage.changed });
}

/** Says how tall `shown` is, and again whenever that changes: with `fitAtom`
 * the frame is made as tall. Returns what ends it. */
export function sayHeight(shown: HTMLElement): () => void {
  const observer = new ResizeObserver(() =>
    post({
      type: screenMessage.height,
      height: Math.ceil(shown.getBoundingClientRect().height),
    }),
  );
  observer.observe(shown);
  return () => observer.disconnect();
}

/** Whether this page was left to the element, which covers it and loads it
 * anew once the person can come back: it never shows anything again. */
export const leftAtom = Atom.make(false).pipe(
  Atom.keepAlive,
  Atom.withLabel("host:left"),
);

/** What this page cannot say itself, the element says outside the frame:
 * the session ended, or the screen did not load. */
export function leaveToHost(): void {
  appAtomRegistry.set(leftAtom, true);
  post({ type: screenMessage.unavailable });
}

/** The address of Chat's own page, which a new tab opens; null while no Chat
 * is known. */
export const chatAddress = (path: string): string | null =>
  origins[0] === undefined ? null : origins[0] + path;

/** Chat's look: the same names mean the same in both stylesheets. The
 * attributes are what `styles.css` asks about Chat. */
export function wear({
  dark,
  phone,
  theme,
}: Omit<Look, "lang"> & Pick<ScreenHostMessage, "phone">) {
  const root = document.documentElement;
  root.toggleAttribute("data-dressed", true);
  root.toggleAttribute("data-phone", phone === true);
  root.toggleAttribute(
    "data-lazurio-neutral",
    theme["--lazurio-button"] !== undefined,
  );
  root.classList.toggle("dark", dark);
  for (const role of screenThemeRoles) {
    const value = theme[role];
    if (value === undefined) root.style.removeProperty(role);
    else root.style.setProperty(role, value);
  }
}

/** Starts answering the element. `shell` is the document the page was served
 * with, null when it had to go without one; `speak` hears each language Chat
 * says before the place is shown in it. */
export function connectHost(
  shell: Shell | null,
  speak: (lang: ScreenHostMessage["lang"]) => Promise<void>,
): void {
  origins = screenHostOrigins(shell, location.origin);
  const ready = () =>
    post({ type: screenMessage.ready, version: screenVersion });

  window.addEventListener("message", (event) => {
    const message = acceptScreenHostMessage(
      {
        data: event.data,
        origin: event.origin,
        fromParent: event.source === window.parent,
      },
      origins,
    );
    if (message === null) return;
    if (message === "hello") {
      ready();
      return;
    }
    wear(message);
    rememberLook(message);
    appAtomRegistry.set(composeAtom, message.compose === true);
    appAtomRegistry.set(fitAtom, message.fit === true);
    document.documentElement.lang = message.lang;
    void speak(message.lang).then(() =>
      appAtomRegistry.set(placeAtom, message.at),
    );
  });
  // Escape nothing here used belongs to Chat, which may show the screen in a
  // dialog. Held down, it is still the one that closed something here.
  window.addEventListener("keydown", (event) => {
    if (
      event.key === "Escape" &&
      !event.repeat &&
      !event.defaultPrevented &&
      !composing(event)
    )
      post({ type: screenMessage.close });
  });

  if (shell !== null) {
    ready();
    return;
  }
  // Without the document (a slow read as the page was served) the page asks
  // who may place it itself.
  void fetch("/.lazurio/shell.json", { cache: "no-store" })
    .then(async (response) =>
      response.ok ? parseShell(await response.json()) : null,
    )
    .then((read) => {
      origins = screenHostOrigins(read, location.origin);
      ready();
    })
    .catch(() => undefined);
}

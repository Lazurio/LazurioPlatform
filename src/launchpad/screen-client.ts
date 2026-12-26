import { parseShell, type Shell } from "../shell/contract";
import { newTabThemeRoles } from "../shell/new-tab-protocol";
import {
  acceptScreenHostMessage,
  type ScreenHostMessage,
  screenHostOrigins,
  screenMessage,
  screenVersion,
} from "../shell/screen-protocol";

// A screen's side of `<lazurio-screen>` (F36's addendum of 2026-12-26), the
// same for every screen: it answers the element, takes the app's colours and
// hands the screen the place and the language. The app keeps the address:
// the screen asks it to go somewhere and draws a place only once the app
// says it.

export type ScreenLink = Readonly<{
  /** Asks the app to show another place of this screen. */
  navigate: (at: string) => void;
  /** The session ended: the element says so outside the frame. */
  unavailable: () => void;
}>;

export function connectScreen(
  options: Readonly<{
    /** The shell document the page was served with, or null. */
    shell: Shell | null;
    /** The app's message: the first one and each that changed something. */
    show: (message: ScreenHostMessage) => void;
  }>,
): ScreenLink {
  let origins = screenHostOrigins(options.shell, location.origin);
  const post = (message: Readonly<Record<string, unknown>>) => {
    for (const origin of origins) window.parent.postMessage(message, origin);
  };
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
    const style = document.documentElement.style;
    style.colorScheme = message.dark ? "dark" : "light";
    for (const role of newTabThemeRoles) {
      const value = message.theme[role];
      if (value === undefined) style.removeProperty(role);
      else style.setProperty(role, value);
    }
    document.documentElement.lang = message.lang;
    options.show(message);
  });
  // Escape nothing here used belongs to the app, which may show the screen
  // in a dialog.
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !event.defaultPrevented && !event.isComposing)
      post({ type: screenMessage.close });
  });

  // Without the boot document (a slow read as the page was served) the page
  // asks who may place it itself.
  if (options.shell === null)
    void fetch("/.lazurio/shell.json", { cache: "no-store" })
      .then(async (response) =>
        response.ok ? parseShell(await response.json()) : null,
      )
      .then((shell) => {
        origins = screenHostOrigins(shell, location.origin);
        ready();
      })
      .catch(() => undefined);
  else ready();

  return {
    navigate: (at) => post({ type: screenMessage.navigate, at }),
    unavailable: () => post({ type: screenMessage.unavailable }),
  };
}

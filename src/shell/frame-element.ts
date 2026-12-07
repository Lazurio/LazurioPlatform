import type { VersionFrame } from "./env-frame";
import { frameCss } from "./frame-styles";
import { placeVersionLabel } from "./version-label";

// The frame that `<lazurio-buddy>` draws (decision 0248's addendum of
// 2026-11-15 and 0249's of 2026-11-22): one element carries Buddy and the
// frame, as the overlay of 0180 does, so whoever delivers Buddy to a page
// (the Environment's gateway for STAGING, the module kit's development
// server for DEV, the application host's gateway for PROD, where nothing is
// framed) delivers the frame with him and nothing else decides it. Whether
// and which frame is drawn is the pure rule of env-frame.ts, from the page's
// shell document and the account, never from the page.
//
// The frame lives in a layer of its own on the document, not inside the
// element: the element may be hidden (its launcher, F60's addendum of
// 2026-10-25), the frame never is. It never takes a click and does not move.

/** What the layer draws: the frame's box with its label, or nothing. */
/** What a click on the label's "?" does first: plays Lazurio's own
 * explanation of the versions, from `link`, and says true when it did, so
 * that the link does not open the documentation as well. */
export type FrameHelp = (link: HTMLAnchorElement) => boolean;

export function frameNodes(
  frame: VersionFrame | null,
  onHelp: FrameHelp | null = null,
): HTMLElement[] {
  if (frame === null) return [];
  const box = document.createElement("div");
  box.className = "frame";
  box.dataset.tone = frame.tone;
  if (frame.dashed) box.dataset.dashed = "";
  const label = document.createElement("span");
  label.className = "label";
  if (frame.version !== null) {
    const version = document.createElement("span");
    version.className = "version";
    version.textContent = frame.version;
    label.append(version);
  }
  if (frame.environment !== null) {
    const environment = document.createElement("span");
    environment.className = "environment";
    environment.textContent = frame.environment;
    label.append(environment);
  }
  // The one part of the frame that takes a click: a "?" at the label's end
  // (Matěj, 2026-12-07). It plays Lazurio's explanation of DEV, STAGING and
  // PROD where the page has the guide, whose last step leads on to the
  // documentation; elsewhere it is a plain link that opens the
  // documentation in a new tab. The label's version stays whatever it is.
  if (frame.help !== null) {
    const help = document.createElement("a");
    help.className = "help";
    help.href = frame.help.url;
    help.target = "_blank";
    help.rel = "noopener noreferrer";
    help.title = frame.help.label;
    help.setAttribute("aria-label", frame.help.label);
    help.textContent = "?";
    if (onHelp !== null)
      help.addEventListener("click", (event) => {
        if (onHelp(help)) event.preventDefault();
      });
    label.append(help);
  }
  box.append(label);
  return [box];
}

/** The one frame layer of a document: drawn again only when the frame
 * changes, removed when nothing is framed. */
export function createFrameLayer(
  target: Document,
  onHelp: FrameHelp | null = null,
) {
  let host: HTMLElement | null = null;
  let root: ShadowRoot | null = null;
  let drawn: string | undefined;
  let stopPlacement: (() => void) | undefined;
  return {
    draw(frame: VersionFrame | null): void {
      const key = JSON.stringify(frame);
      if (key === drawn) return;
      drawn = key;
      stopPlacement?.();
      stopPlacement = undefined;
      if (frame === null) {
        host?.remove();
        host = null;
        root = null;
        return;
      }
      if (host === null || root === null) {
        host = target.createElement("div");
        host.dataset.lazurioPageFrame = "";
        root = host.attachShadow({ mode: "open" });
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(frameCss);
        root.adoptedStyleSheets = [sheet];
        target.documentElement.append(host);
      }
      // A screen reader hears whose page it is once, as a note.
      host.setAttribute("role", "note");
      host.setAttribute(
        "aria-label",
        [frame.version, frame.environment].filter(Boolean).join(" · "),
      );
      root.replaceChildren(...frameNodes(frame, onHelp));
      const label = root.querySelector<HTMLElement>(".label");
      if (frame.version && label && target.body)
        stopPlacement = placeVersionLabel(target, label);
    },
  };
}

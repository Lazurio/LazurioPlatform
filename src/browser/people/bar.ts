import { formatSize } from "../../launchpad/files-view";
import {
  blockedNavigationError,
  browserViewUrl,
  handOffAddress,
  viewPathTab,
} from "../contract/pure";
import type { Picture } from "./protocol";
import type { Words } from "./words";

/** The bar of the people's view (decision F39 point 1 and its addendum of
 * 2026-10-13): what its controls decide, as pure functions. The view page's
 * script (`client.ts`) applies them to its DOM; the tests run them without
 * one. */

/** Where the person's picture quality is kept: the browser's storage of the
 * view's origin. Every Environment has a view origin of its own, so the
 * choice holds for one Environment on this device. */
export const pictureKey = "lazurio.view.picture";

/** A picture quality from text (the stored value, a menu item's): only
 * `saver` is Data saver; nothing and anything else is Standard, the picture
 * as it always was. */
export function pictureOf(value: string | null | undefined): Picture {
  return value === "saver" ? "saver" : "standard";
}

/** The menu item a key moves the focus to, from `index` among `count` items
 * (-1 when none has it): the arrows step and wrap, Home and End go to the
 * ends. Null for any other key, which the menu leaves alone. */
export function menuStep(
  key: string,
  index: number,
  count: number,
): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowDown":
      return index < 0 ? 0 : (index + 1) % count;
    case "ArrowUp":
      return index < 0 ? count - 1 : (index - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

/** What "Otevřít samostatně" opens: the view's own address of the tab shown,
 * `<origin>/t/<id>`, for a new tab of the person's browser. Only a view
 * inside an app's frame (`embedded`) has the button; a view that is a tab of
 * its own, or has no tab yet, gets null. */
export function aloneAddress(
  embedded: boolean,
  origin: string,
  tab: string | null,
): string | null {
  return embedded && tab !== null ? browserViewUrl(origin, tab) : null;
}

/** How the view names its own tab to the app around it (C8, decision F50
 * point 2): the tab's view address in the contract's form, by the tab it
 * shows, else by its page's path, whatever else its address says (a query,
 * a slash, an id in lower case), which an app would refuse. Null without a
 * tab. */
export function ownTabView(
  origin: string,
  shown: string | null,
  path: string,
): string | null {
  const tab = shown ?? viewPathTab(path);
  return tab === null ? null : browserViewUrl(origin, tab);
}

/** The notice above the page: its text, what its button opens in the
 * person's own browser (null: no button), the button's label and the text's
 * title. */
export type Notice = Readonly<{
  text: string;
  open: string | null;
  button: string;
  title: string;
}>;

/** The notice for a page the Environment browser's policy blocked, as the
 * service reports it (`hand-off`, F39's addendum of 2026-10-18, #504): a page
 * of the person's Lazurio account, offered with one click in their own
 * browser and never opened inside. The address is checked again by the
 * contract (`handOffAddress`), so the button opens only an http or https
 * address. Null for anything else, which shows no notice. */
export function handOffNotice(url: unknown, say: Words): Notice | null {
  const open = handOffAddress(blockedNavigationError, url);
  return open === null
    ? null
    : Object.freeze({
        text: say.handOff,
        open,
        button: say.openInYourBrowser,
        title: open,
      });
}

/** The notice for a file the tab downloaded (`downloaded`, F39's addendum of
 * 2026-12-01): its name and size in the person's language, and a button
 * that opens the Files page's link in a new tab of the person's own browser,
 * where it downloads the file. Only an http or https link is offered. */
export function downloadNotice(
  message: Readonly<{ name: string; size: number; url: string }>,
  say: Words,
  language: "cs" | "en",
): Notice | null {
  let open: string;
  try {
    const url = new URL(message.url);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    open = url.href;
  } catch {
    return null;
  }
  const size = formatSize(Math.max(0, message.size), language);
  return Object.freeze({
    text: `${say.downloaded}: ${message.name} (${size})`,
    open,
    button: say.downloadToComputer,
    title: message.name,
  });
}

/** The notice for a download of the tab that ended without a file: it says
 * so, and has no button. */
export function downloadFailedNotice(name: string, say: Words): Notice {
  return Object.freeze({
    text: `${say.downloadFailed}: ${name}`,
    open: null,
    button: say.open,
    title: name,
  });
}

/** The notices above the page, one shown at a time (F39's addendum of
 * 2026-12-01): any notice shows at once; a download's offer shows at once
 * when nothing else does, else waits its turn, and the offer a later notice
 * takes the place of comes back first in line. So every downloaded file
 * keeps its own button. `show` puts a notice on the page. */
export class NoticeLine {
  private readonly waiting: Notice[] = [];
  /** The download's offer shown now, if the shown notice is one. */
  private download: Notice | null = null;
  private showing = false;

  constructor(private readonly show: (notice: Notice) => void) {}

  /** Any notice but a download's offer. */
  notice(found: Notice): void {
    if (this.download !== null) this.waiting.unshift(this.download);
    this.put(found, null);
  }

  /** A downloaded file's offer, or the news that it did not download. */
  offer(found: Notice): void {
    if (this.showing) this.waiting.push(found);
    else this.put(found, found);
  }

  /** The person opened or dismissed the notice shown: the next offer
   * waiting is shown, and true; false when none waits. */
  dismissed(): boolean {
    this.showing = false;
    this.download = null;
    const next = this.waiting.shift();
    if (next === undefined) return false;
    this.put(next, next);
    return true;
  }

  private put(found: Notice, download: Notice | null): void {
    this.download = download;
    this.showing = true;
    this.show(found);
  }
}

// The Files page's panel in a real browser, for
// tests/files-panel-browser.test.ts: the panel over the Launchpad's own
// markup, with every reading of a folder answered by the test when it wants.
import { createFilesPanel } from "../../src/launchpad/files-panel";
import type { FilesEntry } from "../../src/launchpad/files-view";
import { messages } from "../../src/launchpad/messages";
import { pageRoute } from "../../src/launchpad/routes";

type Reading = Readonly<{
  path: string;
  answer: (entries: readonly FilesEntry[]) => Promise<void>;
  drop: () => Promise<void>;
}>;

let locale: "cs" | "en" = "en";
let linkDownloads = true;
const readings: Reading[] = [];
const settled = () => new Promise<void>((done) => setTimeout(done));
const panel = createFilesPanel({
  get: (request) =>
    new Promise((resolve, reject) => {
      const path = new URL(request, "http://page").searchParams.get("path");
      readings.push({
        path: path ?? "",
        answer(entries) {
          resolve({ value: { path: path ?? "", entries }, ok: true });
          return settled();
        },
        drop() {
          reject(new TypeError("Failed to fetch"));
          return settled();
        },
      });
    }),
  credential: () => ({}),
  linkDownloads: () => linkDownloads,
  denied: () => {},
  copy: () => messages(locale),
  locale: () => locale,
});

const list = () => document.querySelector("#files-body .files-list");
const rows = () => [
  ...document.querySelectorAll<HTMLLIElement>(
    "#files-body .files-row:not(.files-head)",
  ),
];
const page = {
  /** Moves to an address, as the frame does, and lets the reading begin. */
  async go(path: string) {
    const route = pageRoute(path);
    document.documentElement.dataset.frame =
      route.view === "files" ? "files" : "catalog";
    panel.show(route);
    await settled();
  },
  async refresh() {
    document.querySelector<HTMLButtonElement>("#files-refresh")?.click();
    await settled();
  },
  /** The oldest reading not answered yet. */
  next(): Reading {
    const reading = readings.shift();
    if (reading === undefined) throw new Error("Nothing is being read");
    return reading;
  },
  waiting: () => readings.length,
  speak(next: "cs" | "en") {
    locale = next;
    panel.relabel();
  },
  plainLinks(value: boolean) {
    linkDownloads = value;
  },
  list,
  rows,
  names: () =>
    rows().map((row) => row.querySelector(".files-name")?.textContent ?? ""),
  /** Past the frame the first rows are painted in and what follows it. */
  painted: () =>
    new Promise<void>((done) =>
      requestAnimationFrame(() => setTimeout(() => setTimeout(done))),
    ),
  entries: (count: number, from = 0): FilesEntry[] =>
    Array.from({ length: count }, (_, index) => ({
      name: `file ${String(from + index).padStart(5, "0")}.txt`,
      kind: "file",
      size: 1500,
      modifiedAt: "2026-10-02T08:30:00.000Z",
    })),
};
// The page's own script shows the body; this page has none.
document.body.style.setProperty("visibility", "visible", "important");
Object.assign(window, { page });

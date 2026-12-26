import { sessionRefused } from "../shell/account";
import { bootElementId, parseBoot } from "./boot";
import {
  createUploads,
  droppedFiles,
  type Upload,
  uploadText,
} from "./files-uploads";
import {
  downloadPath,
  type FilesEntry,
  type FilesState,
  filesHref,
  filesState,
  formatModified,
  formatSize,
  listPath,
  zipPath,
} from "./files-view";
import { type MessageKey, messages } from "./messages";
import { connectScreen, type ScreenLink } from "./screen-client";
import {
  type FilesOrder,
  filesShown,
  fileType,
  screenFolder,
} from "./screen-files-view";
import { fill } from "./update-view";

// The Files screen inside an app (F36's addendum of 2026-12-26): the
// Environment's Documents (decision F35) over the same `/api/files/*` as the
// Launchpad's Files page. The app holds the address; a folder's names joined
// by `/` are the place it asks the app for. Every value from the server is
// drawn with textContent.
//
// A download is a plain link, as behind the gateway everywhere: the browser
// saves the attachment and the frame stays. A link the gateway or the server
// refuses replaces the page in the frame, which `<lazurio-screen>` notices.

const find = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`Missing #${id}`);
  return found as T;
};
const page = {
  path: find("path"),
  crumbs: find("crumbs"),
  title: find("title"),
  status: find("status"),
  announce: find("announce"),
  uploads: find("uploads"),
  uploadsTitle: find("uploads-title"),
  uploadList: find("upload-list"),
  notice: find("notice"),
  browser: find("browser"),
  search: find<HTMLInputElement>("search"),
  sort: find<HTMLSelectElement>("sort"),
  views: find("views"),
  foldersSection: find("folders-section"),
  foldersTitle: find("folders-title"),
  folders: find("folders"),
  filesTitle: find("files-title"),
  types: find("types"),
  zip: find<HTMLAnchorElement>("zip"),
  upload: find<HTMLButtonElement>("upload"),
  input: find<HTMLInputElement>("input"),
  list: find("list"),
  empty: find("empty"),
  drop: find("drop"),
};

const folderGlyph = `<svg viewBox="0 0 32 26" aria-hidden="true"><path d="M2 5a3 3 0 0 1 3-3h7.2a3 3 0 0 1 2.2 1l1.9 2H27a3 3 0 0 1 3 3v1H2Z" fill="currentColor" opacity=".55"/><path d="M2 9h28v12a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3Z" fill="currentColor"/></svg>`;
const paperGlyph = `<svg viewBox="0 0 64 80" aria-hidden="true"><path d="M4 4h40l16 16v56H4Z"/><path class="fold" d="M44 4v16h16"/><path class="lines" d="M14 34h36M14 42h36M14 50h28M14 58h32"/></svg>`;
const downloadGlyph = `<svg class="icon" aria-hidden="true"><use href="#i-download"/></svg>`;

const element = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text?: string,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className !== "") node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
/** One of the page's own drawings, never a value from the server. */
const glyph = (markup: string): Node => {
  const template = document.createElement("template");
  template.innerHTML = markup;
  return template.content;
};

const boot = parseBoot(document.getElementById(bootElementId)?.textContent);
const kind =
  boot?.shell?.environments.find((each) => each.id === boot.shell?.current)
    ?.kind ?? null;
let locale: "cs" | "en" = boot?.locale ?? "en";
let copy: Readonly<Record<MessageKey, string>> = messages(locale, kind);
let link: ScreenLink;

// The place the app says, the folder it names, and what the page last read
// of a folder. While another folder is read, the one shown stays.
let at: string | null = null;
let folder: readonly string[] | null = [];
let shown: Readonly<{
  at: string;
  folder: readonly string[];
  state: FilesState;
}> | null = null;
let reads = 0;
let choice: { search: string; type: string; order: FilesOrder } = {
  search: "",
  type: "",
  order: "recent",
};

// The view is this browser's; without its storage it lasts as the page does.
const viewKey = "lazurio.files.view";
const storedView = () => {
  try {
    return localStorage.getItem(viewKey);
  } catch {
    return null;
  }
};
let view: "grid" | "list" = storedView() === "list" ? "list" : "grid";

const placeOf = (names: readonly string[]) => names.join("/");

function folderLink(names: readonly string[], className: string, text: string) {
  const anchor = element("a", className, text);
  // The same folder in the Launchpad, for a new tab.
  anchor.href = filesHref(names);
  anchor.addEventListener("click", (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    link.navigate(placeOf(names));
  });
  return anchor;
}

function info(name: string, meta: string) {
  const box = element("span", "info", name);
  box.append(element("small", "", meta));
  return box;
}

function folderItem(entry: FilesEntry, parent: readonly string[]) {
  const item = element("li");
  const anchor = folderLink([...parent, entry.name], "folder", "");
  anchor.append(
    glyph(folderGlyph),
    info(entry.name, formatModified(entry.modifiedAt, locale)),
  );
  item.append(anchor);
  return item;
}

function fileItem(entry: FilesEntry, parent: readonly string[]) {
  const item = element("li");
  const anchor = element("a", "file");
  anchor.href = downloadPath([...parent, entry.name]);
  anchor.title = fill(copy.filesDownloadNamed, { name: entry.name });
  const paper = element("span", "paper");
  paper.append(glyph(paperGlyph));
  const type = fileType(entry.name);
  if (type !== "") {
    const badge = element("span", "type", type);
    badge.dataset.type = type;
    badge.setAttribute("aria-hidden", "true");
    paper.append(badge);
  }
  anchor.append(
    paper,
    info(
      entry.name,
      `${formatSize(entry.size ?? 0, locale)} · ${formatModified(entry.modifiedAt, locale)}`,
    ),
    glyph(downloadGlyph),
  );
  item.append(anchor);
  return item;
}

function drawHeading(names: readonly string[]) {
  page.path.hidden = names.length === 0;
  page.path.setAttribute("aria-label", copy.filesPath);
  page.crumbs.replaceChildren(
    ...[copy.filesTitle, ...names.slice(0, -1)].map((label, index) => {
      const item = element("li");
      item.append(folderLink(names.slice(0, index), "", label));
      return item;
    }),
  );
  page.title.textContent = names.at(-1) ?? copy.filesTitle;
  page.title.classList.toggle("root", names.length === 0);
  document.title = copy.filesTitle;
}

function drawNotice(text: string, action: Node | null) {
  const box = element("div", "notice");
  box.append(element("p", "", text));
  if (action !== null) box.append(action);
  page.notice.replaceChildren(box);
}

const titled = (heading: HTMLElement, text: string, count: number) =>
  heading.replaceChildren(text, element("span", "", String(count)));

/** The folder's entries under the search, the type and the order. */
function drawEntries() {
  if (shown?.state.kind !== "loaded") return;
  const { entries } = shown.state.listing;
  const found = filesShown(entries, choice, locale);
  page.browser.dataset.view = view;
  for (const button of page.views.querySelectorAll("button"))
    button.setAttribute("aria-pressed", String(button.value === view));
  page.foldersSection.hidden = found.folders.length === 0;
  titled(page.foldersTitle, copy.filesFolders, found.folders.length);
  titled(page.filesTitle, copy.filesTitle, found.files.length);
  const parent = shown.folder;
  page.folders.replaceChildren(
    ...found.folders.map((entry) => folderItem(entry, parent)),
  );
  page.list.replaceChildren(
    ...found.files.map((entry) => fileItem(entry, parent)),
  );
  page.list.hidden = found.files.length === 0;
  page.types.hidden = found.types.length === 0;
  page.types.replaceChildren(
    ...(found.types.length === 0 ? [] : ["", ...found.types]).map((type) => {
      const button = element("button", "button", type || copy.filesAllTypes);
      button.type = "button";
      button.setAttribute("aria-pressed", String(type === found.type));
      button.addEventListener("click", () => {
        choice.type = type;
        drawEntries();
        for (const each of page.types.querySelectorAll("button"))
          if (each.getAttribute("aria-pressed") === "true") each.focus();
      });
      return button;
    }),
  );
  page.empty.hidden = found.files.length > 0;
  page.empty.textContent =
    choice.search.trim() !== ""
      ? copy.filesNoMatch
      : entries.length > 0
        ? copy.filesEmptyRoot
        : parent.length === 0
          ? copy.filesEmptyRoot
          : copy.filesEmpty;
}

function draw() {
  page.search.placeholder = copy.filesSearch;
  page.search.setAttribute("aria-label", copy.filesSearch);
  page.sort.setAttribute("aria-label", copy.filesSort);
  for (const option of page.sort.options)
    option.textContent =
      option.value === "name" ? copy.filesSortName : copy.filesSortRecent;
  page.sort.value = choice.order;
  page.views.setAttribute("aria-label", copy.filesView);
  for (const button of page.views.querySelectorAll("button")) {
    const label = button.value === "list" ? copy.filesList : copy.filesGrid;
    button.setAttribute("aria-label", label);
    button.title = label;
  }
  page.types.setAttribute("aria-label", copy.filesTypes);
  page.uploadsTitle.textContent = copy.filesUploads;
  for (const [control, text] of [
    [page.zip, copy.filesZipShort],
    [page.upload, copy.filesUpload],
  ] as const) {
    const label = control.querySelector("span");
    if (label !== null) label.textContent = text;
  }
  for (const upload of uploads.all) drawUpload(upload);
  if (shown === null) return;
  const { folder: names, state } = shown;
  drawHeading(names);
  page.browser.hidden = state.kind !== "loaded";
  page.zip.href = zipPath(names);
  if (state.kind === "loaded") {
    page.notice.replaceChildren();
    drawEntries();
  } else if (state.kind === "missing")
    drawNotice(
      copy.filesNotFound,
      folderLink([], "button", copy.filesOpenRoot),
    );
  else if (state.kind === "file") {
    const download = element("a", "button", copy.filesDownload);
    download.href = downloadPath(names);
    drawNotice(fill(copy.filesIsFile, { name: state.name }), download);
  } else if (state.kind === "unavailable")
    drawNotice(copy.filesUnavailable, null);
  else {
    const retry = element("button", "button", copy.filesRetry);
    retry.type = "button";
    retry.addEventListener("click", () => void read());
    drawNotice(copy.filesScreenFailed, retry);
  }
}

async function read() {
  const place = at;
  const names = folder;
  if (place === null) return;
  reads += 1;
  const current = reads;
  // Said only when it takes a while, so a quick read does not flicker.
  const slow = setTimeout(() => {
    page.status.textContent = copy.filesLoading;
  }, 300);
  let state: FilesState;
  try {
    if (names === null) state = { kind: "missing" };
    else {
      const response = await fetch(listPath(names), {
        cache: "no-store",
        redirect: "manual",
      });
      if (sessionRefused(response) || response.status === 403) {
        if (current === reads) link.unavailable();
        return;
      }
      state = filesState(names, response.ok, await response.json());
    }
  } catch {
    state = { kind: "failed" };
  } finally {
    clearTimeout(slow);
  }
  if (current !== reads) return;
  page.status.textContent = "";
  const moved = shown !== null && shown.at !== place;
  shown = { at: place, folder: names ?? [], state };
  draw();
  // The link that led here is gone: the folder's name takes the focus.
  if (moved) {
    window.scrollTo(0, 0);
    if (document.hasFocus()) page.title.focus({ preventScroll: true });
  }
}

// Uploads.
const uploadRows = new Map<Upload, HTMLLIElement>();
function drawUpload(upload: Upload) {
  const row = uploadRows.get(upload);
  if (row === undefined) return;
  const waits = upload.state === "queued" || upload.state === "uploading";
  row.dataset.state = upload.state;
  const progress = row.querySelector("progress");
  if (progress) {
    progress.hidden = !waits;
    progress.value = upload.percent;
  }
  const text = row.querySelector(".state");
  if (text) text.textContent = uploadText(upload, copy);
  const cancel = row.querySelector("button");
  if (cancel) {
    cancel.hidden = !waits;
    cancel.textContent = copy.filesCancel;
    cancel.setAttribute(
      "aria-label",
      fill(copy.filesCancelNamed, { name: upload.file.name }),
    );
  }
}
const uploads = createUploads({
  credential: () => ({}),
  denied: (status) => {
    if (status === 401 || status === 403) link.unavailable();
  },
  copy: () => copy,
  changed: drawUpload,
  stored: (upload, name) => {
    page.announce.textContent = fill(copy.filesUploadedStatus, { name });
    if (folder !== null && placeOf(upload.folder) === placeOf(folder))
      void read();
  },
});
function upload(files: readonly File[]) {
  if (shown?.state.kind !== "loaded" || files.length === 0) return;
  for (const each of uploads.add(files, "documents", shown.folder)) {
    const row = element("li");
    const progress = element("progress");
    progress.max = 100;
    const cancel = element("button", "button");
    cancel.type = "button";
    cancel.addEventListener("click", () => uploads.cancel(each));
    row.append(
      element("span", "name", each.file.name),
      cancel,
      progress,
      element("span", "state"),
    );
    uploadRows.set(each, row);
    page.uploadList.append(row);
    drawUpload(each);
  }
  page.uploads.hidden = false;
}

page.upload.addEventListener("click", () => page.input.click());
page.input.addEventListener("change", () => {
  upload([...(page.input.files ?? [])]);
  page.input.value = "";
});
let dragging = 0;
const droppable = (event: DragEvent) =>
  shown?.state.kind === "loaded" &&
  event.dataTransfer?.types.includes("Files") === true;
const endDrag = () => {
  dragging = 0;
  page.drop.hidden = true;
};
window.addEventListener("dragenter", (event) => {
  if (!droppable(event)) return;
  dragging += 1;
  page.drop.textContent = fill(copy.filesDrop, {
    folder: shown?.folder.at(-1) ?? copy.filesRoot,
  });
  page.drop.hidden = false;
});
window.addEventListener("dragleave", () => {
  if (dragging <= 1) endDrag();
  else dragging -= 1;
});
window.addEventListener("dragover", (event) => {
  if (!droppable(event)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
});
window.addEventListener("drop", (event) => {
  endDrag();
  if (!droppable(event)) return;
  event.preventDefault();
  const { files, folders } = droppedFiles(event);
  page.status.textContent = folders ? copy.filesFoldersSkipped : "";
  upload(files);
});

page.search.addEventListener("input", () => {
  choice.search = page.search.value;
  drawEntries();
});
page.search.addEventListener("keydown", (event) => {
  // The first Escape clears the search; the next one is the app's.
  if (event.key !== "Escape" || page.search.value === "") return;
  event.preventDefault();
  page.search.value = "";
  choice.search = "";
  drawEntries();
});
page.sort.addEventListener("change", () => {
  choice.order = page.sort.value === "name" ? "name" : "recent";
  drawEntries();
});
page.views.addEventListener("click", (event) => {
  const button = (event.target as Element).closest("button");
  if (button === null) return;
  view = button.value === "list" ? "list" : "grid";
  try {
    localStorage.setItem(viewKey, view);
  } catch {}
  drawEntries();
});

if (window.parent === window)
  // Opened on its own (the link of a screen that did not load, after a
  // sign-in): the Launchpad's Files page is the whole one.
  location.replace(filesHref([]));
else
  link = connectScreen({
    shell: boot?.shell ?? null,
    show(message) {
      const relabelled = message.lang !== locale || at === null;
      locale = message.lang;
      copy = messages(locale, kind);
      if (relabelled) draw();
      if (message.at === at) return;
      at = message.at;
      folder = screenFolder(at);
      choice = { ...choice, search: "", type: "" };
      page.search.value = "";
      void read();
    },
  });

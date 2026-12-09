import { afterEach, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  downloadFailedNotice,
  downloadNotice,
} from "../src/browser/people/bar";
import {
  accountDownloads,
  incomingFolder,
} from "../src/browser/people/downloads";
import { words } from "../src/browser/people/words";
import { type DocumentsHost, keepDownload } from "../src/files/documents";
import {
  downloadName,
  maxNameBytes,
  segmentRefusal,
  utf8Bytes,
} from "../src/files/rules";

// The files the Environment browser downloads (F39's addendum of 2026-12-01):
// the name each is kept under, how it gets into ~/Downloads without
// ever replacing a file, the link the view offers, and the notice's words.
// Against a temporary home; nothing of this computer's own home is touched.

let root: string | undefined;
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
  root = undefined;
});

async function account() {
  root = await realpath(await mkdtemp(join(tmpdir(), "browser-downloads-")));
  const home = join(root, "home");
  await mkdir(join(home, "Downloads"), { recursive: true, mode: 0o700 });
  const host: DocumentsHost = {
    home,
    platform: process.platform,
    folder: join(home, "Lazurio"),
  };
  return { root, home, host, downloads: join(home, "Downloads") };
}

const origin = "https://launchpad.example-env.example-org.lazurio.io";

test("a download keeps the name its page gave, made servable", () => {
  const linux = "linux";
  // Chrome's suggested name as it is: Czech, spaces, a dash.
  expect(downloadName("faktura 03_2026 – č.1.pdf", linux)).toBe(
    "faktura 03_2026 – č.1.pdf",
  );
  // Composed into NFC, the form people type.
  expect(downloadName("c\u030cesky\u0301.txt", linux)).toBe(
    "c\u030cesky\u0301.txt".normalize("NFC"),
  );
  // Only the last name counts; a separator never reaches the folder.
  expect(downloadName("../../etc/passwd", linux)).toBe("passwd");
  expect(downloadName("C:\\Users\\x\\report.xlsx", linux)).toBe("report.xlsx");
  // A hidden name is never served: its dots go.
  expect(downloadName(".env", linux)).toBe("env");
  expect(downloadName("...  .bashrc", linux)).toBe("bashrc");
  // A control character becomes `_`.
  expect(downloadName("a\u0007b\u0085c.txt", linux)).toBe("a_b_c.txt");
  // Nothing usable left.
  for (const empty of ["", ".", "..", "   ", "/", "a/"])
    expect(downloadName(empty, linux)).toBe("download");
});

test("an over-long name loses the end of its stem, keeps its extension and leaves room for a number", () => {
  const long = `${"ž".repeat(300)}.pdf`;
  const name = downloadName(long, "linux");
  expect(name.endsWith(".pdf")).toBe(true);
  expect(name.startsWith("žžž")).toBe(true);
  // ` (1000)` of the last name `uploadNames` tries still fits.
  expect(utf8Bytes(`${name.slice(0, -4)} (1000).pdf`)).toBeLessThanOrEqual(
    maxNameBytes,
  );
  expect(segmentRefusal(name, "linux")).toBeNull();
  // An extension too long to be one is cut with the rest.
  const odd = downloadName(`report.${"x".repeat(400)}`, "linux");
  expect(utf8Bytes(odd)).toBeLessThanOrEqual(maxNameBytes - 7);
  expect(odd.startsWith("report.")).toBe(true);
});

test("the browser's own file moves into the folder under the first free name and nothing is replaced", async () => {
  const { host, downloads } = await account();
  const incoming = join(downloads, incomingFolder);
  await mkdir(incoming, { recursive: true });
  await writeFile(join(downloads, "faktura.pdf"), "first");
  await writeFile(join(downloads, "faktura (2).pdf"), "second");
  const guid = "91f8be0e-2c1d-4aa2-be64-3ee8d4ecf740";
  await writeFile(join(incoming, guid), "third");
  const kept = await keepDownload(
    host,
    await realpath(downloads),
    join(incoming, guid),
    "faktura.pdf",
    true,
  );
  expect(kept).toEqual({ name: "faktura (3).pdf", size: 5 });
  // Moved: the GUID is gone, the files before are untouched.
  expect(await readdir(incoming)).toEqual([]);
  expect(await readFile(join(downloads, "faktura.pdf"), "utf8")).toBe("first");
  expect(await readFile(join(downloads, "faktura (2).pdf"), "utf8")).toBe(
    "second",
  );
  expect(await readFile(join(downloads, "faktura (3).pdf"), "utf8")).toBe(
    "third",
  );
});

test("a file someone else chose the place of is copied and stays where it was", async () => {
  const { root, host, downloads } = await account();
  await mkdir(downloads, { recursive: true });
  const agent = join(root, "agent");
  await mkdir(agent);
  await writeFile(join(agent, "5ebc5574"), "agent's");
  const kept = await keepDownload(
    host,
    await realpath(downloads),
    join(agent, "5ebc5574"),
    "export.csv",
    false,
  );
  expect(kept).toEqual({ name: "export.csv", size: 7 });
  expect(await readFile(join(agent, "5ebc5574"), "utf8")).toBe("agent's");
  // No temporary file is left behind.
  expect((await readdir(downloads)).sort()).toEqual(["export.csv"]);
});

test("a file that is gone, or is no regular file, is not kept", async () => {
  const { root, host, downloads } = await account();
  await mkdir(join(downloads, incomingFolder), { recursive: true });
  const real = await realpath(downloads);
  // The agent that chose its place renamed it meanwhile.
  expect(
    await keepDownload(host, real, join(root, "gone"), "a.pdf", false),
  ).toBeNull();
  expect(
    await keepDownload(
      host,
      real,
      join(real, incomingFolder, "gone"),
      "a.pdf",
      true,
    ),
  ).toBeNull();
  await mkdir(join(root, "folder"));
  expect(
    await keepDownload(host, real, join(root, "folder"), "a.pdf", false),
  ).toBeNull();
  expect((await readdir(real)).sort()).toEqual([incomingFolder]);
});

test("the Downloads folder: made with its hidden incoming folder, and the Files link of each kept file", async () => {
  const { host, downloads } = await account();
  const seams = accountDownloads(host, async () => origin);
  const incoming = await seams.incoming();
  expect(incoming).toBe(join(await realpath(downloads), incomingFolder));
  await writeFile(join(incoming as string, "g1"), "%PDF-1.4 lab\n");
  expect(
    await seams.keep(
      join(incoming as string, "g1"),
      "faktura 03/2026 – č.1 (návrh)!.pdf",
      true,
    ),
  ).toEqual({
    name: "2026 – č.1 (návrh)!.pdf",
    size: 13,
    // Every name percent-encoded, as `lazurio files link` writes it.
    url: `${origin}/downloads/2026%20%E2%80%93%20%C4%8D.1%20%28n%C3%A1vrh%29%21.pdf`,
  });
});

test("without a Files page or a usable Downloads folder nothing is offered", async () => {
  const { home, host } = await account();
  // No Launchpad in the handover: kept, but no link.
  const noFiles = accountDownloads(host, async () => null);
  const incoming = (await noFiles.incoming()) as string;
  await writeFile(join(incoming, "g"), "x");
  expect(await noFiles.keep(join(incoming, "g"), "a.txt", true)).toEqual({
    name: "a.txt",
    size: 1,
    url: null,
  });
  // A handover that cannot be read is the same.
  const failing = accountDownloads(host, async () => {
    throw new Error("unreadable");
  });
  await writeFile(join(incoming, "h"), "y");
  expect((await failing.keep(join(incoming, "h"), "b.txt", true))?.url).toBe(
    null,
  );
  // A Downloads folder that is a link to the home serves nothing.
  await rm(join(home, "Downloads"), { recursive: true });
  await symlink(home, join(home, "Downloads"));
  const linked = accountDownloads(host, async () => origin);
  expect(await linked.incoming()).toBeNull();
  expect(await linked.keep(join(home, "x"), "x", false)).toBeNull();
  // No home at all.
  const homeless = accountDownloads(
    { ...host, home: undefined },
    async () => origin,
  );
  expect(await homeless.incoming()).toBeNull();
});

test("the notice names the file and its size in the person's language and opens only a web link", () => {
  const message = {
    name: "faktura (2).pdf",
    size: 1_234_567,
    url: `${origin}/files/Downloads/faktura%20%282%29.pdf`,
  };
  expect(downloadNotice(message, words.cs, "cs")).toEqual({
    text: "Staženo do Prostředí: faktura (2).pdf (1,2\u00a0MB)",
    open: message.url,
    button: "Stáhnout do počítače",
    title: "faktura (2).pdf",
  });
  expect(downloadNotice({ ...message, size: 13 }, words.en, "en")).toEqual({
    text: "Downloaded to the Environment: faktura (2).pdf (13\u00a0B)",
    open: message.url,
    button: "Download to your computer",
    title: "faktura (2).pdf",
  });
  for (const url of ["javascript:alert(1)", "file:///etc/passwd", "nonsense"])
    expect(downloadNotice({ ...message, url }, words.cs, "cs")).toBeNull();
  expect(downloadFailedNotice("velky.zip", words.cs)).toEqual({
    text: "Soubor se nestáhl: velky.zip",
    open: null,
    button: words.cs.open,
    title: "velky.zip",
  });
});

test("the sweep reads the hub's folder as Chrome names the files", async () => {
  const { host } = await account();
  const seams = accountDownloads(host, async () => origin);
  const incoming = (await seams.incoming()) as string;
  await writeFile(join(incoming, "409aa574-bed8-425a-9d07-82ddc49deadf"), "x");
  await writeFile(
    join(incoming, "ac1dfdb5-2ae5-4d9b-86cb-95f0b62f3ed2.crdownload"),
    "y",
  );
  await writeFile(join(incoming, "notes.txt"), "z");
  expect(await seams.sweep(incoming)).toEqual({
    completed: ["409aa574-bed8-425a-9d07-82ddc49deadf"],
    running: ["ac1dfdb5-2ae5-4d9b-86cb-95f0b62f3ed2"],
  });
  // A folder that is gone reads as empty.
  expect(await seams.sweep(join(incoming, "gone"))).toEqual({
    completed: [],
    running: [],
  });
});

// F35's addendum of 2026-12-03: ~/Downloads is the common folder, so a file
// Chrome saved there by its own default (after a client that set another
// folder went away) is offered where it is, under its own name.
test("a file already in ~/Downloads is offered where it is, not copied", async () => {
  const { host, downloads } = await account();
  const seams = accountDownloads(host, async () => origin);
  await seams.incoming();
  await writeFile(join(downloads, "faktura.pdf"), "pdf");
  expect(
    await seams.keep(join(downloads, "faktura.pdf"), "faktura.pdf", false),
  ).toEqual({
    name: "faktura.pdf",
    size: 3,
    url: `${origin}/downloads/faktura.pdf`,
  });
  // Nothing was copied beside it.
  expect((await readdir(downloads)).sort()).toEqual([
    ".incoming",
    "faktura.pdf",
  ]);
  // Gone meanwhile: nothing to offer.
  expect(
    await seams.keep(join(downloads, "gone.pdf"), "gone.pdf", false),
  ).toBeNull();
});

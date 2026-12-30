import { describe, expect, test } from "bun:test";
import type { FilesEntry } from "@lazurio/platform/launchpad/files-view";
import {
  above,
  filesShown,
  fileType,
  inside,
  pathOnDisk,
  placeOf,
  shortTimes,
  spotOf,
} from "./filesView";

describe("the Files screen", () => {
  test("a place names what is in the Documents or in the Downloads, never a hidden one or one outside", () => {
    for (const [at, root, path] of [
      ["", "documents", []],
      ["Smlouvy/100 % hotovo", "documents", ["Smlouvy", "100 % hotovo"]],
      ["downloads/a", "documents", ["downloads", "a"]],
      ["/downloads", "downloads", []],
      ["/downloads/Faktury/a.pdf", "downloads", ["Faktury", "a.pdf"]],
    ] as const) {
      const spot = spotOf(at);
      expect(spot).toEqual({ root, path: [...path] });
      expect(spot && placeOf(spot)).toBe(at);
    }
    for (const wrong of [
      "..",
      "a/../b",
      "/etc",
      "a//b",
      ".ssh",
      "a/",
      "/downloads/.ssh",
      "/downloads/../a",
      "/downloadsx",
    ])
      expect(spotOf(wrong)).toBeNull();
    const downloads = { root: "downloads", path: [] } as const;
    const file = inside(inside(downloads, "Faktury"), "a.pdf");
    expect(pathOnDisk(file)).toBe("~/Downloads/Faktury/a.pdf");
    expect(placeOf(above(file))).toBe("/downloads/Faktury");
    expect(above(above(above(file)))).toEqual(downloads);
    expect(pathOnDisk({ root: "documents", path: ["100 % hotovo.pdf"] })).toBe(
      "~/Documents/100 % hotovo.pdf",
    );
  });

  test("a file's type is its short extension", () => {
    expect(
      ["a.pdf", "a.tar.gz", "README", ".env", "a.", "a.příloha1", "a.b c"].map(
        fileType,
      ),
    ).toEqual(["PDF", "GZ", "", "", "", "", ""]);
  });

  test("the search ignores case and diacritics; the type and the order apply to what it found", () => {
    const entry = (
      name: string,
      day: number,
      kind: "file" | "directory" = "file",
    ): FilesEntry => ({
      name,
      kind,
      size: kind === "file" ? 1 : null,
      modifiedAt: `2026-12-${String(day).padStart(2, "0")}T00:00:00.000Z`,
    });
    const entries = [
      entry("Účty", 1, "directory"),
      entry("Účet 10.pdf", 3),
      entry("Účet 9.pdf", 2),
      entry("ucet.csv", 4),
      entry("Plán.txt", 5),
    ];
    const names = (search: string, type: string, order: "recent" | "name") => {
      const shown = filesShown(entries, { search, type, order }, "cs");
      return [
        shown.folders.map((each) => each.name),
        shown.files.map((each) => each.name),
        shown.types,
        shown.type,
      ];
    };
    expect(names("", "", "recent")).toEqual([
      ["Účty"],
      ["Plán.txt", "ucet.csv", "Účet 10.pdf", "Účet 9.pdf"],
      ["CSV", "PDF", "TXT"],
      "",
    ]);
    expect(names(" UCET ", "PDF", "name")).toEqual([
      [],
      ["Účet 9.pdf", "Účet 10.pdf"],
      ["CSV", "PDF"],
      "PDF",
    ]);
    // A type no found file has is no choice any more.
    expect(names("plan", "PDF", "name")).toEqual([[], ["Plán.txt"], [], ""]);
  });

  test("a time is as short as it stays clear", () => {
    const now = new Date(2026, 11, 26, 22, 30);
    const said = (...at: [number, number, number, number, number]) =>
      ["cs", "en"].map((locale) =>
        shortTimes(
          locale as "cs" | "en",
          now,
        )(new Date(...at).toISOString()).replace(/\s/g, " "),
      );
    expect(said(2026, 11, 26, 9, 5)).toEqual(["9:05", "9:05 AM"]);
    expect(said(2026, 11, 25, 23, 59)).toEqual(["Včera", "Yesterday"]);
    expect(said(2026, 0, 3, 12, 0)).toEqual(["3. 1.", "Jan 3"]);
    expect(said(2025, 0, 3, 12, 0)).toEqual(["3. 1. 2025", "Jan 3, 2025"]);
  });
});

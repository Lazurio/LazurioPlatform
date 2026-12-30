import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { stoneFilePaths } from "../src/shell/stone-files";
import {
  appBaseTitle,
  semanticAppIconKey,
  stoneAccents,
  stoneFiles,
  stoneKeys,
  stoneOf,
  stonesRevision,
} from "../src/shell/stones";

// Decision F36: a module's Lazurio stone by a generic semantic key only, a
// port of the root Launchpad's `semanticAppIconKey` (its keys and token
// order), never by an Organization or a module's name.

test("a declared icon that is a known key wins over every token", () => {
  expect(
    semanticAppIconKey({ module: "invoices", id: "invoices", icon: "palette" }),
  ).toBe("palette");
  // An unknown declared icon falls back to the tokens.
  expect(semanticAppIconKey({ module: "invoices", icon: "rocket" })).toBe(
    "invoice",
  );
});

test("the fallback reads module id, app id and tags, in the root's order", () => {
  const key = (module: string, id = "", tags: string[] = []) =>
    semanticAppIconKey({ module, id, tags });
  expect(key("mission-control")).toBe("control");
  expect(key("knowledgebase")).toBe("knowledge");
  expect(key("deals")).toBe("deal");
  expect(key("website")).toBe("website");
  expect(key("design-system")).toBe("palette");
  expect(key("crm")).toBe("deal");
  expect(key("notes", "app", ["docs"])).toBe("book");
  // The first matching group wins: datasheet before deal, pricebook before
  // deal, warehouse before product, deal before control.
  expect(key("sales-datasheets")).toBe("datasheet");
  expect(key("pricing-offers")).toBe("pricebook");
  expect(key("stock-catalog")).toBe("warehouse");
  expect(key("sales-automation")).toBe("deal");
  // Since 2026-10-28: wiki before knowledge, knowledge before the book.
  expect(key("wiki", "", ["knowledge", "documentation"])).toBe("wiki");
  expect(key("knowledgebase", "", ["manual"])).toBe("knowledge");
  expect(key("documentation")).toBe("book");
  expect(key("guide")).toBe("guide");
  expect(key("finances")).toBe("finance");
  expect(key("presentations")).toBe("presentation");
  expect(key("prototypes-lazurio")).toBe("prototype");
  expect(key("automations")).toBe("automation");
  expect(key("exports")).toBe("export");
  expect(key("contracts")).toBe("legal");
  expect(key("infra")).toBe("system");
  expect(key("presentations")).toBe("presentation");
  expect(key("presentation-rozjedemeai", "app", ["decks"])).toBe(
    "presentation",
  );
  expect(key("orders")).toBe("app");
  expect(semanticAppIconKey({})).toBe("app");
});

test("every key has a vendored stone and a colour; keys that share a drawing share its colour", async () => {
  const vendored = (
    await readdir(
      join(import.meta.dir, "..", "src", "shell", "vendor", "stones"),
    )
  ).sort();
  expect(Object.keys(stoneFilePaths).sort()).toEqual(vendored);
  expect(vendored).toHaveLength(27);
  for (const key of stoneKeys) {
    const file = stoneFiles[key];
    expect(vendored).toContain(file);
    expect(stoneAccents[file]).toBe("var(--lz-blue-500)");
    expect(stoneOf(key).src).toBe(
      `/.lazurio/stones/${file}?v=${stonesRevision}`,
    );
  }
  expect(stoneOf("dashboard").accent).toBe(stoneOf("datasheet").accent);
});

test("calendar, time, project and cash have their own drawings, and earlier choices stay", () => {
  const key = (module: string, tags: string[] = []) =>
    semanticAppIconKey({ module, tags });
  expect(key("calendar")).toBe("calendar");
  expect(key("time-tracker")).toBe("time");
  expect(key("projects")).toBe("project");
  expect(key("cash")).toBe("cash");
  expect(semanticAppIconKey({ module: "x", icon: "calendar" })).toBe(
    "calendar",
  );
  expect(key("warehouse", ["projects", "calendar"])).toBe("warehouse");
  expect(key("time-tracker", ["profitability"])).toBe("profitability");
  const drawings = ["calendar", "time", "project", "cash", "app"] as const;
  expect(new Set(drawings.map((k) => stoneFiles[k])).size).toBe(5);
});

test("changed drawings get a new address, so no browser keeps the old ones", async () => {
  const directory = join(
    import.meta.dir,
    "..",
    "src",
    "shell",
    "vendor",
    "stones",
  );
  const digest = createHash("sha256");
  for (const file of (await readdir(directory)).sort()) {
    const bytes = await readFile(join(directory, file));
    digest.update(
      `${file}\0${createHash("sha256").update(bytes).digest("hex")}\n`,
    );
  }
  expect(stonesRevision).toBe(digest.digest("hex").slice(0, 12));
});

test("a title loses its trailing version", () => {
  expect(appBaseTitle("Mission Control v3")).toBe("Mission Control");
  expect(appBaseTitle("Deals V12")).toBe("Deals");
  expect(appBaseTitle("v2 Planner")).toBe("v2 Planner");
  expect(appBaseTitle("v3")).toBe("v3");
});

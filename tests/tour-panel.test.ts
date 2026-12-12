import { expect, test } from "bun:test";
import { tourAnchor, tourArea, tourDraw } from "../src/launchpad/first-run";
import { type TourBox, tourPlacement } from "../src/shell/guide-placement";

// Lazurio/LazurioPlatform#1519: with the right panel (the Environment
// browser) open, the first-run tour ("Dokončit nastavení (0 ze 3)", "Nejdřív
// připojte AI") disappeared and came back only once the person closed the
// panel; a new person had no way to know that. The tour now stands in the
// room the panel leaves and its dimming ends at the panel's edge; where the
// panel covers what it points at (the sheet below 1100 px, the panel across
// all of the room), its bubble stays over the panel, says the guide goes on
// under it and offers the way back (Pablo's review of #1521; the drawn page
// is tour-panel-dom.test.ts). The boxes are the page's
// own, read in Chrome from a preview of the hosted Launchpad at a laptop's
// widths, with the panel open at its default width.

const box = (
  left: number,
  top: number,
  right: number,
  bottom: number,
): TourBox => ({ left, top, right, bottom });

// The column head's gear and Začínáme's AI step, and the panel's edge.
const laptops = [
  {
    window: { width: 1366, height: 768 },
    edge: 847,
    gear: box(269, 52, 317, 100),
    ai: box(353, 157, 814, 334),
  },
  {
    window: { width: 1280, height: 720 },
    edge: 804,
    gear: box(269, 52, 317, 100),
    ai: box(353, 187, 771, 383),
  },
] as const;
// A bubble with a title and "Dokončím později"; and with two lines.
const heights = [82, 130] as const;

/** What the tour does as the rules say: whether it draws, and where. */
function tour(
  window: Readonly<{ width: number; height: number }>,
  edge: number | null,
  element: TourBox | null,
  height: number,
) {
  const area = tourArea(window, edge);
  const anchor = element === null ? null : tourAnchor(element, area, 0);
  const mode = tourDraw(element !== null, anchor, edge !== null);
  return {
    area,
    anchor,
    mode,
    drawn: mode === "ring",
    at:
      mode === "ring"
        ? tourPlacement({ anchor, height, viewport: area })
        : null,
  };
}

test("#1519: with the right panel open on a laptop the tour stays, beside the panel", () => {
  for (const { window, edge, gear, ai } of laptops)
    for (const element of [gear, ai])
      for (const height of heights) {
        const { drawn, anchor, at, area } = tour(window, edge, element, height);
        // It was put away while the panel was open; now it draws.
        expect(drawn).toBe(true);
        expect(anchor).toEqual(element);
        expect(area.width).toBe(edge);
        if (at === null) throw new Error("drawn without a place");
        // Whole left of the panel, a margin from its edge: never over what
        // the person does in the panel.
        expect(at.left).toBeGreaterThanOrEqual(12);
        expect(at.left + at.width).toBeLessThanOrEqual(edge - 12);
        expect(at.top + height).toBeLessThanOrEqual(window.height - 12);
        // At its element, with its arrow.
        expect(at.side).not.toBeNull();
        expect(at.arrow).not.toBeNull();
      }
});

test("the gear's bubble stands where it stood without the panel", () => {
  for (const { window, edge, gear } of laptops) {
    const open = tour(window, edge, gear, heights[0]);
    const closed = tour(window, null, gear, heights[0]);
    expect(open.at).toEqual(closed.at);
    expect(open.at?.side).toBe("right");
  }
});

test("an element the open panel covers keeps the bubble over the panel; closed, the tour is as before", () => {
  const window = { width: 1366, height: 768 };
  // The panel across all of the room: Začínáme is under it.
  const wide = tour(window, 328, box(353, 157, 814, 334), heights[0]);
  expect(wide.anchor).toBeNull();
  expect(wide.mode).toBe("behind-panel");
  // The gear in the column stays in sight left of it, and the tour there.
  expect(tour(window, 328, box(269, 52, 317, 100), heights[0]).drawn).toBe(
    true,
  );
  // The sheet of a narrow window covers it all.
  const sheet = tour(
    { width: 1024, height: 700 },
    0,
    box(269, 52, 317, 100),
    82,
  );
  expect(sheet.area.width).toBe(0);
  expect(sheet.mode).toBe("behind-panel");
  // Without the panel an element off screen keeps the bubble in the corner,
  // and one not on the page waits, as before.
  const off = tour(window, null, box(-300, 52, -250, 100), heights[0]);
  expect(off.drawn).toBe(true);
  expect(off.at?.side).toBeNull();
  expect(tour(window, null, null, heights[0]).mode).toBeNull();
  expect(tour(window, 0, null, heights[0]).mode).toBeNull();
});

test("the area is the window's without the panel, and never wider with it", () => {
  const window = { width: 1366, height: 768 };
  expect(tourArea(window, null)).toBe(window);
  expect(tourArea(window, 846.6)).toEqual({ width: 846, height: 768 });
  expect(tourArea(window, 2000)).toEqual(window);
  expect(tourArea(window, -4)).toEqual({ width: 0, height: 768 });
  expect(tourArea(window, Number.NaN)).toBe(window);
});

test("a ringed element under the page's sticky head shows only below it", () => {
  const area = { width: 846, height: 768 };
  expect(tourAnchor(box(353, 30, 814, 200), area, 52)).toEqual(
    box(353, 57, 814, 200),
  );
  expect(tourAnchor(box(353, 10, 814, 50), area, 52)).toBeNull();
  expect(tourAnchor(box(353, 10, 353, 50), area, 0)).toBeNull();
});

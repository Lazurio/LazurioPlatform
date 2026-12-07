// A page with only the frame layer of `<lazurio-buddy>` (frame-element.ts),
// for tests/shell-frame-help-browser.test.ts: it draws the frame a test
// names through `frameTest.draw` and tells what a click at a point would
// reach, inside the layer's shadow root too.
import { versionFrame } from "../../src/shell/env-frame";
import { createFrameLayer } from "../../src/shell/frame-element";

const layer = createFrameLayer(document);
const hit = (x: number, y: number): string => {
  const outer = document.elementFromPoint(x, y);
  const inner = outer?.shadowRoot?.elementFromPoint(x, y) ?? outer;
  return inner === null ? "nothing" : inner.className || inner.tagName;
};
const help = (): Record<string, string | null> | null => {
  const host = document.querySelector("[data-lazurio-page-frame]");
  const link = host?.shadowRoot?.querySelector("a.help") ?? null;
  if (link === null) return null;
  const box = link.getBoundingClientRect();
  return {
    href: link.getAttribute("href"),
    target: link.getAttribute("target"),
    rel: link.getAttribute("rel"),
    label: link.getAttribute("aria-label"),
    text: link.textContent,
    hit: hit(box.left + box.width / 2, box.top + box.height / 2),
  };
};
Object.assign(window, {
  frameTest: {
    draw(version: "staging" | "dev" | null, locale: "cs" | "en") {
      // The page of a shared Team Environment, framed whoever views it.
      layer.draw(
        versionFrame(
          {
            id: "team",
            kind: "team",
            label: "Výroba",
            name: "Výroba",
          } as never,
          null,
          version,
          locale,
        ),
      );
    },
    help,
    middle: () => hit(innerWidth / 2, innerHeight / 2),
  },
});

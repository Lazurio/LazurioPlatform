// A page with only the frame layer of `<lazurio-buddy>` (frame-element.ts),
// for tests/shell-frame-help-browser.test.ts: it draws the frame a test
// names through `frameTest.draw` and tells what a click at a point would
// reach, inside the layer's shadow root too.
import { versionFrame } from "../../src/shell/env-frame";
import { createFrameLayer } from "../../src/shell/frame-element";

// Whether the page's guide plays the explanation, as the test says, and how
// often the "?" asked it.
let guidePlays = false;
let asked = 0;
const layer = createFrameLayer(document, () => {
  asked += 1;
  return guidePlays;
});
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
    /** Clicks the "?" with the guide playing or not: whether the link was
     * kept from opening the documentation, and how often the guide was
     * asked. The test's own listener keeps the browser from leaving. */
    clickHelp(plays: boolean) {
      guidePlays = plays;
      const host = document.querySelector("[data-lazurio-page-frame]");
      const link = host?.shadowRoot?.querySelector("a.help");
      if (link === null || link === undefined) return null;
      let opens = false;
      const after = (event: Event) => {
        opens = !event.defaultPrevented;
        event.preventDefault();
      };
      link.addEventListener("click", after);
      (link as HTMLElement).click();
      link.removeEventListener("click", after);
      return { opens, asked };
    },
    middle: () => hit(innerWidth / 2, innerHeight / 2),
  },
});

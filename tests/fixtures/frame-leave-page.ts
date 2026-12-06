// A page for tests/shell-frame-leave-browser.test.ts: the version frame's
// layer with the page's real cookies and loads, on an app that guards
// unsaved work with "leave the page?" once the test makes work unsaved
// (`frameTest.dirty()`); a page that just loaded has none.
import { createFrameLayer } from "../../src/shell/frame-element";

const layer = createFrameLayer(document);
layer.draw({
  tone: "blue",
  dashed: false,
  version: "STAGING",
  environment: null,
});
const root = () =>
  (document.querySelector("[data-lazurio-page-frame]") as HTMLElement | null)
    ?.shadowRoot ?? null;
Object.assign(window, {
  frameTest: {
    loaded: performance.timeOrigin,
    dirty() {
      addEventListener("beforeunload", (event) => {
        event.preventDefault();
      });
    },
    click(selector: string) {
      (root()?.querySelector(selector) as HTMLElement | null)?.click();
    },
    read() {
      return {
        preview: root()?.querySelector(".preview span")?.textContent ?? null,
        cookie: document.cookie,
        loaded: performance.timeOrigin,
      };
    },
  },
});

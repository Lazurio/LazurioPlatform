// A page for tests/shell-frame-view-browser.test.ts: the version frame's
// layer with the page's real cookies, address and loads, served as the
// Launchpad serves a STAGING page (its `<lazurio-buddy view>` says the view
// the page was served with). Its address says
// what it is: `version=DEV` or `version=none` (a page that is no Module's
// app), `lang=en`, `answer=<ms>` (how long the app's answer may take), and
// `guard` (the app guards unsaved work from its first moment). The test
// drives it through `window.frameTest`.
import { createFrameLayer } from "../../src/shell/frame-element";

const query = new URLSearchParams(location.search);
const answer = query.get("answer");
const layer = createFrameLayer(
  document,
  undefined,
  answer === null ? undefined : Number(answer),
);
const version = query.get("version");
layer.draw(
  {
    tone: "blue",
    dashed: version === "DEV",
    version: version === "none" ? null : version === "DEV" ? "DEV" : "STAGING",
    environment: version === "none" ? "Týmové Prostředí" : null,
  },
  query.get("lang") === "en" ? "en" : "cs",
  document.querySelector("lazurio-buddy")?.getAttribute("view") === "user"
    ? "user"
    : "admin",
  document.querySelector("lazurio-buddy")?.getAttribute("note") ===
    "unconfirmed",
);
const dirty = () =>
  addEventListener("beforeunload", (event) => {
    event.preventDefault();
  });
if (query.has("guard")) dirty();

const root = () =>
  (document.querySelector("[data-lazurio-page-frame]") as HTMLElement | null)
    ?.shadowRoot ?? null;

Object.assign(window, {
  frameTest: {
    dirty,
    click(selector: string) {
      (root()?.querySelector(selector) as HTMLElement | null)?.click();
    },
    key(key: string) {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true }),
      );
    },
    outside() {
      document.body.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, composed: true }),
      );
    },
    read() {
      const shadow = root();
      const text = (selector: string) =>
        shadow?.querySelector(selector)?.textContent ?? null;
      return {
        loaded: performance.timeOrigin,
        href: location.href,
        history: history.length,
        cookie: document.cookie,
        served:
          document.querySelector("lazurio-buddy")?.getAttribute("view") ?? null,
        version: text(".version"),
        button: shadow?.querySelector(".version button") != null,
        preview: text(".preview span"),
        open: shadow?.querySelector(".menu[data-open]") != null,
        menu: shadow?.querySelector(".menu") != null,
        menuInert:
          (shadow?.querySelector(".menu") as HTMLElement | null)?.inert ?? null,
        items: [...(shadow?.querySelectorAll(".menu button") ?? [])].map(
          (button) => ({
            view: (button as HTMLElement).dataset.view,
            text: button.textContent,
            checked: button.getAttribute("aria-checked"),
            disabled: button.getAttribute("aria-disabled") === "true",
          }),
        ),
        card: text(".card h1"),
        bodyInert: document.body.inert,
        focused:
          (shadow?.activeElement as HTMLElement | null)?.dataset.view ?? null,
        focusedClass:
          (shadow?.activeElement as HTMLElement | null)?.className ?? null,
      };
    },
  },
});

// A page for tests/shell-frame-view-browser.test.ts: the version frame's
// layer as `<lazurio-buddy>` draws it, with the page's cookies, a fresh load
// and the app's `get_app_context` answered by the test. The test drives it
// through `window.frameTest`.
import { createFrameLayer, type FrameIo } from "../../src/shell/frame-element";

type Answer = "new" | "old" | "none" | "hang";
const io = {
  jar: "",
  reloads: 0,
  answer: "new" as Answer,
  asked: 0,
};
const preview = () => /(?:^|; )lazurio-view=user(?:;|$)/.test(io.jar);
// Made on first use, as the shell makes it (elements.ts `frameLayer`), so it
// reads the cookies the page loaded with.
let layer: ReturnType<typeof createFrameLayer> | null = null;
const pageIo: FrameIo = {
  cookies: () => io.jar,
  setCookie: (value) => {
    const [pair] = value.split(";");
    const [name, cookie] = (pair ?? "").split("=");
    const rest = io.jar
      .split("; ")
      .filter((entry) => entry !== "" && !entry.startsWith(`${name}=`));
    if (!value.includes("Max-Age=0")) rest.push(`${name}=${cookie}`);
    io.jar = rest.join("; ");
  },
  // The load goes ahead at once here; the leave test checks a declined one.
  reloadWith: (next, unconfirmed = false) => {
    pageIo.setCookie(next);
    // Kept for the tab as the page's own is, so a test's next load reads it.
    if (unconfirmed) sessionStorage.setItem("unconfirmed", "1");
    io.reloads++;
  },
  unconfirmed: () => {
    const noted = sessionStorage.getItem("unconfirmed") === "1";
    sessionStorage.removeItem("unconfirmed");
    return noted;
  },
  appContext: async () => {
    io.asked++;
    if (io.answer === "none") return null;
    if (io.answer === "hang") return new Promise(() => {});
    if (io.answer === "old")
      return { ok: true, data: { app_role: "admin", can_write: true } };
    return {
      ok: true,
      data: {
        app_role: preview() ? "user" : "admin",
        preview_supported: true,
        preview: preview() ? "user" : null,
      },
    };
  },
};

const root = () =>
  (document.querySelector("[data-lazurio-page-frame]") as HTMLElement | null)
    ?.shadowRoot ?? null;

Object.assign(window, {
  frameTest: {
    io,
    draw(version: "STAGING" | "DEV" | null, locale: "cs" | "en" = "cs") {
      // A Module's version, or (null) a page of a shared Environment that is
      // no Module's app, which has no switch.
      layer ??= createFrameLayer(document, pageIo, 300);
      layer.draw(
        {
          tone: "blue",
          dashed: version === "DEV",
          version,
          environment: version === null ? "Týmové Prostředí" : null,
        },
        locale,
      );
    },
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
        label: text(".label"),
        version: text(".version"),
        button: shadow?.querySelector(".version button") !== null,
        preview: text(".preview span"),
        open: shadow?.querySelector(".menu[data-open]") !== null,
        menu: shadow?.querySelector(".menu") !== null,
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
        menuInert:
          (shadow?.querySelector(".menu") as HTMLElement | null)?.inert ?? null,
        focusedClass:
          (shadow?.activeElement as HTMLElement | null)?.className ?? null,
        focused:
          (shadow?.activeElement as HTMLElement | null)?.dataset.view ?? null,
        jar: io.jar,
        reloads: io.reloads,
        asked: io.asked,
      };
    },
  },
});

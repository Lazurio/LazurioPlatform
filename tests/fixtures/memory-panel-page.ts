// The Brain page's panel in a real browser, for
// tests/memory-image-browser.test.ts: the panel over the Launchpad's own
// markup, with a made-up memory the test names, and the file its button
// saves caught before the browser puts it in the downloads.
import { createMemoryPanel } from "../../src/launchpad/memory-panel";
import { messages } from "../../src/launchpad/messages";

type Memory = Readonly<{
  nodes: readonly Readonly<{ id: string; title: string; type: string }>[];
  links: readonly Readonly<{ source: string; target: string }>[];
}>;

let locale: "cs" | "en" = "en";
let memory: Memory = { nodes: [], links: [] };
const asked: string[] = [];
let saved: { name: string; bytes: number[] } | null = null;

// Reduced motion: the map stands still once it is laid out.
const media = window.matchMedia.bind(window);
window.matchMedia = (query) =>
  query.includes("prefers-reduced-motion")
    ? ({ matches: true } as MediaQueryList)
    : media(query);
const click = HTMLAnchorElement.prototype.click;
let catching: Promise<void> | null = null;
HTMLAnchorElement.prototype.click = function () {
  if (this.download === "") return click.call(this);
  const name = this.download;
  catching = fetch(this.href)
    .then((response) => response.arrayBuffer())
    .then((buffer) => {
      saved = { name, bytes: [...new Uint8Array(buffer)] };
    });
};

const panel = createMemoryPanel({
  get: async (path) => {
    asked.push(path);
    return {
      ok: true,
      value: path.startsWith("/api/memory/page")
        ? {
            kind: "memory-page",
            state: "ready",
            id: memory.nodes[0]?.id,
            title: memory.nodes[0]?.title,
            type: "",
            body: "",
          }
        : { kind: "memory", state: "ready", ...memory },
    };
  },
  copy: () => messages(locale),
  locale: () => locale,
  shown: () => true,
});

const button = () =>
  document.querySelector<HTMLButtonElement>(
    "#memory-image",
  ) as HTMLButtonElement;
const page = {
  asked,
  button,
  note: () => document.querySelector("#memory-image-note")?.textContent ?? "",
  speak(next: "cs" | "en") {
    locale = next;
    panel.render();
  },
  async show(next: Memory) {
    memory = next;
    await panel.refresh(true);
  },
  /** Presses the button and waits for the file or for what it says. */
  async save() {
    saved = null;
    catching = null;
    button().click();
    for (let wait = 0; wait < 200; wait += 1) {
      if (catching !== null) await catching;
      if (saved !== null || page.note() !== "") break;
      await new Promise((done) => setTimeout(done, 25));
    }
    return saved;
  },
};
document.documentElement.dataset.frame = "memory";
// The page's own script shows the body; this page has none.
document.body.style.setProperty("visibility", "visible", "important");
Object.assign(window, { page });

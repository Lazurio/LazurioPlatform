import { afterEach, expect, test } from "bun:test";
import type { TourFacts } from "../src/launchpad/first-run";
import { messages } from "../src/launchpad/messages";
import type { PageRoute } from "../src/launchpad/routes";
import { createTour } from "../src/launchpad/tour";

// Lazurio/LazurioPlatform#1519 with Pablo's review of #1521: the first-run
// tour, drawn by the real tour.ts, as the right panel (the Environment
// browser) opens beside the page, opens as the sheet of a window below
// 1100 px that covers the page, and closes. Before, the tour vanished while
// the panel was open, whatever its size. Now it stands beside the panel, and
// where the panel covers what it points at its bubble stays over the panel,
// says the guide goes on under it, and "Zpět na stránku" closes the panel and
// brings the tour back to the gear. A small page stands in for the browser:
// only what tour.ts reads and draws.

type Box = { left: number; top: number; right: number; bottom: number };

class Node {
  className = "";
  hidden = false;
  textContent: string | null = "";
  type = "";
  children: Node[] = [];
  readonly dataset: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  readonly style = new Style();
  readonly listeners = new Map<string, (() => void)[]>();
  shadowRoot: Root | null = null;
  rect: Box = { left: 0, top: 0, right: 0, bottom: 0 };
  constructor(readonly tagName: string) {}
  get offsetHeight() {
    return 110;
  }
  get offsetWidth() {
    return 300;
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  append(...nodes: Node[]) {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes: Node[]) {
    this.children = [...nodes];
  }
  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  click() {
    for (const listener of this.listeners.get("click") ?? []) listener();
  }
  contains(other: Node): boolean {
    return (
      other === this || this.children.some((child) => child.contains(other))
    );
  }
  getBoundingClientRect() {
    const { left, top, right, bottom } = this.rect;
    return {
      left,
      top,
      right,
      bottom,
      width: right - left,
      height: bottom - top,
      x: left,
      y: top,
    };
  }
}

class Style {
  readonly props = new Map<string, string>();
  setProperty(name: string, value: string) {
    this.props.set(name, value);
  }
  removeProperty(name: string) {
    this.props.delete(name);
    delete (this as unknown as Record<string, unknown>)[name];
  }
}

/** A root answering the selectors tour.ts asks. */
class Root {
  constructor(readonly found: Readonly<Record<string, Node>>) {}
  querySelector(selector: string): Node | null {
    return this.found[selector] ?? null;
  }
  querySelectorAll(): Node[] {
    return [];
  }
}

const saved = new Map<string, unknown>();
function stub(name: string, value: unknown) {
  if (!saved.has(name))
    saved.set(name, (globalThis as Record<string, unknown>)[name]);
  (globalThis as Record<string, unknown>)[name] = value;
}
afterEach(() => {
  for (const [name, value] of saved)
    (globalThis as Record<string, unknown>)[name] = value;
  saved.clear();
});

/** The page at `width` × `height`: the column head's gear at the box read in
 * Chrome, the right panel (open at `edge`, or closed), the tour on it. */
function page(width: number, height: number) {
  const gear = new Node("a");
  gear.rect = { left: 269, top: 52, right: 317, bottom: 100 };
  const head = new Node("lazurio-column-head");
  head.shadowRoot = new Root({ '[data-tour="gear"]': gear });
  const body = new Node("body");
  const store = new Map<string, string>();
  stub("document", {
    body,
    documentElement: { clientWidth: width, clientHeight: height },
    createElement: (tag: string) => new Node(tag),
    querySelector: () => null,
    querySelectorAll: () => [],
  });
  stub("window", { addEventListener: () => undefined });
  stub("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
  stub(
    "MutationObserver",
    class {
      observe() {}
    },
  );
  // The tour keeps its ring on the page every 250 ms; here each step calls
  // `update` itself.
  stub("setInterval", () => 1);
  stub("clearInterval", () => undefined);
  let edge: number | null = null;
  let closed = 0;
  const copy = messages("cs");
  const facts: TourFacts = {
    preset: "hosted-organization-personal",
    ai: "missing",
    github: "missing",
    content: { state: "ready" } as TourFacts["content"],
  };
  const tour = createTour({
    copy: () => copy,
    facts: () => facts,
    environment: () => "workspace.example",
    route: () => ({ view: "home" }) as PageRoute,
    apps: () => ({ chat: true, automate: false }),
    columnHead: () => head as unknown as HTMLElement,
    off: () => false,
    panelEdge: () => edge,
    closePanel: () => {
      closed += 1;
      edge = null;
      // The panel's change (browser-panel.ts `changed`) updates the tour.
      tour.update();
    },
  });
  const [layer] = body.children;
  if (layer === undefined) throw new Error("No tour layer");
  const [ring, bubble] = layer.children as [Node, Node];
  const [title, text, actions] = bubble.children as [Node, Node, Node];
  return {
    copy,
    tour,
    layer,
    ring,
    bubble,
    title,
    text,
    actions,
    closed: () => closed,
    /** The panel opens (its left edge) or closes (null), and tells the tour. */
    panel(at: number | null) {
      edge = at;
      tour.update();
    },
    buttons: () => actions.children.map((node) => node.textContent),
  };
}

const left = (node: Node) =>
  Number.parseFloat(
    (node.style as unknown as Record<string, string>).left ?? "NaN",
  );
const widthOf = (node: Node) =>
  Number.parseFloat(
    (node.style as unknown as Record<string, string>).width ?? "NaN",
  );

test("#1519: the sheet of a narrow window covers the page, and the tour stays over it with the way back", () => {
  const at = page(1024, 700);
  at.tour.update();
  // The panel closed: "Nejdřív připojte AI" at the gear.
  expect(at.layer.hidden).toBe(false);
  expect(at.ring.hidden).toBe(false);
  expect(at.title.textContent).toBe(at.copy.tourGearAiTitle);
  // The sheet opens over the whole window (its edge at 0). The tour was put
  // away here before; now its bubble stays, without the ring, over the
  // panel, and says where the guide goes on.
  at.panel(0);
  expect(at.layer.hidden).toBe(false);
  expect(at.ring.hidden).toBe(true);
  expect(at.title.textContent).toBe(at.copy.tourGearAiTitle);
  expect(at.text.hidden).toBe(false);
  expect(at.text.textContent).toBe(at.copy.tourBehindPanel);
  expect(at.buttons()).toEqual([at.copy.tourBackToPage, at.copy.tourLater]);
  // Over the panel the layer takes the whole window; the bubble is whole in
  // it, its corner.
  expect(
    (at.layer.style as unknown as Record<string, string>).right,
  ).toBeUndefined();
  expect(left(at.bubble)).toBeGreaterThanOrEqual(12);
  expect(left(at.bubble) + widthOf(at.bubble)).toBeLessThanOrEqual(1024 - 12);
  // "Zpět na stránku" closes the panel, and the tour is at the gear again.
  const back = at.actions.children[0];
  back?.click();
  expect(at.closed()).toBe(1);
  expect(at.layer.hidden).toBe(false);
  expect(at.ring.hidden).toBe(false);
  expect(at.text.textContent).not.toBe(at.copy.tourBehindPanel);
  expect(at.buttons()).not.toContain(at.copy.tourBackToPage);
});

test("#1519: on a laptop the panel opens beside the page and the tour stays at the gear, left of it", () => {
  const at = page(1366, 768);
  at.tour.update();
  at.panel(847);
  expect(at.layer.hidden).toBe(false);
  expect(at.ring.hidden).toBe(false);
  expect(at.buttons()).not.toContain(at.copy.tourBackToPage);
  // The layer, and the ring's dimming, end at the panel's edge.
  expect((at.layer.style as unknown as Record<string, string>).right).toBe(
    "519px",
  );
  expect(left(at.bubble) + widthOf(at.bubble)).toBeLessThanOrEqual(847 - 12);
  // Closed again: the whole window.
  at.panel(null);
  expect(
    (at.layer.style as unknown as Record<string, string>).right,
  ).toBeUndefined();
  expect(at.ring.hidden).toBe(false);
});

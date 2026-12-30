import type { TextCell, TextNode, TextTag } from "./skills-view";

// A skill's Markdown as a small tree of what the Skills page draws (F76's
// addendum of 2026-12-27). Bun reads it with HTML taken as text; what leaves
// here is only the tags below, a web link's address, a list's start, a
// task's mark and a cell's side. Nothing in a document can ask for more.

/** How deep and how many elements a page is asked to draw. Of the skills this
 * was measured on, the deepest needs 5 and the largest some 280. */
export const textDepthMax = 32;
export const textElementsMax = 10_000;

const tags = {
  p: true,
  ul: true,
  ol: true,
  li: true,
  blockquote: true,
  pre: true,
  code: true,
  strong: true,
  em: true,
  del: true,
  br: true,
  hr: true,
  table: true,
  thead: true,
  tbody: true,
  tr: true,
  th: true,
  td: true,
} as const satisfies Partial<Record<TextTag, true>>;
const sides: readonly unknown[] = [
  "left",
  "center",
  "right",
] satisfies TextCell[];

type Read = Readonly<{
  type: unknown;
  props?: Readonly<Record<string, unknown>>;
}>;

/** The address of a link that leads to the web; null for any other one, and
 * for one with a name before its host, which can look like another host. */
function webAddress(href: unknown): string | null {
  // Bun leaves the entity of an address as it is written.
  const url =
    typeof href === "string" ? URL.parse(href.replaceAll("&amp;", "&")) : null;
  return (url?.protocol === "https:" || url?.protocol === "http:") &&
    url.username === "" &&
    url.password === ""
    ? url.href
    : null;
}

const plain = (nodes: readonly TextNode[]): string =>
  nodes
    .map((node) => (typeof node === "string" ? node : plain(node.children)))
    .join("");
const words = (text: string) => text.replace(/\s+/g, " ").trim();

/** The text of the skill `name`. Its headings start at the second level, for
 * the name is the page's first, and the title it opens with is left out
 * where it only says the name again. A text over the bounds is one block, as
 * written. */
export function skillText(markdown: string, name: string): readonly TextNode[] {
  if (markdown === "") return [];
  let elements = 0;
  let over = false;

  function add(value: unknown, depth: number, to: TextNode[]): void {
    if (over) return;
    if (Array.isArray(value)) {
      for (const each of value) add(each, depth, to);
      return;
    }
    if (typeof value === "string") {
      const last = to.at(-1);
      if (typeof last === "string") to[to.length - 1] = last + value;
      else if (value !== "") to.push(value);
      return;
    }
    if (typeof value !== "object" || value === null) return;
    if (depth > textDepthMax) {
      over = true;
      return;
    }
    const { type, props = {} } = value as Read;
    // A picture is what it says; nothing is loaded from anywhere.
    if (type === "img") {
      add(props.alt, depth, to);
      return;
    }
    const href = type === "a" ? webAddress(props.href) : null;
    const tag =
      typeof type === "string" &&
      (href !== null || Object.hasOwn(tags, type) || /^h[1-6]$/.test(type))
        ? (type as TextTag)
        : null;
    // What is not drawn, such as a link to a file, still says its text.
    if (tag === null) {
      add(props.children, depth + 1, to);
      return;
    }
    elements += 1;
    if (elements > textElementsMax) {
      over = true;
      return;
    }
    const children: TextNode[] = [];
    add(props.children, depth + 1, children);
    to.push({
      tag,
      ...(href === null ? {} : { href }),
      ...(tag === "ol" && typeof props.start === "number" && props.start !== 1
        ? { start: props.start }
        : {}),
      ...(tag === "li" && typeof props.checked === "boolean"
        ? { checked: props.checked }
        : {}),
      ...((tag === "th" || tag === "td") && sides.includes(props.align)
        ? { align: props.align as TextCell }
        : {}),
      children,
    });
  }

  const read: TextNode[] = [];
  add(
    Bun.markdown.react(markdown, undefined, {
      noHtmlBlocks: true,
      noHtmlSpans: true,
    }),
    0,
    read,
  );
  if (over) return [{ tag: "pre", children: [markdown] }];
  const title = read.find((node) => levelOf(node) !== null);
  return underTitle(
    typeof title === "object" &&
      title.tag === "h1" &&
      words(plain(title.children)) === words(name)
      ? read.filter((node) => node !== title)
      : read,
  );
}

const levelOf = (node: TextNode): number | null =>
  typeof node !== "string" && /^h[1-6]$/.test(node.tag)
    ? Number(node.tag[1])
    : null;

/** Every heading moved by the same step, so that the highest is the second. */
function underTitle(nodes: readonly TextNode[]): readonly TextNode[] {
  const levels: number[] = [];
  const look = (node: TextNode) => {
    const level = levelOf(node);
    if (level !== null) levels.push(level);
    if (typeof node !== "string") node.children.forEach(look);
  };
  nodes.forEach(look);
  const step = 2 - levels.reduce((a, b) => Math.min(a, b), 6);
  const move = (node: TextNode): TextNode => {
    if (typeof node === "string") return node;
    const level = levelOf(node);
    return {
      ...node,
      ...(level === null
        ? {}
        : { tag: `h${Math.min(6, level + step)}` as TextTag }),
      children: node.children.map(move),
    };
  };
  return nodes.map(move);
}

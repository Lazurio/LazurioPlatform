import { parseFragment } from "parse5";

type Block = {
  code: string;
  line: number;
  kind: "frontmatter" | "processed" | "inline" | "src";
};

/** Read the ordinary script elements of an Astro template as source, without
 * compiling the page. A block has its own bindings and its original lines.
 * The frontmatter can import a component outside the normal runtime roots. */
export function pageScripts(text: string, refuse: (why: string) => void) {
  const blocks: Block[] = [];
  let markup = text;
  if (/^---[ \t]*\r?\n/.test(text)) {
    const header = /^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$/m.exec(text);
    if (!header) refuse("unterminated page frontmatter");
    else {
      blocks.push({ code: header[1] ?? "", line: 2, kind: "frontmatter" });
      markup =
        header[0].replace(/[^\r\n]/g, " ") + text.slice(header[0].length);
    }
  }

  // HTML recovery may swallow a tag in unfamiliar template syntax. Do not
  // silently pass a page if we cannot account for every script opening.
  const opening = /<script(?=[\s/>]|$)/gi;
  const openings = new Set<number>();
  for (const match of markup.matchAll(opening)) openings.add(match.index);
  if (!openings.size) return blocks;
  const nodes = parseFragment(markup, {
    sourceCodeLocationInfo: true,
  }).childNodes.map((node) => ({ node, inTemplate: false }));
  for (const { node, inTemplate } of nodes) {
    // The parser also recovers malformed and unterminated comments. Only
    // account for openings inside an explicitly delimited comment node.
    if (node.nodeName === "#comment" && node.sourceCodeLocation) {
      const { startOffset, endOffset } = node.sourceCodeLocation;
      const raw = markup.slice(startOffset, endOffset);
      if (
        raw.startsWith("<!--") &&
        raw.endsWith("-->") &&
        !raw.includes("<!--", 4)
      )
        for (const match of raw.matchAll(opening))
          openings.delete(startOffset + match.index);
      continue;
    }
    if (!("tagName" in node)) continue;
    if (node.tagName !== "script") {
      // parse5 stores template children in a fragment. Astro leaves their
      // scripts unprocessed, so imports there depend on the browser URL.
      const template = "content" in node;
      if (template && !node.sourceCodeLocation?.endTag) continue;
      const parent = template ? node.content : node;
      for (const child of parent.childNodes)
        nodes.push({ node: child, inTemplate: inTemplate || template });
      continue;
    }
    const { startTag, endTag } = node.sourceCodeLocation ?? {};
    if (!startTag) continue;
    openings.delete(startTag.startOffset);
    const line = startTag.startLine;
    const type = node.attrs.find((a) => a.name === "type")?.value;
    if (type === "application/json" || type === "application/ld+json") continue;
    const src = node.attrs.find((a) => a.name === "src");
    if (
      src &&
      !inTemplate &&
      node.attrs.length === 1 &&
      /^\.{1,2}\//.test(src.value)
    ) {
      blocks.push({
        code: src.value,
        line,
        kind: "src",
      });
    } else if (
      node.attrs.some((a) => a.name !== "is:inline" && a.name !== "type")
    ) {
      refuse(`cannot determine page script at line ${line}`);
    }
    if (!endTag) {
      refuse(`missing script end at line ${line}`);
      continue;
    }
    const code = text.slice(startTag.endOffset, endTag.startOffset);
    if (code.trim()) {
      if (src) refuse(`both src and script body at line ${line}`);
      blocks.push({
        code,
        line: startTag.endLine,
        kind: inTemplate || node.attrs.length ? "inline" : "processed",
      });
    }
  }
  if (openings.size) refuse("cannot locate every page script");
  return blocks;
}

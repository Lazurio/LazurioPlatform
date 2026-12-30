import { parseFragment } from "parse5";
import ts from "typescript";

type Block = {
  code: string;
  line: number;
  /** `constant`: the code is the name of the frontmatter value that holds
   * the script (`set:html={NAME}`). */
  kind: "frontmatter" | "processed" | "inline" | "src" | "constant";
};

const FENCE = /^---[ \t]*\r?$/gm;

/** Where the frontmatter that starts at `start` ends: the first `---` line
 * outside a template string, a string or a comment, as Astro reads it. The
 * parser reads from the left, so the markup behind that line cannot change
 * what comes before it. */
function closingFence(text: string, start: number) {
  FENCE.lastIndex = start;
  const lines = [...text.matchAll(FENCE)];
  if (lines.length < 2) return lines[0];
  const file = ts.createSourceFile(
    "frontmatter.ts",
    text.slice(start),
    ts.ScriptTarget.Latest,
    true,
  );
  let next = 0;
  let found: RegExpExecArray | undefined;
  function visit(node: ts.Node) {
    if (found) return;
    if (node.kind > ts.SyntaxKind.LastToken) {
      for (const child of node.getChildren(file))
        if (!ts.isJSDoc(child)) visit(child);
      return;
    }
    for (let line = lines[next]; line; line = lines[++next]) {
      const pos = line.index - start;
      if (pos >= node.end) return;
      const comment = pos >= node.pos && pos < node.getStart(file);
      const literal =
        pos > node.getStart(file) &&
        (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node));
      if (comment || literal) continue;
      found = line;
      return;
    }
  }
  visit(file);
  return found ?? lines[0];
}

/** Names the template uses for anything else than a whole attribute value.
 * One of them may be a parameter that hides the frontmatter's constant. */
function otherNames(markup: string) {
  const names = new Set<string>();
  for (const { 0: name, index } of markup.matchAll(/[\w$]+/g))
    if (
      markup.slice(index - 2, index) !== "={" ||
      markup[index + name.length] !== "}"
    )
      names.add(name);
  return names;
}

// Astro closes a script at "/>", HTML does not. An attribute value with
// nested braces is not matched and stays unresolved.
const SELF_CLOSED =
  /<script(?=\s)((?:[^<>"'{}]|"[^"]*"|'[^']*'|\{[^{}]*\})*)\/>/g;

/** Read the ordinary script elements of an Astro template as source, without
 * compiling the page. A block has its own bindings and its original lines.
 * The frontmatter can import a component outside the normal runtime roots. */
export function pageScripts(text: string, refuse: (why: string) => void) {
  const blocks: Block[] = [];
  let markup = text;
  if (/^---[ \t]*\r?\n/.test(text)) {
    const start = text.indexOf("\n") + 1;
    const fence = closingFence(text, start);
    if (!fence) refuse("unterminated page frontmatter");
    else {
      blocks.push({
        code: text.slice(start, fence.index),
        line: 2,
        kind: "frontmatter",
      });
      const end = fence.index + fence[0].length;
      markup = text.slice(0, end).replace(/[^\r\n]/g, " ") + text.slice(end);
    }
  }

  // HTML recovery may swallow a tag in unfamiliar template syntax. Do not
  // silently pass a page if we cannot account for every script opening.
  const opening = /<script(?=[\s/>]|$)/gi;
  const openings = new Set<number>();
  for (const match of markup.matchAll(opening)) openings.add(match.index);
  if (!openings.size) return blocks;
  // Give the HTML parser a void element of the same length in its place, so
  // that what follows keeps its elements and its offsets.
  const selfClosed = new Set<number>();
  const html = markup.replace(SELF_CLOSED, (_, attributes, offset) => {
    selfClosed.add(offset);
    return `<source${attributes} >`;
  });
  let others: Set<string> | undefined;
  const nodes = parseFragment(html, {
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
    const start = node.sourceCodeLocation?.startOffset;
    const empty = start !== undefined && selfClosed.has(start);
    if (node.tagName !== "script" && !empty) {
      // parse5 stores template children in a fragment. Astro leaves their
      // scripts unprocessed, so imports there depend on the browser URL.
      const template = "content" in node;
      if (template && !node.sourceCodeLocation?.endTag) continue;
      const parent = template ? node.content : node;
      for (const child of parent.childNodes)
        nodes.push({ node: child, inTemplate: inTemplate || template });
      continue;
    }
    const location = node.sourceCodeLocation;
    // An element without an end has no separate start tag in its location.
    const startTag = location?.startTag ?? (empty ? location : undefined);
    const endTag = location?.endTag;
    if (!startTag) continue;
    openings.delete(startTag.startOffset);
    const line = startTag.startLine;
    const type = node.attrs.find((a) => a.name === "type")?.value;
    if (type === "application/json" || type === "application/ld+json") continue;
    const src = node.attrs.find((a) => a.name === "src");
    const value = node.attrs.find((a) => a.name === "set:html")?.value;
    const name = /^\{([A-Za-z_$][\w$]*)\}$/.exec(value ?? "")?.[1];
    if (name) others ??= otherNames(markup);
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
      name &&
      !others?.has(name) &&
      node.attrs.every((a) => /^(?:is:inline|type|set:html)$/.test(a.name)) &&
      // The parser drops a repeated attribute.
      markup.slice(startTag.startOffset, startTag.endOffset).split("set:html")
        .length === 2
    ) {
      blocks.push({ code: name, line, kind: "constant" });
    } else if (
      node.attrs.some((a) => a.name !== "is:inline" && a.name !== "type")
    ) {
      refuse(`cannot determine page script at line ${line}`);
    }
    if (empty) continue;
    if (!endTag) {
      refuse(`missing script end at line ${line}`);
      continue;
    }
    const code = text.slice(startTag.endOffset, endTag.startOffset);
    if (code.trim()) {
      if (src) refuse(`both src and script body at line ${line}`);
      if (name) refuse(`both set:html and script body at line ${line}`);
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

const HOLE = "__value_known_only_to_the_build__";

/** The text of a script kept in a constant. It may take in data only as
 * `${JSON.stringify(value)}`: the reader puts an unknown name in its place, so
 * a program or an address that comes from it stays unresolved. */
export function constantScript(
  value: ts.Expression,
  isGlobal: (name: ts.Identifier) => boolean,
) {
  let code: string;
  let holes = 0;
  if (ts.isStringLiteralLike(value)) code = value.text;
  else if (ts.isTemplateExpression(value)) {
    code = value.head.text;
    for (const { expression: call, literal } of value.templateSpans) {
      if (
        !ts.isCallExpression(call) ||
        call.arguments.length !== 1 ||
        !call.arguments[0] ||
        ts.isSpreadElement(call.arguments[0]) ||
        !ts.isPropertyAccessExpression(call.expression) ||
        call.expression.name.text !== "stringify" ||
        !ts.isIdentifier(call.expression.expression) ||
        call.expression.expression.text !== "JSON" ||
        !isGlobal(call.expression.expression)
      )
        return;
      code += HOLE + literal.text;
      holes++;
    }
  } else return;
  const lines = (text: string) => text.split("\n").length;
  if (
    // The browser would end the script, or start a comment, inside the text.
    /<\/?script|<!--/i.test(code) ||
    // Reported lines have to be those of the file.
    lines(code) !== lines(value.getText()) ||
    code.split(HOLE).length !== holes + 1
  )
    return;
  return {
    code,
    /** Whether every value stands on its own, not inside a string. */
    complete(file: ts.SourceFile) {
      let names = 0;
      (function visit(node: ts.Node) {
        if (ts.isIdentifier(node) && node.text === HOLE) names++;
        ts.forEachChild(node, visit);
      })(file);
      return names === holes;
    },
  };
}

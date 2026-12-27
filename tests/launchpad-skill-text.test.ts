import { describe, expect, test } from "bun:test";
import { skillBytesMax } from "../src/folder/read-skills";
import {
  skillText,
  textDepthMax,
  textElementsMax,
} from "../src/launchpad/skill-text";
import type { TextNode } from "../src/launchpad/skills-view";

// What of a skill's Markdown reaches the Skills page (F76's addendum of
// 2026-12-27): the text of everything, the tags the page draws, and no
// address but one on the web.

const read = (markdown: string, name = "A skill") => skillText(markdown, name);
/** The tree as tags around their text. */
const drawn = (nodes: readonly TextNode[]): string =>
  nodes
    .map((node) => {
      if (typeof node === "string") return node;
      const { tag, children, ...rest } = node;
      const said = Object.entries(rest)
        .map(([key, value]) => ` ${key}=${value}`)
        .join("");
      return `[${tag}${said}]${drawn(children)}[/${tag}]`;
    })
    .join("");
const all = (nodes: readonly TextNode[]): Exclude<TextNode, string>[] =>
  nodes.flatMap((node) =>
    typeof node === "string" ? [] : [node, ...all(node.children)],
  );
const depth = (nodes: readonly TextNode[]): number =>
  Math.max(
    0,
    ...nodes.map((node) =>
      typeof node === "string" ? 0 : 1 + depth(node.children),
    ),
  );

describe("a skill's text", () => {
  test("keeps paragraphs, lists with their numbers, tasks, code and tables", () => {
    expect(drawn(read("One **two** _three_ `a < b`\n\n---"))).toBe(
      "[p]One [strong]two[/strong] [em]three[/em] [code]a < b[/code][/p][hr][/hr]",
    );
    expect(drawn(read("3. three\n4. four"))).toBe(
      "[ol start=3][li]three[/li][li]four[/li][/ol]",
    );
    expect(drawn(read("- [x] done\n- [ ] left"))).toBe(
      "[ul][li checked=true]done[/li][li checked=false]left[/li][/ul]",
    );
    expect(drawn(read("```sh\na && b\n```"))).toBe("[pre]a && b\n[/pre]");
    expect(drawn(read("|a|b|\n|-|-:|\n|1|2|"))).toBe(
      "[table][thead][tr][th]a[/th][th align=right]b[/th][/tr][/thead][tbody][tr][td]1[/td][td align=right]2[/td][/tr][/tbody][/table]",
    );
    expect(read("")).toEqual([]);
  });

  test("says HTML as text", () => {
    const html =
      '<script>alert(1)</script>\n\n<!-- For the agent. -->\n\nA <b onclick="x()">word</b> <img src="https://example.com/x.png">';
    const nodes = read(html);
    expect(all(nodes).map(({ tag }) => tag)).toEqual(["p", "p", "p"]);
    expect(drawn(nodes)).toContain("<script>alert(1)</script>");
    expect(drawn(nodes)).toContain("<!-- For the agent. -->");
    expect(drawn(nodes)).toContain('<b onclick="x()">word</b>');
  });

  test("links only to the web; any other link and a picture are what they say", () => {
    expect(
      drawn(
        read("[a](https://example.com/?a=1&amp;b=2) [b](HTTP://b.example)"),
      ),
    ).toBe(
      "[p][a href=https://example.com/?a=1&b=2]a[/a] [a href=http://b.example/]b[/a][/p]",
    );
    for (const address of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "java&#115;cript:alert(1)",
      "&#106;avascript:alert(1)",
      "data:text/html,x",
      "mailto:a@example.com",
      "file:///etc/passwd",
      "//example.com",
      "https://example.com@elsewhere.example/",
      "https://name:word@example.com/",
      "../other/SKILL.md",
      "#part",
    ])
      expect([address, drawn(read(`[**said**](${address})`))]).toEqual([
        address,
        "[p][strong]said[/strong][/p]",
      ]);
    expect(drawn(read("![A *plan*](https://example.com/x.png)"))).toBe(
      "[p]A plan[/p]",
    );
  });

  test("starts its headings under the name and does not say the name again", () => {
    expect(drawn(read("# A  skill\n\n## When\n\n### More\n\n## How"))).toBe(
      "[h2]When[/h2][h3]More[/h3][h2]How[/h2]",
    );
    expect(drawn(read("# Another name\n\n## When"))).toBe(
      "[h2]Another name[/h2][h3]When[/h3]",
    );
    expect(drawn(read("### Deep\n\n> #### In a quote"))).toBe(
      "[h2]Deep[/h2][blockquote][h3]In a quote[/h3][/blockquote]",
    );
    // Only the title the text opens with, not a section called the same.
    expect(
      drawn(read("A note\n\n# A skill\n\nIntro\n\n# A skill\n\nMore")),
    ).toBe("[p]A note[/p][p]Intro[/p][h2]A skill[/h2][p]More[/p]");
    expect(drawn(read("## When\n\n# A skill"))).toBe(
      "[h3]When[/h3][h2]A skill[/h2]",
    );
    // Six levels under a name of another are still headings.
    expect(drawn(read("# x\n\n###### y"))).toBe("[h2]x[/h2][h6]y[/h6]");
  });

  test("over the bounds of what a page draws is one block, as it is written", () => {
    const fill = (part: string) =>
      part.repeat(Math.floor(skillBytesMax / part.length));
    const over = {
      quotes: fill(">"),
      lists: fill("1. "),
      emphasis: `${"*a ".repeat(skillBytesMax / 8)}b${" a*".repeat(skillBytesMax / 8)}`,
      items: fill("- a\n"),
      cells: `|a|\n|-|\n${fill("|a|\n")}`,
    };
    for (const [name, text] of Object.entries(over)) {
      const started = performance.now();
      expect([name, read(text)]).toEqual([
        name,
        [{ tag: "pre", children: [text] }],
      ]);
      expect(performance.now() - started).toBeLessThan(2_000);
    }
    const quotes = (count: number) => read(`${">".repeat(count)} a`);
    expect(depth(quotes(textDepthMax - 2))).toBe(textDepthMax - 1);
    expect(all(quotes(textDepthMax + 1)).map(({ tag }) => tag)).toEqual([
      "pre",
    ]);
    // The list and its items: the bound itself is still drawn.
    const items = (count: number) => all(read("- a\n".repeat(count - 1)));
    expect(items(textElementsMax)).toHaveLength(textElementsMax);
    expect(items(textElementsMax + 1).map(({ tag }) => tag)).toEqual(["pre"]);
  });

  test("of the largest file stays whole where it is only long", () => {
    const line = "A line of a long text with **a word** in it.\n\n";
    const nodes = read(
      line.repeat(Math.floor(skillBytesMax / line.length / 2)),
    );
    expect(all(nodes).length).toBeGreaterThan(5_000);
    expect(all(nodes).length).toBeLessThanOrEqual(textElementsMax);
    expect(nodes[0]).toMatchObject({ tag: "p" });
  });
});

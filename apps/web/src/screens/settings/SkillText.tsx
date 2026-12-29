import type {
  TextNode,
  TextTag,
} from "@lazurio/platform/launchpad/skills-view";
import { useGT } from "gt-react";
import { createElement, Fragment, type ReactNode } from "react";
import { Checkbox } from "~/components/ui/checkbox";
import { ScrollArea } from "~/components/ui/scroll-area";
import { cn } from "~/lib/utils";

/** What stands under each other in a text, an item or a quote. */
const stack = "[&>*+*]:mt-2.5";
const heading =
  "mt-6.5! text-balance font-semibold text-[0.8125rem] leading-5 first:mt-0!";
const cell = "min-w-28 border-b px-3 py-2 align-top";

const looks: Readonly<Record<Exclude<TextTag, "a" | "h1">, string>> = {
  h2: cn(heading, "text-muted-foreground"),
  h3: heading,
  h4: heading,
  h5: heading,
  h6: heading,
  p: "text-pretty",
  ul: "list-disc space-y-1.5 ps-5 [li>&]:mt-1.5 marker:text-muted-foreground",
  ol: "list-decimal space-y-1.5 ps-6 [li>&]:mt-1.5 marker:text-muted-foreground marker:tabular-nums",
  li: stack,
  blockquote: cn("border-s-2 ps-3.5 text-muted-foreground", stack),
  pre: "w-max min-w-full whitespace-pre px-3.5 py-3 font-mono text-xs leading-5",
  code: "rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.85em]",
  strong: "font-semibold",
  em: "italic",
  del: "line-through",
  br: "",
  hr: "my-6.5!",
  table:
    "wrap-break-word w-full border-separate border-spacing-0 text-start text-[0.8125rem] leading-5 [&_tr:last-child>td]:border-b-0",
  thead: "",
  tbody: "",
  tr: "",
  th: cn(cell, "bg-muted/40 text-start font-medium"),
  td: cell,
};

/** Wider than the page, it moves by itself and the page stays. */
const Wide = ({ children }: Readonly<{ children: ReactNode }>) => (
  <ScrollArea className="h-auto rounded-xl border bg-card">
    {children}
  </ScrollArea>
);

function Drawn({ node }: Readonly<{ node: TextNode }>) {
  const gt = useGT();
  if (typeof node === "string") return node;
  const { tag, align } = node;
  const inside = node.children.map((child, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a text is read whole and its parts never move
    <Drawn key={index} node={child} />
  ));
  if (tag === "a")
    return (
      <a
        href={node.href}
        target="_blank"
        rel="noopener noreferrer"
        className="rounded-sm underline decoration-muted-foreground/60 underline-offset-3 outline-none hover:decoration-current focus-visible:ring-2 focus-visible:ring-ring"
      >
        {inside}
        <span className="sr-only"> {gt`(opens in a new tab)`}</span>
      </a>
    );
  // Only what this page knows is drawn; anything else is its text.
  if (!Object.hasOwn(looks, tag)) return <Fragment>{inside}</Fragment>;
  const className = looks[tag as keyof typeof looks];
  if (tag === "br" || tag === "hr") return createElement(tag, { className });
  if (tag === "li" && node.checked !== undefined)
    return (
      <li className={cn(className, "-ms-5 list-none")}>
        <Checkbox
          checked={node.checked}
          disabled
          aria-label={node.checked ? gt`Done` : gt`Not done`}
          className="me-2 align-[-0.2em]"
        />
        {inside}
      </li>
    );
  const drawn = createElement(
    tag,
    {
      className,
      ...(node.start === undefined ? {} : { start: node.start }),
      ...(align === undefined ? {} : { style: { textAlign: align } }),
    },
    inside,
  );
  return tag === "pre" || tag === "table" ? <Wide>{drawn}</Wide> : drawn;
}

/** The text of a skill as the Launchpad read it from its Markdown
 * (src/launchpad/skill-text.ts). */
export const SkillText = ({
  nodes,
}: Readonly<{ nodes: readonly TextNode[] }>) => (
  <div className={cn("wrap-anywhere text-sm leading-5.5", stack)}>
    {nodes.map((node, index) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: a text is read whole and its parts never move
      <Drawn key={index} node={node} />
    ))}
  </div>
);

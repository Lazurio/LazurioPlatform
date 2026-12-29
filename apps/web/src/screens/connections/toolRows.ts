import { integrationsCatalog } from "@lazurio/platform/integrations/catalog";
import type { CatalogIcon } from "@lazurio/platform/integrations/catalog-schema";
import {
  executorAction,
  executorRowLine,
} from "@lazurio/platform/launchpad/executor-view";
import type { messages } from "@lazurio/platform/launchpad/messages";
import {
  connectionLine,
  curatedActions,
  heldLine,
  organizationView,
  toolDescription,
  toolGroups,
  toolStatusView,
  updateAction,
} from "@lazurio/platform/launchpad/tools-view";
import { fill } from "@lazurio/platform/launchpad/update-view";
import type {
  ToolOverview,
  ToolsOverview,
} from "@lazurio/platform/tools/overview";
import type { ExecutorReading } from "./toolsAtoms";
import type { Tone } from "./words";

// Pure rules of the tools' place in Connections: what the Launchpad's reading
// of its tools comes to as rows. Which act a tool offers is the Launchpad's
// own rule (tools-view.ts, executor-view.ts), and so are its words.

type Copy = ReturnType<typeof messages>;

/** The tools Lazurio runs itself: nobody signs in to them. */
const executorTool = "executor";
const vaultTool = "bitwarden";

export type ToolRow = Readonly<{
  tool: ToolOverview;
  /** What people call it, and the command where that is another word. */
  name: string;
  command: string | null;
  icon: CatalogIcon | null;
  about: string;
  /** How it stands; null for the vault, whose own page says it. */
  state: Readonly<{ text: string; tone: Tone }> | null;
  /** What else there is to know, a sentence each. */
  notes: readonly string[];
  /** Where it is, when that is not where Lazurio installs it: an agent can
   * put that right. */
  astray: string | null;
  /** Signing in, or what can be done once signed in: a page of its own. */
  step: Readonly<{ label: string; first: boolean }> | null;
  /** What is done right in the row. */
  act: Readonly<{ kind: "update" | "install" | "setup"; label: string }> | null;
  /** What an agent does with the person. */
  byAgent: readonly Readonly<{ label: string; text: string }>[];
  /** Whether agents use it: a choice, or nobody's to make. */
  agents: Readonly<{ on: boolean; locked: boolean }> | "always" | null;
}>;

const tones: Readonly<Record<string, Tone>> = {
  "signed-in": "good",
  "signed-out": "warning",
  incomplete: "warning",
  limited: "warning",
};

/** One tool may connect several apps of one company, which then names it. */
function called(tool: string): Pick<ToolRow, "name" | "icon"> {
  const apps = integrationsCatalog.apps.filter((app) => app.tool === tool);
  const [app] = apps;
  if (app !== undefined)
    return {
      name: apps.length > 1 ? "Google" : app.name.en,
      icon: apps.length > 1 ? null : (app.icon ?? null),
    };
  return { name: tool.charAt(0).toUpperCase() + tool.slice(1), icon: null };
}

function toolRow(
  tool: ToolOverview,
  overview: ToolsOverview,
  executor: ExecutorReading | null,
  manage: string,
  copy: Copy,
): ToolRow {
  const team = overview.sharedEnvironment;
  const vault = tool.name === vaultTool;
  const own = vault || tool.name === executorTool;
  const { name, icon } = called(tool.name);
  const line = connectionLine(tool, copy, team, overview.locale);
  const organization = organizationView(tool, copy);
  const { primary, logout, linkSsh, allowWorkflow } = curatedActions(
    tool,
    copy,
    team,
  );
  const inExecutor =
    tool.name === executorTool
      ? executorRowLine(executor?.status ?? null, executor?.phase ?? null, copy)
      : null;
  const said = !tool.offered
    ? { text: copy.toolsNotOffered, state: "unknown" }
    : (inExecutor ?? {
        text: line.ssh === null ? line.text : `${line.text} · ${line.ssh}`,
        state: tool.name === "gh" && team ? "unknown" : line.state,
      });
  const next =
    inExecutor === null || executor?.phase
      ? null
      : executorAction(executor?.status ?? null, copy);
  const status = toolStatusView(tool, copy, overview.hosted, team);
  const update = own ? null : updateAction(tool, copy);
  const byHand = !own && tool.offered;
  const astray = byHand && status.fix ? (tool.path ?? "") : null;
  return {
    tool,
    name,
    command: name.toLowerCase() === tool.command ? null : tool.command,
    icon,
    about: toolDescription(tool, copy, team),
    state:
      vault && tool.offered
        ? null
        : { text: said.text, tone: tones[said.state] ?? "quiet" },
    notes: [
      tool.name === "gh" && team ? copy.toolsTeamGithub : null,
      organization.locked ? organization.line : null,
      organization.kept,
      heldLine(tool, copy),
      ...(own || !tool.installed ? [] : status.notes),
    ].filter((note) => note !== null),
    astray,
    step: !byHand
      ? null
      : primary !== null && primary.mode !== "install-only"
        ? { label: primary.label, first: true }
        : linkSsh || allowWorkflow
          ? {
              label: linkSsh
                ? copy.toolsLinkSshAction
                : copy.toolsAllowWorkflowAction,
              first: true,
            }
          : logout
            ? { label: manage, first: false }
            : null,
    act:
      next?.kind === "setup"
        ? { kind: "setup", label: next.label }
        : update !== null
          ? { kind: "update", label: update.label }
          : byHand && primary?.mode === "install-only"
            ? { kind: "install", label: primary.label }
            : null,
    byAgent: [
      ...(next?.kind === "agent"
        ? [{ label: next.label, text: copy.executorConflictPrompt }]
        : []),
      ...(byHand && tool.setup === "agent"
        ? [{ label: copy.toolsAgentAction, text: tool.prompt }]
        : []),
      ...(astray === null
        ? []
        : [
            {
              label: copy.toolsFixWithAgent,
              text: fill(copy.toolsFixPrompt, {
                command: tool.command,
                path: astray,
              }),
            },
          ]),
    ],
    agents:
      tool.tier === "required"
        ? tool.offered
          ? "always"
          : null
        : tool.offered || tool.enabled
          ? {
              on: tool.enabled && !organization.locked,
              locked: organization.locked,
            }
          : null,
  };
}

/** The rows in the Launchpad's order, what every Environment has first. */
export const toolRows = (
  overview: ToolsOverview,
  executor: ExecutorReading | null,
  manage: string,
  copy: Copy,
): readonly ToolRow[] =>
  toolGroups(overview.tools, copy)
    .flatMap((group) => group.tools)
    .map((tool) => toolRow(tool, overview, executor, manage, copy));

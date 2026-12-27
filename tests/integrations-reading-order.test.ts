import { afterEach, expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { readIntegrations } from "../src/integrations/read";
import { readToolsLive, toolsEnvironmentOf } from "../src/tools/overview";
import {
  runTool,
  type ToolProcessResult,
  type ToolRunner,
  toolsReadAtOnce,
} from "../src/tools/status";
import {
  type IntegrationsWorld,
  integrationsWorld,
  worldLaunchpad,
} from "./fixtures/integrations-world";
import { bindings } from "./fixtures/machine-bindings";

// What a reading of the Integrace runs, and in what order: only what its
// answer uses, Composio as soon as its own sign-in is known, and never more
// than `toolsReadAtOnce` processes at a time, the tools' and Composio's
// together.

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const gmail = {
  id: "ca_1",
  toolkit: "gmail",
  status: "ACTIVE",
  alias: null,
  word_id: "castle",
};

type Answer = (
  command: string,
  run: () => Promise<ToolProcessResult>,
) => Promise<ToolProcessResult>;

/** An Organization's Environment with gh signed in and a Gmail account in
 * Composio; every command it runs is recorded and answered by `answer`. */
async function world(answer: Answer = (_command, run) => run()) {
  const directory = await realpath(
    await mkdtemp(join(tmpdir(), "integrations-order-")),
  );
  cleanups.push(() => rm(directory, { recursive: true, force: true }));
  const integrations: IntegrationsWorld = await integrationsWorld(directory, {
    composio: {
      accounts: [gmail],
      organization: "priklad",
      organizations: [{ id: "org_1", name: "priklad" }],
    },
  });
  cleanups.push(() => integrations.executor.stop());
  const launchpad = await worldLaunchpad(directory, integrations, {
    tools: ["composio"],
    handover: {
      preset: "hosted-organization-personal",
      machine: bindings.organization,
      organization: { slug: "example", displayName: "Příklad" },
    },
  });
  await launchpad.close();
  const commands: string[] = [];
  const now = { running: 0, most: 0 };
  const run: ToolRunner = async (command, ...rest) => {
    const name = [basename(command[0] ?? ""), ...command.slice(1)].join(" ");
    commands.push(name);
    now.running += 1;
    now.most = Math.max(now.most, now.running);
    try {
      return await answer(name, () => runTool(command, ...rest));
    } finally {
      now.running -= 1;
    }
  };
  const tools = toolsEnvironmentOf(
    { PATH: integrations.path, HOME: integrations.home },
    process.platform,
    run,
  );
  return {
    commands,
    now,
    tools,
    read: () =>
      readIntegrations({
        folder: join(directory, "Lazurio"),
        tools,
        executor: integrations.executorHost(),
        executorPresent: true,
      }),
  };
}

const appOf = (
  overview: Awaited<ReturnType<typeof readIntegrations>>,
  id: string,
) => overview.apps.find((app) => app.id === id);

test.skipIf(process.platform === "win32")(
  "a reading runs only what its answer uses: no SSH proof, no version but Composio's",
  async () => {
    const { commands, read, tools } = await world();
    const overview = await read();
    expect(appOf(overview, "github")?.connected).toBe(true);
    expect(appOf(overview, "gmail")?.connected).toBe(true);
    expect(overview.composio.update).toBe(true);
    expect(commands.filter((command) => !/^composio /.test(command))).toEqual([
      "gh auth status --json hosts",
    ]);
    expect(commands.filter((command) => /version/.test(command))).toEqual([
      "composio --version",
    ]);
    // Everyone else who asks for the sign-ins still gets gh's SSH.
    const { status, signIns } = await readToolsLive(tools, true);
    const gh = status.tools.findIndex((tool) => tool.name === "gh");
    expect(signIns?.[gh]?.state).toBe("signed-in");
    expect(signIns?.[gh]?.ssh).toBeDefined();
  },
);

test.skipIf(process.platform === "win32")(
  "Composio is read while another tool's sign-in still waits, and that tool is then unknown, not disconnected",
  async () => {
    let listed = () => {};
    const composioRead = new Promise<void>((resolve) => {
      listed = resolve;
    });
    const { read } = await world(async (command, run) => {
      if (command.startsWith("gh ")) {
        // gh hangs until Composio's accounts were read, then times out.
        await composioRead;
        return "timeout";
      }
      const result = await run();
      if (command === "composio connections list") listed();
      return result;
    });
    const overview = await read();
    expect(appOf(overview, "gmail")?.connected).toBe(true);
    expect(appOf(overview, "github")).toMatchObject({
      connected: null,
      unknown: "tools-unreadable",
    });
  },
);

test.skipIf(process.platform === "win32")(
  "Composio whose sign-in timed out is unknown, and none of its accounts is asked for",
  async () => {
    const { commands, read } = await world(async (command, run) =>
      command === "composio whoami" ? "timeout" : run(),
    );
    const overview = await read();
    expect(overview.sources.composio).toBe("unreadable");
    expect(appOf(overview, "gmail")).toMatchObject({
      connected: null,
      unknown: "composio-unreadable",
      accounts: [],
    });
    expect(appOf(overview, "github")?.connected).toBe(true);
    expect(
      commands.filter((command) => /^composio (?:orgs|conn)/.test(command)),
    ).toEqual([]);
  },
);

test.skipIf(process.platform === "win32")(
  "at most three processes at a time, the tools' and Composio's together",
  async () => {
    // gh and Composio's version hold their places until Composio's accounts
    // were read, so its own two commands meet them.
    let listed = () => {};
    const composioRead = new Promise<void>((resolve) => {
      listed = resolve;
    });
    const { now, read } = await world(async (command, run) => {
      if (command.startsWith("gh ") || command === "composio --version")
        await composioRead;
      const result = await run();
      if (command === "composio connections list") {
        await Bun.sleep(100);
        listed();
      }
      return result;
    });
    await read();
    expect(now.most).toBe(toolsReadAtOnce);
  },
);

import {
  activatableTools,
  type SignInProbe,
  type ToolEntry,
} from "../tools/catalog";
import {
  recordedTools,
  type ToolOverview,
  type ToolsEnvironment,
  toolEnabled,
  toolOverviewOf,
} from "../tools/overview";
import { pinnedUpdateOffered } from "../tools/pin";
import { type ToolStatus, toolStatus, toolsSignIn } from "../tools/status";
import { appTools } from "./path";

// The tools as the Integrace need them (decision F42): which are installed,
// which tool for one app is signed in, and Composio's sign-in and build. It
// asks for nothing else, because agents run `lazurio integrations list` all
// the time: no version but Composio's (the notice of its update), no sign-in
// of a tool agents do not use here, whose answer the reading leaves out, and
// not whether gh reaches GitHub over SSH, which Settings → Tools, doctor and
// `tools list --sign-in` prove (`toolsSignIn`). Every tool is an answer of its
// own, so Composio is read once its own sign-in is known.

export type IntegrationTools = Readonly<{
  /** Composio's row, without its version: it does not wait for any other
   * tool. Null where the Folder's record of the tools cannot be read. */
  composio: Promise<ToolOverview | null>;
  /** Every tool of Settings → Tools, `signIn` only where it was asked for;
   * null as above. */
  all: Promise<readonly ToolOverview[] | null>;
  /** Whether Composio is not the build Lazurio pins, and its update can work
   * (`pinnedUpdateOffered`). */
  composioUpdate: Promise<boolean>;
}>;

export function readIntegrationTools(
  folder: string,
  environment: ToolsEnvironment,
): IntegrationTools {
  const recorded = recordedTools(folder);
  const catalog = activatableTools();
  const composioEntry = catalog.find((entry) => entry.name === "composio");
  if (composioEntry === undefined) throw new Error("Composio is not a tool");
  const place = (entry: ToolEntry) =>
    toolStatus(entry, environment, { version: false });
  const signInOf = async (
    probe: SignInProbe | undefined,
    status: ToolStatus,
  ) => {
    const [signIn] = await toolsSignIn([{ probe, status }], {
      ...environment,
      ssh: false,
    });
    return signIn;
  };
  // Composio's sign-in is asked first: everything else of Composio waits for
  // it, and where the places are all taken the other tools are who waits.
  const composioPlace = recorded.then(() => place(composioEntry));
  const composio = (async () => {
    const status = await composioPlace;
    return toolOverviewOf(
      composioEntry,
      await recorded,
      status,
      await signInOf(composioEntry.signInProbe, status),
    );
  })();
  const all = Promise.all(
    catalog.map(async (entry) => {
      if (entry === composioEntry) return composio;
      await composioPlace;
      const known = await recorded;
      const status = await place(entry);
      const asked =
        appTools.some((name) => name === entry.name) &&
        toolEnabled(entry, known);
      return toolOverviewOf(
        entry,
        known,
        status,
        asked ? await signInOf(entry.signInProbe, status) : undefined,
      );
    }),
  );
  return {
    composio: composio.catch(() => null),
    all: all.catch(() => null),
    composioUpdate: composio
      .then(async (tool) => {
        // Without a version the rule says whether any version could matter.
        if (!pinnedUpdateOffered(tool)) return false;
        const { version } = await toolStatus(composioEntry, environment);
        return pinnedUpdateOffered(
          version === undefined ? tool : { ...tool, version },
        );
      })
      .catch(() => false),
  };
}

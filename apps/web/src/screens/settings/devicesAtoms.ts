import { parseComputers } from "@lazurio/platform/launchpad/computers-panel";
import { parseConnectionsOverview } from "@lazurio/platform/launchpad/connections-view";
import { parseSshOverview } from "@lazurio/platform/launchpad/ssh-view";
import { launchpadAtom } from "~/host/launchpad";
import { ask, taken } from "./readings";

// What controls this Environment from outside: phones, computers and the
// keys of the person's devices. Read here, changed on the Launchpad's pages.

const read = <A>(
  label: string,
  path: string,
  parse: (value: unknown) => A | null,
) =>
  launchpadAtom(label, async (signal) => {
    const { ok, value } = await ask(path, { signal });
    return taken(ok ? parse(value) : null);
  });

export const phonesAtom = read(
  "settings:phones",
  "/api/connections",
  parseConnectionsOverview,
);

export const keysAtom = read("settings:keys", "/api/ssh", parseSshOverview);

export const computersAtom = read(
  "settings:computers",
  "/api/computers",
  parseComputers,
);

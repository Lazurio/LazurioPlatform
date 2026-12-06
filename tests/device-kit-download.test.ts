import { expect, test } from "bun:test";
import {
  deviceAgentKit,
  deviceAgentKitFolder,
  deviceAgentKitRevision,
} from "../src/folder/device-agent";
import { deviceAgentAudience } from "../src/folder/render";
import { createSshRoutes, deviceKitArchive } from "../src/launchpad/ssh-routes";
import type { SshAccessHost } from "../src/ssh-access/host";
import { readZip } from "./fixtures/zip-reader";

// The kit for the agent on a person's computer, offered on Settings → SSH
// from your devices (LZD-0067, task-2026-12-06-067): the archive holds the
// folder `ZACNETE.md` names and exactly the two files of `deviceAgentKit`,
// byte for byte, in the Folder's language, and nothing of the Environment.

const modified = new Date("2026-12-06T10:00:00Z");

async function collect(stream: AsyncIterable<Uint8Array>): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  return new Uint8Array(Buffer.concat(chunks));
}

for (const locale of ["cs", "en"] as const) {
  test(`the archive holds exactly the kit's two files, byte for byte (${locale})`, async () => {
    const archive = readZip(await collect(deviceKitArchive(locale, modified)));
    const kit = deviceAgentKit(locale);
    expect(archive.entries.map((entry) => entry.name)).toEqual([
      `${deviceAgentKitFolder}/`,
      ...Object.keys(kit).map((name) => `${deviceAgentKitFolder}/${name}`),
    ]);
    for (const [name, text] of Object.entries(kit)) {
      const entry = archive.entries.find(
        (item) => item.name === `${deviceAgentKitFolder}/${name}`,
      );
      expect(entry?.data).toEqual(new TextEncoder().encode(text));
    }
  });
}

test("the folder is the one the kit's marker line names", () => {
  const kit = deviceAgentKit("cs");
  expect(kit["ZACNETE.md"].split("\n")[0]).toBe(
    `<!-- ${deviceAgentKitFolder} revize ${deviceAgentKitRevision} -->`,
  );
});

const host = (): SshAccessHost => {
  throw new Error("the kit route reads no SSH host");
};

function routes(offered: boolean, locale: "cs" | "en" = "cs") {
  return createSshRoutes({
    host,
    headers: { "X-Test": "1" },
    kit: async () => ({ offered, locale }),
  });
}

test("GET /api/ssh/kit answers the archive where the kit is offered", async () => {
  const url = new URL("http://launchpad.test/api/ssh/kit");
  const answer = await routes(true, "en").handle(new Request(url), url);
  expect(answer.status).toBe(200);
  expect(answer.headers.get("content-type")).toBe("application/zip");
  expect(answer.headers.get("content-disposition")).toContain(
    `${deviceAgentKitFolder}.zip`,
  );
  expect(answer.headers.get("x-test")).toBe("1");
  const archive = readZip(new Uint8Array(await answer.arrayBuffer()));
  expect(archive.entries.map((entry) => entry.name)).toEqual([
    `${deviceAgentKitFolder}/`,
    `${deviceAgentKitFolder}/AGENTS.md`,
    `${deviceAgentKitFolder}/ZACNETE.md`,
  ]);
});

test("GET /api/ssh/kit refuses where the kit is not offered, a write and a query", async () => {
  const url = new URL("http://launchpad.test/api/ssh/kit");
  expect((await routes(false).handle(new Request(url), url)).status).toBe(404);
  expect(
    (await routes(true).handle(new Request(url, { method: "POST" }), url))
      .status,
  ).toBe(405);
  const query = new URL("http://launchpad.test/api/ssh/kit?locale=en");
  expect((await routes(true).handle(new Request(query), query)).status).toBe(
    400,
  );
});

test("the kit's audience is the manual's: a Personal or Work Environment reached over SSH", () => {
  expect(deviceAgentAudience("hosted-personal", null)).toBe(false);
  expect(deviceAgentAudience("local", null)).toBe(false);
});

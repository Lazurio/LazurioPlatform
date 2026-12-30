import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initializeHandoverFolder } from "../src/folder/initialize-folder";
import { executionOs } from "../src/folder/platform";
import { presetProfile } from "../src/folder/presets";
import {
  offlineDocsUrl,
  offlineWorkerSource,
} from "../src/launchpad/offline-guide";
import {
  type HostedOptions,
  shellDocumentPath,
  startLaunchpad,
} from "../src/launchpad/server";
import { parseShell } from "../src/shell/contract";
import {
  OFFLINE_PAGE_PATH,
  OFFLINE_WORKER_PATH,
} from "../src/shell/offline-policy";
import { organizationWithEntry } from "./fixtures/machine-bindings";
import { freePort } from "./fixtures/ports";

// Decision F41: the Launchpad of an Environment that is a node of a tailnet
// answers the offline guide's page and worker under `/.lazurio/`, only after
// the gateway's admission, always revalidated, the worker with the header
// that lets it answer the whole origin, and its bytes carrying the version
// and the digest of the page it keeps; its shell document says it keeps the
// guide. Without a tailnet, and to Lazurio App, there is no page, the document
// says nothing, and the worker's address serves the retiring worker, so a
// worker installed before removes itself at the next update check.

const tailnet = "https://headscale.example.lazurio.io";

async function hostedLaunchpad(
  offlineTailnet: HostedOptions["offlineTailnet"],
  ownerKey?: HostedOptions["ownerKey"],
) {
  const parent = await realpath(
    await mkdtemp(join(tmpdir(), "launchpad-offline-")),
  );
  const folder = join(parent, "Lazurio");
  await mkdir(folder, { mode: 0o700 });
  await mkdir(join(folder, "organizations"), { mode: 0o755 });
  await mkdir(join(folder, "personalspace"), { mode: 0o700 });
  const port = freePort();
  const preset = "hosted-organization-personal";
  await initializeHandoverFolder(folder, {
    preset,
    machine: organizationWithEntry(port),
    profile: presetProfile(preset, executionOs(process.platform), {
      locale: "cs",
    }),
  });
  const app = await startLaunchpad(folder, undefined, undefined, undefined, {
    fetcher: async (_url, init) =>
      new Headers(init.headers).get("cookie") ===
      "__Secure-lazurio-workspace=valid"
        ? new Response("ok")
        : new Response("no", { status: 401 }),
    ...(offlineTailnet === undefined ? {} : { offlineTailnet }),
    ...(ownerKey === undefined ? {} : { ownerKey }),
  });
  const host = "launchpad.workspace.example.lazurio.io";
  return {
    app,
    parent,
    base: `http://127.0.0.1:${port}`,
    host,
    valid: { host, cookie: "__Secure-lazurio-workspace=valid" },
  };
}

test("hosted: the guide page and its worker only after the gateway's admission", async () => {
  const { app, parent, base, host, valid } = await hostedLaunchpad(
    async () => tailnet,
  );
  try {
    for (const path of [OFFLINE_PAGE_PATH, OFFLINE_WORKER_PATH]) {
      expect(
        (await fetch(`${base}${path}`, { headers: { host } })).status,
      ).toBe(401);
      expect(
        (
          await fetch(`${base}${path}`, {
            headers: { host, cookie: "__Secure-lazurio-workspace=forged" },
          })
        ).status,
      ).toBe(401);
    }

    const page = await fetch(`${base}${OFFLINE_PAGE_PATH}`, {
      headers: valid,
    });
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toContain("text/html");
    expect(page.headers.get("cache-control")).toBe("no-cache");
    const html = await page.text();
    expect(html).toContain("headscale.example.lazurio.io");
    expect(html).toContain(offlineDocsUrl("cs"));
    expect(html).toContain("Zapněte Tailscale");
    // The way back without the tailnet: the rail's logo and the link
    // lead to the Dashboard the shell's rail names.
    expect(html).toContain(
      '<a class="home" href="https://dashboard.lazurio.ai/home"',
    );
    expect(html).toContain(
      '<a class="back" href="https://dashboard.lazurio.ai/home">',
    );
    expect(html).toContain("nebo se vraťte do");

    const worker = await fetch(`${base}${OFFLINE_WORKER_PATH}`, {
      headers: valid,
    });
    expect(worker.status).toBe(200);
    expect(worker.headers.get("content-type")).toContain("text/javascript");
    // Always revalidated, and allowed to answer the whole origin: an update
    // fetched without this header fails and would keep the old worker.
    expect(worker.headers.get("cache-control")).toBe("no-cache");
    expect(worker.headers.get("service-worker-allowed")).toBe("/");
    const script = await worker.text();
    const digest = createHash("sha256").update(html).digest("hex");
    expect(script.startsWith("const LAZURIO_OFFLINE = ")).toBe(true);
    expect(script).toContain(`"page":"${digest}"`);
    expect(script).toContain('"retired":false');
    expect(script.endsWith(offlineWorkerSource)).toBe(true);
    // One classic script: nothing imported that could change unseen.
    expect(script).not.toContain("importScripts");

    // A page that answers the same is the same worker, byte for byte.
    const again = await fetch(`${base}${OFFLINE_WORKER_PATH}`, {
      headers: valid,
    });
    expect(await again.text()).toBe(script);

    // The document tells the elements to register it.
    const shell = await fetch(`${base}${shellDocumentPath}`, {
      headers: valid,
    });
    expect(parseShell(await shell.json())?.offlineGuide).toBe(true);
  } finally {
    await app.close();
    await rm(parent, { recursive: true, force: true });
  }
}, 30_000);

test("hosted: without a tailnet no page, a document that registers nothing, and the retiring worker at the same address", async () => {
  const { app, parent, base, host, valid } = await hostedLaunchpad(
    async () => null,
  );
  try {
    expect(
      (await fetch(`${base}${OFFLINE_PAGE_PATH}`, { headers: valid })).status,
    ).toBe(404);
    const shell = await fetch(`${base}${shellDocumentPath}`, {
      headers: valid,
    });
    const document = parseShell(await shell.json());
    expect(document).not.toBeNull();
    expect(document?.offlineGuide).toBeUndefined();

    // A browser that installed the worker while the Environment had a
    // tailnet checks it for an update at the next load; the answer, under
    // the same admission and headers, is a worker that removes itself.
    expect(
      (await fetch(`${base}${OFFLINE_WORKER_PATH}`, { headers: { host } }))
        .status,
    ).toBe(401);
    const worker = await fetch(`${base}${OFFLINE_WORKER_PATH}`, {
      headers: valid,
    });
    expect(worker.status).toBe(200);
    expect(worker.headers.get("content-type")).toContain("text/javascript");
    expect(worker.headers.get("cache-control")).toBe("no-cache");
    expect(worker.headers.get("service-worker-allowed")).toBe("/");
    const script = await worker.text();
    expect(script.startsWith("const LAZURIO_OFFLINE = ")).toBe(true);
    expect(script).toContain('"retired":true');
    expect(script.endsWith(offlineWorkerSource)).toBe(true);
  } finally {
    await app.close();
    await rm(parent, { recursive: true, force: true });
  }
}, 30_000);

test("hosted: Lazurio App gets no guide, and loses the one an earlier release gave it; a browser keeps its own", async () => {
  const { app, parent, base, valid } = await hostedLaunchpad(
    async () => tailnet,
  );
  try {
    const browser =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.7977.169 Safari/537.36";
    const read = async (agent: string) => {
      const headers = { ...valid, "user-agent": agent };
      const [page, worker, shell, home] = await Promise.all(
        [OFFLINE_PAGE_PATH, OFFLINE_WORKER_PATH, shellDocumentPath, "/"].map(
          (path) => fetch(`${base}${path}`, { headers }),
        ),
      );
      return {
        page: page?.status,
        worker: worker?.status,
        retired: (await worker?.text())?.includes('"retired":true'),
        document: parseShell(await shell?.json())?.offlineGuide,
        boot: /"offlineGuide":true/.test((await home?.text()) ?? ""),
      };
    };
    for (const token of [
      "LazurioApp/0.1.15",
      "LazurioApp/0.1.16-nightly.20261228.285",
      "LazurioApp/0.1.16 LazurioImageSave/1",
    ])
      expect(await read(`${browser} ${token}`), token).toEqual({
        page: 404,
        worker: 200,
        retired: true,
        document: undefined,
        boot: false,
      });
    expect(await read(browser)).toEqual({
      page: 200,
      worker: 200,
      retired: false,
      document: true,
      boot: true,
    });
  } finally {
    await app.close();
    await rm(parent, { recursive: true, force: true });
  }
}, 30_000);

test("hosted: until the Folder holds its Organization, the document and the guide name it by the handover's own slug", async () => {
  // The handover names the owner by its login (`example`) and by its own
  // slug; the Folder holds no Organization yet.
  const { app, parent, base, valid } = await hostedLaunchpad(
    async () => tailnet,
    async () => "Example Org",
  );
  try {
    const shell = await fetch(`${base}${shellDocumentPath}`, {
      headers: valid,
    });
    const document = parseShell(await shell.json());
    expect(document?.environments[0]?.organizations).toEqual(["Example Org"]);
    expect(document?.organizations).toEqual([
      {
        slug: "Example Org",
        name: "Example Org",
        dashboard: "https://dashboard.lazurio.ai/orgs/example-org",
        avatar: "https://github.com/example.png?size=96",
      },
    ]);
    const page = await fetch(`${base}${OFFLINE_PAGE_PATH}`, {
      headers: valid,
    });
    expect(await page.text()).toContain("v Organizaci Example Org</title>");
  } finally {
    await app.close();
    await rm(parent, { recursive: true, force: true });
  }
}, 30_000);

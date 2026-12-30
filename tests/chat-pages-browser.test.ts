import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  at,
  type ChatBrowser,
  chat,
  chatBrowser,
  chatBrowserRuns,
  launchpad,
  press,
  reaches,
  says,
  settles,
} from "./fixtures/chat-browser";

// An old address of the Launchpad in a real browser (F36's addendum of
// 2026-12-29): the offline guide's worker passes a navigation on with other
// headers than the browser's own, so both have to lead there.

let it: ChatBrowser;
beforeAll(async () => {
  if (!chatBrowserRuns) return;
  it = await chatBrowser({ tailnet: "https://headscale.example.test" });
  const documents = join(it.world.home, "Documents");
  await mkdir(join(documents, "Plans"), { recursive: true });
  await writeFile(join(documents, "Plans", "note.txt"), "note");
  const saved = join(it.world.home, "Downloads");
  await mkdir(join(saved, "Bills"), { recursive: true });
  await writeFile(join(saved, "Bills", "bill.txt"), "bill");
}, 120_000);
beforeEach(() => {
  if (it !== undefined) it.state.chat = true;
});
afterAll(async () => {
  await it?.close();
});

const leads = async (from: string, to: string) => {
  await it.chat.open(launchpad + from);
  await reaches(it.chat, chat + to);
  expect(await at(it.chat)).toBe(chat + to);
};
/** The Launchpad's own page, drawn, at an address that does not move. */
const stays = async (path: string) => {
  await it.chat.open(launchpad + path);
  await settles(
    () =>
      it.chat.page(
        `location.origin === ${JSON.stringify(launchpad)} && document.readyState === "complete" && document.querySelector("main") !== null`,
      ),
    (drawn) => drawn === true,
  );
  expect(await at(it.chat)).toBe(launchpad + path.split("?")[0]);
};
const worker = `navigator.serviceWorker.getRegistration()
  .then((found) => found?.active?.state === "activated" && navigator.serviceWorker.controller !== null)`;

test.skipIf(!chatBrowserRuns)(
  "an old address opens its place in Chat, and the Launchpad's own page while Chat does not answer, before and after the offline guide's worker takes over",
  async () => {
    await leads("/", "/lazurio/apps");
    it.state.chat = false;
    await stays("/files");
    // Chat's side of the browser knows nothing of it: the next one leads on.
    await settles(
      () => it.chat.page(worker),
      (active) => active === true,
    );
    await stays("/integrations");
    it.state.chat = true;
    await leads("/", "/lazurio/apps");
    await leads("/files/Plans", "/lazurio/files?at=Plans");
    await leads("/files/none", "/lazurio/files?at=none");
    const request = "vault/request/abcdefghijklmnopqrstuvwx";
    await it.chat.open(`${launchpad}/vault/requests/${request.split("/")[2]}`);
    await reaches(
      it.chat,
      `${launchpad}/step/settings?at=${encodeURIComponent(request)}`,
    );
    await leads(
      "/integrations/app/gmail",
      "/lazurio/connections?at=app%2Fgmail",
    );
    // The form of an own server is a step, in the same tab.
    await it.chat.open(`${launchpad}/integrations/custom/new`);
    await reaches(it.chat, `${launchpad}/step/connections?at=server`);
    await settles(
      () => it.chat.page("document.querySelector('input') !== null"),
      (drawn) => drawn === true,
    );
    await it.chat.open(`${launchpad}/integrations/custom/server/own-server`);
    await reaches(
      it.chat,
      `${launchpad}/step/connections?at=server%2Fown-server`,
    );
    await leads("/marketplace/any", "/lazurio/apps?at=templates%2Fany");
    await leads("/vault", "/settings/lazurio/vault");
    await leads("/settings/start", "/settings/lazurio/start");
    await stays("/settings/machine?launchpad");
    await stays("/settings/recovery");
    await leads("/settings/tools", "/lazurio/connections?at=tools");
    await stays("/settings/tools?launchpad");
  },
  90_000,
);

test.skipIf(!chatBrowserRuns)(
  "the address of a file is its download, and the person stays where they were",
  async () => {
    const downloads = join(it.base, "..", "saved");
    await it.chat.send("Page.setDownloadBehavior", {
      behavior: "allow",
      downloadPath: downloads,
    });
    await leads("/files/Plans", "/lazurio/files?at=Plans");
    await it.chat.open(`${launchpad}/files/Plans/note.txt`).catch(() => {});
    await settles(
      () => readFile(join(downloads, "note.txt"), "utf8"),
      (text) => text === "note",
    );
    expect(await at(it.chat)).toBe(`${chat}/lazurio/files?at=Plans`);
  },
  60_000,
);

test.skipIf(!chatBrowserRuns)(
  "a link of another page leads to Chat, one that means the Launchpad's own page stays there",
  async () => {
    const click = (href: string) =>
      `(() => {
        const link = document.createElement("a");
        link.href = ${JSON.stringify(href)};
        document.body.append(link);
        link.click();
      })()`;
    // From Chat and from another site.
    for (const origin of [chat, "https://mail.example.test"]) {
      await it.chat.open(`${origin}/lazurio/files`);
      await settles(
        () => at(it.chat),
        (url) => typeof url === "string" && url.startsWith(origin),
      );
      await it.chat.page(click(`${launchpad}/settings/machine`));
      await reaches(it.chat, `${chat}/settings/lazurio/environment`);
    }
    // What Chat's screen has only as a link opens the page that is meant.
    await it.chat.open(`${chat}/lazurio/settings?at=environment`);
    await press(it.chat.frame, "Otevřít Obnovu");
    const tab = await it.opened();
    await reaches(tab, `${launchpad}/settings/recovery`);
    await says(tab.page, "Connections");
    await tab.close();
    // As does a screen opened on its own.
    await it.chat.open(`${launchpad}/screen/files`);
    await reaches(it.chat, `${launchpad}/files`);
    await says(it.chat.page, "Plans");
  },
  90_000,
);

test.skipIf(!chatBrowserRuns)(
  "the Downloads are a place of Files with all that the Documents can do",
  async () => {
    await leads("/downloads", "/lazurio/files?at=%2Fdownloads");
    await says(it.chat.frame, "Bills");
    await press(it.chat.frame, "Dokumenty");
    await reaches(it.chat, `${chat}/lazurio/files`);
    await says(it.chat.frame, "Plans");
    await press(it.chat.frame, "Stažené");
    await says(it.chat.frame, "Bills");
    await leads("/downloads/Bills", "/lazurio/files?at=%2Fdownloads%2FBills");
    await says(it.chat.frame, "bill.txt");
    const links = await it.chat.frame(
      "[...document.querySelectorAll('a[download]')].map((a) => a.getAttribute('href')).join(' ')",
    );
    expect(links).toBe(
      "/api/files/zip?path=Bills&place=downloads /api/files/download?path=Bills%2Fbill.txt&place=downloads",
    );
    await it.chat.frame(`(() => {
      const input = document.querySelector('input[type="file"]');
      const files = new DataTransfer();
      files.items.add(new File(["new"], "new.txt"));
      input.files = files.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await settles(
      () =>
        readFile(
          join(it.world.home, "Downloads", "Bills", "new.txt"),
          "utf8",
        ).catch(() => null),
      (text) => text === "new",
    );
    await says(it.chat.frame, "new.txt");
    // A file is seen there too.
    await it.chat.frame(
      "document.querySelector('a[href*=\"bill.txt\"]:not([download])').click()",
    );
    await says(it.chat.frame, "bill\nStáhnout");
  },
  60_000,
);

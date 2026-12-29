import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  type ChatBrowser,
  chat,
  chatBrowser,
  chatBrowserRuns,
  composioOrganization,
  launchpad,
  settles,
  type Tab,
} from "./fixtures/chat-browser";

// Connecting an app from Chat in a real browser (F36's addendum of
// 2026-12-29): the screen in Chat's frame, the step in a tab of its own, a
// stand-in for the service, and never a page of the Launchpad's own.

let it: ChatBrowser;
beforeAll(async () => {
  if (!chatBrowserRuns) return;
  it = await chatBrowser({
    world: {
      composio: {
        signedIn: false,
        removeYes: true,
        pollScale: 0.05,
        organization: composioOrganization,
        organizations: [{ id: "org_1", name: composioOrganization }],
      },
    },
    tools: ["composio"],
  });
  it.world.executor.probes.set("https://mcp.linear.app/mcp", {
    requiresOAuth: true,
  });
}, 120_000);
afterAll(async () => {
  await it?.close();
});

const says = (where: Tab["page"], text: string) =>
  settles(
    () => where("document.body.innerText"),
    (shown) => typeof shown === "string" && shown.includes(text),
  );
/** Presses what has this name, in `inside` where that is given. */
const press = (where: Tab["page"], name: string, inside = "document") =>
  settles(
    () =>
      where(`(() => {
        const found = [...(${inside})?.querySelectorAll("a, button") ?? []]
          .find((each) => each.innerText.trim().startsWith(${JSON.stringify(name)}) && !each.disabled);
        found?.click();
        return found !== undefined;
      })()`),
    (pressed) => pressed === true,
  );
const at = (tab: Tab) => tab.page("location.href");
const reaches = async (tab: Tab, start: string) => {
  await settles(
    () => at(tab),
    (url) => typeof url === "string" && url.startsWith(start),
  ).catch(async (error) => {
    throw new Error(`${error} ${await tab.page("document.body.innerText")}`);
  });
};
const answer = async (tab: Tab, id: "allow" | "deny") => {
  await settles(
    () =>
      tab.page(
        `document.getElementById("${id}")?.click() ?? document.getElementById("${id}") !== null`,
      ),
    (clicked) => clicked === true,
  );
};
const open = async (place: string) => {
  await it.chat.open(
    `${chat}/lazurio/connections?at=${encodeURIComponent(place)}`,
  );
};

/** Linear is not connected, and a minute later the Launchpad reads it so:
 * the scenarios share one, which keeps its last reading for that long. */
const disconnected = () => {
  it.world.executor.connections.length = 0;
  it.state.ahead += 61_000;
};

/** No step ever led to a page of the Launchpad's own. */
function neverAnOldPage() {
  const { hostname } = new URL(launchpad);
  expect(
    it.asked.filter(
      (path) =>
        path.startsWith(hostname) &&
        !/^\/(api|step|screen|\.lazurio)\//.test(path.slice(hostname.length)) &&
        path !== `${hostname}/favicon.ico`,
    ),
  ).toEqual([]);
}

test.skipIf(!chatBrowserRuns)(
  "an app signed in at directly: one press leads to the service, and both the step and Chat say how it went",
  async () => {
    await open("app/linear");
    await says(it.chat.frame, "Linear");
    await press(it.chat.frame, "Připojit");
    const refused = await it.opened();
    await reaches(refused, "https://auth.example.test/authorize");
    await says(it.chat.frame, "není dokončené");
    await answer(refused, "deny");
    await reaches(refused, `${launchpad}/step/connections`);
    await says(refused.page, "Nepřipojeno: Linear");
    await says(refused.page, "přístup jste nepovolili");
    expect(await at(refused)).toBe(
      `${launchpad}/step/connections?at=done%2Flinear`,
    );
    await says(it.chat.frame, "přístup jste nepovolili");
    for (const url of await refused.history())
      expect(url).not.toContain("error=");

    // The way on is right there, in the same tab.
    await press(refused.page, "Zkusit znovu");
    await reaches(refused, "https://auth.example.test/authorize");
    await answer(refused, "allow");
    await says(refused.page, "Připojeno: Linear");
    for (const url of await refused.history())
      expect(url).not.toContain("codeCanary0001");
    await says(it.chat.frame, "Odpojit");
    // Done, the tab closes by itself.
    await settles(it.tabs, (count) => count === 1);
    // What the service handed over is in no word to Chat either.
    const said = JSON.stringify(await it.chat.page("heard"));
    expect(said).toContain("lazurio-screen");
    for (const secret of ["codeCanary0001", "state=", "session"])
      expect(said).not.toContain(secret);
    neverAnOldPage();
  },
  60_000,
);

test.skipIf(!chatBrowserRuns)(
  "a sign-in left alone waits in Chat, a newer one replaces it, and one that expired says so",
  async () => {
    disconnected();
    const before = it.world.executor.calls.length;
    await open("app/linear");
    await press(it.chat.frame, "Připojit");
    const older = await it.opened();
    await reaches(older, "https://auth.example.test/authorize");
    // Its tab closed: Chat still says it waits, and starts it again.
    await older.close();
    await says(it.chat.frame, "není dokončené");
    await press(it.chat.frame, "Začít znovu");
    const newer = await it.opened();
    await reaches(newer, "https://auth.example.test/authorize?state=");
    expect(it.world.executor.flows.size).toBeGreaterThan(0);
    // The person comes back only after the sign-in ran out.
    it.state.ahead += 11 * 60_000;
    await answer(newer, "allow");
    await says(newer.page, "vypršelo");
    await says(it.chat.frame, "vypršelo");
    expect(it.world.executor.connections).toEqual([]);
    await press(it.chat.frame, "Zavřít");
    // Cancelled in Chat, a sign-in is over without another word.
    await press(newer.page, "Zkusit znovu");
    await reaches(newer, "https://auth.example.test/authorize");
    await says(it.chat.frame, "není dokončené");
    await press(it.chat.frame, "Zrušit");
    await settles(
      () => it.chat.frame("document.body.innerText.includes('není dokončené')"),
      (still) => still === false,
    );
    await answer(newer, "allow");
    await says(newer.page, "Toto přihlášení už neběží");
    expect(it.world.executor.connections).toEqual([]);
    // Each press began one sign-in and no more.
    expect(
      it.world.executor.calls
        .slice(before)
        .filter(({ path }) => path === "/api/oauth/start"),
    ).toHaveLength(3);
    await newer.close();
    neverAnOldPage();
  },
  90_000,
);

test.skipIf(!chatBrowserRuns)(
  "without Executor or an answer the step says what is wrong and goes on once it can",
  async () => {
    disconnected();
    await open("app/linear");
    await settles(
      () => it.chat.frame("document.body.innerText"),
      (shown) => String(shown).includes("Připojit"),
    );
    it.state.executor = false;
    await press(it.chat.frame, "Připojit");
    const step = await it.opened();
    await says(step.page, "neběží Executor");
    it.state.executor = true;
    it.state.down = true;
    await press(step.page, "Zkusit znovu");
    await says(step.page, "Lazurio neodpovědělo");
    it.state.down = false;
    it.state.signedIn = false;
    await press(step.page, "Zkusit znovu");
    await says(step.page, "Vaše přihlášení do Lazuria skončilo");
    it.state.signedIn = true;
    await press(step.page, "Přihlásit znovu");
    await reaches(step, "https://auth.example.test/authorize");
    await answer(step, "allow");
    await says(step.page, "Připojeno: Linear");
    await step.close().catch(() => undefined);
    neverAnOldPage();
  },
  90_000,
);

test.skipIf(!chatBrowserRuns)(
  "an app of Composio: signed out of it, the step first signs in there and then goes on to the app by itself",
  async () => {
    await open("app/gmail");
    await press(it.chat.frame, "Připojit");
    const step = await it.opened();
    await says(step.page, "se připojuje přes Composio");
    await press(step.page, "Přihlásit se do Composia");
    const composio = await it.opened();
    await reaches(composio, "https://dashboard.composio.dev/");
    await answer(composio, "allow");
    await composio.close();
    await reaches(step, "https://connect.composio.dev/link/");
    await says(it.chat.frame, "není dokončené");
    await answer(step, "allow");
    await says(step.page, "Connected");
    // Composio's page leads nowhere back, so Chat alone says it.
    await says(it.chat.frame, "Odpojit");
    expect((await it.composio()).accounts).toMatchObject([
      { toolkit: "gmail", status: "ACTIVE" },
    ]);
    await step.close();

    // A further account is told from the others by its name.
    await press(it.chat.frame, "+ Účet");
    const further = await it.opened();
    await says(further.page, "Název účtu");
    await settles(
      () =>
        further.page(`(() => {
          const field = document.querySelector("input");
          field.focus();
          return document.execCommand("insertText", false, "Práce");
        })()`),
      (typed) => typed === true,
    );
    await press(further.page, "Pokračovat");
    await reaches(further, "https://connect.composio.dev/link/");
    await answer(further, "allow");
    await says(it.chat.frame, "Práce");
    await further.close();
    neverAnOldPage();
  },
  90_000,
);

test.skipIf(!chatBrowserRuns)(
  "a step page shows nothing in a frame, starts nothing for an unknown place and wears what Chat wears",
  async () => {
    await open("");
    await says(it.chat.frame, "Linear");
    const before = it.world.executor.calls.length;
    await it.chat
      .frame(`(() => {
      const frame = document.createElement("iframe");
      frame.src = "/step/connections?at=connect/linear";
      document.body.append(frame);
      return new Promise((resolve) => frame.addEventListener("load", resolve));
    })()`)
      .catch(() => undefined);
    await Bun.sleep(500);
    expect(
      it.world.executor.calls
        .slice(before)
        .filter(({ path }) => path.startsWith("/api/oauth")),
    ).toEqual([]);
    await it.chat.open(`${launchpad}/step/connections?at=remove/linear`);
    await says(it.chat.page, "Tady není co udělat");
    expect(await it.chat.page("document.documentElement.lang")).toBe("cs");
    expect(
      await it.chat.page("localStorage.getItem('lazurio:look') !== null"),
    ).toBe(true);
  },
  60_000,
);

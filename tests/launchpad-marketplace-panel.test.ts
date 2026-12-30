import { afterEach, expect, test } from "bun:test";
import type {
  NewModuleOutcome,
  NewModulePrompt,
} from "../src/launchpad/catalog-panel";
import {
  adoptionPromptId,
  adoptionRequestPromptId,
  type MarketplaceCatalog,
  type MarketplaceOffer,
  offerById,
  parseMarketplaceIndex,
} from "../src/launchpad/marketplace";
import { createMarketplacePanel } from "../src/launchpad/marketplace-panel";
import type { MarketplaceAnswer } from "../src/launchpad/marketplace-refresh";
import { messages } from "../src/launchpad/messages";
import type { PageRoute } from "../src/launchpad/routes";
import type { Catalog } from "../src/organizations/catalog";
import { FakeNode } from "./fixtures/fake-dialog-dom";
import unreleasedIndex from "./fixtures/marketplace-index-unreleased.json";

// The dialog of "Přidat do Organizace" while "Pokračovat v Chatu" waits for
// Chat (plan DEV-6593, marketplace-panel.ts): the hand-over's outcome is said
// only in the dialog that started it. A read that brings a newer version of
// the offer, or a dialog closed and opened on another offer in the meantime,
// keeps what the dialog shows and says, and its next hand-over is the offer
// it shows. The panel runs on the small stand-in for the page's DOM.

const hadDocument = "document" in globalThis;
const original = globalThis.document;
afterEach(() => {
  if (hadDocument) globalThis.document = original;
  else Reflect.deleteProperty(globalThis, "document");
});

const en = messages("en");
const commit = "0123456789abcdef0123456789abcdef01234567";

/** Every offer of the fixture index, its newest release published. */
const published = parseMarketplaceIndex({
  ...unreleasedIndex,
  offers: unreleasedIndex.offers.map((offer) => ({
    ...offer,
    releases: offer.releases.map((release, i) =>
      i === 0 ? { ...release, commit } : release,
    ),
  })),
}) as readonly MarketplaceOffer[];

/** The registry's catalog at a commit of one repeated character. */
const at = (
  character: string,
  offers: readonly MarketplaceOffer[],
): MarketplaceCatalog => ({
  source: "registry",
  commit: character.repeat(40),
  offers,
});

const first = at("a", published);
const offer = (catalog: MarketplaceCatalog, id: string) =>
  offerById(catalog, id) as MarketplaceOffer;

/** This Folder's catalog: one Organization bound to GitHub. */
const folder = {
  kind: "catalog",
  organizations: [
    {
      directory: "Example_GEN3",
      organization: "Example",
      displayName: "Example Company",
      forgeLogin: "Example-Org",
      state: "current",
      issues: [],
      executable: true,
      teams: [],
      modules: [],
      repositories: [],
    },
  ],
} as unknown as Catalog;

const settled = () => Bun.sleep(1);

/** The Marketplace page on the stand-in, its reads and hand-overs answered
 * by the test. */
type Role = "admin" | "member" | null;

function page(
  role: Role | (() => Promise<Role>) = null,
  personal: Readonly<{
    holder?: string;
    adoption?: Readonly<Record<string, string>>;
  }> = {},
) {
  const byId = new Map<string, FakeNode>();
  const node = (selector: string) => {
    let found = byId.get(selector);
    if (found === undefined) {
      found = new FakeNode(selector === "#market-dialog" ? "dialog" : "div");
      byId.set(selector, found);
    }
    return found;
  };
  const visible: (() => void)[] = [];
  globalThis.document = {
    querySelector: node,
    createElement: (tag: string) => new FakeNode(tag),
    createElementNS: (_space: string, tag: string) => new FakeNode(tag),
    addEventListener: (_type: string, listener: () => void) =>
      visible.push(listener),
    visibilityState: "visible",
  } as unknown as Document;
  const reads: ((answer: MarketplaceAnswer | null) => void)[] = [];
  const handOvers: {
    prompt: NewModulePrompt;
    end: (outcome: NewModuleOutcome) => void;
  }[] = [];
  let route: PageRoute = { view: "marketplace" };
  let catalogRead: Catalog = folder;
  const panel = createMarketplacePanel({
    copy: () => en,
    locale: () => "en",
    route: () => route,
    load: () => new Promise((resolve) => reads.push(resolve)),
    changed: () => undefined,
    catalog: () => catalogRead,
    personalSpace: () => catalogRead.personalspace !== undefined,
    holder: () => personal.holder ?? null,
    ...(personal.adoption === undefined
      ? {}
      : { personalAdoption: personal.adoption }),
    role: typeof role === "function" ? role : async () => role,
    handOver: (prompt) =>
      new Promise((resolve) => handOvers.push({ prompt, end: resolve })),
  });
  const dialog = node("#market-dialog");
  const ok = node("#market-dialog-ok");
  return {
    handOvers,
    ok,
    /** What the dialog's body says, each drawn text. */
    says: () =>
      [...node("#market-dialog-body").walk()].map((child) => child.textContent),
    /** This Folder's catalog from now on. */
    folder(catalog: Catalog) {
      catalogRead = catalog;
    },
    /** Goes to an offer's detail and draws it. */
    detail(id: string) {
      route = { view: "marketplace", offer: id };
      panel.render();
    },
    /** Answers the read the page is waiting for. */
    async answer(catalog: MarketplaceCatalog) {
      const resolve = reads.shift();
      if (resolve === undefined) throw new Error("No read pending");
      resolve(catalog);
      await settled();
    },
    /** The page is shown again: it reads at once. */
    wake() {
      for (const listener of visible) listener();
    },
    /** "Přidat do Organizace" on the detail. */
    add() {
      const button = [...node("#market-body").walk()].find((child) =>
        child.className.split(" ").includes("market-add"),
      );
      if (button === undefined) throw new Error("No add button");
      button.click();
    },
    cancel: () => node("#market-dialog-cancel").click(),
    /** Chooses a target in the dialog's list by its value, the login. */
    choose(login: string) {
      const select = [...node("#market-dialog-body").walk()].find(
        (child) => (child as unknown as { id?: string }).id === "market-target",
      );
      if (select === undefined) throw new Error("No target list");
      select.value = login;
      select.dispatch("change");
    },
    /** Ends a hand-over the page is waiting for. */
    async end(index: number, outcome: NewModuleOutcome) {
      handOvers[index]?.end(outcome);
      await settled();
    },
    open: () => dialog.open,
    back: () => node("#market-body").querySelector(".back"),
    /** What the page's body says, each drawn text. */
    body: () =>
      [...node("#market-body").walk()].map((child) => child.textContent),
    /** The addresses of the screens the page shows. */
    shots: () =>
      [...node("#market-body").walk()]
        .filter((child) => child.className.split(" ").includes("market-shot"))
        .map((child) => (child as unknown as { src: string }).src),
    title: () => node("#market-dialog-title").textContent,
    status: () => node("#market-dialog-status").textContent,
    /** Leaves the page, so that it reads nothing more. */
    leave() {
      route = { view: "home" };
      panel.render();
    },
  };
}

const titled = (catalog: MarketplaceCatalog, id: string) =>
  en.marketAddTitle.replace("{title}", offer(catalog, id).title.en);

test("a missing offer still has a named back link with a decorative arrow", async () => {
  const view = page();
  view.detail("missing");
  await view.answer(first);
  const link = view.back();
  const arrow = link?.children.find((node) => node.tagName === "svg");
  expect(link?.children.map((node) => node.textContent)).toContain(
    en.marketBack,
  );
  expect(arrow?.attributes.get("aria-hidden")).toBe("true");
  expect(arrow?.children[0]?.attributes.get("href")).toBe("#i-chevron-left");
  view.leave();
});

test("a hand-over that ends in the dialog that started it says its outcome there", async () => {
  const view = page();
  view.detail("presentations");
  await view.answer(first);
  view.add();
  expect(view.open()).toBe(true);
  expect(view.title()).toBe(titled(first, "presentations"));
  view.ok.click();
  expect(view.handOvers.map((entry) => entry.prompt.id)).toEqual([
    adoptionPromptId(first, offer(first, "presentations"), "empty"),
  ]);
  // One hand-over at a time.
  expect(view.ok.disabled).toBe(true);
  await view.end(0, "handed-over");
  expect(view.status()).toBe(en.marketHandedOver);
  expect(view.ok.disabled).toBe(false);
  view.leave();
});

test("a member of the Organization asks the Organization Admin: the request's prompt and words take the adoption's place", async () => {
  const view = page("member");
  view.detail("presentations");
  await view.answer(first);
  view.add();
  await settled();
  expect(view.ok.textContent).toBe(en.marketAskAdmin);
  expect(view.says()).toContain(
    en.marketRequestWhat.replace("{name}", "Example Company"),
  );
  view.ok.click();
  const shown = offer(first, "presentations");
  expect(view.handOvers[0]?.prompt).toMatchObject({
    id: adoptionRequestPromptId(first, shown, "empty"),
    organization: "Example-Org",
  });
  const text = view.handOvers[0]?.prompt.text ?? "";
  expect(text).toContain("`admin-request`");
  expect(text).toContain(shown.title.en);
  expect(text).toContain(shown.release.commit);
  await view.end(0, "handed-over");
  view.leave();
});

test("a late answer of an earlier opening changes nothing: the button and the prompt stay the newer answer's", async () => {
  const answers: ((role: Role) => void)[] = [];
  const view = page(
    () =>
      new Promise((resolve) => {
        answers.push(resolve);
      }),
  );
  view.detail("presentations");
  await view.answer(first);
  view.add();
  view.cancel();
  view.add();
  expect(answers).toHaveLength(2);
  // The answers come in the opposite order, the older one a failure.
  answers[1]?.("member");
  await settled();
  expect(view.ok.textContent).toBe(en.marketAskAdmin);
  answers[0]?.(null);
  await settled();
  expect(view.ok.textContent).toBe(en.marketAskAdmin);
  view.ok.click();
  expect(view.handOvers[0]?.prompt.id).toBe(
    adoptionRequestPromptId(first, offer(first, "presentations"), "empty"),
  );
  await view.end(0, "handed-over");
  view.leave();
});

test("an earlier opening's member answer gives no request to a newer opening that read another role", async () => {
  const answers: ((role: Role) => void)[] = [];
  const view = page(
    () =>
      new Promise((resolve) => {
        answers.push(resolve);
      }),
  );
  view.detail("presentations");
  await view.answer(first);
  view.add();
  view.cancel();
  view.add();
  answers[1]?.("admin");
  await settled();
  answers[0]?.("member");
  await settled();
  expect(view.ok.textContent).toBe(en.marketHandOver);
  view.ok.click();
  expect(view.handOvers[0]?.prompt.id).toBe(
    adoptionPromptId(first, offer(first, "presentations"), "empty"),
  );
  await view.end(0, "handed-over");
  view.leave();
});

test("an Organization Admin, and a role that cannot be read, keep the adoption, whose first step is the live rights", async () => {
  for (const role of ["admin", null] as const) {
    const view = page(role);
    view.detail("presentations");
    await view.answer(first);
    view.add();
    await settled();
    expect(view.ok.textContent).toBe(en.marketHandOver);
    view.ok.click();
    expect(view.handOvers[0]?.prompt.id).toBe(
      adoptionPromptId(first, offer(first, "presentations"), "empty"),
    );
    await view.end(0, "handed-over");
    view.leave();
  }
});

test("an Organization that already has the module: the dialog says the release goes into it or another name is agreed, and the brief never creates a second one (#906)", async () => {
  const taken = en.marketTaken
    .replace("{name}", "Example Company")
    .replace("{module}", "presentations");
  const view = page();
  view.detail("presentations");
  await view.answer(first);
  view.add();
  await settled();
  expect(view.says()).not.toContain(taken);
  view.cancel();
  const [organization] = (
    folder as unknown as { organizations: Record<string, unknown>[] }
  ).organizations;
  view.folder({
    kind: "catalog",
    organizations: [
      {
        ...organization,
        modules: [{ organization: "Example", module: "presentations" }],
      },
    ],
  } as unknown as Catalog);
  view.add();
  await settled();
  expect(view.says()).toContain(taken);
  view.ok.click();
  const text = view.handOvers[0]?.prompt.text ?? "";
  expect(text).toContain("never create a second one");
  expect(text).toContain("`--allow-unrelated-histories`");
  expect(text).toContain(
    "`lazurio module create Example/presentations --stack vite-react --teams <team,team> --dry-run`",
  );
  await view.end(0, "handed-over");
  view.leave();
});

test("a bilingual template's detail shows the screens in the page's language", async () => {
  const screen = (locale: string, name: string) => ({
    path: `docs/${locale}/${name}.webp`,
    alt: { cs: name, en: name },
    locale,
  });
  const bilingual = at(
    "b",
    parseMarketplaceIndex({
      ...unreleasedIndex,
      offers: unreleasedIndex.offers.map((entry) => ({
        ...entry,
        ...(entry.id === "presentations"
          ? {
              screenshots: [
                screen("cs", "library"),
                screen("cs", "detail"),
                screen("en", "library"),
                screen("en", "detail"),
              ],
            }
          : {}),
        releases: entry.releases.map((release, i) =>
          i === 0 ? { ...release, commit } : release,
        ),
      })),
    }) as readonly MarketplaceOffer[],
  );
  const view = page();
  view.detail("presentations");
  await view.answer(bilingual);
  const shots = view.shots();
  expect(shots.length).toBeGreaterThan(0);
  for (const src of shots) expect(src).toContain(`/${commit}/docs/en/`);
  view.leave();
});

test("a bilingual template is named in the page's language: card, detail, dialog and the brief", async () => {
  const bilingual = at(
    "c",
    parseMarketplaceIndex({
      ...unreleasedIndex,
      offers: unreleasedIndex.offers.map((entry) => ({
        ...entry,
        ...(entry.id === "presentations"
          ? { title: { cs: "Prezentace", en: "Slide Decks" } }
          : {}),
        releases: entry.releases.map((release, i) =>
          i === 0 ? { ...release, commit } : release,
        ),
      })),
    }) as readonly MarketplaceOffer[],
  );
  const view = page();
  view.detail("presentations");
  await view.answer(bilingual);
  expect(view.body()).toContain("Slide Decks");
  expect(view.body()).not.toContain("Prezentace");
  view.add();
  await settled();
  expect(view.title()).toBe(
    en.marketAddTitle.replace("{title}", "Slide Decks"),
  );
  view.ok.click();
  expect(view.handOvers[0]?.prompt.text).toContain(
    "the app template Slide Decks",
  );
  await view.end(0, "handed-over");
  view.leave();
});

test("a personal space without an Organization says that templates go into one", async () => {
  const none = { kind: "catalog", organizations: [] } as unknown as Catalog;
  for (const [catalog, words] of [
    [
      { ...none, personalspace: { directory: "personalspace", modules: [] } },
      en.marketTargetPersonal,
    ],
    [none, en.marketTargetNone],
  ] as const) {
    const view = page();
    view.folder(catalog as unknown as Catalog);
    view.detail("presentations");
    await view.answer(first);
    view.add();
    expect(view.says()).toContain(words);
    expect(view.ok.disabled).toBe(true);
    view.leave();
  }
  expect(messages("cs").marketTargetPersonal).toBe(
    "Tuto šablonu zatím přidáte jen do Organizace.",
  );
});

// Root decision 0261: an offer whose release adopts into the personal space
// goes there through the same dialog, brief and prompt id as into an
// Organization; the prompt route is asked with the holder's login.
test("an offer qualified for the personal space goes there: its own words, the adoption's prompt id, the holder's login and the personal command", async () => {
  const personalOnly = {
    kind: "catalog",
    organizations: [],
    personalspace: { directory: "personalspace", modules: [] },
  } as unknown as Catalog;
  const qualified = { presentations: "0.0.1" };
  // Not qualified: as before, an Organization only.
  const before = page(null, { holder: "privatelogin" });
  before.folder(personalOnly);
  before.detail("presentations");
  await before.answer(first);
  expect(before.body()).toContain(en.marketAdd);
  before.add();
  expect(before.says()).toContain(en.marketTargetPersonal);
  expect(before.ok.disabled).toBe(true);
  before.leave();
  // Qualified, with a holder: the personal space is the target.
  const view = page(null, { holder: "privatelogin", adoption: qualified });
  view.folder(personalOnly);
  view.detail("presentations");
  await view.answer(first);
  expect(view.body()).toContain(en.marketAddPersonal);
  view.add();
  expect(view.title()).toBe(
    en.marketAddTitlePersonal.replace(
      "{title}",
      offer(first, "presentations").title.en,
    ),
  );
  // The choice is where, never "Organization", with the personal space alone.
  expect(view.says()).toContain(en.marketTargetWhere);
  expect(view.says()).not.toContain(en.marketTarget);
  expect(view.ok.disabled).toBe(false);
  view.ok.click();
  const handed = view.handOvers[0]?.prompt;
  expect(handed?.id).toBe(
    adoptionPromptId(first, offer(first, "presentations"), "empty"),
  );
  expect(handed?.organization).toBe("privatelogin");
  expect(handed?.text).toContain(
    "`lazurio module create personalspace/presentations ",
  );
  expect(handed?.text).not.toContain("--teams");
  await view.end(0, "handed-over");
  view.leave();
  // Without a verified holder there is no personal target.
  const unknown = page(null, { adoption: qualified });
  unknown.folder(personalOnly);
  unknown.detail("presentations");
  await unknown.answer(first);
  unknown.add();
  expect(unknown.says()).toContain(en.marketTargetPersonal);
  unknown.leave();
});

test("with a personal space and an Organization, the dialog asks where: the personal space first, the Organization's brief as before", async () => {
  const both = {
    ...folder,
    personalspace: { directory: "personalspace", modules: [] },
  } as unknown as Catalog;
  const view = page(null, {
    holder: "privatelogin",
    adoption: { presentations: "0.0.1" },
  });
  view.folder(both);
  view.detail("presentations");
  await view.answer(first);
  expect(view.body()).toContain(en.marketAdd);
  view.add();
  const said = view.says();
  expect(said).toContain(en.marketTargetWhere);
  expect(said).not.toContain(en.marketTarget);
  expect(said.indexOf(en.marketTargetPersonalSpace)).toBeLessThan(
    said.indexOf("Example Company"),
  );
  // The personal space chosen first: its own title and words.
  const name = offer(first, "presentations").title.en;
  expect(view.title()).toBe(en.marketAddTitlePersonal.replace("{title}", name));
  // The Organization chosen: the title and words follow it.
  view.choose("Example-Org");
  expect(view.title()).toBe(en.marketAddTitle.replace("{title}", name));
  expect(view.says()).toContain(en.marketTargetWhere);
  view.ok.click();
  expect(view.handOvers[0]?.prompt.organization).toBe("Example-Org");
  expect(view.handOvers[0]?.prompt.text).toContain("--teams");
  await view.end(0, "handed-over");
  // And back to the personal space.
  view.choose("privatelogin");
  expect(view.title()).toBe(en.marketAddTitlePersonal.replace("{title}", name));
  view.cancel();
  view.leave();
});

test("a read that changes the offer while Chat is awaited keeps its warning, and the next hand-over is the offer shown", async () => {
  const view = page();
  view.detail("presentations");
  await view.answer(first);
  view.add();
  view.ok.click();
  // While Chat is awaited the registry moves on: the offer has another
  // title, and the dialog shows it and says so.
  const before = offer(first, "presentations");
  const changed: MarketplaceOffer = {
    ...before,
    title: { cs: "Slajdy", en: "Slides" },
    summary: { cs: "Jiné slajdy", en: "Other slides" },
  };
  const second = at(
    "b",
    first.offers.map((entry) => (entry.id === before.id ? changed : entry)),
  );
  view.wake();
  await view.answer(second);
  const warning = en.marketChanged.replace("{title}", "Slides");
  expect(view.title()).toBe(titled(second, "presentations"));
  expect(view.status()).toBe(warning);
  expect(view.ok.disabled).toBe(true);
  // The earlier hand-over ends: the dialog stays on the new version with its
  // warning, and its button works again.
  await view.end(0, "handed-over");
  expect(view.open()).toBe(true);
  expect(view.title()).toBe(titled(second, "presentations"));
  expect(view.status()).toBe(warning);
  expect(view.ok.disabled).toBe(false);
  // The next click hands over the offer shown, of the catalog shown.
  view.ok.click();
  const next = view.handOvers[1]?.prompt;
  expect(next?.id).toBe(adoptionPromptId(second, changed, "empty"));
  expect(next?.text).toContain("Slides");
  await view.end(1, "handed-over");
  expect(view.status()).toBe(en.marketHandedOver);
  view.leave();
});

test("a dialog closed and opened on another offer while Chat is awaited stays on that offer", async () => {
  const view = page();
  view.detail("presentations");
  await view.answer(first);
  view.add();
  view.ok.click();
  view.cancel();
  expect(view.open()).toBe(false);
  // Another offer's dialog, while the first hand-over still waits.
  view.detail("mission-control");
  view.add();
  expect(view.title()).toBe(titled(first, "mission-control"));
  expect(view.ok.disabled).toBe(true);
  await view.end(0, "copied");
  // Nothing of the first offer comes back.
  expect(view.open()).toBe(true);
  expect(view.title()).toBe(titled(first, "mission-control"));
  expect(view.status()).toBe("");
  expect(view.ok.disabled).toBe(false);
  view.ok.click();
  expect(view.handOvers[1]?.prompt.id).toBe(
    adoptionPromptId(first, offer(first, "mission-control"), "empty"),
  );
  // A dialog closed for good stays closed when its hand-over ends.
  view.cancel();
  await view.end(1, "failed");
  expect(view.open()).toBe(false);
  expect(view.status()).toBe("");
  view.leave();
});

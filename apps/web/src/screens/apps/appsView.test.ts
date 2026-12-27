import { describe, expect, test } from "bun:test";
import type { Account } from "@lazurio/platform/launchpad/account";
import { messages } from "@lazurio/platform/launchpad/messages";
import type {
  Catalog,
  CatalogModule,
  CatalogOrganization,
} from "@lazurio/platform/organizations/catalog";
import { type AppsGroup, appsGroups, groupFound } from "./appsView";

const copy = messages("cs");

const module = (
  id: string,
  extra: Partial<CatalogModule> = {},
): CatalogModule => ({
  organization: "example",
  module: id,
  path: `workspace/${id}`,
  teams: ["workspace"],
  teamsSource: "default",
  apps: [{ package: "app/package.json", kind: "runtime-declared" }],
  defaultApp: "app/package.json",
  state: "current",
  executable: true,
  ...extra,
});
const organization = (
  slug: string,
  modules: CatalogModule[],
  extra: Partial<CatalogOrganization> = {},
): CatalogOrganization => ({
  directory: `${slug}_GEN3`,
  organization: slug,
  displayName: "Example Works",
  forgeLogin: slug,
  state: "current",
  issues: [],
  executable: true,
  teams: [],
  modules,
  repositories: [],
  ...extra,
});

const example = organization(
  "example",
  [
    module("stock", {
      display: {
        id: "stock",
        title: "Sklad příruční",
        description: "Zásoby a výdej",
        tags: [],
      },
    }),
    module("deals"),
    module("prices", { executable: false, reason: "default-app-invalid" }),
    module("notes", { apps: [], defaultApp: null, executable: false }),
  ],
  {
    repositories: [
      {
        slug: "firmware",
        path: "productionspace/firmware",
        checkedOut: false,
        url: null,
      },
    ],
    guests: [
      {
        organization: "example",
        module: "handbook",
        path: "workspace/Home_GEN3/handbook",
        homeOrganization: "Home",
        guest: true,
        checkedOut: true,
        url: null,
      },
    ],
  },
);
const account: Account = {
  openApps: "tab",
  favourites: new Map(),
  login: "ada",
  sharedApplications: [
    {
      organization: "example",
      module: "planner",
      name: "Plánovač",
      url: "https://planner.vm-09.example.lazurio.io",
      role: "user",
      host: { login: "bob", name: "Bob" },
    },
  ],
  applications: [
    {
      organization: "example",
      module: "deals",
      name: "Deals",
      url: "https://deals.example.lazurio.app",
      role: "user",
    },
  ],
};

const shown = (
  organizations: CatalogOrganization[],
  input: Readonly<{
    favorites?: readonly string[];
    owner?: boolean;
    member?: boolean;
    account?: Account | null;
    hosted?: boolean;
    personal?: CatalogOrganization;
  }> = {},
): readonly AppsGroup[] => {
  const catalog: Catalog = {
    kind: "catalog",
    organizations,
    ...(input.personal === undefined ? {} : { personalspace: input.personal }),
  };
  return appsGroups(
    {
      catalog,
      entry:
        input.hosted === false
          ? null
          : {
              launchpadOrigin: "https://launchpad.vm-03.example.lazurio.io",
              t3codeOrigin: "https://t3code.vm-03.example.lazurio.io",
              moduleOriginTemplate: "https://{module}.vm-03.example.lazurio.io",
            },
      shell: null,
      account: input.account ?? null,
      favorites: (group) =>
        group.sections === null ? [] : (input.favorites ?? []),
      roles: () => ({
        owner: input.owner ?? false,
        member: input.member ?? false,
      }),
      holder: null,
    },
    copy,
  );
};
const names = (group: AppsGroup | null | undefined) => ({
  favorites: group?.favorites.map((card) => card.name),
  sections: group?.sections.map((section) => [
    section.title,
    section.cards.map((card) => card.name),
  ]),
  unavailable: group?.unavailable.map((row) => [row.name, row.reason]),
});

describe("the Apps screen", () => {
  test("what opens is a card, what does not is a row with its reason; a repository without a page is neither", () => {
    const [group] = shown([example]);
    expect(names(group)).toEqual({
      favorites: [],
      sections: [[null, ["Sklad příruční", "deals"]]],
      unavailable: [
        ["prices", expect.stringMatching(/\S/)],
        ["notes", copy.appsNoApp],
        ["handbook", copy.appsGuestApp],
      ],
    });
    expect(group?.sections[0]?.cards[0]?.href).toBe(
      "https://stock.vm-03.example.lazurio.io/",
    );
    expect(group?.note).toBeNull();
  });

  test("a favourite stands with the favourites and nowhere else", () => {
    const [group] = shown([example], { favorites: ["m:deals", "m:prices"] });
    expect(names(group).favorites).toEqual(["deals"]);
    expect(names(group).sections).toEqual([[null, ["Sklad příruční"]]]);
    expect(names(group).unavailable?.map(([name]) => name)).toContain("prices");
  });

  test("the Organization's tabs name its parts", () => {
    const [group] = shown([
      {
        ...example,
        workspaceTabs: [
          { name: "Provoz", modules: ["stock", "prices"] },
          { name: "Obchod", modules: ["deals"] },
        ],
      },
    ]);
    expect(names(group).sections).toEqual([
      ["Provoz", ["Sklad příruční"]],
      ["Obchod", ["deals"]],
    ]);
  });

  test("the account's Application takes the place of the module's app; what colleagues share stands apart", () => {
    const [group] = shown([example], { account });
    const cards = group?.sections.flatMap((section) => section.cards) ?? [];
    expect(cards.find((card) => card.name === "deals")?.href).toBe(
      "https://deals.example.lazurio.app/",
    );
    const shared = cards.find((card) => card.name === "Plánovač");
    expect(shared).toMatchObject({
      href: "https://planner.vm-09.example.lazurio.io/",
      star: null,
      tile: null,
    });
    expect(shared?.description).toContain("Bob");
  });

  test("on a workstation, where the app is started first, a card leads to the page that starts it", () => {
    const [group] = shown([example], { hosted: false });
    expect(group?.sections[0]?.cards[0]?.href).toBe("/o/example/stock");
  });

  test("an empty Organization says so, and only who may gets the new application", () => {
    const empty = organization("empty", []);
    expect(shown([empty])[0]).toMatchObject({
      note: copy.catalogNoModules,
      offer: null,
    });
    expect(shown([empty], { member: true })[0]).toMatchObject({
      note: copy.catalogNoModules,
      offer: { variant: "member" },
    });
    expect(shown([empty], { owner: true })[0]).toMatchObject({
      note: null,
      offer: { variant: "admin" },
    });
  });

  test("the personal space and each Organization keep their own part", () => {
    const groups = shown([example, organization("second", [])], {
      favorites: ["m:deals"],
      personal: organization("personalspace", [module("deals")], {
        directory: "personalspace",
        displayName: "Personalspace",
        state: null,
      }),
    });
    expect(groups.map((group) => group.page)).toEqual([
      "/",
      "/o/second",
      "/o/personalspace",
    ]);
    expect(names(groups[2])).toMatchObject({
      favorites: [],
      sections: [[null, ["deals"]]],
    });
  });

  test("the search ignores case, diacritics and the order of words, and offers nothing new", () => {
    const [group] = shown([example], { owner: true, favorites: ["m:deals"] });
    if (group === undefined) throw new Error("Missing group");
    expect(groupFound(group, "  ")).toBe(group);
    const found = groupFound(group, "PRIRUCNI sklad");
    expect(names(found)).toEqual({
      favorites: [],
      sections: [[null, ["Sklad příruční"]]],
      unavailable: [],
    });
    expect(found?.offer).toBeNull();
    // What it does and what cannot be opened is found as well.
    expect(names(groupFound(group, "vydej")).sections).toHaveLength(1);
    expect(names(groupFound(group, "notes")).unavailable).toHaveLength(1);
    expect(groupFound(group, "nic takového")).toBeNull();
  });
});

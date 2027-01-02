import { describe, expect, test } from "bun:test";
import type { NewModuleOffer } from "@lazurio/platform/launchpad/apps-view";
import {
  builtInMarketplace,
  type MarketplaceOffer,
} from "@lazurio/platform/launchpad/marketplace";
import { messages } from "@lazurio/platform/launchpad/messages";
import { newModuleBrief } from "@lazurio/platform/launchpad/new-module-view";
import { screenText } from "@lazurio/platform/shell/screen-protocol";
import type { AppsGroup } from "./appsView";
import {
  descriptionLength,
  descriptionProblem,
  offering,
  overTemplate,
  templateBrief,
  templatesFound,
  templateWords,
} from "./newApp";
import { newAppAt, newAppPlace, targetOf } from "./newAppPlace";

const copy = messages("en");
const offer = (
  variant: NewModuleOffer["variant"],
  organization: string,
): NewModuleOffer =>
  ({
    variant,
    organization,
    name: variant === "personal" ? null : "Example Works",
  }) as NewModuleOffer;
const group = (
  given: NewModuleOffer | null,
  modules: readonly string[] = [],
): AppsGroup =>
  ({
    offer: given,
    group: {
      organization: {
        organization: "example",
        modules: modules.map((module) => ({ module })),
      },
    },
  }) as unknown as AppsGroup;
const template = (id: string): MarketplaceOffer => {
  const found = builtInMarketplace.offers.find((each) => each.id === id);
  if (found === undefined) throw new Error(id);
  return found;
};

/** A later release of a template, one that was tried in a personal space. */
const later = (template: MarketplaceOffer): MarketplaceOffer => ({
  ...template,
  release: { ...template.release, version: "99.0.0" },
});

describe("a place of New app", () => {
  test("says whom the application is for and which step the person is at", () => {
    expect(newAppPlace(newAppAt("Example"))).toEqual({
      target: "Example",
      step: "way",
      template: null,
    });
    expect(newAppPlace(newAppAt("~", "describe"))?.step).toBe("describe");
    expect(newAppPlace(newAppAt("~", "template", "deals"))?.template).toBe(
      "deals",
    );
  });
  test("names nobody where an address of the Marketplace leads", () => {
    expect(newAppPlace("templates")).toEqual({
      target: null,
      step: "way",
      template: null,
    });
    expect(newAppPlace("templates/deals")).toEqual({
      target: null,
      step: "template",
      template: "deals",
    });
  });
  test("is not any other place of Apps", () => {
    for (const at of [
      "",
      "templates/deals/more",
      "new",
      "new/",
      "newest/example",
      "new/example/send",
      "new/example/describe/more",
      "new/example/template",
      "new/example/template/",
      "new/example/template/deals/more",
    ])
      expect(newAppPlace(at)).toBeNull();
  });
});

describe("whom a new application is for", () => {
  const personal = group(offer("personal", "ada"));
  const organization = group(offer("admin", "Example"));
  test("is found by the place, a login in any letters", () => {
    const groups = [group(null), personal, organization];
    expect(offering(groups, "example")?.group).toBe(organization);
    expect(offering(groups, "~")?.group).toBe(personal);
    // Without a target, the first that takes one.
    expect(offering(groups, null)?.group).toBe(personal);
  });
  test("is nobody who does not offer it", () => {
    expect(offering([group(null)], "example")).toBeNull();
    // The personal space has its own name, never the person's login.
    expect(offering([personal], "ada")).toBeNull();
    expect(targetOf(offer("personal", "ada"))).toBe("~");
  });
});

test("a description is refused when a brief would leave it out", () => {
  expect(descriptionProblem(" \n ")).toBe("empty");
  expect(descriptionProblem("x".repeat(descriptionLength))).toBeNull();
  expect(descriptionProblem("x".repeat(descriptionLength + 1))).toBe("long");
});

test("the longest brief of every kind fits in what a screen may hand over", () => {
  const words = "\u{1f60a}".repeat(descriptionLength / 2);
  for (const locale of ["cs", "en"] as const)
    for (const variant of ["personal", "admin", "member", "private"] as const) {
      const given = offer(variant, "e".repeat(39));
      const to = { group: group(given), offer: given };
      const briefs = [
        newModuleBrief(given, words, messages(locale)),
        ...builtInMarketplace.offers.map((each) =>
          templateBrief(later(each), "sample", to, messages(locale), locale),
        ),
      ].filter((brief) => brief !== null);
      expect(briefs.length).toBeGreaterThan(1);
      for (const brief of briefs) expect(screenText(brief)).toBe(brief);
    }
});

describe("a template", () => {
  test("goes to its target, and a member's asks the Organization Admin", () => {
    const brief = (variant: NewModuleOffer["variant"]) => {
      const given = offer(variant, variant === "personal" ? "ada" : "Example");
      return templateBrief(
        later(template("mission-control")),
        "empty",
        { group: group(given), offer: given },
        copy,
        "en",
      );
    };
    expect(brief("admin")).toContain("Example Works");
    expect(brief("member")).toContain("Example Works");
    expect(brief("member")).not.toBe(brief("admin"));
    // Who may found only a private application asks for a template too.
    expect(brief("private")).toBe(brief("member"));
    expect(brief("personal")).toContain("ada");
    expect(brief("personal")).not.toContain("Example Works");
  });
  test("makes a request of the private offer, and of no other", () => {
    for (const [variant, over] of [
      ["private", "member"],
      ["member", "member"],
      ["admin", "admin"],
      ["personal", "personal"],
    ] as const) {
      const given = offer(variant, "Example");
      expect(
        overTemplate({ group: group(given), offer: given }).offer.variant,
      ).toBe(over);
    }
  });
  test("is not offered to the personal space before it was tried there", () => {
    const given = offer("personal", "ada");
    const to = { group: group(given), offer: given };
    const old = {
      ...template("mission-control"),
      id: "never-tried-in-a-personal-space",
    };
    expect(templateBrief(old, "empty", to, copy, "en")).toBeNull();
  });
  test("says when its module is there already", () => {
    const given = offer("admin", "Example");
    const taken = (modules: readonly string[]) =>
      templateWords(
        template("mission-control"),
        { group: group(given, modules), offer: given },
        copy,
        "en",
      ).taken;
    expect(taken([])).toBeNull();
    expect(taken([template("mission-control").module])).toContain(
      template("mission-control").module,
    );
  });
});

describe("the search over the templates", () => {
  const { offers } = builtInMarketplace;
  const found = (search: string, locale: "cs" | "en" = "en") =>
    templatesFound(offers, search, locale).map(({ id }) => id);
  test("leaves all of them without a word", () => {
    expect(found("  ")).toEqual(offers.map(({ id }) => id));
  });
  test("wants every word, in the name, the summary or the id", () => {
    const { id, title } = template("mission-control");
    expect(found(id)).toEqual([id]);
    expect(
      found(title.en.toUpperCase().split(" ").reverse().join(" ")),
    ).toEqual([id]);
    expect(found(`${id} nothing-like-it`)).toEqual([]);
  });
  test("reads the language of the page, without its accents", () => {
    const { id } = template("mission-control");
    expect(found("plany", "cs")).toContain(id);
    expect(found("plany")).toEqual([]);
  });
});

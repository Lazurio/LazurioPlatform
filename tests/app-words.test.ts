import { expect, test } from "bun:test";
import { appMessages } from "../src/launchpad/app-words";
import { messages } from "../src/launchpad/messages";

// The words of Apps in the new Chat: an Application and its Repository, never
// a "module". What else the catalog says to a person there is told apart here
// by who hears it: an agent, or a page Apps does not have.

/** Said to an agent, whose skill and files are named so. */
const agents = /^(appsNew\w*Prompt|market\w*Prompt)/;
/** Said only by the Launchpad's own pages. */
const launchpads =
  /^(appClean|appPrepar(ed|ationUnavailable|ationPreflight)|appPrerequisites|appsModules|appsOpenApp|appsStartFailed|appsFavoritesHint|appsNewModule|newModule(Intro|ByAgent|DescribeTitle|BriefText)|modulesVideo|catalogNotFound|catalogModules)/;
/** The names of files, fields and commands. */
const names =
  /lazurio module \w+|lazurio\.module\.json|modules\.manifest\.json|required_module_slots|\{module\}/g;

test.each(["en", "cs"])(
  "nothing a person reads in Apps says module (%s)",
  (locale) => {
    const said = Object.entries(appMessages(locale, "work")).filter(
      ([key, text]) =>
        /^(app|catalog|module|preparation|market|newModule|runtimeSecret)/.test(
          key,
        ) &&
        !agents.test(key) &&
        !launchpads.test(key) &&
        /modul/i.test(text.replace(names, "")),
    );
    expect(said).toEqual([]);
  },
);

test("the Launchpad's own pages keep their words", () => {
  expect(messages("cs", "work").appsInfoModule).toContain("modulu");
  expect(appMessages("cs", "work").appsInfoModule).toBe("O aplikaci");
});

test("each names the Environment by its kind", () => {
  for (const locale of ["en", "cs"])
    for (const kind of ["personal", "team"] as const)
      expect(
        Object.values(appMessages(locale, kind)).filter((text) =>
          /\{(this|tomto|tohoto|tomuto)\}/.test(text),
        ),
      ).toEqual([]);
});

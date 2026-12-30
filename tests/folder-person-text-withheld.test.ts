import { expect, test } from "bun:test";
import {
  maxOwnInstructionsBytes,
  ownInstructionsAllowed,
  ownInstructionsSection,
  personTextBudget,
  sectionBytes,
} from "../src/folder/own-instructions";
import {
  agentsDocumentMaxBytes,
  renderInstructions,
  renderInstructionsResult,
} from "../src/folder/render";
import { maxVoiceBytes } from "../src/folder/voice";
import { compositions } from "./fixtures/folder-compositions";

// A Folder whose person-written text no longer fits next to a longer template
// (Lazurio/LazurioPlatform#755, LZD-0012 task-2026-12-06-720): the planner's
// budget holds a new text, but a text saved under a shorter template, or next
// to settings the pinned compositions do not reach, can leave AGENTS.md over
// what an agent reads. The renderer then never cuts the document: it sets the
// voice and own instructions aside whole and says so in their place, so a
// refresh still delivers the new template.

const longVoice = (locale: "cs" | "en") => ({
  overrides: {
    [locale]: "`".repeat(maxVoiceBytes / 2) + "~".repeat(maxVoiceBytes / 2),
  },
});
const longInstructions =
  "`".repeat(maxOwnInstructionsBytes / 2) +
  "~".repeat(maxOwnInstructionsBytes / 2);
const bytes = (text: string) => new TextEncoder().encode(text).length;

const withOwnInstructions = () =>
  compositions().filter((composition) =>
    ownInstructionsAllowed(composition.preset, composition.machine),
  );

test("the longest voice with the longest own instructions never yields an AGENTS.md over the limit", () => {
  let withheld = 0;
  for (const composition of withOwnInstructions()) {
    const locale = composition.profile.locale;
    const full = {
      ...composition,
      agentVoice: longVoice(locale),
      ownInstructions: longInstructions,
    };
    const result = renderInstructionsResult(full);
    expect(bytes(result.text)).toBeLessThanOrEqual(agentsDocumentMaxBytes);
    expect(renderInstructions(full)).toBe(result.text);
    if (result.personTextWithheld) {
      withheld++;
      // Set aside whole, said in its place; the default voice applies.
      expect(result.text).not.toContain(longInstructions);
      expect(result.text).not.toContain("~".repeat(maxVoiceBytes / 2));
      expect(result.text).toContain(
        locale === "cs"
          ? "Vlastní tón a pokyny uživatele jsou uložené"
          : "The user's own voice and instructions are saved",
      );
      // The rest of the document is there: the manual's pointers at its end.
      expect(result.text).toContain(
        locale === "cs" ? "## Manuál" : "## Manual",
      );
    } else {
      expect(result.text).toContain(longInstructions);
    }
  }
  // The two together exceed the person's budget, so at least one pinned
  // composition must exercise the set-aside form.
  expect(withheld).toBeGreaterThan(0);
});

test("a person's text within the document limit renders in full, without the notice", () => {
  for (const composition of withOwnInstructions()) {
    const locale = composition.profile.locale;
    const result = renderInstructionsResult({
      ...composition,
      agentVoice: { overrides: { [locale]: "Piš krátce." } },
      ownInstructions: "Jsem Alena z obchodu.",
    });
    expect(result.personTextWithheld).toBe(false);
    expect(result.text).toContain("Piš krátce.");
    expect(result.text).toContain("Jsem Alena z obchodu.");
  }
});

test("without person-written text nothing is set aside", () => {
  for (const composition of compositions()) {
    const result = renderInstructionsResult(composition);
    expect(result.personTextWithheld).toBe(false);
    expect(bytes(result.text)).toBeLessThanOrEqual(agentsDocumentMaxBytes);
  }
});

// An Organization with many Environments: 30 peers in the tailnet. Since
// #755 they live in the manual, so the longest person text the shared budget
// allows renders whole next to them, in every split, and the safety net never
// sets it aside (LZD-0012 task-2026-12-06-720, Matěj 2026-12-06).
const manyPeers = Array.from({ length: 30 }, (_, index) => ({
  name: `work-environment-${index}`,
  kind: "workspace-vm" as const,
  zone: "work" as const,
  organization: "example-organization",
  ssh: {
    host: `example-organization-environment-${index}.tailnet.example.invalid`,
    user: `person${index}`,
    direction: "outbound" as const,
  },
  https: [],
}));

const crowdedCompositions = withOwnInstructions().flatMap((composition) => {
  const machine = composition.machine as { relationships?: unknown } | null;
  if (machine === null || machine.relationships === undefined) return [];
  return [
    {
      ...composition,
      machine: {
        ...machine,
        relationships: {
          ...(machine.relationships as object),
          peers: manyPeers,
        },
      },
    },
  ];
});

test("compositions with tailnet peers are there to crowd", () => {
  expect(crowdedCompositions.length).toBeGreaterThan(0);
});

// Every permitted split: each voice length from one byte to the longest, the
// own instructions taking the rest of the shared budget up to their own cap.
// One test per composition, about two seconds each.
test.each(
  crowdedCompositions.map((crowded, index) => [
    `${index} ${crowded.preset} ${crowded.profile.locale}`,
    crowded,
  ]),
)(
  "with 30 tailnet peers the longest text the shared budget allows renders whole in every split: %s",
  (_name, crowded) => {
    const locale = crowded.profile.locale;
    const frame =
      sectionBytes(
        ownInstructionsSection(
          locale,
          crowded.preset,
          crowded.machine as never,
          "x",
        ),
      ) - 1;
    const longest = maxVoiceBytes - frame - 1;
    for (let voiceBytes = 1; voiceBytes <= longest; voiceBytes++) {
      const voiceText = "v".repeat(voiceBytes);
      const own = "x".repeat(
        Math.max(
          0,
          Math.min(maxOwnInstructionsBytes, maxVoiceBytes - voiceBytes - frame),
        ),
      );
      const voice = { overrides: { [locale]: voiceText } };
      // Within the person's budget, as the planner holds it.
      expect(
        personTextBudget(
          locale,
          voice,
          ownInstructionsSection(
            locale,
            crowded.preset,
            crowded.machine as never,
            own,
          ),
        ).fits,
      ).toBe(true);
      const result = renderInstructionsResult({
        ...crowded,
        agentVoice: voice,
        ...(own === "" ? {} : { ownInstructions: own }),
      });
      expect(result.personTextWithheld).toBe(false);
      expect(result.text).toContain(voiceText);
      if (own !== "") expect(result.text).toContain(own);
      expect(bytes(result.text)).toBeLessThanOrEqual(agentsDocumentMaxBytes);
    }
  },
  30_000,
);

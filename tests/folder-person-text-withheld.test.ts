import { expect, test } from "bun:test";
import {
  maxOwnInstructionsBytes,
  ownInstructionsAllowed,
  ownInstructionsSection,
  personTextBudget,
  sectionBytes,
} from "../src/folder/own-instructions";
import { presetProfile } from "../src/folder/presets";
import {
  agentsDocumentMaxBytes,
  renderInstructions,
  renderInstructionsResult,
} from "../src/folder/render";
import { maxVoiceBytes } from "../src/folder/voice";
import { compositions } from "./fixtures/folder-compositions";
import { bindings } from "./fixtures/machine-bindings";

// A Folder whose person-written text no longer fits next to a longer template
// (Lazurio/LazurioPlatform#755, LZD-0012 task-2026-12-06-720): the planner's
// budget holds a new text, but a text saved under a shorter template, or next
// to settings the pinned compositions do not reach, can leave AGENTS.md over
// what an agent reads. The renderer then never cuts the document: it sets the
// voice and own instructions aside whole and says so in their place, so a
// refresh still delivers the new template.

const longVoice = (locale: "cs" | "en") => ({
  overrides: { [locale]: "ě".repeat(maxVoiceBytes / 2) },
});
const longInstructions = "x".repeat(maxOwnInstructionsBytes);
const bytes = (text: string) => new TextEncoder().encode(text).length;

const withOwnInstructions = () =>
  compositions().filter((composition) =>
    ownInstructionsAllowed(composition.preset, composition.machine),
  );

// Probe renderer headroom in isolation. This pair remains inadmissible
// to the preferences planner even when both sections fit on the page.
test("both individual maxima fit every pinned composition before the shared budget check", () => {
  for (const composition of withOwnInstructions()) {
    const locale = composition.profile.locale;
    const voice = longVoice(locale);
    const section = ownInstructionsSection(
      locale,
      composition.preset,
      composition.machine,
      longInstructions,
    );
    expect(personTextBudget(locale, voice, section).fits).toBe(false);
    const full = {
      ...composition,
      agentVoice: voice,
      ownInstructions: longInstructions,
    };
    const result = renderInstructionsResult(full);
    expect(result.personTextWithheld).toBe(false);
    expect(result.text).toContain("ě".repeat(maxVoiceBytes / 2));
    expect(result.text).toContain(section.join("\n"));
    expect(result.text).toContain(longInstructions);
    expect(bytes(result.text)).toBeLessThanOrEqual(agentsDocumentMaxBytes);
    expect(renderInstructions(full)).toBe(result.text);
  }
});

test("saved text exceeding the document limit is set aside whole, with the manual still visible", () => {
  for (const locale of ["cs", "en"] as const) {
    // A long literal fence in both alphabets grows the rendered delimiters.
    const voice = "`".repeat(4096) + "~".repeat(4096);
    const own = "`".repeat(2048) + "~".repeat(2048);
    const result = renderInstructionsResult({
      preset: "hosted-personal",
      machine: assignedRoutes(80),
      profile: presetProfile("hosted-personal", "linux", { locale }),
      agentVoice: { overrides: { [locale]: voice } },
      ownInstructions: own,
    });
    expect(result.personTextWithheld).toBe(true);
    expect(bytes(result.text)).toBeLessThanOrEqual(agentsDocumentMaxBytes);
    expect(result.text).not.toContain("`".repeat(64));
    expect(result.text).not.toContain("~".repeat(64));
    expect(result.text).toContain(
      locale === "cs"
        ? "Vlastní tón a pokyny uživatele jsou uložené"
        : "The user's own voice and instructions are saved",
    );
    expect(result.text).toContain(locale === "cs" ? "## Manuál" : "## Manual");
  }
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

function assignedRoutes(count: number) {
  const machine = bindings.personalAssigned;
  const peer = machine.relationships?.peers.find(
    (entry) => entry.access === "assigned",
  );
  if (!peer?.ssh) throw new Error("Missing assigned route fixture");
  const ssh = peer.ssh;
  const peers = Array.from({ length: count }, (_, index) => ({
    ...peer,
    name: `work-${index}`,
    environment: `work-${index}.${peer.organization}`,
    ssh: { ...ssh, host: `work-${index}.example.invalid` },
  }));
  return { ...machine, relationships: { zone: "personal" as const, peers } };
}

test("all 80 assigned routes fit with either or both maxima in both locales", () => {
  const machine = assignedRoutes(80);
  for (const locale of ["cs", "en"] as const) {
    const input = {
      preset: "hosted-personal",
      machine,
      profile: presetProfile("hosted-personal", "linux", { locale }),
    };
    for (const [agentVoice, ownInstructions] of [
      [undefined, ""],
      [longVoice(locale), ""],
      [undefined, longInstructions],
      [longVoice(locale), longInstructions],
    ] as const) {
      const result = renderInstructionsResult({
        ...input,
        ...(agentVoice ? { agentVoice } : {}),
        ...(ownInstructions ? { ownInstructions } : {}),
      });
      if (ownInstructions) expect(result.text).toContain(ownInstructions);
      expect(bytes(result.text)).toBeLessThanOrEqual(agentsDocumentMaxBytes);
      expect(result.personTextWithheld).toBe(false);
      if (agentVoice)
        expect(result.text).toContain("ě".repeat(maxVoiceBytes / 2));
      expect(
        result.text.match(/^### (?:Organization|Organizace) /gm),
      ).toHaveLength(1);
      expect(result.text.match(/^- `ssh work-/gm)).toHaveLength(80);
      for (const peer of machine.relationships.peers)
        expect(result.text).toContain(`\`ssh ${peer.environment}\``);
    }
  }
});

import { bootElementId, parseBoot } from "@lazurio/platform/launchpad/boot";
import {
  aiAtom,
  buddyAtom,
  contentAtom,
  toolsAtom,
  useHere,
  useLanguage,
} from "./environmentAtoms";
import { type StepReadings, stepFacts } from "./firstSteps";
import { profileAtom } from "./profileAtoms";
import { useReading } from "./readings";

const buddyHere =
  parseBoot(document.getElementById(bootElementId)?.textContent)?.entry
    ?.buddyOrigin !== undefined;

/** What the first steps are told from, and their facts; those are null until
 * it is known which Environment this is. */
export function useFirstSteps() {
  const locale = useLanguage();
  const here = useHere();
  const profile = useReading(profileAtom);
  const readings: StepReadings = {
    buddy: useReading(buddyAtom),
    ai: useReading(aiAtom),
    tools: useReading(toolsAtom),
    content: useReading(contentAtom),
  };
  return {
    readings,
    facts:
      here.state === "read" && profile.state === "read"
        ? stepFacts(
            profile.value,
            here.value.shell,
            readings,
            buddyHere,
            locale,
          )
        : null,
  };
}

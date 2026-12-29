import { bootElementId, parseBoot } from "@lazurio/platform/launchpad/boot";
import { messages } from "@lazurio/platform/launchpad/messages";
import { currentEnvironment } from "@lazurio/platform/shell/contract";
import { useLocale } from "gt-react";

const shell = parseBoot(
  document.getElementById(bootElementId)?.textContent,
)?.shell;
/** What kind of Environment it is; null where the Launchpad does not say. */
export const kind = shell ? (currentEnvironment(shell)?.kind ?? null) : null;

/** The Launchpad's own words, for what its rules of tools and own servers
 * say (`tools-view.ts`, `custom-server-form.ts`). */
export const useCopy = () => messages(useLocale(), kind);

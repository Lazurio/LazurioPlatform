import { initializeGT } from "gt-react";
import cs from "./translations/cs.json";

// As T3 Code sets it up: the English in the source is the text itself, every
// other language a catalog (`bun run i18n:generate`). There are two, so they
// come with the page rather than on their own.
initializeGT({
  defaultLocale: "en",
  locales: ["en", "cs"],
  loadTranslations: async (locale: string): Promise<unknown> =>
    locale === "cs" ? cs : {},
});

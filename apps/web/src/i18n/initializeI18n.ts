import { initializeGT } from "gt-react";

// As T3 Code sets it up: the English in the source is the text itself, every
// other language a catalog that loads on its own (`bun run i18n:generate`).
initializeGT({
  defaultLocale: "en",
  locales: ["en", "cs"],
  loadTranslations: async (locale: string): Promise<unknown> =>
    locale === "cs"
      ? ((await import("./translations/cs.json")) as { default: unknown })
          .default
      : {},
});

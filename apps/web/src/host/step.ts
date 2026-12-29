import { wear } from "./host";
import { type Look, rememberedLook } from "./look";

/** Dresses a step page: as the Chat the person came from, else in the
 * Environment's language and as the device is. Answers the language. */
export function dressStep(locale: "cs" | "en" | null): Look["lang"] {
  const kept = rememberedLook();
  const device = matchMedia("(prefers-color-scheme: dark)");
  const look = kept ?? {
    lang: locale ?? (navigator.language.startsWith("cs") ? "cs" : "en"),
    dark: device.matches,
    theme: {},
  };
  wear(look);
  if (kept === null)
    device.addEventListener("change", ({ matches }) =>
      wear({ ...look, dark: matches }),
    );
  document.documentElement.lang = look.lang;
  return look.lang;
}

import type { Text } from "./render";

// Decision 0211. The channel differs by role. This belongs outside the
// replaceable voice, including when a coordinator relays another agent's question.
export const questionWording: Text = {
  cs: "- Nepředpokládej znalost kontextu. Přímo v otázce stručně a běžnými slovy vysvětli, co se děje, proč se ptáš a co má uživatel rozhodnout nebo udělat. Popiš dopad každé volby a doporučení zdůvodni. V úvodu, otázce ani volbách nepoužívej žargon, čísla pull requestů a issues ani odkazy na ně. Důležité ceny, počty a termíny uveď.",
  en: "- Assume no prior context. In the question itself, explain briefly in plain language what’s happening, why you ask and what to decide or do. Give the effect of each choice and explain any recommendation. Omit jargon and pull request or issue numbers or links throughout. Keep key prices, counts and dates.",
};

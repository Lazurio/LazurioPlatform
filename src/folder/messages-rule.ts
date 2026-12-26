// The one rule on messages to people (root decision 0233's addendum of
// 2026-12-24): `manual/working-here.md` says there what holds with the
// approval on and with it off (`messagesToPeople` in manual.ts), and every
// other generated text that speaks of sending a message names it instead of
// saying its own. No import, so the tool catalogue and the computer's server
// can use it too.
export const messagesRuleName = Object.freeze({
  cs: "„Zprávy lidem“",
  en: "“Messages to people”",
});
export const messagesRule = Object.freeze({
  cs: `pravidlo ${messagesRuleName.cs} v \`manual/working-here.md\``,
  en: `the rule ${messagesRuleName.en} in \`manual/working-here.md\``,
});

// Which product runs the bots of this Environment: Lazurio MausBot, or Lazurio
// Bots in its place at the same origin (decision 0268). The handover says so
// (`entry.mausbot.product`), so the manual of an Environment changes with the
// release that moves it and with nothing else. Every text here that names
// MausBot is written for it; `inProduct` renames it where the meaning stays.
import type { MachineBinding } from "./machine-binding";
import type { Text } from "./render";

export const runsBots = (machine: MachineBinding | null): boolean =>
  machine?.entry?.mausbotProduct === "lazurio-bots";

/** Lazurio Bots keeps its form in every Czech case. */
const renamed = (text: string) =>
  text.replace(/Lazurio MausBot(?:u|em)?(?!\p{L})/gu, "Lazurio Bots");

export const inProduct = (machine: MachineBinding | null, text: Text): Text =>
  runsBots(machine) ? { cs: renamed(text.cs), en: renamed(text.en) } : text;

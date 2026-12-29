import {
  parseScreenHostMessage,
  type ScreenHostMessage,
  screenMessage,
} from "@lazurio/platform/shell/screen-protocol";

// Chat's language and look as a screen last heard them, for the step pages
// (`OwnTab`): they stand on the same origin in a tab of their own, where no
// Chat tells them. Nothing else of what Chat says is kept.

export type Look = Pick<ScreenHostMessage, "lang" | "dark" | "theme">;

const key = "lazurio:look";

export function rememberLook({ lang, dark, theme }: Look): void {
  try {
    localStorage.setItem(key, JSON.stringify({ lang, dark, theme }));
  } catch {
    // The step page then takes the Environment's language and the device.
  }
}

/** The kept look, checked as Chat's own message is; null without one. */
export function rememberedLook(): Look | null {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    return typeof kept === "object" && kept !== null
      ? parseScreenHostMessage({ ...kept, type: screenMessage.host, at: "" })
      : null;
  } catch {
    return null;
  }
}

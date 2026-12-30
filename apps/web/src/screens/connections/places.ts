import { chatAddress } from "~/host/host";

/** Where Chat shows a place of this screen: what a new tab opens. */
export const chatPlace = (at: string): string =>
  chatAddress(
    `/lazurio/connections${at === "" ? "" : `?at=${encodeURIComponent(at)}`}`,
  ) ?? "";

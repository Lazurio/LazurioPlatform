import { builtWeb } from "./web-build" with { type: "macro" };

/** The Platform's web as built into this executable. web.ts loads this
 * module when a page is first asked for. */
export const web = builtWeb();

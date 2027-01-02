import type { MachineEntry } from "../folder/machine-binding";
import {
  screenNames,
  screenPagePath,
  stepNames,
  stepPagePath,
  stepPagePaths,
} from "../shell/screen-protocol";
import type { PageRoutes } from "./page";
import { webFilesPath } from "./web-build";

// The Platform's web (apps/web): the pages `<lazurio-screen>` frames in Chat
// and in Bots (F36's addenda of 2026-12-26 and 2026-12-29) and the files they load. Only a hosted
// Launchpad serves them, through its inner listener and after the gateway's
// admission (server.ts); the Launchpad's own page has none of it.

/** The pages of the web behind the gateway: the screens and their steps. */
export const webPagePaths: readonly string[] = [
  ...screenNames.map(screenPagePath),
  ...stepPagePaths,
];

/** Whose pictures a screen shows besides its own: Apps those of the
 * templates, Settings those of the Organizations, which GitHub redirects. */
const pictures: Readonly<Record<string, readonly string[]>> = {
  [screenPagePath("apps")]: ["https://raw.githubusercontent.com"],
  [screenPagePath("settings")]: [
    "https://github.com",
    "https://avatars.githubusercontent.com",
  ],
};

/** The headers of a screen's page behind the gateway: only the Environment's
 * own Chat and Bots may frame it, a list narrower than Nová karta's, and nobody a step
 * page, which may itself show the Environment browser (`browserOrigin`) for a
 * sign-in that runs there. The page runs and loads nothing but the
 * Launchpad's own. Styles may stand in the page, as its components place some
 * there, and a picture may be one it made itself from a file's bytes
 * (`blob:`). Two screens also show some of GitHub's (`pictures`). */
export function screenPageHeaders(
  entry: Pick<MachineEntry, "t3codeOrigin" | "mausbotOrigin">,
  pathname: string,
  browserOrigin: string | null = null,
): Readonly<Record<string, string>> {
  const step = stepPagePaths.includes(pathname);
  const hosts = [entry.t3codeOrigin, entry.mausbotOrigin].filter(
    (origin) => origin !== undefined,
  );
  return Object.freeze({
    "Content-Security-Policy": [
      "default-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      ["img-src 'self' blob: data:", ...(pictures[pathname] ?? [])].join(" "),
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
      ...(step && browserOrigin !== null ? [`frame-src ${browserOrigin}`] : []),
      `frame-ancestors ${step ? "'none'" : hosts.join(" ")}`,
    ].join("; "),
    "X-Content-Type-Options": "nosniff",
  });
}

const built = async () => (await import("./web-bundle")).web;

const contentTypes: Readonly<Record<string, string>> = {
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  txt: "text/plain; charset=utf-8",
};

const page = async () =>
  new Response((await built()).page, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });

export const webRoutes: PageRoutes = {
  ...Object.fromEntries(
    [...screenNames.map(screenPagePath), ...stepNames.map(stepPagePath)].map(
      (path) => [path, page],
    ),
  ),
  // Each name carries a hash of the file's content, so a browser keeps it.
  [`${webFilesPath}:file`]: async ({ params: { file = "" } }) => {
    const { files } = await built();
    if (!Object.hasOwn(files, file))
      return new Response("not-found", { status: 404 });
    return new Response(files[file], {
      headers: {
        "Cache-Control": "public, max-age=31536000, immutable",
        "Content-Type":
          contentTypes[file.slice(file.lastIndexOf(".") + 1)] ??
          "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
};

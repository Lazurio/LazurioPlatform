import type { WebBuild } from "../../apps/web/build";

/** Where the Launchpad serves the files of the web beside its pages. */
export const webFilesPath = "/.lazurio/web/";

// The Platform's web (apps/web) built by the same Bun when web-bundle.ts is
// bundled: a macro (imported with `{ type: "macro" }`), like the shell's
// script (src/shell/bundle.ts), so the compiled executable carries the pages
// and their files as strings and needs neither the package's dependencies nor
// a build of its own. A source run builds them when a page is first asked for.
export function builtWeb(): WebBuild {
  const result = Bun.spawnSync(
    [process.execPath, `${import.meta.dir}/../../apps/web/build.ts`],
    {
      stdout: "pipe",
      stderr: "pipe",
      env: { PATH: process.env.PATH ?? "" },
    },
  );
  if (!result.success)
    throw new Error(`The web did not build: ${result.stderr}`);
  return JSON.parse(result.stdout.toString());
}

import { lstat, readFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";
import type { ToolsEnvironment } from "../tools/overview";
import { userUnitDirectory } from "../update/user-unit-directory";

/** T3 Code's unit: its launcher's, which Machines installs and owns
 * (decision F29). */
export const t3codeUnit = "t3code.service";

/** Use only the installed Chat unit (F29). Its T3CODE_HOME and the
 * runtime it starts must agree before the CLI can use that directory. Older
 * installations without this unit keep the original default. */
export async function chatServiceBaseDir(
  home: string,
  environment: ToolsEnvironment,
): Promise<string | undefined> {
  const standard = join(home, ".t3");
  if (environment.platform !== "linux") return standard;
  const units = userUnitDirectory({
    HOME: home,
    XDG_CONFIG_HOME: environment.xdg?.XDG_CONFIG_HOME,
  });
  if (!units) return undefined;
  const unit = join(units, t3codeUnit);
  const info = await lstat(unit).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  if (!info) return standard;
  if (!info.isFile() || info.size > 64 * 1024) return undefined;

  const text = await readFile(unit, "utf8");
  const homes = [...text.matchAll(/^Environment=T3CODE_HOME=(.*)$/gm)];
  const starts = [...text.matchAll(/^ExecStart=(.*)$/gm)];
  if (homes.length !== 1 || starts.length !== 1) return undefined;

  // Match the launcher's unit format. Like T3's systemdUnsafeValue,
  // reject quotes, backslashes and control characters in the executable.
  const runtime =
    /^("?)([^"]+)\/runtime\/versions\/[\w.+-]+\/t3\1 __service-launcher$/.exec(
      starts[0]?.[1] ?? "",
    );
  const encoded = runtime?.[2];
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the installer rejects these characters
  if (!encoded || /[\x00-\x1f\x7f"'\\]/.test(encoded)) return undefined;
  const quote = /\s/.test(encoded) ? '"' : "";
  const base = encoded.replaceAll("%%", "%");
  if (
    runtime?.[1] !== quote ||
    homes[0]?.[1] !== `${quote}${encoded}${quote}` ||
    base.replaceAll("%", "%%") !== encoded
  )
    return undefined;
  return dirname(base) === home && normalize(base) === base ? base : undefined;
}

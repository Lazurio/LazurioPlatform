import { isAbsolute, join } from "node:path";

/** Where user units live: `${XDG_CONFIG_HOME:-~/.config}/systemd/user`. */
export function userUnitDirectory(
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const config =
    env.XDG_CONFIG_HOME && isAbsolute(env.XDG_CONFIG_HOME)
      ? env.XDG_CONFIG_HOME
      : env.HOME && isAbsolute(env.HOME)
        ? join(env.HOME, ".config")
        : undefined;
  return config === undefined ? undefined : join(config, "systemd", "user");
}

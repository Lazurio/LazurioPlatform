import { deviceAgentKit } from "../../src/folder/device-agent";

// J7 runs the actual examples, including those embedded in a sentence. Fill
// the whole kit first: the refresh command uses the alias twice.
export function kitExamples(alias: string, root: string) {
  const files = (["cs", "en"] as const).map((locale) =>
    deviceAgentKit(locale)["AGENTS.md"].replace(/ALIAS|KOREN/g, (word) =>
      word === "ALIAS" ? alias : root,
    ),
  );
  const lines = new Set(
    files.flatMap((file) =>
      [...file.matchAll(/ssh -n [^ ]+ "([^"]*)"/g)].map((match) => match[0]),
    ),
  );
  const commands = [...lines]
    .filter((line) => /\blazurio /.test(line))
    .map((line) => {
      const name = line.match(
        /lazurio (?:device (?:context|resume|read \d+ \d+|kit --alias [\w.-]+ --file)|integrations list --json)(?=;|")/,
      )?.[0];
      if (!name || !line.startsWith(`ssh -n ${alias} "`))
        throw new Error("Unrecognized Lazurio command in the device kit");
      return { name, line };
    });
  return { files, commands };
}

// Only a path printed by device kit --file may be passed to sha256sum.
export function kitFilePath(stdout: string, home: string) {
  const base = `${home}/.local/share/lazurio/device-kit/`;
  if (
    !stdout.startsWith(base) ||
    !/^k-[a-zA-Z0-9_-]+\/AGENTS\.md\n$/.test(stdout.slice(base.length))
  )
    throw new Error("Expected one generated device kit path");
  return stdout.slice(0, -1);
}

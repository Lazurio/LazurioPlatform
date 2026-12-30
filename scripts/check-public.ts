import { lstat, readFile } from "node:fs/promises";
import { relative, resolve } from "node:path";

// Narrow publication guard, not a general secret scanner. Never print matching content.
export function forbiddenPath(path: string): boolean {
  return (
    /(^|\/)(\.env(?:\..*)?|id_(rsa|ed25519)|private|secrets|personalspace)(\/|$)/i.test(
      path,
    ) ||
    /\.(pem|p12|pfx|key)$/i.test(path) ||
    /^(dist|node_modules)\//.test(path)
  );
}
export function recognizableCredential(contents: string): boolean {
  return (
    /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/.test(contents) ||
    /\bgh[pousr]_[A-Za-z0-9]{36,}\b/.test(contents) ||
    /\bgithub_pat_[A-Za-z0-9_]{60,}\b/.test(contents)
  );
}

if (import.meta.main) {
  const listing = Bun.spawnSync(
    ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"],
    { stdout: "pipe", stderr: "pipe" },
  );
  if (listing.exitCode !== 0)
    throw new Error("Cannot inspect repository publication inputs");
  const files = [
    ...new Set(
      new TextDecoder().decode(listing.stdout).split("\0").filter(Boolean),
    ),
  ];
  // The index is the next commit input; a safe unstaged edit must not hide its bytes.
  const stagedListing = Bun.spawnSync(["git", "ls-files", "--stage", "-z"], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (stagedListing.exitCode !== 0)
    throw new Error("Cannot inspect index inputs");
  const staged = new Map<string, string>();
  for (const entry of new TextDecoder()
    .decode(stagedListing.stdout)
    .split("\0")
    .filter(Boolean)) {
    const separator = entry.indexOf("\t");
    if (separator < 0) throw new Error("Invalid index metadata");
    const metadata = entry.slice(0, separator).split(" ");
    if (metadata[2] !== "0") throw new Error("Unmerged index input");
    staged.set(entry.slice(separator + 1), metadata[0] ?? "");
  }
  const failures: string[] = [];
  for (const path of files) {
    if (forbiddenPath(path)) {
      failures.push(`Forbidden publication path: ${path}`);
      continue;
    }
    if (relative(process.cwd(), resolve(path)).startsWith("..")) {
      failures.push("Path outside repository");
      continue;
    }
    if (!(await lstat(path)).isFile()) {
      failures.push(`Non-regular publication input: ${path}`);
      continue;
    }
    const inputs = [
      { label: "worktree", contents: await readFile(path, "utf8") },
    ];
    if (staged.has(path)) {
      if (!["100644", "100755"].includes(staged.get(path) ?? "")) {
        failures.push(`Non-regular index input: ${path}`);
        continue;
      }
      const blob = Bun.spawnSync(["git", "show", `:${path}`], {
        stdout: "pipe",
        stderr: "pipe",
      });
      if (blob.exitCode !== 0) throw new Error("Cannot read index input");
      inputs.push({
        label: "index",
        contents: new TextDecoder().decode(blob.stdout),
      });
    }
    for (const { label, contents } of inputs) {
      if (recognizableCredential(contents))
        failures.push(`Credential pattern in ${label}: ${path}`);
    }
  }
  if (failures.length) {
    console.error(failures.join("\n"));
    process.exitCode = 1;
  } else console.log(`PASS: narrow publication guard (${files.length} files)`);
}

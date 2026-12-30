import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, rename, rm } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { expectedLegacyProjection } from "./legacy-projection";
import { organizationDocumentFiles } from "./read-documents";
import { observedRootGeneration, type RootGeneration } from "./root-generation";
import {
  executionAdmission,
  executionAdmissionVariants,
  organizationRootStates,
  resolveOrganizationRoot,
} from "./root-resolution";
import {
  type RootFinding,
  rootFindings,
  unreadableRoot,
} from "./root-standard";

const running: readonly string[] =
  executionAdmissionVariants[executionAdmission];
const notRunning = organizationRootStates.filter(
  (state) => !running.includes(state),
);

/** `lazurio organization check` (LazurioPlatform#1094): the state of an
 * Organization root exactly as every Lazurio reader resolves it, and the
 * one supported way to bring its projection digest in line after an edit.
 *
 * On 2026-11-18 text changes to client roots edited `company.gen3.json` and
 * the same text inside `lazurio.organization.json` without recomputing
 * `compatibility.legacy_projection.sha256`. Every reader then resolved those
 * roots as `conflict` (`canonical_projection_hash_invalid`), the catalog lost
 * their names and the Launchpad sent long-working Environments back to
 * Začínáme. Nothing in Lazurio could tell the agent that made the change.
 * This command can: it uses the reader's own resolution and generator
 * (`resolveOrganizationRoot`, `expectedLegacyProjection`), never a second
 * implementation, so a root it calls fine is one the Launchpad runs.
 * Since LZD-0041 phase A this Platform only reports a stale digest; the
 * command stays the bridge for readers that still decide by it (Lazurio up
 * to 0.1.23, the Root's Core) until phase C1.
 *
 * `--write` changes one value only: the declared digest, byte for byte in
 * place, and only where the canonical manifest is otherwise valid and the
 * digest is the one thing wrong. A projection that still does not match
 * (`normalized_semantics_conflict`) stays a conflict for a person to resolve:
 * the digest never papers over diverging documents.
 *
 * A GEN4 root and the template (`rootGeneration`) have no projection, so
 * nothing is written there: they are checked against
 * docs/organization-root-standard.md (`rootFindings`), read-only, and the
 * exit code follows the findings. A GEN3 root gets the answer it always had. */
export const checkHelp = `organization check [<Organization directory>] [--write] [--json]
  The state of an Organization root as Lazurio resolves it for every reader
  (catalog, Launchpad, content install, Composio): ${running.join(", ")}
  (run), or ${notRunning.join(", ")} (do not run),
  with the issues found. Run it in the root after editing lazurio.organization.json,
  company.gen3.json or modules.manifest.json, and in the root's CI. The
  issue canonical_projection_hash_invalid means the canonical manifest
  changed but compatibility.legacy_projection.sha256 was not recomputed.
  This Lazurio still runs such a root; Lazurio up to 0.1.23 and the Core
  resolve it as conflict. --write replaces that one value with the digest Lazurio
  computes, nothing else, keeping the file's permissions, and checks again;
  it writes nothing where the digest cannot be computed, where it is right
  or where it is not the only problem. The directory defaults to the
  current one. Exit status: 0 runs, 1 does not run, 2 usage.
  A GEN4 root (its root_repository.locator ends in _GEN4) and a template are
  checked against the Organization Root Standard instead, read-only and
  without --write: both manifests, active slots without a repository, slots of
  an undeclared Team, GEN3 residue, CLAUDE.md, the skills and
  the size of AGENTS.md, and in GitHub Actions the repository's identity.
  Each finding has a severity, code, path, JSON Pointer where it has one and
  a reason (findings in --json). A valid template passes and never runs. Exit
  status there: 0 no error (warnings alone pass), 1 an error, 2 usage.`;

export class CheckUsageError extends Error {}

export type OrganizationCheckAnswer = Readonly<{
  kind: "organization-check";
  directory: string;
  /** The root's resolved state, or null when no documents were observed. */
  state: string | null;
  executable: boolean;
  issues: readonly string[];
  /** What the Organization Root Standard finds in a GEN4 root or a template,
   * and in a directory whose generation cannot be told; absent for a GEN3
   * root, which the standard's checks do not judge. */
  findings?: readonly RootFinding[];
  /** The digest Lazurio computes from the canonical manifest, when it could. */
  expectedDigest?: string;
  /** The digest the canonical manifest declares, when it declares one. */
  declaredDigest?: string;
  /** What `--write` did: rewrote the digest, or why it left the file. */
  write?:
    | "digest-rewritten"
    | "nothing-to-write"
    | "digest-unknown"
    | "not-only-digest"
    | "digest-not-unique"
    | "manifest-not-regular"
    | "manifest-changed";
}>;

/** The expected and declared digests of a canonical manifest, when both can
 * be read. */
function digests(
  canonical: unknown,
  modules: unknown,
): { expected: string; declared: string } | null {
  try {
    const expected = expectedLegacyProjection(canonical, modules).hash;
    const declared = (
      canonical as { compatibility: { legacy_projection: { sha256: unknown } } }
    ).compatibility.legacy_projection.sha256;
    return typeof declared === "string" ? { expected, declared } : null;
  } catch {
    return null;
  }
}

type Env = Readonly<Record<string, string | undefined>>;

type Inspection = {
  /** Null where no manifest says it. */
  generation: RootGeneration | null;
  findings?: readonly RootFinding[];
  state: string | null;
  executable: boolean;
  issues: string[];
  expectedDigest?: string;
  declaredDigest?: string;
};

async function inspect(directory: string, env: Env): Promise<Inspection> {
  const root = await resolveOrganizationRoot(directory);
  if (root.kind !== "root-resolved")
    return {
      generation: null,
      state: null,
      executable: false,
      issues: [],
      findings: unreadableRoot,
    };
  const { documents } = root;
  const generation = observedRootGeneration(documents);
  if (generation !== "gen3")
    return {
      generation,
      state: root.state,
      executable:
        root.executable &&
        documents.canonical.kind === "present" &&
        documents.canonical.value.kind === "organization",
      issues: [...root.issues],
      findings: await rootFindings(directory, documents, env),
    };
  const pair =
    documents.canonical.kind === "present" &&
    documents.modules.kind === "present"
      ? digests(documents.canonical.value, documents.modules.value)
      : null;
  return {
    generation,
    state: root.state as string,
    executable: root.executable,
    issues: [...root.issues],
    ...(pair === null
      ? {}
      : { expectedDigest: pair.expected, declaredDigest: pair.declared }),
  };
}

type RewriteOutcome =
  | "digest-rewritten"
  | "digest-not-unique"
  | "manifest-not-regular"
  | "manifest-changed";

/** The canonical manifest's bytes and identity, read without following a
 * link; null when it is not a regular file. */
async function readManifest(path: string) {
  const info = await lstat(path).catch(() => null);
  if (info === null || !info.isFile()) return null;
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.ino !== info.ino) return null;
    return { bytes: await handle.readFile(), mode: stat.mode & 0o7777, stat };
  } finally {
    await handle.close();
  }
}

/** Replaces the declared digest in the canonical manifest's text (Pablo's
 * review of #1095): exactly one occurrence of the declared value; the new
 * bytes go to a temporary file created exclusively under an unpredictable
 * name next to it, with the manifest's own permissions; the manifest must be
 * the same regular file with the same bytes just before the rename; the
 * temporary file is removed on any failure. The rest of the file keeps its
 * bytes. */
async function rewriteDigest(
  directory: string,
  declared: string,
  expected: string,
): Promise<RewriteOutcome> {
  const name = organizationDocumentFiles.canonical;
  const path = join(directory, name);
  const before = await readManifest(path);
  if (before === null) return "manifest-not-regular";
  const text = before.bytes.toString("utf8");
  const quoted = JSON.stringify(declared);
  const first = text.indexOf(quoted);
  if (first === -1 || text.indexOf(quoted, first + quoted.length) !== -1)
    return "digest-not-unique";
  const next =
    text.slice(0, first) +
    JSON.stringify(expected) +
    text.slice(first + quoted.length);
  const temporary = join(
    directory,
    `.${name}.tmp-${randomBytes(8).toString("hex")}`,
  );
  const file = await open(
    temporary,
    constants.O_WRONLY |
      constants.O_CREAT |
      constants.O_EXCL |
      constants.O_NOFOLLOW,
    0o600,
  );
  try {
    try {
      await file.writeFile(next, "utf8");
      // The umask never widens or narrows what the manifest had.
      await file.chmod(before.mode);
      await file.sync();
    } finally {
      await file.close();
    }
    const now = await readManifest(path);
    if (
      now === null ||
      now.stat.ino !== before.stat.ino ||
      now.stat.dev !== before.stat.dev ||
      !now.bytes.equals(before.bytes)
    ) {
      await rm(temporary, { force: true });
      return "manifest-changed";
    }
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
  return "digest-rewritten";
}

export async function runOrganizationCheck(
  directory: string,
  write: boolean,
  env: Env = process.env,
): Promise<OrganizationCheckAnswer> {
  let found = await inspect(directory, env);
  if (write && found.generation === "gen4")
    throw new CheckUsageError(
      "--write rewrites the digest of the GEN3 projection. This root is GEN4 or a template and has none; nothing was written. Run the command without --write.",
    );
  let outcome: OrganizationCheckAnswer["write"];
  if (write) {
    // Since LZD-0041 phase A a stale digest no longer makes the root
    // `conflict`; the digest is rewritten when it is the only issue.
    const onlyDigest =
      found.issues.length === 1 &&
      found.issues[0] === "canonical_projection_hash_invalid";
    if (
      found.expectedDigest === undefined ||
      found.declaredDigest === undefined
    )
      outcome = "digest-unknown";
    else if (found.expectedDigest === found.declaredDigest)
      outcome = "nothing-to-write";
    else if (!onlyDigest) outcome = "not-only-digest";
    else {
      outcome = await rewriteDigest(
        directory,
        found.declaredDigest,
        found.expectedDigest,
      );
      if (outcome === "digest-rewritten") found = await inspect(directory, env);
    }
  }
  const { generation: _generation, findings, ...rest } = found;
  return Object.freeze({
    kind: "organization-check" as const,
    directory,
    ...rest,
    issues: Object.freeze(found.issues),
    ...(findings === undefined ? {} : { findings: Object.freeze(findings) }),
    ...(outcome === undefined ? {} : { write: outcome }),
  });
}

const writeSentence: Record<
  NonNullable<OrganizationCheckAnswer["write"]>,
  string
> = {
  "digest-rewritten":
    "compatibility.legacy_projection.sha256 rewritten to the digest Lazurio computes.",
  "nothing-to-write": "The digest is right; nothing was written.",
  "digest-unknown":
    "Not written: the digest cannot be computed here, as the documents cannot be read or are invalid.",
  "manifest-not-regular":
    "Not written: lazurio.organization.json is not a regular file.",
  "manifest-changed":
    "Not written: lazurio.organization.json changed while it was rewritten. Run the command again.",
  "not-only-digest":
    "Not written: the digest is not the only problem. Resolve the other issues first.",
  "digest-not-unique":
    "Not written: the declared digest does not occur exactly once in lazurio.organization.json.",
};

const failed = (findings: readonly RootFinding[]) =>
  findings.some((finding) => finding.severity === "error");

/** The answer of a root the standard judges. */
function standardText(
  { directory, state, executable, write }: OrganizationCheckAnswer,
  findings: readonly RootFinding[],
): string {
  const count = (severity: RootFinding["severity"]) => {
    const found = findings.filter((each) => each.severity === severity).length;
    return `${found} ${severity}${found === 1 ? "" : "s"}`;
  };
  return [
    state === null
      ? `${directory}: no Organization documents could be read here.`
      : `${directory}: ${state}${executable ? " (runs)" : state === "current" ? " (a template, never runs)" : " (does not run)"}`,
    ...(state === "current" && !executable
      ? [
          "  Checked as a template (kind: template), which Lazurio never runs. The root of an Organization needs kind: organization.",
        ]
      : []),
    ...findings.map(
      ({ severity, code, path, pointer, message }) =>
        `  ${severity} ${code} ${path}${pointer === undefined ? "" : `#${pointer}`}: ${message}`,
    ),
    `  ${count("error")}, ${count("warning")}`,
    ...(write === undefined ? [] : [`  ${writeSentence[write]}`]),
  ].join("\n");
}

export function checkText(answer: OrganizationCheckAnswer): string {
  if (answer.findings !== undefined)
    return standardText(answer, answer.findings);
  const lines = [
    answer.state === null
      ? `${answer.directory}: no Organization documents could be read here.`
      : `${answer.directory}: ${answer.state}${answer.executable ? " (runs)" : " (does not run)"}`,
  ];
  for (const issue of answer.issues) lines.push(`  issue: ${issue}`);
  if (
    answer.issues.includes("canonical_projection_hash_invalid") &&
    answer.write === undefined
  )
    lines.push(
      answer.issues.length === 1
        ? `  The canonical manifest changed without its projection digest.${answer.executable ? " This Lazurio runs the root anyway; Lazurio up to 0.1.23 and the Core do not." : ""} Run: lazurio organization check --write`
        : "  The projection digest is stale as well. Resolve the other issues first; lazurio organization check --write rewrites the digest only when it is the only one.",
    );
  if (answer.write !== undefined)
    lines.push(`  ${writeSentence[answer.write]}`);
  return lines.join("\n");
}

export async function runOrganizationCheckCommand(
  args: readonly string[],
  cwd: string = process.cwd(),
  env: Env = process.env,
): Promise<{ code: number; text: string }> {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: args.slice(2) as string[],
      strict: true,
      allowPositionals: true,
      options: {
        write: { type: "boolean" },
        json: { type: "boolean" },
      },
    });
  } catch (error) {
    throw new CheckUsageError((error as Error).message);
  }
  if (parsed.positionals.length > 1)
    throw new CheckUsageError(
      "Usage: organization check [<Organization directory>] [--write] [--json]",
    );
  const given = parsed.positionals[0];
  const directory =
    given === undefined ? cwd : isAbsolute(given) ? given : resolve(cwd, given);
  const answer = await runOrganizationCheck(
    directory,
    parsed.values.write === true,
    env,
  );
  return {
    code: (
      answer.findings === undefined
        ? answer.executable
        : !failed(answer.findings)
    )
      ? 0
      : 1,
    text:
      parsed.values.json === true ? JSON.stringify(answer) : checkText(answer),
  };
}

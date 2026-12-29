// The workshop of decision 0242 (F77): what lies in it, and what its
// clean-up WOULD do. Pure rules; nothing here or in this folder deletes.

/** The workshop's folder in the Lazurio Folder. */
export const workshopName = "workshop";
/** Says that Lazurio created the workshop. Without it a folder of the same
 * name is somebody else's and is never read as a workshop. */
export const workshopMarker = ".lazurio-workshop.json";
/** What Lazurio wrote about a task: which Chat it was created from. */
export const taskRecord = ".lazurio-task.json";
export const workshopSchema = "lazurio.workshop.v1";
export const taskSchema = "lazurio.workshop-task.v1";

export const defaultIdleDays = 7;
const dayMs = 24 * 60 * 60 * 1000;

/** A task is one folder name: no separator, no leading dot, no climbing. */
export const isTaskName = (name: string) =>
  /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(name) && !name.endsWith(".lock");

/** Documents, pictures of work and videos that belong in the Organization's
 * storage. Outside a code checkout, one of these keeps its task. */
const documentExtensions: ReadonlySet<string> = new Set(
  "doc docx odt rtf pages pdf xls xlsx xlsm ods numbers csv ppt pptx odp key psd ai indd fig sketch dwg dxf mp4 mov avi mkv webm mp3 wav m4a eml msg".split(
    " ",
  ),
);
export function isDocument(name: string): boolean {
  const dot = name.lastIndexOf(".");
  return dot > 0 && documentExtensions.has(name.slice(dot + 1).toLowerCase());
}

/** One Git checkout found in a task. A null says Git or GitHub could not
 * answer, which is never read as "nothing there". */
export type CheckoutFacts = Readonly<{
  path: string;
  repository: string | null;
  branch: string | null;
  head: string | null;
  /** Changed and untracked files, ignored ones left out. */
  changed: number | null;
  /** Ignored files and folders that no installation or build makes again as
   * far as their names tell (`isRemade`): an `.env`, local data. */
  ignored: number | null;
  /** Commits no remote branch holds, and stashes of a clone of its own. */
  unpushed: number | null;
  /** Those of them that HEAD does not hold: a clone's other branches and its
   * stashes. A merged pull request says nothing about them. */
  besideHead: number | null;
  locked: boolean;
  /** A merged pull request whose head is exactly this commit. */
  mergedPullRequest: number | null;
}>;

/** Ignored folders that an installation, a build or a test run makes again. */
const remade: ReadonlySet<string> = new Set(
  "node_modules dist build out .cache .turbo .next .nuxt .astro .svelte-kit .vite .parcel-cache .wrangler .pnpm-store coverage .nyc_output test-results playwright-report __pycache__ .pytest_cache .mypy_cache .ruff_cache .venv venv target .gradle .DS_Store".split(
    " ",
  ),
);
export const isRemade = (path: string) =>
  remade.has(path.replace(/\/$/, "").split("/").at(-1) ?? "") ||
  path.endsWith(".tsbuildinfo");

export type TaskFacts = Readonly<{
  /** The newest change of a file or of a checkout's own Git records. */
  lastChange: number;
  /** What deleting the folder frees; files linked elsewhere are left out. */
  bytes: number;
  checkouts: readonly CheckoutFacts[];
  /** Documents outside every checkout: how many. */
  documents: number;
  /** Other files outside every checkout, Lazurio's record left out. */
  looseFiles: number;
  processes: readonly string[];
  /** Units, timers and cron entries that name a path in the task. */
  references: readonly string[];
  /** A unit, their folder or the crontab could not be read, so a reference
   * may be missing above. */
  referencesUnread: boolean;
  /** The Chats that asked for the task's copies: one is at work, or could
   * not be asked. Their turns count in `lastChange`. */
  chat: "running" | "unknown" | "resting" | "none";
  /** Another file system is mounted inside. */
  mounted: boolean;
  /** Something could not be read. */
  unread: boolean;
}>;

export const keepReasons = [
  "mounted",
  "unread",
  "git-unknown",
  "chat",
  "chat-unknown",
  "process",
  "reference",
  "reference-unknown",
  "locked",
  "documents",
  "recent",
] as const;
export type KeepReason = (typeof keepReasons)[number];

export type Verdict =
  | Readonly<{ kind: "keep"; reasons: readonly KeepReason[] }>
  | Readonly<{
      kind: "would-delete";
      why: "merged" | "idle";
      /** What nobody could bring back. */
      lost: Readonly<{
        changed: number;
        ignored: number;
        unpushed: number;
        looseFiles: number;
      }>;
    }>;

const sum = (values: readonly (number | null)[]) =>
  values.reduce<number>((total, value) => total + (value ?? 0), 0);

/** Every reason to keep is named, not only the first one. */
export function verdictOf(
  facts: TaskFacts,
  now: number,
  idleDays = defaultIdleDays,
): Verdict {
  const { checkouts } = facts;
  const reasons = new Set<KeepReason>();
  if (facts.mounted) reasons.add("mounted");
  if (facts.unread) reasons.add("unread");
  if (
    checkouts.some(
      (one) =>
        one.head === null ||
        one.changed === null ||
        one.ignored === null ||
        one.unpushed === null ||
        one.besideHead === null,
    )
  )
    reasons.add("git-unknown");
  if (facts.chat === "running") reasons.add("chat");
  if (facts.chat === "unknown") reasons.add("chat-unknown");
  if (facts.processes.length > 0) reasons.add("process");
  if (facts.references.length > 0) reasons.add("reference");
  if (facts.referencesUnread) reasons.add("reference-unknown");
  if (checkouts.some((one) => one.locked)) reasons.add("locked");
  if (facts.documents > 0) reasons.add("documents");
  const merged =
    checkouts.length > 0 &&
    facts.looseFiles === 0 &&
    checkouts.every(
      (one) =>
        one.mergedPullRequest !== null &&
        one.changed === 0 &&
        one.ignored === 0 &&
        one.besideHead === 0,
    );
  // A time in the future is a clock that moved: not idle.
  if (!merged && now - facts.lastChange < idleDays * dayMs)
    reasons.add("recent");
  if (reasons.size > 0)
    return {
      kind: "keep",
      reasons: keepReasons.filter((reason) => reasons.has(reason)),
    };
  return {
    kind: "would-delete",
    why: merged ? "merged" : "idle",
    lost: {
      changed: sum(checkouts.map((one) => one.changed)),
      ignored: sum(checkouts.map((one) => one.ignored)),
      // The commits of a merged pull request are on GitHub, a clone's other
      // branches and stashes are not.
      unpushed: sum(
        checkouts.map((one) =>
          one.mergedPullRequest === null ? one.unpushed : one.besideHead,
        ),
      ),
      looseFiles: facts.looseFiles,
    },
  };
}

/** `<owner>/<name>` of a github.com remote, lower case for comparison. */
export function githubRepository(url: string): string | null {
  const match =
    /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([A-Za-z0-9-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(
      url.trim(),
    );
  return match === null ? null : (match[1] as string).toLowerCase();
}

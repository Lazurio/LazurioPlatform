import type { MessageKey } from "./messages";
import type {
  ReleaseCandidate,
  ReleaseMove,
  ReleaseView,
} from "./module-release";
import { fill } from "./update-view";

type Copy = Readonly<Record<MessageKey, string>>;

// Release from Apps (decision 0249 point 7; the prototype Matěj approved on
// 2026-12-06): the dialog of a tile's "Povolit vydání" or "Požádat o
// vydání". It lists the commits of `main` above the release branch, newest
// first, and offers only those with green checks. Allowing one asks the
// Launchpad to move the release branch to exactly that commit; afterwards it
// says only that the release is allowed and its deployment not confirmed,
// since nothing here sees what the Application runs. A request opens a new
// GitHub issue in the Module's repository, filled in, under the person's own
// account. Whether a version changes data nobody here knows, and it says so.
// Every value is drawn with textContent.

export type ReleaseTarget = Readonly<{
  /** The Organization's route key and the Module's id. */
  organization: string;
  module: string;
  /** The Application's display name. */
  name: string;
  action: "release" | "request";
}>;

const element = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text?: string,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const short = (sha: string) => sha.slice(0, 8);

/** The commits a release of `selected` brings, oldest first: the line from
 * just above the release branch up to it. */
export function releaseChanges(
  candidates: readonly ReleaseCandidate[],
  selected: string,
): readonly ReleaseCandidate[] {
  const at = candidates.findIndex((candidate) => candidate.sha === selected);
  return at < 0 ? [] : candidates.slice(at).reverse();
}

/** The address of a new issue in the Module's repository, filled in. */
export function releaseRequestUrl(
  repository: string,
  title: string,
  body: string,
): string {
  const query = new URLSearchParams({ title, body });
  return `https://github.com/${repository}/issues/new?${query.toString()}`;
}

export function createReleaseDialog(
  options: Readonly<{
    copy: () => Copy;
    locale: () => "cs" | "en";
    get: (path: string) => Promise<{ value: unknown; ok: boolean }>;
    post: (
      path: string,
      body: unknown,
    ) => Promise<{ value: unknown; ok: boolean }>;
    /** Opens an address of GitHub in a new tab. */
    openExternal: (url: string) => void;
  }>,
) {
  const find = <T extends HTMLElement>(selector: string): T => {
    const node = document.querySelector<T>(selector);
    if (!node) throw new Error("Missing release dialog");
    return node;
  };
  const dialog = find<HTMLDialogElement>("#release-dialog");
  const title = find<HTMLElement>("#release-dialog-title");
  const body = find<HTMLElement>("#release-dialog-body");
  const status = find<HTMLElement>("#release-dialog-status");
  const cancel = find<HTMLButtonElement>("#release-dialog-cancel");
  const ok = find<HTMLButtonElement>("#release-dialog-ok");
  find<HTMLButtonElement>("#release-dialog-close").addEventListener(
    "click",
    () => dialog.close(),
  );
  cancel.addEventListener("click", () => dialog.close());

  let target: ReleaseTarget | null = null;
  let view: Extract<ReleaseView, { kind: "release-candidates" }> | null = null;
  let selected: string | null = null;
  let action: (() => void) | null = null;
  let busy = false;
  // Each showing has its number: an answer of a closed one changes nothing.
  let showing = 0;
  let opener: HTMLElement | null = null;

  ok.addEventListener("click", () => {
    if (!busy) action?.();
  });
  dialog.addEventListener("close", () => {
    showing += 1;
    opener?.focus({ preventScroll: true });
    opener = null;
  });

  const path = (suffix = "") =>
    target === null
      ? ""
      : `/api/organizations/${encodeURIComponent(target.organization)}/modules/${encodeURIComponent(target.module)}/release${suffix}`;

  const when = (iso: string | null) => {
    if (iso === null) return "";
    const date = new Date(iso);
    return Number.isNaN(date.getTime())
      ? ""
      : new Intl.DateTimeFormat(options.locale(), {
          day: "numeric",
          month: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }).format(date);
  };

  const say = (text: string, tone: "warning" | null = null) => {
    status.textContent = text;
    if (tone === null) delete status.dataset.tone;
    else status.dataset.tone = tone;
  };

  // Without an action the dialog only closes: "Zavřít" instead of "Zrušit".
  const foot = (label: string | null, run: (() => void) | null) => {
    const copy = options.copy();
    cancel.textContent = label === null ? copy.toolsClose : copy.releaseCancel;
    ok.hidden = label === null;
    ok.textContent = label ?? "";
    ok.disabled = false;
    action = run;
  };

  const paragraph = (text: string, className = "") =>
    element("p", className, text);

  /** A sentence with an exact commit set in code. */
  const withSha = (template: string, values: Record<string, string>) => {
    const node = element("p");
    const [before, after] = template.split("{sha}");
    node.append(
      fill(before ?? "", values),
      element("code", "", short(values.sha ?? "")),
      fill(after ?? "", values),
    );
    return node;
  };

  function draw(notice: string | null) {
    const copy = options.copy();
    body.replaceChildren();
    if (target === null || view === null) return;
    const current = view;
    const label = { name: target.name, branch: current.branch };
    body.append(
      withSha(copy.releaseLast, {
        sha: current.base.sha,
        date: when(current.base.date),
      }),
    );
    if (notice !== null) {
      const callout = element("div", "callout");
      callout.dataset.kind = "warning";
      callout.append(paragraph(notice));
      body.append(callout);
    }
    const offered = current.candidates.filter(
      (candidate) => candidate.checks === "green",
    );
    if (current.line === "diverged") {
      body.append(paragraph(fill(copy.releaseDiverged, label)));
      foot(null, null);
      return;
    }
    if (offered.length === 0) {
      body.append(paragraph(copy.releaseNothing));
      foot(null, null);
      return;
    }
    if (selected === null || !offered.some((c) => c.sha === selected))
      selected = offered[0]?.sha ?? null;
    body.append(
      paragraph(
        fill(
          target.action === "release"
            ? copy.releaseIntro
            : copy.releaseRequestIntro,
          label,
        ),
      ),
    );
    const list = element("fieldset", "release-options");
    list.append(element("legend", "", copy.releaseVersions));
    const changesList = element("ul", "release-changes");
    const changes = () => {
      changesList.replaceChildren(
        ...releaseChanges(current.candidates, selected ?? "").map((commit) =>
          element("li", "", commit.title),
        ),
      );
    };
    for (const candidate of current.candidates) {
      const row = element("label", "release-option");
      const input = element("input");
      input.type = "radio";
      input.name = "release-version";
      input.value = candidate.sha;
      input.disabled = candidate.checks !== "green";
      input.checked = candidate.sha === selected;
      input.addEventListener("change", () => {
        selected = candidate.sha;
        changes();
      });
      const meta = element(
        "span",
        "release-option-meta",
        [
          when(candidate.date),
          candidate.checks === "green"
            ? copy.releaseChecksGreen
            : candidate.checks === "pending"
              ? copy.releaseChecksPending
              : copy.releaseChecksFailed,
        ]
          .filter(Boolean)
          .join(" · "),
      );
      if (candidate.checks !== "green") meta.dataset.tone = candidate.checks;
      row.append(
        input,
        element("span", "release-sha", short(candidate.sha)),
        element("span", "release-option-text", candidate.title),
        meta,
      );
      list.append(row);
    }
    body.append(
      list,
      element("h3", "release-head", copy.releaseChanges),
      changesList,
      paragraph(
        [
          copy.releaseStop,
          current.writer ? copy.releaseBackup : "",
          copy.releaseDataUnknown,
        ]
          .filter(Boolean)
          .join(" "),
        "release-impact",
      ),
    );
    changes();
    if (target.action === "release") {
      foot(copy.releaseAllow, () => void allow());
      return;
    }
    const field = element("label", "release-reason");
    field.append(element("span", "", copy.releaseReason));
    const reason = element("textarea");
    reason.rows = 3;
    field.append(reason);
    body.append(field);
    foot(copy.releaseOpenRequest, () => {
      if (target === null || selected === null) return;
      const commit = current.candidates.find((c) => c.sha === selected);
      const values = {
        name: target.name,
        sha: short(selected),
        commit: `https://github.com/${current.repository}/commit/${selected}`,
        checks: commit?.checksUrl ?? "",
        last: short(current.base.sha),
        reason: reason.value.trim() || copy.releaseReasonEmpty,
      };
      options.openExternal(
        releaseRequestUrl(
          current.repository,
          fill(copy.releaseIssueTitle, values),
          fill(copy.releaseIssueBody, values),
        ),
      );
      dialog.close();
    });
  }

  async function load(notice: string | null) {
    const copy = options.copy();
    const mine = showing;
    view = null;
    body.replaceChildren(paragraph(copy.releaseLoading));
    foot(null, null);
    let answer: ReleaseView | null = null;
    try {
      const { value, ok: answered } = await options.get(path("/candidates"));
      answer = answered ? (value as ReleaseView) : null;
    } catch {
      answer = null;
    }
    if (mine !== showing) return;
    if (answer === null || answer.kind !== "release-candidates") {
      body.replaceChildren(paragraph(copy.releaseUnavailable));
      return;
    }
    view = answer;
    draw(notice);
  }

  async function allow() {
    const copy = options.copy();
    if (view === null || selected === null || target === null) return;
    const mine = showing;
    const branch = view.branch;
    busy = true;
    ok.disabled = true;
    ok.textContent = copy.releaseAllowing;
    say("");
    let answer: ReleaseMove | null = null;
    try {
      const { value } = await options.post(path(), {
        from: view.base.sha,
        to: selected,
      });
      answer = value as ReleaseMove;
    } catch {
      answer = null;
    }
    busy = false;
    if (mine !== showing) return;
    if (answer?.kind === "release-allowed") {
      body.replaceChildren();
      const done = element("div", "callout");
      done.append(paragraph(copy.releaseDone));
      body.append(done, withSha(copy.releaseDoneText, { sha: answer.sha }));
      foot(null, null);
      return;
    }
    const reason =
      answer?.kind === "release-refused" ? answer.reason : "failed";
    if (reason === "moved" || reason === "not-offered") {
      await load(
        reason === "moved" ? copy.releaseMoved : copy.releaseNotOffered,
      );
      return;
    }
    ok.disabled = false;
    ok.textContent = copy.releaseAllow;
    say(
      reason === "refused"
        ? fill(copy.releaseRefused, { branch })
        : copy.releaseFailed,
      "warning",
    );
  }

  return {
    /** Opens the dialog for one Module's tile, the focus going back to
     * `from`. */
    open(next: ReleaseTarget, from: HTMLElement | null) {
      const copy = options.copy();
      showing += 1;
      target = next;
      selected = null;
      opener = from;
      title.textContent = fill(
        next.action === "release"
          ? copy.releaseTitle
          : copy.releaseRequestTitle,
        { name: next.name },
      );
      say("");
      if (!dialog.open) dialog.showModal();
      title.focus({ preventScroll: true });
      void load(null);
    },
  };
}

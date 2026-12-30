import type { MessageKey } from "./messages";
import { parseOwnInstructionsView } from "./own-instructions-view";

// Settings → Komunikace agentů → „Zprávy lidem“ (root decision 0233's
// addendum of 2026-12-24): one switch above the own instructions. On, also
// where nothing was ever saved: agents show the person a message to people
// and wait. Turning it off is the person's standing consent to messages and
// to nothing else. It is given only here: the command line only reads it.
//
// The switch saves at once, `POST /api/message-approval/update`, and shows
// what is saved, never what was only asked for. It is in the page only where
// the Environment has own instructions.

type Copy = Readonly<Record<MessageKey, string>>;

/** What `POST /api/profile` says of the approval: whether it is on, or null
 * where the Environment has none, and then nothing is drawn. */
export function parseMessageApproval(value: unknown): boolean | null {
  if (typeof value !== "object" || value === null) return null;
  const { allowed, messageApproval } = value as Readonly<
    Record<string, unknown>
  >;
  return allowed === true && typeof messageApproval === "boolean"
    ? messageApproval
    : null;
}

/** Whether the person turned it off and agents still wait for approval,
 * because the person's text does not fit into AGENTS.md. */
export const messageApprovalHeld = (value: unknown): boolean =>
  parseMessageApproval(value) === false &&
  (value as Readonly<Record<string, unknown>>).messageApprovalHeld === true;

/** What a change of the switch answered, as the card says it. */
export function messageApprovalOutcome(
  ok: boolean,
  value: unknown,
  copy: Copy,
): Readonly<{ saved: boolean; notice: string }> {
  const answer =
    typeof value === "object" && value !== null
      ? (value as Readonly<Record<string, unknown>>)
      : {};
  if (ok && (answer.kind === "updated" || answer.kind === "unchanged"))
    return { saved: true, notice: copy.approvalSaved };
  return {
    saved: false,
    notice:
      answer.reason === "own-instructions-unavailable"
        ? copy.ownUnavailable
        : answer.reason === "voice-context-too-large"
          ? copy.approvalContextLarge
          : copy.approvalFailed,
  };
}

export function messageApprovalPanel(options: {
  /** The section the card stands in, after what is already there. */
  host: () => HTMLElement;
  post: (
    path: string,
    body: unknown,
  ) => Promise<{ ok: boolean; value: unknown }>;
  copy: () => Copy;
  changed: () => Promise<void>;
}) {
  const make = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className = "",
    id = "",
  ): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (id) node.id = id;
    return node;
  };
  const group = make("section", "group", "message-approval");
  group.setAttribute("aria-labelledby", "message-approval-heading");
  const head = make("div", "group-head");
  const title = make("h2", "", "message-approval-heading");
  head.append(title);
  const card = make("div", "card");
  const row = make("div", "row");
  const main = make("div", "row-main");
  const words = make("div", "row-copy");
  const label = make("p", "row-title", "message-approval-label");
  const hint = make("p", "row-desc", "message-approval-hint");
  const status = make("p", "row-status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  words.append(label, hint, status);
  const control = make("div", "row-control");
  const toggle = make("button", "switch", "message-approval-switch");
  toggle.type = "button";
  toggle.setAttribute("role", "switch");
  toggle.setAttribute("aria-labelledby", label.id);
  toggle.setAttribute("aria-describedby", hint.id);
  control.append(toggle);
  main.append(words, control);
  row.append(main);
  card.append(row);
  group.append(head, card);

  let revision: number | null = null;
  let required: boolean | null = null;
  let buddy = false;
  let held = false;
  let reads = 0;
  let mounted = false;
  let busy = false;
  let notice = "";

  function render() {
    if (required === null) {
      if (mounted) group.remove();
      mounted = false;
      return;
    }
    const copy = options.copy();
    title.textContent = copy.approvalTitle;
    label.textContent = copy.approvalLabel;
    const state = required
      ? copy.approvalOn
      : held
        ? copy.approvalHeld
        : copy.approvalOff;
    hint.textContent = buddy ? `${state} ${copy.approvalBuddy}` : state;
    toggle.setAttribute("aria-checked", String(required));
    // Kept focusable while it saves; a second press does nothing.
    toggle.setAttribute("aria-disabled", String(busy));
    if (status.textContent !== notice) status.textContent = notice;
    if (!mounted) {
      options.host().append(group);
      mounted = true;
    }
  }

  toggle.addEventListener("click", async () => {
    if (busy || required === null || revision === null) return;
    busy = true;
    notice = "";
    render();
    const wanted = !required;
    const before = reads;
    // Null while the change got no answer: it may be saved all the same.
    let said: string | null = null;
    try {
      const { ok, value } = await options.post("/api/message-approval/update", {
        expectedRevision: revision,
        required: wanted,
      });
      said = messageApprovalOutcome(ok, value, options.copy()).notice;
    } catch {}
    // Saved or refused, the switch shows what the Folder holds now. Only a
    // state read again is called the saved one.
    try {
      await options.changed();
    } catch {}
    const copy = options.copy();
    busy = false;
    notice =
      reads === before
        ? copy.approvalUnknown
        : (said ??
          (required === wanted ? copy.approvalSaved : copy.approvalFailed));
    render();
  });

  return {
    /** The profile as it was just read: its revision and the saved state. */
    load(profile: Readonly<{ revision: number; ownInstructions?: unknown }>) {
      reads += 1;
      revision = profile.revision;
      required = parseMessageApproval(profile.ownInstructions);
      held = messageApprovalHeld(profile.ownInstructions);
      // Named only where he has his folder.
      buddy =
        parseOwnInstructionsView(profile.ownInstructions)?.rolesAllowed ===
        true;
      notice = "";
      render();
    },
    /** The words again, in the page's language. */
    render,
  };
}

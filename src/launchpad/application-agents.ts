import { followSignIn } from "./integrations-view";
import type { MessageKey } from "./messages";

// A connection name, a gateway challenge and a finished OAuth redirect are
// all insufficient. Only the server can establish effective access.
export type AgentState =
  | "off"
  | "pending"
  | "on"
  | "expired"
  | "unknown"
  | "unsupported"
  | "blocked";
export type AgentAction = "read" | "begin" | "cancel" | "disconnect";

export function agentState(answer: unknown, origin: string): AgentState {
  if (!answer || typeof answer !== "object") return "unknown";
  const value = answer as Record<string, unknown>;
  if (value.origin !== origin) return "unknown";
  switch (value.state) {
    case "unsupported":
    case "blocked":
      return value.state;
    case "on":
      return value.isolated === true &&
        value.accountVerified === true &&
        (value.role === "user" || value.role === "admin") &&
        value.contextVerified === true
        ? "on"
        : "unknown";
    case "pending":
    case "off":
    case "expired":
      return value.isolated === true ? value.state : "unknown";
    default:
      return "unknown";
  }
}

type Post = (
  path: string,
  body: unknown,
) => Promise<{ value: unknown; ok: boolean }>;

// No persistent choice in the browser. A mutation is followed by a fresh
// observation even when its reply is lost. Never retry a write on timeout.
export function agentControl(input: {
  origin: string;
  name: string;
  supported: boolean;
  probe?: () => Promise<boolean>;
  interactive?: (value: boolean) => void;
  team: boolean;
  post: Post;
  copy: Readonly<Record<MessageKey, string>>;
}) {
  const { origin, name, team, copy } = input;
  const row = document.createElement("div");
  row.className = "tile-agents";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "tile-agents-toggle";
  button.setAttribute("role", "switch");
  button.setAttribute(
    "aria-label",
    copy.appAgentsFor.replace("{name}", () => name),
  );
  const track = document.createElement("span");
  track.className = "switch";
  track.setAttribute("aria-hidden", "true");
  button.append(copy.appAgents, track);
  const note = document.createElement("span");
  note.className = "tile-agents-note";
  note.setAttribute("role", "status");
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "ghost";
  row.append(button, note, retry);
  let state: AgentState = "unknown";
  let busy = false;
  let attempt: string | null = null;
  let signIn: { session: string; popup: Window } | null = null;
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const draw = () => {
    const checked = String(state === "on");
    button.setAttribute("aria-checked", checked);
    track.setAttribute("aria-checked", checked);
    const uncertain =
      state === "unknown" || state === "unsupported" || state === "blocked";
    input.interactive?.(!uncertain);
    button.disabled = busy || uncertain || state === "pending";
    button.hidden = uncertain;
    note.textContent = busy
      ? copy.appAgentsChecking
      : {
          off: copy.appAgentsOff,
          on: copy.appAgentsOn,
          pending: copy.appAgentsPending,
          expired: copy.appAgentsExpired,
          unknown: copy.appAgentsUnknown,
          unsupported: copy.appAgentsUnsupported,
          blocked: copy.appAgentsBlocked,
        }[state];
    retry.hidden =
      busy ||
      !(
        state === "unknown" ||
        state === "expired" ||
        (state === "pending" && attempt !== null)
      );
    retry.textContent =
      state === "expired"
        ? copy.appAgentsAgain
        : state === "pending"
          ? copy.appAgentsCancel
          : copy.appAgentsRetry;
    row.dataset.state = state;
    row.setAttribute("aria-busy", String(busy));
  };
  const request = async (action: AgentAction) => {
    try {
      const answer = await input.post("/api/integrations/application", {
        origin,
        action,
        ...(action === "read" ? {} : { attempt }),
      });
      return answer.ok ? answer.value : null;
    } catch {
      return null;
    }
  };
  const read = async () => {
    clearTimeout(timer);
    const id = ++generation;
    const available = !input.probe || (await input.probe());
    const value = available ? await request("read") : null;
    if (id !== generation || !row.isConnected) return;
    state = agentState(value, origin);
    busy = false;
    if (state !== "pending") attempt = null;
    draw();
    if (state === "pending" && !signIn)
      timer = setTimeout(() => {
        if (row.isConnected) void read();
      }, 1500);
  };
  const follow = async (session: string, popup: Window) => {
    const current = { session, popup };
    signIn = current;
    state = "pending";
    busy = false;
    draw();
    const outcome = await followSignIn({
      wait: () => new Promise((resolve) => setTimeout(resolve, 2000)),
      following: () => row.isConnected && signIn === current,
      closed: () => popup.closed,
      now: () => Date.now(),
      poll: async () => {
        const answer = await input.post("/api/integrations/poll", { session });
        if (
          !answer.ok &&
          (answer.value as { reason?: unknown } | null)?.reason !==
            "session-unknown"
        )
          throw new Error("poll unavailable");
        return answer.value;
      },
      cancel: async () => {
        const answer = await input.post("/api/integrations/cancel", {
          session,
        });
        if (!answer.ok) throw new Error("cancel refused");
        return answer.value;
      },
    });
    if (signIn !== current || outcome === null) return;
    signIn = null;
    popup.close();
    if (row.isConnected) await read();
  };
  const change = async (
    action: Exclude<AgentAction, "read">,
    confirmed = false,
  ) => {
    if (busy || (action === "cancel" && !attempt)) return;
    if (action === "begin" && team && !confirmed) {
      const dialog = document.createElement("dialog");
      const title = document.createElement("h2");
      title.textContent = copy.appAgentsTeamTitle.replace("{name}", () => name);
      dialog.setAttribute("aria-label", title.textContent);
      const text = document.createElement("p");
      text.textContent = copy.appAgentsTeam;
      const foot = document.createElement("div");
      foot.className = "dialog-foot";
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.textContent = copy.appAgentsCancel;
      cancel.addEventListener("click", () => dialog.close());
      const accept = document.createElement("button");
      accept.type = "button";
      accept.className = "primary";
      accept.textContent = copy.appAgentsSignIn;
      accept.addEventListener("click", () => {
        dialog.close();
        if (row.isConnected && (state === "off" || state === "expired"))
          void change("begin", true);
      });
      foot.append(cancel, accept);
      dialog.append(title, text, foot);
      dialog.addEventListener("close", () => dialog.remove(), { once: true });
      row.append(dialog);
      dialog.showModal();
      return;
    }
    const popup =
      action === "begin" ? window.open("about:blank", "_blank") : null;
    if (action === "begin" && !popup) {
      note.textContent = copy.integrationsPopupBlocked;
      return;
    }
    if (popup) popup.opener = null;
    if (action !== "cancel") attempt = crypto.randomUUID();
    ++generation;
    clearTimeout(timer);
    busy = true;
    draw();
    if (action === "cancel" && signIn) {
      const own = signIn;
      signIn = null;
      own.popup.close();
      await input
        .post("/api/integrations/cancel", { session: own.session })
        .catch(() => null);
    } else {
      const answer = (await request(action)) as Record<string, unknown> | null;
      if (
        popup &&
        row.isConnected &&
        answer?.kind === "authorize" &&
        typeof answer.session === "string" &&
        /^[a-f0-9]{32}$/.test(answer.session) &&
        typeof answer.url === "string" &&
        URL.canParse(answer.url) &&
        new URL(answer.url).protocol === "https:"
      ) {
        popup.location.href = answer.url;
        return follow(answer.session, popup);
      }
      popup?.close();
    }
    if (row.isConnected) await read();
  };
  button.addEventListener(
    "click",
    () => void change(state === "on" ? "disconnect" : "begin"),
  );
  retry.addEventListener("click", () => {
    if (busy) return;
    if (state === "unknown") {
      busy = true;
      draw();
      void read();
    } else void change(state === "pending" ? "cancel" : "begin");
  });
  if (!input.supported) state = "unsupported";
  else {
    busy = true;
    void read();
    row.addEventListener("refresh-agents", () => {
      if (!busy && !signIn) void read();
    });
  }
  draw();
  return row;
}

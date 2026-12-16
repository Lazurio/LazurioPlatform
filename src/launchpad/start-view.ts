import type { Catalog } from "../organizations/catalog";
import {
  type AiProvider,
  type AiProviderReading,
  type AiReading,
  type AiReadingProvider,
  aiProviderName,
  aiServicesReady,
  chatModelReady,
  isAiProvider,
  signedInAiProviders,
} from "../tools/ai";
import { type AiSignIn, type AiSignInPlace, idleAiSignIn } from "./ai-sign-in";
import { moduleName } from "./apps-view";
import {
  type BuddyStepFacts,
  type BuddyStepView,
  buddyStep,
} from "./buddy-view";
import { moduleRoute } from "./catalog-view";
import type { PublicEntry } from "./chat";
import { chatHref } from "./chat-view";
import type { ContentList } from "./content-client";
import {
  aiHeldByBuddy,
  type Basic,
  basicState,
  basicsDone,
  basicsOf,
  type ComposioFact,
  contentBlockedBy,
  demoAi,
  demoOnboarding,
  type FirstTask,
  firstTask,
  hasOnboarding,
  personaGithub,
  type TourFacts,
} from "./first-run";
import type { MachineView } from "./machine-view";
import type { MessageKey } from "./messages";
import { vaultPath } from "./routes";
import { heldLine } from "./tools-view";
import { fill } from "./update-view";

type Copy = Readonly<Record<MessageKey, string>>;

// Nastavení → Začínáme (root decision 0201 points 1-3; the wireframe's
// `screens/Start.tsx`, prototypes-lazurio 1eefc3d): the onboarding of an
// Environment as a page that does not go away. Each basic is checked from the
// Environment's own state, never from what a browser remembers, so it reads
// the same in any browser and opens again any time: 1. Připojit AI, 2.
// GitHub, 3. the Organization's download or the personal space, which starts
// by itself once GitHub is there. Where the Environment has Buddy, his step
// "Seznamte se s Buddym" comes first (decision F65, buddy-view.ts), and the
// AI step is offered beside it (`buddyGate`). Then the vault, the optional steps and the
// tour of the app. The AI step signs ChatGPT and Claude in through their CLIs
// (F19's addendum of 2026-10-15, ai-sign-in.ts). Each row is its title, its
// action and its state, with at most one short line where the title alone
// does not say what it is for (F36's addendum of 2026-10-16, Matěj's
// "simplify the whole thing"). Pure: the DOM is start-panel.ts.

/** How a step stands: done, the one to do now, one that waits for an
 * earlier one, or a stop. */
export type StartMark = "done" | "now" | "later" | "failed";

/** An admitted operator can compose a task before finishing source setup.
 * The entry is already validated by the same parser as the sidebar. */
export function firstChatHref({
  preset,
  owner,
  entry,
  sidebarChat,
  ai,
  signIn,
}: Readonly<{
  preset: string;
  owner: MachineView["owner"] | undefined;
  entry: PublicEntry | null;
  sidebarChat: string | null;
  ai: TourFacts["ai"];
  signIn: AiSignIn;
}>): string | null {
  if (
    preset !== "hosted-organization-personal" ||
    owner?.kind !== "organization" ||
    owner.assignment?.kind !== "operator" ||
    sidebarChat === null ||
    sidebarChat.replace(/\/$/, "") !== chatHref(entry) ||
    entry?.audience === "public" ||
    ai !== "connected"
  )
    return null;
  if (
    signIn.kind === "signed-in" &&
    signIn.services !== undefined &&
    (signIn.services.t3.state === "not-installed" ||
      !aiServicesReady(signIn.services))
  )
    return null;
  return sidebarChat;
}

export type StartStep = Readonly<{
  chat?: FirstTask;
  basic: Basic;
  mark: StartMark;
  title: string;
  /** One line under the title; null where the step's body says it. */
  status: string | null;
  /** A second line that needs attention (a sign-in that did not finish, a
   * service that did not read it); absent where there is none. */
  warning?: string;
}>;

/** The GitHub step's one action, enabled only once AI is there (0201 point
 * 3): "Připojit"; `reconnect`, "Připojit znovu", where GitHub is connected
 * badly (signed in, SSH not working here, #515), which finishes the link;
 * `switch`, "Přepnout účet", where the responsible user's own account is
 * signed in on the Automated Environment (F27's addendum of 2026-10-30),
 * which signs it out and opens the sign-in for the persona's; `open`,
 * "Otevřít", which shows the sign-in this page runs again (#516). Null when
 * GitHub is connected or not known yet. */
export type GithubAction = Readonly<{
  enabled: boolean;
  kind?: "reconnect" | "switch" | "open";
}> | null;

export type AiRow = Readonly<{
  provider: AiReadingProvider;
  name: string;
  status: string | null;
  label: string | null;
  action?: "sign-out";
  chat?: string;
  codeHint?: string;
  retryByCode?: true;
  primary?: true;
}>;

export type AiAction =
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "choose"; rows: readonly AiRow[] }>
  /** Manual sign-out of an AI CLI under way. */
  | Readonly<{ kind: "signing-out" }>
  /** Signing in: "Otevřít přihlášení" (the right panel again, or the page
   * itself in the computer's own browser; none before the page is open),
   * "Zrušit", and the field for the code of Claude's code page. */
  | Readonly<{
      kind: "signing-in";
      reopen: Readonly<{ panel: true }> | Readonly<{ url: string }> | null;
      code: Readonly<{
        note: Readonly<{ text: string; tone: "warn" | "quiet" }> | null;
      }> | null;
    }>
  /** ChatGPT's sign-in by code under way: the code and OpenAI's page for it
   * (the block of gh's code in its sign-in dialog), and "Zrušit". */
  | Readonly<{ kind: "by-code"; url: string; code: string }>;

export type StartView = Readonly<{
  intro: string;
  done: number;
  total: number;
  steps: readonly StartStep[];
  github: GithubAction;
  ai: AiAction;
  /** Buddy's step, its parts and its one action; null without Buddy. */
  buddy: BuddyStepView | null;
}>;

export type StartFacts = TourFacts &
  Readonly<{
    /** The AI as `GET /api/ai` read it; null before it answered. */
    aiReading: AiReading | null;
    /** This page's sign-in of ChatGPT or Claude (ai-sign-in.ts); idle when
     * absent. */
    aiSignIn?: AiSignIn;
    /** Where its page opens; the computer's own browser when absent. */
    aiPlace?: AiSignInPlace;
    /** Chat origin from this Environment's entry, where available. */
    chat?: string | null;
    /** The GitHub login gh is signed in with, when it names one. */
    githubLogin: string | null;
    /** GitHub refuses this Environment's key over SSH although the account
     * lists it (`githubRefused`): an outage of GitHub's, not a link to make
     * again. Absent as false. */
    githubRefused?: boolean;
    /** GitHub's used-up rate limit (`githubLimitReset`), as this page's
     * clock says its reset ("21:34"); null where GitHub did not say when.
     * Absent where gh is not limited (#1223). */
    githubLimitTime?: string | null;
    /** Which limit GitHub names (`GithubLimit.kind`): the hourly one, the
     * secondary one (too many at once), or absent where it does not say. */
    githubLimitKind?: "hourly" | "secondary";
    /** GitHub's sign-in this page runs, its window open or closed (#516):
     * waiting for the person's code, or finishing (the SSH key). Absent
     * when none runs. */
    githubFlow?: "waiting" | "finishing" | undefined;
    /** What the content routes listed, for the step's title. */
    list: ContentList | null;
    /** Buddy's reading and the sign-in this page holds, where the
     * Environment has Buddy (`buddy` of the tour's facts). */
    buddyStep?: BuddyStepFacts;
  }>;

const providerNames: Record<AiReadingProvider, string> = {
  codex: "Codex (ChatGPT)",
  claude: "Claude",
  antigravity: "Antigravity",
};

function aiRow(
  reading: AiProviderReading,
  facts: StartFacts,
  copy: Copy,
  activeProviders: readonly AiReadingProvider[],
): AiRow {
  const { provider, state } = reading;
  const base = { provider, name: providerNames[provider], label: null };
  if (state === "restricted")
    return { ...base, status: copy.startAiRestricted };
  const restricted = reading.restricted === true;
  const account =
    reading.account ??
    (reading.method === "api-key" ? copy.startAiApiKey : undefined);
  const connected = state === "signed-in";
  const hasActive = activeProviders.length > 0;
  const connectedStatus =
    account === undefined
      ? copy.startConnected
      : fill(copy.startAiConnected, { accounts: account });
  const status = connected
    ? restricted
      ? `${connectedStatus} · ${copy.startAiRestricted}`
      : connectedStatus
    : state === "unknown"
      ? restricted
        ? `${copy.startAiUnknown} · ${copy.startAiRestricted}`
        : copy.startAiUnknown
      : null;
  if (!isAiProvider(provider)) {
    if (!connected && restricted) return { ...base, status };
    if (!connected && hasActive)
      return { ...base, status: copy.startAiSignOutFirst };
    return {
      ...base,
      status:
        status === null
          ? copy.startAiChatPath
          : `${status} · ${copy.startAiChatPath}`,
      ...(facts.chat ? { label: copy.startAiOpenChat, chat: facts.chat } : {}),
    };
  }

  const failed =
    facts.aiSignIn?.kind === "failed" && facts.aiSignIn.tool === provider
      ? facts.aiSignIn
      : undefined;
  if (connected)
    return {
      ...base,
      status,
      label: copy.startAiSignOut,
      action: "sign-out",
    };
  if (restricted) return { ...base, status };
  if (state === "not-installed" || failed?.reason === "not-installed")
    return {
      ...base,
      status: failed
        ? null
        : fill(copy.startAiNotInstalled, { name: aiProviderName[provider] }),
    };
  if (hasActive) return { ...base, status: copy.startAiSignOutFirst };
  if (facts.aiPlace === "none" || failed?.reason === "no-environment-browser")
    return {
      ...base,
      status: status ?? (failed ? null : copy.startAiNoBrowser),
    };
  const label = failed
    ? copy.startAiRetry
    : provider === "codex"
      ? copy.startAiSignInChatgpt
      : copy.startAiSignInClaude;
  const codeHint =
    provider !== "codex" ||
    failed?.byCode ||
    failed?.reason === "provider-unknown"
      ? undefined
      : failed
        ? `${copy.startAiCodeFallback} ${copy.startAiByCodeSetting}`
        : copy.startAiByCodeSetting;
  return {
    ...base,
    status,
    label,
    ...(codeHint === undefined ? {} : { codeHint }),
    ...(failed?.byCode ? { retryByCode: true as const } : {}),
  };
}

/** Why the last sign-in or sign-out did not finish, in one sentence. */
function aiFailure(
  signIn: Extract<AiSignIn, { kind: "failed" }>,
  copy: Copy,
): string {
  switch (signIn.reason) {
    case "expired":
      return copy.startAiExpired;
    case "no-answer":
      return copy.startAiNoAnswer;
    case "browser-unavailable":
      return copy.startAiBrowserFailed;
    case "no-environment-browser":
      return copy.startAiNoBrowser;
    case "provider-unknown":
      return copy.startAiProviderUnknown;
    case "already-signed-in":
      return copy.startAiAlreadySignedIn;
    case "policy-restricted":
      return copy.startAiPolicyRestricted;
    case "sign-in-in-progress":
      return copy.startAiInProgress;
    case "logout-failed":
      return fill(copy.startAiLogoutFailed, {
        name: aiProviderName[signIn.tool],
      });
    case "logout-unconfirmed":
      return fill(copy.startAiLogoutUnconfirmed, {
        name: aiProviderName[signIn.tool],
      });
    case "not-installed":
      return fill(copy.startAiNotInstalled, {
        name: aiProviderName[signIn.tool],
      });
    case "failed":
      return copy.startAiFailed;
  }
}

/** What a sign-in that finished says about the services that did not read
 * it: Chat and the Codex app-server use it only later, or Chat refused. */
function aiServicesWarning(signIn: AiSignIn, copy: Copy): string | undefined {
  if (signIn.kind !== "signed-in" || signIn.services === undefined)
    return undefined;
  if (aiServicesReady(signIn.services)) return undefined;
  // Chat names its providers after the CLIs.
  const t3 = signIn.services.t3;
  const t3Ready = ["refreshed", "not-installed", "not-supported"].includes(
    t3.state,
  );
  if (
    t3Ready &&
    signIn.services.appServer?.state !== "failed" &&
    !chatModelReady(signIn.services)
  )
    return signIn.services.chat?.ai === undefined
      ? copy.startAiChatModel
      : fill(copy.startAiChatModelOf, {
          ai: aiProviderName[signIn.services.chat.ai],
        });
  const named = (cli: AiProvider) => (cli === "codex" ? "Codex" : "Claude");
  if (t3.state === "driver-mismatch")
    return fill(copy.startAiChatMismatch, { provider: named(signIn.tool) });
  if (t3.state === "failed" && t3.reason === "not-enabled")
    return fill(copy.startAiChatOff, {
      provider: (t3.providers.length > 0 ? t3.providers : [signIn.tool])
        .map(named)
        .join(", "),
    });
  return copy.startAiServicesLater;
}

function aiStep(facts: StartFacts, copy: Copy): [StartStep, AiAction] {
  const base = { basic: "ai" as const, title: copy.startAiTitle };
  // Held until Buddy's step is done only where the gate says so (Q4).
  if (aiHeldByBuddy(facts))
    return [
      { ...base, mark: "later", status: copy.startAiAfterBuddy },
      { kind: "none" },
    ];
  const signIn = facts.aiSignIn ?? idleAiSignIn;
  const ready = facts.ai === "connected";
  // Codex holds an OpenAI sign-in that no longer works (revoked, expired or
  // stored half): the step says so, and its sign-in is offered again.
  const lapsed = (facts.aiReading?.providers ?? []).some(
    (reading) => reading.lapsed === true,
  );
  const mark: StartMark = ready ? "done" : "now";
  // A sign-in under way says where to finish it.
  if (signIn.kind === "starting")
    return [
      { ...base, mark, status: copy.startAiStarting },
      { kind: "signing-in", reopen: null, code: null },
    ];
  if (signIn.kind === "signing-out")
    return [
      {
        ...base,
        mark,
        status: fill(copy.startAiSigningOut, {
          name: aiProviderName[signIn.tool],
        }),
      },
      { kind: "signing-out" },
    ];
  // By code: the code and its page, on any device.
  if (signIn.kind === "by-code")
    return [
      { ...base, mark, status: copy.startAiByCodeWaiting },
      { kind: "by-code", url: signIn.url, code: signIn.code },
    ];
  if (signIn.kind === "waiting") {
    const name = aiProviderName[signIn.tool];
    return [
      {
        ...base,
        mark,
        status: fill(
          signIn.view !== undefined
            ? signIn.tool === "codex" && !ready
              ? copy.startAiChatgptPanel
              : copy.startAiFinishPanel
            : copy.startAiFinishOwn,
          { name },
        ),
      },
      {
        kind: "signing-in",
        reopen:
          signIn.view !== undefined
            ? { panel: true }
            : signIn.url !== undefined
              ? { url: signIn.url }
              : null,
        code: signIn.code
          ? {
              note:
                signIn.codeNote === "invalid"
                  ? { text: copy.startAiCodeInvalid, tone: "warn" }
                  : signIn.codeNote === "sent"
                    ? { text: copy.startAiCodeSent, tone: "quiet" }
                    : null,
            }
          : null,
      },
    ];
  }
  if (signIn.kind === "finishing")
    return [
      {
        ...base,
        mark,
        status: fill(copy.startAiFinishing, {
          name: aiProviderName[signIn.tool],
        }),
      },
      { kind: "none" },
    ];
  if (facts.ai === "loading")
    return [{ ...base, mark, status: copy.startChecking }, { kind: "none" }];
  const activeProviders = signedInAiProviders(facts.aiReading?.providers ?? []);
  const rows = (facts.aiReading?.providers ?? []).map((reading) =>
    aiRow(reading, facts, copy, activeProviders),
  );
  const primary = rows.findIndex(
    (row) =>
      row.label !== null &&
      !row.chat &&
      row.action !== "sign-out" &&
      (!ready || (signIn.kind === "failed" && signIn.tool === row.provider)),
  );
  const action: AiAction = {
    kind: "choose",
    rows: rows.map((row, i) =>
      i === primary ? { ...row, primary: true } : row,
    ),
  };
  const failure =
    signIn.kind === "failed" ? aiFailure(signIn, copy) : undefined;
  if (ready) {
    const warning =
      failure ??
      aiServicesWarning(signIn, copy) ??
      (activeProviders.length > 1 ? copy.startAiMultipleAccounts : undefined) ??
      (lapsed ? copy.startAiLapsed : undefined);
    return [
      {
        ...base,
        mark,
        status: null,
        ...(warning === undefined ? {} : { warning }),
      },
      action,
    ];
  }
  const warning =
    failure === undefined && activeProviders.length > 1
      ? copy.startAiMultipleAccounts
      : undefined;
  return [
    {
      ...base,
      mark: failure ? "failed" : mark,
      status:
        failure ??
        (lapsed
          ? copy.startAiLapsed
          : rows.length === 0
            ? copy.startAiUnknown
            : null),
      ...(warning === undefined ? {} : { warning }),
    },
    action,
  ];
}

function githubStep(facts: StartFacts, copy: Copy): [StartStep, GithubAction] {
  const base = { basic: "github" as const, title: copy.startGithubTitle };
  // A sign-in this page runs (#516): whatever the reading said before it,
  // the step says it runs, and "Otevřít" shows it again.
  if (facts.githubFlow !== undefined)
    return [
      {
        ...base,
        mark: "now",
        status:
          facts.githubFlow === "waiting"
            ? copy.startGithubWaiting
            : copy.startGithubFinishing,
      },
      { enabled: true, kind: "open" },
    ];
  // Signed in, and GitHub refuses requests until its hourly rate limit
  // resets (#1223): still connected, so the step stays done and offers
  // nothing to connect again; it says why GitHub answers nothing now.
  if (facts.github === "limited") {
    const connected =
      facts.githubLogin === null
        ? copy.startGithubConnectedPlain
        : fill(copy.startGithubConnected, { login: facts.githubLogin });
    // Only what GitHub said: the hourly limit and its reset, the secondary
    // one, or a limit of an unknown kind (Pablo's review of #1224).
    const limit =
      facts.githubLimitKind === "secondary"
        ? copy.startGithubLimitSecondary
        : facts.githubLimitKind === undefined
          ? copy.startGithubLimitOther
          : facts.githubLimitTime === undefined ||
              facts.githubLimitTime === null
            ? copy.startGithubLimit
            : fill(copy.startGithubLimitUntil, { time: facts.githubLimitTime });
    return [{ ...base, mark: "done", status: `${connected}. ${limit}` }, null];
  }
  if (facts.github === "connected")
    return [
      {
        ...base,
        mark: "done",
        status:
          facts.githubLogin === null
            ? copy.startGithubConnectedPlain
            : fill(copy.startGithubConnected, { login: facts.githubLogin }),
      },
      null,
    ];
  // The key is on the account and GitHub refuses it anyway: nothing here to
  // reconnect, and the step does not say it is broken or still checking.
  if (facts.github === "unknown")
    return [
      {
        ...base,
        mark: "later",
        status:
          facts.githubRefused === true
            ? copy.startGithubRefused
            : copy.startChecking,
      },
      null,
    ];
  // Offered once an agent can help (an AI not known is not claimed missing);
  // before, the step waits, its number saying the order.
  const ready = facts.ai !== "missing" && facts.ai !== "loading";
  // The responsible user's own account where the persona's belongs (F27's
  // addendum of 2026-10-30): whatever its SSH, the step says so plainly,
  // and "Přepnout účet" signs it out and opens the sign-in for the
  // persona's account.
  if (facts.github === "own-account")
    return [
      {
        ...base,
        mark: ready ? "failed" : "later",
        status:
          facts.githubLogin === null
            ? copy.startGithubOwnAccountPlain
            : fill(copy.startGithubOwnAccount, { login: facts.githubLogin }),
      },
      { enabled: ready, kind: "switch" },
    ];
  // Connected badly (#515): gh signed in, but this Environment does not
  // reach GitHub over SSH as the account, so its content would not
  // download. It says so, and "Připojit znovu" finishes the link.
  if (facts.github === "incomplete")
    return [
      {
        ...base,
        mark: ready ? "failed" : "later",
        status: copy.startGithubBroken,
      },
      { enabled: ready, kind: "reconnect" },
    ];
  return [
    {
      ...base,
      mark: ready ? "now" : "later",
      // What GitHub opens is the "?"'s (decision F56's addendum of
      // 2026-10-18); the step says its state, and on the Automated
      // Environment whose account belongs here.
      status: personaGithub(facts.preset)
        ? copy.startGithubPersona
        : copy.startNotConnected,
    },
    { enabled: ready },
  ];
}

function contentStep(facts: StartFacts, copy: Copy): StartStep {
  const items = facts.list?.allowed === true ? facts.list.items : [];
  const [first] = items;
  const title =
    items.length > 1
      ? copy.startContentBoth
      : first?.kind === "personalspace"
        ? copy.startContentPersonal
        : first?.kind === "organization"
          ? fill(copy.startContentOrganization, {
              name: first.name ?? first.login,
            })
          : copy.startContentNone;
  const content = facts.content.state;
  const base = { basic: "content" as const, title };
  if (content === "none")
    return { ...base, mark: "done", status: copy.startContentNothing };
  if (content === "ready") return { ...base, mark: "done", status: null };
  // It waits for GitHub's rate limit (#1223), also after a run it stopped.
  if (
    (content === "missing" || content === "failed") &&
    contentBlockedBy(facts) === "github-limit"
  )
    return { ...base, mark: "later", status: copy.startContentGithubLimit };
  if (content === "failed") return { ...base, mark: "failed", status: null };
  if (content === "loading" || content === "unknown")
    return { ...base, mark: "later", status: copy.startChecking };
  // Its turn comes after AI and GitHub (0201 point 3).
  return contentBlockedBy(facts) === null
    ? { ...base, mark: "now", status: null }
    : { ...base, mark: "later", status: null };
}

/** Začínáme from the facts, or null where the Environment has none (a Team
 * Environment: its Organization prepares it) or has the demo onboarding
 * instead (a public Environment, `demoStartView`). The Automated Environment
 * has it as a work Environment does (F27's addendum of 2026-10-30). */
export function startView(facts: StartFacts, copy: Copy): StartView | null {
  if (!hasOnboarding(facts.preset) || demoOnboarding(facts)) return null;
  const [github, action] = githubStep(facts, copy);
  const [ai, aiAction] = aiStep(facts, copy);
  const buddy =
    facts.buddy === undefined
      ? null
      : buddyStep(facts.buddyStep ?? { reading: null }, copy);
  const steps: StartStep[] = [
    ...(buddy === null
      ? []
      : [
          {
            basic: "buddy" as const,
            mark: buddy.done
              ? ("done" as const)
              : buddy.failed
                ? ("failed" as const)
                : ("now" as const),
            title: copy.buddyStepTitle,
            status: null,
          },
        ]),
    { ...ai, ...firstTask(facts, copy) },
    github,
    contentStep(facts, copy),
  ];
  const done = basicsDone(facts);
  const total = basicsOf(facts).length;
  return {
    intro:
      done === total
        ? copy.startReady
        : fill(copy.startIntro, { done: String(done), total: String(total) }),
    done,
    total,
    steps,
    github: action,
    ai: aiAction,
    buddy,
  };
}

/** The count beside Začínáme in the Settings navigation ("1/3", with Buddy
 * "1/4") while a basic is missing; null otherwise. */
export function startCount(facts: TourFacts): string | null {
  if (!hasOnboarding(facts.preset) || demoOnboarding(facts)) return null;
  const all = basicsOf(facts);
  const missing = all.some((basic) => basicState(facts, basic) === "missing");
  return missing ? `${basicsDone(facts)}/${all.length}` : null;
}

/** One optional row: its title, one sentence, its state in a word, and
 * where its button leads (a Settings path, or Trezor in Apps) or what it
 * opens. */
export type OptionalRow = Readonly<{
  id: "composio" | "phone" | "ssh" | "bitwarden" | "codex" | "modules";
  title: string;
  /** What it gives, at the choice: no step of Začínáme's "?" says it. Null
   * where its title says it all. */
  text: string | null;
  status: string | null;
  /** One sentence under it on why it cannot be done yet and what comes
   * first: Composio while its organization cannot be told (decision F42). */
  note?: string;
  /** None once it is done (Composio connected), or while it cannot be. */
  action: Readonly<{
    label: string;
    to: "composio" | "modules-video" | `/settings/${string}` | typeof vaultPath;
    /** The part of that page the button brings into view: Apps → Trezor's
     * steps for Bitwarden. */
    part?: "bitwarden";
  }> | null;
}>;

/** Whether this Environment carries an Organization, as the video of modules
 * speaks of one: a work or Automated Environment by its preset, also before
 * its Organization is downloaded; your computer once its Folder holds one;
 * never a Personal Environment. */
export const carriesOrganization = (
  preset: string | null,
  organizations: number,
): boolean =>
  preset === "local"
    ? organizations > 0
    : preset !== null && preset !== "hosted-personal";

/** "Volitelné": Composio where Tools offer it; on a Remote Environment SSH
 * from the person's own computer (`sshDevices`: how many devices have a
 * key, null when not known) and ChatGPT Desktop, which works over that SSH
 * (its state is the person's computer's, so it has none here). Between them
 * "Trezor v Bitwardenu" where Apps → Trezor gives the steps that add the
 * Environment's vault to Bitwarden in ChatGPT Desktop and the person's browser
 * (`bitwarden`, `offersBitwarden`; F53's addendum of 2026-10-16): no state
 * either, since the extension is on the person's computer. Last, where the
 * Environment carries an Organization (`organization`, `carriesOrganization`),
 * "Poznejte moduly" with the video of modules (F56's addendum (8) of
 * 2026-11-05): no state, no sentence and nothing it waits for. No row here
 * counts towards the basics, so it holds nothing up. */
export function optionalRows(
  input: Readonly<{
    preset: string | null;
    composio: ComposioFact;
    sshDevices: number | null;
    bitwarden: boolean;
    /** Telefon přes ChatGPT (decision F71): shown only where pairing is
     * offered, with how many phones are paired; absent or null hides it. */
    phone?: Readonly<{ ready: boolean; devices: number }> | null;
    organization?: boolean;
  }>,
  copy: Copy,
): readonly OptionalRow[] {
  const rows: OptionalRow[] = [];
  // Signed in but not in the organization of the Organization's name, it
  // is not done: its action opens Composio's dialog at the step left there
  // (decision F42, note of 2026-10-19). While that organization cannot be
  // told (the Organization not here yet, or its name unreadable) nothing is
  // offered: a sign-in would land in the person's own organization, so the
  // row says why and what comes first.
  if (
    input.composio === "organization-absent" ||
    input.composio === "organization-unreadable"
  )
    rows.push({
      id: "composio",
      title: "Composio",
      text: copy.startComposioText,
      status: copy.startComposioWaiting,
      note:
        heldLine({ held: input.composio }, copy) ?? copy.startComposioWaiting,
      action: null,
    });
  // Signed in while the organizations' reading has not answered yet: it is
  // being checked, never "Připojeno" from the sign-in alone (#1423). Where
  // it could not be read, the dialog checks it again and says what is left.
  else if (input.composio === "checking")
    rows.push({
      id: "composio",
      title: "Composio",
      text: copy.startComposioText,
      status: copy.startChecking,
      action: null,
    });
  else if (input.composio !== "none")
    rows.push({
      id: "composio",
      title: "Composio",
      text: copy.startComposioText,
      status:
        input.composio === "connected"
          ? copy.startConnected
          : input.composio === "unfinished"
            ? copy.startUnfinished
            : input.composio === "unknown"
              ? copy.startComposioUnknown
              : copy.startNotConnected,
      action:
        input.composio === "connected"
          ? null
          : {
              label:
                input.composio === "unfinished"
                  ? copy.startFinish
                  : input.composio === "unknown"
                    ? copy.startComposioCheck
                    : copy.startConnect,
              to: "composio",
            },
    });
  const remote = input.preset !== "local";
  if (input.phone?.ready === true)
    rows.push({
      id: "phone",
      title: copy.startPhoneTitle,
      text: copy.startPhoneText,
      status: input.phone.devices > 0 ? copy.startSet : copy.startNotSet,
      action: { label: copy.startPhoneAction, to: "/settings/connections" },
    });
  if (remote)
    rows.push({
      id: "ssh",
      title: copy.startSshTitle,
      text: copy.startSshText,
      status:
        input.sshDevices === null
          ? null
          : input.sshDevices > 0
            ? copy.startSet
            : copy.startNotSet,
      action: { label: copy.startGuide, to: "/settings/ssh" },
    });
  if (input.bitwarden)
    rows.push({
      id: "bitwarden",
      title: copy.startBitwardenTitle,
      text: copy.startBitwardenText,
      status: null,
      action: {
        label: copy.startGuide,
        to: vaultPath,
        part: "bitwarden",
      },
    });
  if (remote)
    rows.push({
      id: "codex",
      title: "ChatGPT Desktop",
      text: copy.startCodexText,
      status: null,
      action: { label: copy.startGuide, to: "/settings/ssh" },
    });
  if (input.organization === true)
    rows.push({
      id: "modules",
      title: copy.startModulesTitle,
      text: null,
      status: null,
      action: { label: copy.guideVideoPlay, to: "modules-video" },
    });
  return rows;
}

/** One row of a public Environment's Začínáme: its title, one sentence, a
 * state only where one needs saying, and where its button leads (a route of
 * this page, or with `app` the switch's Chat, which the page pairs on the
 * way); none where the app does not run here. */
export type DemoRow = Readonly<{
  id: "apps" | "module" | "chat";
  title: string;
  text: string;
  status: string | null;
  action: Readonly<{ label: string; href: string; app?: "chat" }> | null;
}>;

/** The group "Vyzkoušejte": no sentence stands under the page's title
 * (F56's addendum (6) of 2026-10-24). */
export type DemoStartView = Readonly<{
  rows: readonly DemoRow[];
}>;

/** The module Začínáme of a public Environment offers to try: the first one
 * of the Folder's first Organization that has an app to open, by its
 * overview's route; null where there is none. */
export function demoModule(
  catalog: Catalog | null,
): Readonly<{ name: string; href: string }> | null {
  for (const organization of catalog?.organizations ?? [])
    for (const module of organization.modules) {
      if (
        module.absent === true ||
        module.defaultApp === null ||
        !module.executable
      )
        continue;
      const href =
        catalog === null ? null : moduleRoute(catalog, organization, module);
      if (href !== null) return { name: moduleName(module), href };
    }
  return null;
}

/** Začínáme of a public Environment (root decision 0204's line on 0201,
 * decision F55): what a visitor can do here, never a sign-in. Apps, a module
 * to try (`module`, or any in Apps) and Chat (`chat`: its address on this
 * Environment, null where it does not run), which says what the live AI fact
 * says (`ai`, F55's addendum of 2026-10-20): that AI is connected where a
 * provider is signed in, and that it is not connected while it is missing or
 * not known. */
export function demoStartView(
  input: Readonly<{
    chat: string | null;
    module: Readonly<{ name: string; href: string }> | null;
    ai: TourFacts["ai"];
  }>,
  copy: Copy,
): DemoStartView {
  return {
    rows: [
      {
        id: "apps",
        title: copy.appsTitle,
        text: copy.demoAppsText,
        status: null,
        action: { label: copy.startOpen, href: "/" },
      },
      input.module === null
        ? {
            id: "module",
            title: copy.startDemoModuleTitle,
            text: copy.startDemoModuleAny,
            status: null,
            action: { label: copy.startOpen, href: "/" },
          }
        : {
            id: "module",
            title: input.module.name,
            text: copy.startDemoModuleText,
            status: null,
            action: { label: copy.startOpen, href: input.module.href },
          },
      {
        id: "chat",
        title: "Chat",
        text: copy.startDemoChatText,
        status: {
          connected: copy.startDemoConnectedAi,
          none: copy.startDemoNoAi,
        }[demoAi(input.ai)],
        action:
          input.chat === null
            ? null
            : { label: copy.startOpen, href: input.chat, app: "chat" },
      },
    ],
  };
}

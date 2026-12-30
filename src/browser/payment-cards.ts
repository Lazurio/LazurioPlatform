import type { CdpConnection } from "./people/cdp";
import type { EnvironmentBrowserObservation } from "./units";

/** Whether Chrome's saving and filling of payment cards is really off in the
 * Environment browser (decision F39's addendum of 2026-11-15, Pablo's review
 * of LazurioPlatform#994), for `lazurio doctor` (check `browser-payment-cards`).
 *
 * The Lazurio extension asks Chrome to keep "Save and fill payment methods"
 * off, but a Chrome policy or another extension can win over it, Chrome can
 * refuse it, and a person can turn the extension off. Only Chrome knows what
 * applies, so doctor asks Chrome: over DevTools on loopback (the browser's own
 * port), in the extension's worker, it reads
 * `chrome.privacy.services.autofillCreditCardEnabled.get({})`. The protection
 * holds when the value is off and held by the extension, or off by a policy;
 * everything else is a warning, never `ok`, and never `fail`: an Environment
 * works without its browser, and the Machines preflight stops on any `fail`.
 *
 * Read only: no tab or window is opened or closed and nothing is set. The
 * worker is asked only once Chrome reports it as installed and running. While
 * Chrome still installs it, at the first start with a new version, a question
 * about the setting hangs and the worker's installation fails with it: the
 * extension then runs no worker until the browser starts again (measured on
 * 159, #978). Chrome also stops an idle worker after about 30 s; doctor then
 * starts it (`ServiceWorker.startWorker`). Both go through a session on one of
 * Chrome's own interface targets, or on a page when there is none. A worker
 * that starts runs as on every start, so it asks Chrome for the setting again;
 * doctor waits for that (`lazurioPaymentCards`) and then reads Chrome's answer
 * itself. Nothing is retried and nothing is repaired. */

export const paymentCardsReasons = [
  "payment-cards-unprotected",
  "payment-cards-not-held",
  "payment-cards-unverified",
  "browser-extension-outdated",
  "browser-not-running",
] as const;

export type PaymentCardsObservation = Readonly<{
  outcome: "ok" | "warn" | "skipped";
  reason?: string;
  context?: Readonly<Record<string, string>>;
}>;

const levels = [
  "not_controllable",
  "controlled_by_other_extensions",
  "controllable_by_this_extension",
  "controlled_by_this_extension",
] as const;
type Level = (typeof levels)[number];

/** The causes of `payment-cards-unverified`, in doctor's context. */
export const paymentCardsCauses = [
  "browser-unreachable",
  "extension-not-running",
  "worker-unreadable",
  "unexpected-answer",
] as const;
type Cause = (typeof paymentCardsCauses)[number];

const unverified = (cause: Cause): PaymentCardsObservation =>
  Object.freeze({
    outcome: "warn",
    reason: "payment-cards-unverified",
    context: Object.freeze({ cardCause: cause }),
  });

/** What Chrome's answer (`{value, levelOfControl}`) means for a payment. */
export function paymentCardsVerdict(answer: unknown): PaymentCardsObservation {
  const { value, levelOfControl } = (answer ?? {}) as Record<string, unknown>;
  if (typeof value !== "boolean" || !levels.includes(levelOfControl as Level))
    return unverified("unexpected-answer");
  const context = Object.freeze({ cardControl: levelOfControl as Level });
  if (value)
    return Object.freeze({
      outcome: "warn",
      reason: "payment-cards-unprotected",
      context,
    });
  if (levelOfControl === "controlled_by_this_extension")
    return Object.freeze({ outcome: "ok" });
  // A Chrome policy keeps it off, also against the settings page.
  if (levelOfControl === "not_controllable")
    return Object.freeze({ outcome: "ok", context });
  // Off now, but the settings page or another extension can turn it on.
  return Object.freeze({
    outcome: "warn",
    reason: "payment-cards-not-held",
    context,
  });
}

/** The browser check's warnings that mean no browser to ask. */
const notRunning = new Set([
  "browser-unit-not-loaded",
  "browser-unit-failed",
  "browser-unit-inactive",
  "browser-not-answering",
]);

const readExpression = `(async () => {
  try { await globalThis.lazurioPaymentCards; } catch {}
  const setting = await chrome.privacy.services.autofillCreditCardEnabled.get({});
  return {
    value: setting.value,
    levelOfControl: setting.levelOfControl,
    version: chrome.runtime.getManifest().version,
  };
})()`;

type Target = Readonly<{ targetId: string; type: string }>;

/** A worker as `ServiceWorker.workerVersionUpdated` reports it. */
type Worker = Readonly<{
  versionId: string;
  scriptURL: string;
  status: string;
  runningStatus: string;
  targetId?: string;
}>;

export async function observePaymentCards(
  input: Readonly<{
    /** The `environment-browser` check of the same run. */
    browser: EnvironmentBrowserObservation;
    /** The Lazurio extension this browser should run (`environmentExtension`). */
    extension: Readonly<{ id: string; version: string | null }>;
    /** A DevTools connection to the Environment browser on loopback. */
    connect: () => Promise<CdpConnection>;
    sleep?: (ms: number) => Promise<void>;
  }>,
): Promise<PaymentCardsObservation> {
  if (input.browser.outcome === "skipped")
    return Object.freeze({
      outcome: "skipped",
      reason: input.browser.reason ?? "browser-not-running",
    });
  if (
    input.browser.outcome === "warn" &&
    notRunning.has(input.browser.reason ?? "")
  )
    return Object.freeze({ outcome: "skipped", reason: "browser-not-running" });
  const { id, version } = input.extension;
  const sleep =
    input.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let cdp: CdpConnection;
  try {
    cdp = await input.connect();
  } catch {
    return unverified("browser-unreachable");
  }
  try {
    const attach = async (targetId: string) =>
      String(
        (await cdp.send("Target.attachToTarget", { targetId, flatten: true }))
          .sessionId,
      );
    const workers = new Map<string, Worker>();
    cdp.onEvent(({ method, params }) => {
      if (method === "ServiceWorker.workerVersionUpdated")
        for (const worker of params.versions as Worker[])
          workers.set(worker.versionId, worker);
    });
    const installed = () =>
      [...workers.values()].find(
        ({ scriptURL, status }) =>
          status === "activated" &&
          scriptURL.startsWith(`chrome-extension://${id}/`),
      );
    let running: string | undefined;
    try {
      const targets = ((await cdp.send("Target.getTargets")).targetInfos ??
        []) as Target[];
      // Chrome's own interface, a person's tab only when there is none.
      const from =
        targets.find((target) => target.type === "browser_ui") ??
        targets.find((target) => target.type === "page");
      if (from === undefined) return unverified("extension-not-running");
      const session = await attach(from.targetId);
      await cdp.send("ServiceWorker.enable", {}, session);
      let started = false;
      for (let attempt = 0; attempt < 10 && running === undefined; attempt++) {
        if (attempt > 0) await sleep(300);
        const worker = installed();
        if (worker?.runningStatus === "running") running = worker.targetId;
        else if (worker?.runningStatus === "stopped" && !started) {
          started = true;
          await cdp.send(
            "ServiceWorker.startWorker",
            { scopeURL: `chrome-extension://${id}/` },
            session,
          );
        }
      }
    } catch {
      return unverified("browser-unreachable");
    }
    if (running === undefined) return unverified("extension-not-running");
    try {
      const answer = await cdp.send(
        "Runtime.evaluate",
        { expression: readExpression, awaitPromise: true, returnByValue: true },
        await attach(running),
      );
      if (answer.exceptionDetails !== undefined)
        return unverified("worker-unreadable");
      const read = (answer.result as { value?: unknown } | undefined)?.value;
      const verdict = paymentCardsVerdict(read);
      // The setting holds, but the browser runs another version than the one
      // Lazurio put next to its profile: the ordinary Chrome did not take the
      // new package after its start (`people/extension-package.ts`).
      return verdict.outcome === "ok" &&
        version !== null &&
        (read as { version?: unknown }).version !== version
        ? Object.freeze({
            outcome: "warn",
            reason: "browser-extension-outdated",
          })
        : verdict;
    } catch {
      return unverified("worker-unreadable");
    }
  } finally {
    // Closing the connection ends its sessions too.
    cdp.close();
  }
}

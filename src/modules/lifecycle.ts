import { dirname, join } from "node:path";
import type { ApplicationRunner } from "./application-runner";
import { object, text } from "./manifest";
import {
  type PreparationReason,
  PreparationRefused,
  preparationRefusal,
} from "./preparation-refusal";
import { parseProcessLaunch } from "./process-launch";
import { readModuleApplication } from "./read-application";
import {
  type RuntimeSecretFinding,
  RuntimeSecretUnavailable,
  runtimeSecretReasons,
} from "./runtime-secrets";
import {
  type RequiredSlotReason,
  RequiredSlotRefused,
} from "./sibling-origins";

/** How long a healthy status stands for the address answered with it. What a
 * caller reads in between (a checkout's commit, its builds) takes a few
 * milliseconds; when it takes longer, the listeners are looked at again. */
const lookStandsMs = 1_000;

type Selection = Readonly<{ company: string; module: string; package: string }>;
type Operation =
  | "start"
  | "status"
  | "open"
  | "stop"
  | "prepare"
  | "clean-prepare";
export type CoordinationRefusal = Readonly<{
  kind: "coordination-busy" | "preparation-recovery-required" | "closing";
}>;
type Plan = Extract<
  Awaited<ReturnType<typeof readModuleApplication>>,
  { kind: "declared-runtime-plan" }
>;
type PreparationFactory = (
  plan: Plan,
  cwd: string,
) => Promise<{
  run: (signal: AbortSignal) => Promise<{
    kind: "prepared" | "preparation-failed";
    // Why a preparation failed, when it is known, and the module-relative
    // file it concerns (decisions F23, F25).
    reason?: string;
    file?: string;
  }>;
  close: () => Promise<{ kind: "closed" | "incomplete" }>;
}>;

// The launch an adapter prepared, and the optional runtime secrets it
// starts without (decision F46): names and reasons only.
function launchOf(input: unknown): {
  launch: ReturnType<typeof parseProcessLaunch>;
  notProvided: readonly RuntimeSecretFinding[];
} {
  if (!input || typeof input !== "object" || Array.isArray(input))
    return { launch: parseProcessLaunch(input), notProvided: [] };
  const { secretsNotProvided, ...launch } = input as Record<string, unknown>;
  if (secretsNotProvided === undefined)
    return { launch: parseProcessLaunch(launch), notProvided: [] };
  if (
    !Array.isArray(secretsNotProvided) ||
    !secretsNotProvided.every(
      (entry) =>
        typeof entry?.name === "string" &&
        (runtimeSecretReasons as readonly string[]).includes(entry?.reason),
    )
  )
    throw new Error("Invalid runtime secrets not provided");
  return {
    launch: parseProcessLaunch(launch),
    notProvided: Object.freeze(
      secretsNotProvided.map((entry: RuntimeSecretFinding) =>
        Object.freeze({ name: entry.name, reason: entry.reason }),
      ),
    ),
  };
}

/** A built start (decision F58): the record of what the app serves
 * (`served.json` beside its builds), which the Platform's static server
 * reads at its start and again whenever it changes, so that a swap onto a
 * new build never restarts it. An app with its own server (the addendum of
 * 2026-10-21) is handed `output`, the installed output of the build it
 * starts with, when it has a client. */
export type BuiltServe = Readonly<{ served: string; output?: string }>;

function builtServe(input: BuiltServe): BuiltServe {
  const value = object(input, ["served"], ["output"]);
  const served = text(value.served, /^\/.*\/served\.json$/);
  const output = Object.hasOwn(value, "output")
    ? text(value.output, /^\/./)
    : undefined;
  if ([served, output ?? ""].some((path) => path.split("/").includes("..")))
    throw new Error("Invalid served path");
  return Object.freeze(output === undefined ? { served } : { served, output });
}

/** Whether a run was started from this declaration: its whole digest, or
 * for a built run the digest of what its process depends on (decision F58):
 * the static serving digest, or the app's own server's. */
const startedFrom = (plan: Plan, digest: string | null) =>
  digest !== null &&
  (plan.declarationDigest === digest ||
    plan.staticDigest === digest ||
    plan.serverDigest === digest);

function selection(input: unknown): Selection {
  const value = object(input, ["company", "module", "package"]);
  return Object.freeze({
    company: text(value.company, /^[A-Za-z0-9][A-Za-z0-9-]*$/),
    module: text(value.module, /^[a-z0-9][a-z0-9-]*$/),
    package: text(value.package, /\S/),
  });
}

// Instantiate once inside the existing local server/lifecycle owner, not once
// per CLI request. There is no locator, durable PID adoption or alternate ACL.
// The injected adapters are trusted application code, never request JSON.
// This core owns authorization, declaration revalidation and sequencing only.
// Process ownership, identity and listener ownership evidence live entirely
// behind `runner`; nothing here remembers which applications are running, so a
// new instance sees exactly what the runner's owner reports.
export function createApplicationLifecycle(adapters: {
  runner: ApplicationRunner;
  authorize: (
    selection: Selection,
    operation: Operation,
  ) => Promise<{ moduleDirectory: string }>;
  // The launch: `executable`, `cwd`, `args` and `env`, and optionally
  // `secretsNotProvided`, the optional runtime secrets the app starts
  // without (decision F46), which the start's answer reports.
  // With `production`, the app's own server from `main` (decision F58,
  // addendum of 2026-10-21): its `start_script` in production mode, handed
  // the installed output of its client's build when it has one.
  prepareLaunch: (
    plan: Plan,
    cwd: string,
    production?: Readonly<{ buildOutput: string | null }>,
  ) => Promise<unknown>;
  // The launch of a static app's built start (decision F58): the Platform's
  // static server on the app's declared listener, serving `serve.root`. It
  // runs nothing of the app, so it has no start-time step. Without it, a
  // static app's built start is `invalid-or-unavailable`.
  prepareStaticLaunch?: (
    plan: Plan,
    cwd: string,
    serve: BuiltServe,
  ) => Promise<unknown>;
  // Explicit module preparation. Preflight is read-only and checks its actual
  // dependency owner before any app stop. The effect owns bounded subprocess
  // cleanup; close remains retained if cleanup cannot be confirmed.
  preflightPreparation?: PreparationFactory;
  // Optional start-time step: the frozen install and the declared check, which
  // the adapter follows by the preparation script when the check fails
  // (decision F34), or the default preparation's install (F25). It is never a
  // clean install. Its subprocess ownership is retained in the same set and
  // drained by the same shutdown as preparation; a failure without a reason
  // is `prerequisites-not-ready`.
  preflightStartCheck?: PreparationFactory;
  // Separate explicit capability: never substitute ordinary preparation when
  // the caller asks to discard and regenerate derived dependencies.
  preflightCleanPreparation?: PreparationFactory;
  // Trusted composition boundary for cross-process exclusion. null selects owner
  // shutdown; the coordinator must drain its accepted mutations. `intent` lets the
  // composition choose the KIND of exclusion: a transaction that can die
  // half-written (preparation) versus coordination of operations whose truth
  // lives in the application's owner. It may refuse with a typed result instead
  // of running the action; it never runs the action more than once.
  coordinateMutation?: <T>(
    selection: Selection | null,
    action: () => Promise<T>,
    intent?: Operation,
  ) => Promise<T | CoordinationRefusal>;
}) {
  const runner = adapters.runner;
  let queue = Promise.resolve();
  let closing = false;
  const preparationAbort = new AbortController();
  const preparations = new Set<
    Awaited<ReturnType<NonNullable<typeof adapters.preflightPreparation>>>
  >();
  // What a healthy status was observed on, for the one `entrypoint` that may
  // answer from it. Keyed by the answer itself, so only this owner's own
  // observation counts, never one a caller composed; gone with the answer.
  const healthyLooks = new WeakMap<
    object,
    Readonly<{
      at: number;
      value: Selection;
      directory: string;
      run: Running;
      plan: Plan;
    }>
  >();
  const applicationDirectory = (value: Selection, directory: string) =>
    dirname(join(directory, value.package));
  function exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const result = queue.then(operation);
    queue = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  async function mutation<T>(
    value: Selection | null,
    operation: () => Promise<T>,
    intent?: Operation,
  ) {
    // Reject an invalid selection before an owner coordinator tries to resolve
    // its filesystem scope. The operation still rechecks authority under lock.
    if (adapters.coordinateMutation && value !== null && intent) {
      if (closing) return Object.freeze({ kind: "closing" as const });
      const directory = await authorized(value, intent);
      if (closing) return Object.freeze({ kind: "closing" as const });
      if (!directory) return Object.freeze({ kind: "denied" as const });
    }
    return adapters.coordinateMutation
      ? adapters.coordinateMutation(value, () => exclusive(operation), intent)
      : exclusive(operation);
  }
  async function authorized(value: Selection, operation: Operation) {
    try {
      const result = await adapters.authorize(value, operation);
      if (typeof result.moduleDirectory !== "string") return null;
      return result.moduleDirectory;
    } catch {
      return null;
    }
  }
  async function read(value: Selection, directory: string): Promise<Plan> {
    const plan = await readModuleApplication(directory, value.package);
    if (
      plan.kind !== "declared-runtime-plan" ||
      plan.runtime.company !== value.company ||
      plan.runtime.module !== value.module
    )
      throw new Error("Declared application identity mismatch");
    return plan;
  }
  type Held = Extract<
    Awaited<ReturnType<ApplicationRunner["inspect"]>>,
    { kind: "running" | "ended" }
  >;
  type Running = Extract<Held, { kind: "running" }>;
  const ownership = () => ({
    runner: runner.kind,
    // The interface may tell people that this application keeps running when
    // the Launchpad restarts. It is a property of the owner, not a promise of
    // persistence across a reboot.
    survivesLaunchpadRestart: runner.survivesOwnerExit,
  });
  // Shared answer for an owner that cannot be read, or a record under this
  // application's name that this owner did not create: nothing is touched.
  function unusable(state: Awaited<ReturnType<ApplicationRunner["inspect"]>>) {
    if (state.kind === "unavailable")
      return Object.freeze({ kind: "inspection-unavailable" as const });
    if (state.kind === "unrecognized")
      return Object.freeze({ kind: "service-unrecognized" as const });
    return null;
  }
  async function inspect(value: Selection, directory: string, state: Held) {
    if (state.kind === "ended")
      return Object.freeze({
        kind: "status" as const,
        ...ownership(),
        state: "ended" as const,
        result: state.result,
        ...(state.service ? { service: state.service } : {}),
        observedHealthy: false,
        listeners: Object.freeze([]),
      });
    // Observe the declaration this invocation was started from. A changed or
    // unreadable declaration is never observed as the running application.
    let plan: Plan | null = null;
    try {
      plan = await read(value, directory);
    } catch {
      plan = null;
    }
    const current = plan !== null && startedFrom(plan, state.declarationDigest);
    const listeners = [];
    if (plan && current)
      for (const listener of plan.listeners) {
        const { host, port, protocol, health } = listener;
        const observation = await runner.observeListener(value, {
          host,
          port,
          protocol,
          health,
        });
        listeners.push(Object.freeze({ id: listener.id, observation }));
      }
    const observation = Object.freeze({
      kind: "status" as const,
      ...ownership(),
      state: state.phase,
      executable: state.executable,
      ...(state.service ? { service: state.service } : {}),
      ...(current ? {} : { declarationChanged: true }),
      // Each endpoint is a snapshot, not a cross-listener atomic transaction.
      observedHealthy:
        !closing &&
        current &&
        state.phase === "running" &&
        listeners.every((item) => item.observation.kind === "observed-healthy"),
      listeners: Object.freeze(listeners),
    });
    if (observation.observedHealthy && plan)
      healthyLooks.set(
        observation,
        Object.freeze({
          at: performance.now(),
          value,
          directory,
          run: state,
          plan,
        }),
      );
    return observation;
  }
  // The browser address of a run observed healthy just now, once authority,
  // declaration and invocation are confirmed unchanged after that look.
  async function confirmedEntrypoint(
    value: Selection,
    directory: string,
    run: Running,
    plan: Plan,
  ) {
    const listener = plan.listeners.find((item) => item.role === "entrypoint");
    if (!listener || !["http", "https"].includes(listener.protocol))
      return Object.freeze({ kind: "no-browser-entrypoint" as const });
    if ((await authorized(value, "open")) !== directory)
      return Object.freeze({ kind: "denied" as const });
    try {
      if (JSON.stringify(await read(value, directory)) !== JSON.stringify(plan))
        return Object.freeze({ kind: "declaration-changed" as const });
    } catch {
      return Object.freeze({ kind: "declaration-changed" as const });
    }
    // The same invocation must still be running after the observation.
    const latest = await runner.inspect(value);
    if (
      closing ||
      latest.kind !== "running" ||
      latest.phase !== "running" ||
      latest.cwd !== run.cwd ||
      latest.declarationDigest !== run.declarationDigest ||
      latest.service?.invocationId !== run.service?.invocationId
    )
      return Object.freeze({ kind: "not-ready" as const });
    const host = listener.host.includes(":")
      ? `[${listener.host}]`
      : listener.host;
    // Execution-Machine loopback only, never production_url or the health path.
    // The interface owns browser opening / a qualified remote route. This is a
    // fresh observation, not proof that a browser opened or a function worked.
    return Object.freeze({
      kind: "local-entrypoint" as const,
      url: `${listener.protocol}://${host}:${listener.port}/`,
    });
  }
  // The start-time step (decisions F25, F34) inside a start or a build's
  // preparation: null when it passed, otherwise the answer that ends the
  // operation. Its subprocess ownership is retained like a preparation's.
  async function startCheck(
    value: Selection,
    directory: string,
    plan: Plan,
    cwd: string,
    check: NonNullable<typeof adapters.preflightStartCheck>,
  ) {
    const step = await check(plan, cwd);
    preparations.add(step);
    try {
      if (closing) return Object.freeze({ kind: "closing" as const });
      if ((await authorized(value, "start")) !== directory)
        return Object.freeze({ kind: "denied" as const });
      if (JSON.stringify(await read(value, directory)) !== JSON.stringify(plan))
        return Object.freeze({
          kind: "declaration-changed" as const,
        });
      const result = await step.run(preparationAbort.signal);
      if ((await step.close()).kind !== "closed")
        return Object.freeze({
          kind: "preparation-cleanup-required" as const,
        });
      preparations.delete(step);
      // A failure with a known reason keeps it (an install, a
      // preparation script, decisions F25 and F34); a declared
      // check that still fails is `prerequisites-not-ready`.
      if (result.kind !== "prepared")
        return Object.freeze(
          result.reason === undefined
            ? { kind: "prerequisites-not-ready" as const }
            : {
                kind: result.reason,
                ...(result.file === undefined ? {} : { file: result.file }),
              },
        );
      return null;
    } finally {
      if (preparations.has(step)) {
        try {
          if ((await step.close()).kind === "closed") preparations.delete(step);
        } catch {
          /* retain incomplete check ownership for shutdown */
        }
      }
    }
  }
  return Object.freeze({
    /** A built app's build (decision F58: a static app's output, or the
     * client of an app with its own server) begins with the app's start-time
     * step, as a start would run it, under the same exclusion: its
     * dependencies installed from the lockfile, its check, and its
     * preparation when the check fails. The build script itself runs
     * outside this queue, so that the Organization's other apps start and
     * stop while it builds. */
    prepareBuild(input: unknown) {
      const value = selection(input);
      return mutation(
        value,
        async () => {
          if (closing) return Object.freeze({ kind: "closing" as const });
          if (preparations.size)
            return Object.freeze({
              kind: "preparation-cleanup-required" as const,
            });
          const directory = await authorized(value, "start");
          if (!directory) return Object.freeze({ kind: "denied" as const });
          const cwd = applicationDirectory(value, directory);
          try {
            const plan = await read(value, directory);
            if (plan.runtime.static === null && plan.runtime.server === null)
              return Object.freeze({ kind: "not-static" as const });
            if (adapters.preflightStartCheck) {
              const refused = await startCheck(
                value,
                directory,
                plan,
                cwd,
                adapters.preflightStartCheck,
              );
              if (refused !== null) return refused;
            }
            if (
              JSON.stringify(await read(value, directory)) !==
              JSON.stringify(plan)
            )
              return Object.freeze({ kind: "declaration-changed" as const });
            return Object.freeze({ kind: "build-prepared" as const, cwd });
          } catch (error) {
            if (
              error instanceof PreparationRefused ||
              error instanceof RequiredSlotRefused ||
              error instanceof RuntimeSecretUnavailable
            )
              throw error;
            return Object.freeze({ kind: "invalid-or-unavailable" as const });
          }
        },
        "start",
      );
    },
    prepare(input: unknown, mode: "prepare" | "clean-prepare" = "prepare") {
      if (!["prepare", "clean-prepare"].includes(mode))
        throw new Error("Invalid preparation mode");
      const value = selection(input);
      const preflight =
        mode === "clean-prepare"
          ? adapters.preflightCleanPreparation
          : adapters.preflightPreparation;
      return mutation(
        value,
        async () => {
          if (closing) return Object.freeze({ kind: "closing" as const });
          if (!preflight)
            return Object.freeze({ kind: "preparation-unavailable" as const });
          if (preparations.size)
            return Object.freeze({
              kind: "preparation-cleanup-required" as const,
            });
          const directory = await authorized(value, mode);
          if (!directory) return Object.freeze({ kind: "denied" as const });
          if (closing) return Object.freeze({ kind: "closing" as const });
          // Until shared-owner overlap resolution is composed, do not mutate
          // dependencies while any other managed app could be consuming them.
          const held = await runner.list();
          if (held.kind !== "listed")
            return Object.freeze({ kind: "inspection-unavailable" as const });
          if (
            held.applications.some((item) => item.id !== runner.identify(value))
          )
            return Object.freeze({ kind: "other-app-managed" as const });
          const state = await runner.inspect(value);
          const refused = unusable(state);
          if (refused) return refused;
          const run =
            state.kind === "running" || state.kind === "ended" ? state : null;
          if (run && run.cwd !== applicationDirectory(value, directory))
            return Object.freeze({ kind: "scope-changed" as const });
          // A session application exists only inside this session and is stopped
          // for its own preparation. An application owned by the service manager may be
          // in use by people who never asked for this: refuse before any effect.
          if (run?.kind === "running" && runner.survivesOwnerExit)
            return Object.freeze({ kind: "application-running" as const });
          let plan: Plan;
          let preparation: Awaited<
            ReturnType<NonNullable<typeof adapters.preflightPreparation>>
          >;
          try {
            plan = await read(value, directory);
            preparation = await preflight(
              plan,
              applicationDirectory(value, directory),
            );
          } catch (error) {
            // A preparation refused for a known reason keeps it, with its
            // file relative to the module (decision F25), as does a module
            // data mount that could not be provided, with its slot
            // (launchpad-parity B7); nothing was stopped. An answer, not a
            // throw: a throw would leave the transaction's retained record
            // behind.
            const refused: Readonly<{
              reason: PreparationReason | RequiredSlotReason;
              file: string;
            }> | null =
              error instanceof RequiredSlotRefused
                ? { reason: error.reason, file: error.slot }
                : preparationRefusal(error, directory);
            return Object.freeze({
              kind: "preparation-preflight-failed" as const,
              ...refused,
            });
          }
          preparations.add(preparation);
          try {
            if (closing) return Object.freeze({ kind: "closing" as const });
            if ((await authorized(value, mode)) !== directory)
              return Object.freeze({ kind: "denied" as const });
            if (
              JSON.stringify(await read(value, directory)) !==
              JSON.stringify(plan)
            )
              return Object.freeze({ kind: "declaration-changed" as const });
            if (run) {
              if ((await authorized(value, "stop")) !== directory)
                return Object.freeze({ kind: "denied" as const });
              if ((await runner.stop(value)).kind !== "group-stopped")
                return Object.freeze({
                  kind: "preparation-cleanup-required" as const,
                });
            }
            if (closing) return Object.freeze({ kind: "closing" as const });
            if ((await authorized(value, mode)) !== directory)
              return Object.freeze({ kind: "denied" as const });
            if (closing) return Object.freeze({ kind: "closing" as const });
            if (
              JSON.stringify(await read(value, directory)) !==
              JSON.stringify(plan)
            )
              return Object.freeze({ kind: "declaration-changed" as const });
            // The owner's view immediately before the effect: dependencies are
            // never changed beneath an application that is running right now.
            if ((await runner.inspect(value)).kind !== "not-running")
              return Object.freeze({
                kind: runner.survivesOwnerExit
                  ? ("application-running" as const)
                  : ("preparation-cleanup-required" as const),
              });
            const result = await preparation.run(preparationAbort.signal);
            if ((await preparation.close()).kind !== "closed")
              return Object.freeze({
                kind: "preparation-cleanup-required" as const,
              });
            preparations.delete(preparation);
            if (
              JSON.stringify(await read(value, directory)) !==
              JSON.stringify(plan)
            )
              return Object.freeze({ kind: "declaration-changed" as const });
            return Object.freeze(result);
          } catch {
            return Object.freeze({ kind: "preparation-failed" as const });
          } finally {
            if (preparations.has(preparation)) {
              try {
                if ((await preparation.close()).kind === "closed")
                  preparations.delete(preparation);
              } catch {
                /* retained for owner shutdown; never claim ready */
              }
            }
          }
        },
        mode,
      );
    },
    /** Start the app: its development script, or with `serve` its built
     * version (decision F58): a static app's output through the Platform's
     * static server, which runs nothing of the app and so has no start-time
     * step, or the app's own server in production mode after it (the
     * addendum of 2026-10-21). */
    start(input: unknown, serve?: BuiltServe) {
      const value = selection(input);
      const served = serve === undefined ? undefined : builtServe(serve);
      return mutation(
        value,
        async () => {
          if (closing) return Object.freeze({ kind: "closing" as const });
          if (preparations.size)
            return Object.freeze({
              kind: "preparation-cleanup-required" as const,
            });
          const directory = await authorized(value, "start");
          if (!directory) return Object.freeze({ kind: "denied" as const });
          if (closing) return Object.freeze({ kind: "closing" as const });
          const cwd = applicationDirectory(value, directory);
          const existing = await runner.inspect(value);
          const refused = unusable(existing);
          if (refused) return refused;
          if (existing.kind === "running" || existing.kind === "ended") {
            if (existing.cwd !== cwd)
              return Object.freeze({ kind: "scope-changed" as const });
            if (existing.kind === "running")
              return Object.freeze({ kind: "already-managed" as const });
            // An ended record is cleared by this Start only when its owner has
            // proved that no process remains; otherwise Stop must confirm it.
            if (existing.cleanup === "explicit-stop")
              return Object.freeze({
                kind: "application-cleanup-required" as const,
              });
          }
          let plan: Plan;
          let launch: ReturnType<typeof parseProcessLaunch>;
          let notProvided: readonly RuntimeSecretFinding[] = [];
          try {
            plan = await read(value, directory);
            if (served !== undefined && plan.runtime.server === null) {
              if (
                plan.runtime.static === null ||
                adapters.prepareStaticLaunch === undefined
              )
                return Object.freeze({
                  kind: "invalid-or-unavailable" as const,
                });
              ({ launch, notProvided } = launchOf(
                await adapters.prepareStaticLaunch(plan, cwd, served),
              ));
            } else {
              if (adapters.preflightStartCheck) {
                const refused = await startCheck(
                  value,
                  directory,
                  plan,
                  cwd,
                  adapters.preflightStartCheck,
                );
                if (refused !== null) return refused;
              }
              if (closing) return Object.freeze({ kind: "closing" as const });
              ({ launch, notProvided } = launchOf(
                await adapters.prepareLaunch(
                  plan,
                  cwd,
                  served === undefined
                    ? undefined
                    : { buildOutput: served.output ?? null },
                ),
              ));
            }
            if (launch.cwd !== cwd) throw new Error("Launch path mismatch");
            if (
              JSON.stringify(await read(value, directory)) !==
              JSON.stringify(plan)
            )
              return Object.freeze({ kind: "declaration-changed" as const });
          } catch (error) {
            // A preparation refused for a known reason is named by its
            // caller (decision F25), as is a required slot that is not there
            // (root decision 0176 point 4); nothing was started.
            if (
              error instanceof PreparationRefused ||
              error instanceof RequiredSlotRefused ||
              error instanceof RuntimeSecretUnavailable
            )
              throw error;
            return Object.freeze({ kind: "invalid-or-unavailable" as const });
          }
          if (closing) return Object.freeze({ kind: "closing" as const });
          if ((await authorized(value, "start")) !== directory)
            return Object.freeze({ kind: "denied" as const });
          try {
            if (
              JSON.stringify(await read(value, directory)) !==
              JSON.stringify(plan)
            )
              return Object.freeze({ kind: "declaration-changed" as const });
          } catch {
            return Object.freeze({ kind: "declaration-changed" as const });
          }
          if (closing) return Object.freeze({ kind: "closing" as const });
          // The toolchain adapter must honor the declared script and prerequisites.
          // Stable cooperative filesystem custody remains required until spawn.
          // The runner serializes nothing itself: this owner's queue does. It
          // refuses a claimed or observed port before it creates any process.
          // Absence is not an OS reservation; status still checks ownership.
          const started = await runner.start(
            Object.freeze({
              application: value,
              launch,
              // A built run carries what its process depends on only: the
              // static server's serving part, or the app's own server's
              // (decision F58).
              declarationDigest:
                served === undefined
                  ? plan.declarationDigest
                  : (plan.serverDigest ??
                    plan.staticDigest ??
                    plan.declarationDigest),
              ports: Object.freeze(plan.listeners.map((item) => item.port)),
            }),
          );
          return started.kind === "started" && notProvided.length > 0
            ? Object.freeze({ ...started, secretsNotProvided: notProvided })
            : started;
        },
        "start",
      );
    },
    /** The browser address of a running app. With `seen`, the healthy
     * `status` this owner answered a moment ago, it does not look at the
     * listeners again: it answers from that look, once, for the same app and
     * within `lookStandsMs`, after the same final checks. With any other
     * `seen` it looks for itself. */
    async entrypoint(input: unknown, seen?: object) {
      const value = selection(input);
      if (closing) return Object.freeze({ kind: "closing" as const });
      const look = seen === undefined ? undefined : healthyLooks.get(seen);
      if (seen !== undefined) healthyLooks.delete(seen);
      if (
        look !== undefined &&
        performance.now() - look.at < lookStandsMs &&
        look.value.company === value.company &&
        look.value.module === value.module &&
        look.value.package === value.package
      )
        return confirmedEntrypoint(value, look.directory, look.run, look.plan);
      const directory = await authorized(value, "open");
      if (!directory) return Object.freeze({ kind: "denied" as const });
      const run = await runner.inspect(value);
      const refused = unusable(run);
      if (refused) return refused;
      if (run.kind !== "running" && run.kind !== "ended")
        return Object.freeze({ kind: "not-managed" as const });
      if (run.cwd !== applicationDirectory(value, directory))
        return Object.freeze({ kind: "scope-changed" as const });
      if (run.kind === "ended")
        return Object.freeze({ kind: "not-ready" as const });
      let plan: Plan;
      try {
        plan = await read(value, directory);
      } catch {
        return Object.freeze({ kind: "declaration-changed" as const });
      }
      if (!startedFrom(plan, run.declarationDigest))
        return Object.freeze({ kind: "declaration-changed" as const });
      const listener = plan.listeners.find(
        (item) => item.role === "entrypoint",
      );
      if (!listener || !["http", "https"].includes(listener.protocol))
        return Object.freeze({ kind: "no-browser-entrypoint" as const });
      const observation = await inspect(value, directory, run);
      if (!observation.observedHealthy)
        return Object.freeze({
          kind:
            "declarationChanged" in observation
              ? ("declaration-changed" as const)
              : ("not-ready" as const),
        });
      return confirmedEntrypoint(value, directory, run, plan);
    },
    async status(input: unknown) {
      const value = selection(input);
      const directory = await authorized(value, "status");
      if (!directory) return Object.freeze({ kind: "denied" as const });
      const run = await runner.inspect(value);
      const refused = unusable(run);
      if (refused) return refused;
      if (run.kind !== "running" && run.kind !== "ended")
        return Object.freeze({ kind: "not-managed" as const });
      if (run.cwd !== applicationDirectory(value, directory))
        return Object.freeze({ kind: "scope-changed" as const });
      return inspect(value, directory, run);
    },
    stop(input: unknown) {
      const value = selection(input);
      return mutation(
        value,
        async () => {
          const directory = await authorized(value, "stop");
          if (!directory) return Object.freeze({ kind: "denied" as const });
          const run = await runner.inspect(value);
          const refused = unusable(run);
          if (refused) return refused;
          if (run.kind !== "running" && run.kind !== "ended")
            return Object.freeze({ kind: "not-managed" as const });
          if (run.cwd !== applicationDirectory(value, directory))
            return Object.freeze({ kind: "scope-changed" as const });
          return runner.stop(value);
        },
        "stop",
      );
    },
    close() {
      closing = true;
      preparationAbort.abort();
      return mutation(null, async () => {
        for (const preparation of preparations) {
          try {
            if ((await preparation.close()).kind === "closed")
              preparations.delete(preparation);
          } catch {
            /* retain incomplete owned work */
          }
        }
        // The runner decides what owner shutdown means: a session runner drains
        // every group it started, a service runner leaves applications running.
        const applications = await runner.close();
        return Object.freeze({
          kind:
            applications.kind !== "closed" || preparations.size
              ? ("incomplete" as const)
              : ("closed" as const),
        });
      });
    },
  });
}

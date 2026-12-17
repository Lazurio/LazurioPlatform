import { describe, expect, test } from "bun:test";
import type { MachineBinding } from "../src/folder/machine-binding";
import { ownerIdentity, shellDocument } from "../src/launchpad/shell-document";
import {
  isBuddysOwnPage,
  parseShell,
  parseShellAccount,
  type ShellEnvironment,
  type ShellIdentity,
} from "../src/shell/contract";
import {
  appVersionOf,
  envFrame,
  pageFrame,
  sameIdentity,
  versionFrame,
  versionHelpLabel,
  versionHelpUrl,
} from "../src/shell/env-frame";
import { frameCss } from "../src/shell/frame-styles";
import { bindings } from "./fixtures/machine-bindings";

/** The "?" of a version's label in Czech (Matěj, 2026-12-07). */
const help = (version: "STAGING" | "DEV") => ({
  url: versionHelpUrl("cs"),
  label: versionHelpLabel(version, "cs"),
});

// The frame of decision 0248's addendum of 2026-11-15 and 0180's: a page of
// another person's Environment has a red frame, a page of a shared one (a
// Team Environment, Henry, the services Environment of a server) a blue
// one, and the person's own has none. Whose it is comes from the document
// the Environment answers behind its gateway, never from the page, and the
// viewer from the Lazurio account. Both are compared only by an identity
// that survives a rename (the Lazurio Auth subject, the immutable GitHub
// id), never by a login or a username; an unknown side always gets a frame.

const apps = {
  apps: "https://launchpad.example-env.lazurio.io/",
  chat: null,
  automate: null,
};

const env = (fields: Partial<ShellEnvironment>): ShellEnvironment => ({
  id: "example-env",
  label: null,
  kind: "work",
  organizations: ["example"],
  assignee: null,
  apps,
  ...fields,
});

const matejSubject = "https://auth.lazurio.ai/realms/workspace/1111";
const janaSubject = "https://auth.lazurio.ai/realms/workspace/2222";
const matej: ShellIdentity = { subject: matejSubject, githubId: 101 };
const jana: ShellIdentity = { subject: janaSubject, githubId: 202 };

describe("sameIdentity", () => {
  test("the owner by what the Environment records: its subject, else its GitHub id", () => {
    expect(sameIdentity(matej, matej)).toBe(true);
    expect(sameIdentity({ githubId: 101 }, { githubId: 101 })).toBe(true);
    // An Environment that records only the GitHub id (a principal's personal
    // one, a work one assigned by GitHub id) is the viewer's when their
    // account is linked to that GitHub id (Matěj, 2026-11-27).
    expect(sameIdentity({ githubId: 101 }, matej)).toBe(true);
    expect(sameIdentity({ githubId: 101 }, jana)).toBe(false);
    expect(sameIdentity({ githubId: 101 }, { subject: matejSubject })).toBe(
      false,
    );
    // An Environment that records a subject asks for that subject.
    expect(sameIdentity(matej, { githubId: 101 })).toBe(false);
    expect(
      sameIdentity({ subject: matejSubject }, { subject: matejSubject }),
    ).toBe(true);
    expect(sameIdentity(matej, jana)).toBe(false);
    expect(sameIdentity({ subject: matejSubject }, { githubId: 101 })).toBe(
      false,
    );
    // The subject decides where the Environment has one, whatever the GitHub
    // ids say.
    expect(
      sameIdentity(
        { subject: matejSubject, githubId: 101 },
        { subject: janaSubject, githubId: 101 },
      ),
    ).toBe(false);
    expect(sameIdentity(undefined, matej)).toBe(false);
    expect(sameIdentity(matej, null)).toBe(false);
    expect(sameIdentity({}, matej)).toBe(false);
  });
});

describe("envFrame", () => {
  test("the person's own work Environment has no frame, another person's a red one with their name", () => {
    const janas = env({
      assignee: "jana",
      assigneeName: "Jana Dvořáková",
      ownerIdentity: jana,
    });
    expect(envFrame(janas, jana)).toBeNull();
    expect(envFrame(janas, matej)).toEqual({
      tone: "person",
      login: "jana",
      name: "Jana Dvořáková",
      kind: "work",
    });
  });

  test("a personal Environment is the viewer's own only by its owner's identity", () => {
    const own = env({
      kind: "personal",
      organizations: [],
      owner: "matej",
      ownerIdentity: matej,
    });
    expect(envFrame(own, matej)).toBeNull();
    expect(envFrame(own, jana)).toEqual({
      tone: "person",
      login: "matej",
      name: null,
      kind: "personal",
    });
  });

  test("a GitHub rename or relink keeps the person's own Environment unframed", () => {
    // The login shown changed after a rename; the subject and GitHub id did not.
    const renamed = env({ assignee: "matej-new", ownerIdentity: matej });
    expect(envFrame(renamed, matej)).toBeNull();
    // A relinked GitHub account: another GitHub id, the same Lazurio account.
    const relinked = env({
      kind: "personal",
      organizations: [],
      owner: "matej",
      ownerIdentity: { subject: matejSubject, githubId: 999 },
    });
    expect(envFrame(relinked, matej)).toBeNull();
  });

  test("the person's own Environments that record them by GitHub id alone have no frame, another person's a red one", () => {
    // A work Environment assigned by GitHub id and a personal one its GitHub
    // principal owns, viewed by a Lazurio account linked to that GitHub id
    // (Matěj, 2026-11-27: no frame on one's own Work or Personal Environment).
    const work = env({ assignee: "matej", ownerIdentity: { githubId: 101 } });
    const personal = env({
      kind: "personal",
      organizations: [],
      owner: "matej",
      ownerIdentity: { githubId: 101 },
    });
    expect(envFrame(work, matej)).toBeNull();
    expect(envFrame(personal, matej)).toBeNull();
    expect(envFrame(work, jana)?.tone).toBe("person");
    expect(envFrame(personal, jana)?.tone).toBe("person");
  });

  test("a login equal to the viewer's username never makes another person's Environment the viewer's", () => {
    // Jana's GitHub login is "matej", the viewer's frozen Lazurio username.
    const work = env({ assignee: "matej", ownerIdentity: jana });
    expect(envFrame(work, matej)?.tone).toBe("person");
    const personal = env({
      kind: "personal",
      organizations: [],
      owner: "matej",
      ownerIdentity: jana,
    });
    expect(envFrame(personal, matej)?.tone).toBe("person");
  });

  test("an Environment without an identity is framed for a known viewer; an unknown viewer gets no frame of the place", () => {
    expect(envFrame(env({ assignee: "matej" }), matej)?.tone).toBe("person");
    expect(
      envFrame(
        env({ kind: "personal", organizations: [], owner: "matej" }),
        matej,
      ),
    ).toEqual({ tone: "person", login: "matej", name: null, kind: "personal" });
    // A viewer not known yet draws no frame of the place (Matěj,
    // 2026-11-28): the account decides once it is read.
    expect(
      envFrame(env({ assignee: "jana", ownerIdentity: jana }), null),
    ).toBeNull();
  });

  test("Team Environments, Henry and the services Environment of a server are framed blue for everyone", () => {
    expect(
      envFrame(env({ kind: "team", label: "Team Lazurio" }), matej),
    ).toEqual({ tone: "shared", shared: "team", name: "Team Lazurio" });
    expect(
      envFrame(
        env({ kind: "team", label: "Team Lazurio", name: "Lazurio 2" }),
        matej,
      ),
    ).toEqual({ tone: "shared", shared: "team", name: "Lazurio 2" });
    expect(envFrame(env({ kind: "automated", label: "Henry" }), matej)).toEqual(
      { tone: "shared", shared: "henry", name: "Henry" },
    );
    expect(
      envFrame(env({ label: "Služby serveru", services: true }), matej),
    ).toEqual({ tone: "shared", shared: "services", name: "Služby serveru" });
    // A work Environment assigned to nobody is shared, never the viewer's.
    expect(envFrame(env({}), matej)).toEqual({
      tone: "shared",
      shared: "work",
      name: null,
    });
  });

  test("the person's own computer and a page of no Environment have no frame", () => {
    expect(
      envFrame(env({ kind: "workstation", organizations: [] }), null),
    ).toBeNull();
    expect(envFrame(undefined, matej)).toBeNull();
  });
});

describe("the members that say whose an Environment is (additive in v1)", () => {
  const document = (environment: Record<string, unknown>) => ({
    schema: "lazurio.shell.v1",
    locale: "cs",
    operator: { initials: null, login: null, avatar: null },
    current: "example-env",
    environments: [
      {
        id: "example-env",
        label: null,
        kind: "work",
        organizations: [],
        assignee: null,
        apps,
        ...environment,
      },
    ],
    organizations: [],
    dashboard: "https://dashboard.lazurio.ai/",
    account: "https://dashboard.lazurio.ai/settings",
    addOrganization: null,
  });

  test("an Environment keeps its owner's login, identity and the services mark", () => {
    const personal = parseShell(
      document({ kind: "personal", owner: "jana", ownerIdentity: jana }),
    );
    expect(personal?.environments[0]?.owner).toBe("jana");
    expect(personal?.environments[0]?.ownerIdentity).toEqual(jana);
    const work = parseShell(
      document({ assignee: "jana", ownerIdentity: { githubId: 202 } }),
    );
    expect(work?.environments[0]?.ownerIdentity).toEqual({ githubId: 202 });
    const services = parseShell(document({ services: true }));
    expect(services?.environments[0]?.services).toBe(true);
  });

  test("a misplaced or malformed member is left out, never the Environment", () => {
    for (const extra of [
      { owner: "jana" },
      { kind: "personal", owner: "not a login" },
      { services: "yes" },
      { kind: "team", services: true },
      { kind: "team", ownerIdentity: jana },
      { ownerIdentity: {} },
      { ownerIdentity: { githubId: 0 } },
      { ownerIdentity: { subject: "jana" } },
      { ownerIdentity: { login: "jana" } },
      { ownerIdentity: { ...jana, login: "jana" } },
    ]) {
      const shell = parseShell(document(extra));
      expect(shell?.environments).toHaveLength(1);
      expect(shell?.environments[0]?.owner).toBeUndefined();
      expect(shell?.environments[0]?.ownerIdentity).toBeUndefined();
      expect(shell?.environments[0]?.services).toBeUndefined();
    }
  });

  const account = (identity: unknown) => ({
    schema: "lazurio.account.v1",
    locale: "cs",
    operator: { initials: null, login: "matej", avatar: null },
    environments: [],
    organizations: [],
    last: null,
    ...(identity === undefined ? {} : { identity }),
  });

  test("the account document carries the viewer's identity, and a malformed one is left out", () => {
    expect(parseShellAccount(account(matej))?.identity).toEqual(matej);
    expect(parseShellAccount(account({ githubId: 101 }))?.identity).toEqual({
      githubId: 101,
    });
    for (const wrong of [
      undefined,
      {},
      { githubId: -1 },
      { login: "matej" },
      "matej",
    ]) {
      const parsed = parseShellAccount(account(wrong));
      expect(parsed).not.toBeNull();
      expect(parsed?.identity).toBeUndefined();
    }
  });
});

describe("the identity the Launchpad writes (ownerIdentity)", () => {
  const subject = "https://auth.lazurio.ai/realms/workspace/3333";
  const withOwner = (owner: unknown) =>
    ({ ...bindings.personal, owner }) as MachineBinding;
  const assigned = (assignment: unknown) =>
    ({
      ...bindings.organization,
      owner: { ...bindings.organization.owner, assignment },
    }) as MachineBinding;

  test("a personal Environment's owner by their GitHub id or their Lazurio account, never by a login", () => {
    expect(ownerIdentity(bindings.personal, "personal")).toEqual({
      githubId: 12345,
    });
    expect(
      ownerIdentity(
        withOwner({
          kind: "account",
          username: "example",
          subject,
          github: null,
        }),
        "personal",
      ),
    ).toEqual({ subject });
    expect(
      ownerIdentity(
        withOwner({
          kind: "account",
          username: "example",
          subject,
          github: { login: "renamed", id: 777 },
        }),
        "personal",
      ),
    ).toEqual({ subject, githubId: 777 });
  });

  test("a work Environment's assigned person, and nobody for a Team, Henry, the services Environment or no assignment", () => {
    expect(
      ownerIdentity(
        assigned({ kind: "operator", githubLogin: "example", githubId: 12345 }),
        "work",
      ),
    ).toEqual({ githubId: 12345 });
    expect(
      ownerIdentity(
        assigned({
          kind: "operator",
          account: { username: "example", subject, github: null },
        }),
        "work",
      ),
    ).toEqual({ subject });
    expect(ownerIdentity(bindings.organization, "work")).toBeNull();
    expect(ownerIdentity(bindings.assignedTeam, "team")).toBeNull();
    expect(ownerIdentity(bindings.automated, "automated")).toBeNull();
    expect(ownerIdentity(assigned({ kind: "services" }), "work")).toBeNull();
    expect(ownerIdentity(null, "workstation")).toBeNull();
  });

  test("the shell document carries it, so a page of the person's own Environment is unframed for them only", () => {
    const shell = shellDocument({
      preset: "hosted-personal",
      machine: bindings.personalEntry,
      locale: "en",
      catalog: { kind: "catalog", organizations: [] },
    });
    const environment = shell.environments[0];
    expect(environment?.ownerIdentity).toEqual({ githubId: 12345 });
    expect(envFrame(environment, { githubId: 12345 })).toBeNull();
    expect(envFrame(environment, { githubId: 54321 })?.tone).toBe("person");
    // The principal signed in with their Lazurio account, linked to that
    // GitHub id, is the owner: no frame (Matěj, 2026-11-27).
    expect(
      envFrame(environment, { subject: matejSubject, githubId: 12345 }),
    ).toBeNull();
    expect(
      envFrame(environment, { subject: matejSubject, githubId: 54321 })?.tone,
    ).toBe("person");
    expect(envFrame(environment, { subject: matejSubject })?.tone).toBe(
      "person",
    );
    expect(envFrame(environment, null)).toBeNull();
  });
});

// The version's frame (0249's addendum of 2026-11-22, decided 2026-11-23),
// as the approved prototype draws it (LazurioDevelopment
// prototypes-lazurio#149): a Module's app blue with "STAGING" solid or
// "DEV" dashed; a shared Environment blue with its label; another person's
// red with its label; the person's own page outside an app nothing.
describe("versionFrame", () => {
  const own = env({
    assignee: "matej",
    assigneeName: "Matěj Example",
    ownerIdentity: matej,
  });
  const janas = env({
    id: "jana-env",
    assignee: "jana",
    assigneeName: "Jana Example",
    ownerIdentity: jana,
  });
  const team = env({
    id: "team-env",
    kind: "team",
    label: "Výroba",
    name: "Výroba",
  });

  test("a version's label leads to the explanation of DEV, STAGING and PROD in the page's language", () => {
    expect(versionFrame(own, matej, "staging", "cs")?.help).toEqual({
      url: "https://documentation.lazurio.ai/cs/guide/app-versions/?utm_source=frame&utm_medium=product&utm_campaign=app-versions",
      label: "Co znamená STAGING?",
    });
    expect(versionFrame(janas, matej, "dev", "en")?.help).toEqual({
      url: "https://documentation.lazurio.ai/en/guide/app-versions/?utm_source=frame&utm_medium=product&utm_campaign=app-versions",
      label: "What does DEV mean?",
    });
    // No version, no "?": only whose Environment it is (0248).
    expect(versionFrame(janas, matej, null, "cs")?.help).toBeNull();
    expect(versionFrame(team, matej, null, "en")?.help).toBeNull();
  });

  test("STAGING and DEV on the person's own Environment: blue, the version alone", () => {
    expect(versionFrame(own, matej, "staging", "cs")).toEqual({
      tone: "blue",
      dashed: false,
      version: "STAGING",
      environment: null,
      help: help("STAGING"),
    });
    expect(versionFrame(own, matej, "dev", "cs")).toEqual({
      tone: "blue",
      dashed: true,
      version: "DEV",
      environment: null,
      help: help("DEV"),
    });
  });

  test("a shared Environment stays blue and its label says so; another person's is red", () => {
    expect(versionFrame(team, matej, "staging", "cs")).toEqual({
      tone: "blue",
      dashed: false,
      version: "STAGING",
      environment: "Týmové Prostředí · Výroba",
      help: help("STAGING"),
    });
    expect(versionFrame(janas, matej, "dev", "cs")).toEqual({
      tone: "red",
      dashed: true,
      version: "DEV",
      environment: "Jana Example · Pracovní Prostředí",
      help: help("DEV"),
    });
    expect(versionFrame(janas, matej, "staging", "en")?.environment).toBe(
      "Jana Example · Work Environment",
    );
  });

  test("outside a Module's app only 0248's frame: none on the person's own", () => {
    expect(versionFrame(own, matej, null, "cs")).toBeNull();
    expect(versionFrame(team, matej, null, "cs")).toEqual({
      tone: "blue",
      dashed: false,
      version: null,
      environment: "Týmové Prostředí · Výroba",
      help: null,
    });
    expect(versionFrame(janas, matej, null, "cs")?.tone).toBe("red");
  });

  test("an unknown page shows its version; an unknown viewer gets no frame of the place", () => {
    // No document yet: a Module's app still shows its version.
    expect(versionFrame(undefined, null, "staging", "cs")).toEqual({
      tone: "blue",
      dashed: false,
      version: "STAGING",
      environment: null,
      help: help("STAGING"),
    });
    // The viewer not known (the account still being read, or not readable):
    // no frame of the place, so the person's own Environment is never framed
    // as another's while it loads (Matěj, 2026-11-28); a Module's app keeps
    // its version's frame, blue and without a label.
    expect(versionFrame(own, null, "staging", "cs")).toEqual({
      tone: "blue",
      dashed: false,
      version: "STAGING",
      environment: null,
      help: help("STAGING"),
    });
  });

  // A Module app's page in an Environment (0249's addendum of 2026-12-06):
  // `version="staging"` belongs only over a verified STAGING copy of the
  // Module's data; the Launchpad delivers every other page with no
  // version. The page then
  // is the app itself: no frame on the person's own Environment, 0248's
  // alone on another's or a shared one, and never the label "STAGING".
  test("a Module app's page with and without STAGING, on the person's own Environment and on another's", () => {
    const staging = appVersionOf("staging");
    const app = appVersionOf(null);
    expect(versionFrame(own, matej, staging, "cs")).toEqual({
      tone: "blue",
      dashed: false,
      version: "STAGING",
      environment: null,
      help: help("STAGING"),
    });
    expect(versionFrame(own, matej, app, "cs")).toBeNull();
    expect(versionFrame(janas, matej, staging, "cs")).toEqual({
      tone: "red",
      dashed: false,
      version: "STAGING",
      environment: "Jana Example · Pracovní Prostředí",
      help: help("STAGING"),
    });
    expect(versionFrame(janas, matej, app, "cs")).toEqual({
      tone: "red",
      dashed: false,
      version: null,
      environment: "Jana Example · Pracovní Prostředí",
      help: null,
    });
    expect(versionFrame(team, matej, app, "cs")).toEqual({
      tone: "blue",
      dashed: false,
      version: null,
      environment: "Týmové Prostředí · Výroba",
      help: null,
    });
    // DEV, which the module kit names, is unchanged.
    expect(versionFrame(own, matej, appVersionOf("dev"), "cs")).toEqual({
      tone: "blue",
      dashed: true,
      version: "DEV",
      environment: null,
      help: help("DEV"),
    });
  });

  test("the attribute names the two versions and production", () => {
    expect(appVersionOf("staging")).toBe("staging");
    expect(appVersionOf("dev")).toBe("dev");
    expect(appVersionOf("production")).toBe("production");
    expect(appVersionOf("prod")).toBeNull();
    expect(appVersionOf(null)).toBeNull();
  });

  // The application host's gateway delivers `<lazurio-buddy
  // version="production">` and serves no document (Machines#1578): the page
  // is no Environment's and is never framed, though its document is missing.
  test("a production Application is never framed, even without its document", () => {
    expect(versionFrame(undefined, null, "production", "cs", true)).toBeNull();
    expect(versionFrame(undefined, null, "production", "en", false)).toBeNull();
    // Without the attribute, a page whose document is missing stays framed.
    expect(versionFrame(undefined, null, null, "cs", true)?.tone).toBe("red");
  });

  // A DEV page on the loopback of the Environment it is built in has no
  // document and no account read: it is framed as its version, blue and
  // dashed, never as an unknown person's place. STAGING without its
  // document and a page without a version stay red (review of #1244).
  test("a DEV page without its document is framed blue as DEV, nothing else changes", () => {
    expect(versionFrame(undefined, null, "dev", "cs", true)).toEqual({
      tone: "blue",
      dashed: true,
      version: "DEV",
      environment: null,
      help: help("DEV"),
    });
    expect(versionFrame(undefined, null, "staging", "cs", true)).toEqual({
      tone: "red",
      dashed: false,
      version: "STAGING",
      environment: null,
      help: help("STAGING"),
    });
    expect(versionFrame(undefined, null, null, "en", true)?.tone).toBe("red");
    expect(versionFrame(undefined, null, "production", "cs", true)).toBeNull();
  });

  test("the frame never takes a click, DEV is dashed, the version never gives way", () => {
    expect(frameCss).toContain("pointer-events: none");
    expect(frameCss).toMatch(
      /\.frame\[data-dashed\] \{\s*border-style: dashed;/,
    );
    expect(frameCss).toMatch(/\.version \{[^}]*flex: none;/);
    expect(frameCss).toMatch(/\.environment \{[^}]*text-overflow: ellipsis;/);
    expect(frameCss).toContain('.frame[data-tone="red"]');
    expect(frameCss).toMatch(/@media print/);
  });
});

// Matěj, 2026-11-28: on 0.1.29 the person's own Environment flashed red with
// their own name while the page loaded, because the account (who views) is
// read after the page's document (whose Environment it is). And his own
// Buddy's window stayed framed red. Neither may be framed.
describe("no frame while who views is not known, none on Buddy's own page", () => {
  const owner = {
    subject: "https://auth.example/realms/workspace/7",
    githubId: 7,
  };
  const other = {
    subject: "https://auth.example/realms/workspace/8",
    githubId: 8,
  };
  const work = env({
    assignee: "ada",
    assigneeName: "Ada",
    ownerIdentity: owner,
  });
  const personal = env({
    id: "ada-personal",
    kind: "personal",
    owner: "ada",
    ownerIdentity: owner,
  });
  const team = env({
    id: "team-env",
    kind: "team",
    label: "Výroba",
    name: "Výroba",
  });

  test("a person's Environment, own or another's, has no frame of the place before the account says who views", () => {
    expect(envFrame(work, null)).toBeNull();
    expect(envFrame(personal, null)).toBeNull();
    expect(versionFrame(work, null, null, "cs")).toBeNull();
    expect(versionFrame(personal, null, null, "en")).toBeNull();
  });

  test("once the account says who views: the own has none, another person's is red with its name", () => {
    expect(versionFrame(work, owner, null, "cs")).toBeNull();
    expect(versionFrame(personal, owner, null, "cs")).toBeNull();
    expect(versionFrame(work, other, null, "cs")).toEqual({
      tone: "red",
      dashed: false,
      version: null,
      environment: "Ada · Pracovní Prostředí",
      help: null,
    });
    expect(versionFrame(personal, other, null, "cs")?.tone).toBe("red");
  });

  test("a shared Environment and a Module's version are framed at once, whoever views", () => {
    expect(versionFrame(team, null, null, "cs")?.environment).toBe(
      "Týmové Prostředí · Výroba",
    );
    expect(versionFrame(work, null, "dev", "cs")).toEqual({
      tone: "blue",
      dashed: true,
      version: "DEV",
      environment: null,
      help: help("DEV"),
    });
  });

  test("Buddy's own page draws no frame, whatever it is told", () => {
    const buddy = "https://buddy.ada.lazurio.io";
    expect(isBuddysOwnPage(buddy)).toBe(true);
    expect(
      pageFrame(isBuddysOwnPage(buddy), personal, other, null, "cs"),
    ).toBeNull();
    expect(
      pageFrame(isBuddysOwnPage(buddy), undefined, null, null, "cs", true),
    ).toBeNull();
    expect(
      pageFrame(isBuddysOwnPage(buddy), personal, null, "staging", "cs"),
    ).toBeNull();
    // Any other page draws what versionFrame says.
    const launchpad = "https://launchpad.ada.lazurio.io";
    expect(isBuddysOwnPage(launchpad)).toBe(false);
    expect(pageFrame(false, personal, other, null, "cs")?.tone).toBe("red");
  });
});

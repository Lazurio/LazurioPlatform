import { afterEach, expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gitEnvironmentOf } from "../src/content/git";
import {
  brokeredRefusalDenies,
  ghContentGitHub,
  parseMembership,
  parseRepository,
  parseViewer,
} from "../src/content/github";
import { runTool } from "../src/tools/status";
import { brokeredGh } from "./fixtures/brokered-gh";
import {
  mkdirOwnedFixture as mkdir,
  writeOwnedFixture as writeFile,
} from "./fixtures/owned-files";

// The gh side of content installation, against a fake gh on a private PATH:
// the REST reads and their 404, gh's own "not signed in" exit, the template
// generation as a private repository, and the remote by gh's git protocol.
// No network, no real account.

let parent = "";
afterEach(async () => {
  if (parent) await rm(parent, { recursive: true, force: true });
  parent = "";
});

async function fakeGh(script: string) {
  parent = await realpath(await mkdtemp(join(tmpdir(), "content-gh-")));
  const bin = join(parent, "bin");
  const home = join(parent, "home");
  await mkdir(bin);
  await mkdir(home);
  const gh = join(bin, "gh");
  await writeFile(
    gh,
    `#!/bin/sh
printf '%s\\n' "$*" >> "${join(parent, "calls")}"
${script}
`,
  );
  await chmod(gh, 0o755);
  const github = ghContentGitHub(
    { path: bin, home, platform: process.platform, run: runTool },
    { sleep: async () => {} },
  );
  return {
    gh,
    github,
    calls: async () =>
      (await readFile(join(parent, "calls"), "utf8").catch(() => ""))
        .split("\n")
        .filter((line) => line !== ""),
  };
}

test("the GitHub answers are read strictly", () => {
  expect(parseViewer('{"login":"example","id":12345,"node_id":"U_x"}')).toEqual(
    {
      login: "example",
      databaseId: 12345,
    },
  );
  // The profile's name, when set, names the owner of a new Personalspace.
  expect(
    parseViewer('{"login":"example","id":12345,"name":"  Ex\\u0007 Ample "}'),
  ).toEqual({ login: "example", databaseId: 12345, name: "Ex Ample" });
  for (const name of ["null", '""', '"   "', "42"])
    expect(
      parseViewer(`{"login":"example","id":12345,"name":${name}}`),
    ).toEqual({ login: "example", databaseId: 12345 });
  for (const bad of ['{"login":"-x","id":1}', '{"login":"x","id":"1"}', "nope"])
    expect(parseViewer(bad)).toBeNull();
  const repository = {
    full_name: "Example/repo",
    private: true,
    archived: false,
    owner: { login: "Example", id: 7, type: "Organization" },
    permissions: { pull: true },
  };
  expect(parseRepository(JSON.stringify(repository))).toEqual({
    fullName: "Example/repo",
    owner: { login: "Example", databaseId: 7, kind: "Organization" },
    private: true,
    archived: false,
    readable: true,
    permission: "read",
  });
  expect(
    parseRepository(JSON.stringify({ ...repository, id: 42 }))?.databaseId,
  ).toBe(42);
  for (const id of [null, "42", 0, -1, Number.MAX_SAFE_INTEGER + 1])
    expect(
      parseRepository(JSON.stringify({ ...repository, id }))?.databaseId,
    ).toBeUndefined();
  expect(
    parseRepository(
      JSON.stringify({
        ...repository,
        permissions: { pull: true, triage: true, push: true, maintain: false },
      }),
    )?.permission,
  ).toBe("write");
  expect(parseMembership('{"state":"active","role":"admin"}')).toEqual({
    kind: "member",
    state: "active",
    role: "admin",
  });
  expect(parseMembership('{"state":"active","role":"owner"}')).toEqual({
    kind: "unavailable",
  });
  expect(
    parseRepository(JSON.stringify({ ...repository, permissions: undefined }))
      ?.readable,
  ).toBe(false);
  expect(
    parseRepository(JSON.stringify({ ...repository, private: "yes" })),
  ).toBeNull();
});

test("gh's sign-in, a repository and its 404", async () => {
  const { github, calls } = await fakeGh(`
case "$*" in
  "api user") echo '{"login":"example","id":12345}' ;;
  "api repos/Example/present") echo '{"full_name":"Example/present","private":true,"archived":false,"owner":{"login":"Example","id":7,"type":"Organization"},"permissions":{"pull":true}}' ;;
  "api repos/Example/absent") echo '{"message":"Not Found","status":"404"}'; echo 'gh: Not Found (HTTP 404)' >&2; exit 1 ;;
  "api user/memberships/orgs/Example") echo '{"state":"active","role":"admin","organization":{"login":"Example"}}' ;;
  "api user/memberships/orgs/Other") echo '{"message":"Not Found","status":"404"}'; exit 1 ;;
  *) echo 'error connecting to api.github.com' >&2; exit 1 ;;
esac`);
  expect(await github.viewer()).toEqual({
    kind: "signed-in",
    viewer: { login: "example", databaseId: 12345 },
  });
  expect((await github.repository("Example", "present")).kind).toBe("observed");
  expect(await github.repository("Example", "absent")).toEqual({
    kind: "missing",
  });
  // Any other failure is not a 404: never read as "absent".
  expect(await github.repository("Example", "offline")).toEqual({
    kind: "unavailable",
  });
  expect(await github.membership("Example")).toEqual({
    kind: "member",
    state: "active",
    role: "admin",
  });
  expect(await github.membership("Other")).toEqual({ kind: "none" });
  expect(await calls()).toEqual([
    "api user",
    "api repos/Example/present",
    "api repos/Example/absent",
    "api repos/Example/offline",
    "api user/memberships/orgs/Example",
    "api user/memberships/orgs/Other",
  ]);
});

test("a root's declaration is read raw from the default branch, and the Organization's repositories are listed", async () => {
  const { github, calls } = await fakeGh(`
case "$*" in
  "api --header Accept: application/vnd.github.raw+json repos/Example/root/contents/lazurio.organization.json") echo '{"kind":"organization"}' ;;
  "api --header Accept: application/vnd.github.raw+json repos/Example/plain/contents/lazurio.organization.json") echo '{"message":"Not Found","status":"404"}'; exit 1 ;;
  "api --paginate orgs/Example/repos?per_page=100&type=all --jq "*) printf 'Example/root\\nExample/plain\\n' ;;
  "api --paginate orgs/Missing/repos?per_page=100&type=all --jq "*) echo '{"message":"Not Found","status":"404"}'; exit 1 ;;
  *) exit 1 ;;
esac`);
  expect(await github.declaration("Example", "root")).toEqual({
    kind: "file",
    value: { kind: "organization" },
  });
  expect(await github.declaration("Example", "plain")).toEqual({
    kind: "missing",
  });
  expect(await github.declaration("Example", "offline")).toEqual({
    kind: "unavailable",
  });
  expect(await github.organizationRepositories("Example")).toEqual([
    "Example/root",
    "Example/plain",
  ]);
  expect(await github.organizationRepositories("Missing")).toEqual([]);
  expect(await github.organizationRepositories("Other")).toBe("unavailable");
  expect((await calls()).at(-3)).toBe(
    "api --paginate orgs/Example/repos?per_page=100&type=all --jq .[] | select(.archived | not) | .full_name",
  );
});

test("gh without a sign-in is signed out, never unavailable", async () => {
  const { github } = await fakeGh(`
echo 'To get started with GitHub CLI, please run:  gh auth login' >&2
exit 4`);
  expect(await github.viewer()).toEqual({ kind: "signed-out" });
});

test("a Personalspace is generated private from the template", async () => {
  const { github, calls } = await fakeGh(`
case "$*" in
  "api --method POST repos/Lazurio/PersonalspaceTemplate_GEN3/generate "*) echo '{"full_name":"example/example_GEN3","private":true,"archived":false,"owner":{"login":"example","id":12345,"type":"User"},"permissions":{"pull":true}}' ;;
  "api repos/example/example_GEN3/branches/main") echo '{"name":"main"}' ;;
  "config get git_protocol --host github.com") echo ssh ;;
  "api graphql --paginate "*) printf 'example/old_GEN3\\tLazurio/PersonalspaceTemplate_GEN3\\nexample/other\\tSomeone/Else\\n' ;;
  *) exit 1 ;;
esac`);
  expect(
    await github.generate(
      "Lazurio/PersonalspaceTemplate_GEN3",
      "example",
      "example_GEN3",
      "Privátní Personalspace GEN3.",
    ),
  ).toEqual({ kind: "created", private: true });
  expect(await github.branchReady("example", "example_GEN3")).toBe(true);
  expect(await github.remote("example/example_GEN3")).toEqual({
    url: "git@github.com:example/example_GEN3.git",
  });
  expect(
    await github.templateDerived("Lazurio/PersonalspaceTemplate_GEN3"),
  ).toEqual(["example/old_GEN3"]);
  const generate = (await calls())[0] as string;
  expect(generate).toContain("--field private=true");
  expect(generate).toContain("--raw-field owner=example");
  expect(generate).toContain("--raw-field name=example_GEN3");
});

test("a personal module's repository is created empty and private on the viewer's account; GitHub's answer is read strictly", async () => {
  const { github, calls } = await fakeGh(`
case "$*" in
  "api --method POST user/repos --raw-field name=notes "*) echo '{"full_name":"example/notes","private":true,"archived":false,"owner":{"login":"example","id":12345,"type":"User"},"permissions":{"admin":true,"pull":true}}' ;;
  "api --method POST user/repos --raw-field name=public "*) echo '{"full_name":"example/public","private":false,"archived":false,"owner":{"login":"example","id":12345,"type":"User"},"permissions":{"admin":true,"pull":true}}' ;;
  "api --method POST user/repos --raw-field name=taken "*) echo '{"message":"Repository creation failed.","errors":[{"resource":"Repository","code":"custom","field":"name","message":"name already exists on this account"}],"status":"422"}'; exit 1 ;;
  "api --method POST user/repos --raw-field name=garbled "*) echo 'not json' ;;
  *) exit 1 ;;
esac`);
  expect(
    await github.createRepository("notes", "Osobní Modul Lazuria."),
  ).toEqual({
    kind: "created",
    repository: {
      fullName: "example/notes",
      owner: { login: "example", databaseId: 12345, kind: "User" },
      private: true,
      archived: false,
      readable: true,
      permission: "admin",
    },
  });
  // GitHub's answer is the caller's to verify: here, public.
  expect(
    await github.createRepository("public", "Osobní Modul Lazuria."),
  ).toMatchObject({ kind: "created", repository: { private: false } });
  expect(
    await github.createRepository("taken", "Osobní Modul Lazuria."),
  ).toEqual({ kind: "failed" });
  expect(
    await github.createRepository("garbled", "Osobní Modul Lazuria."),
  ).toEqual({ kind: "failed" });
  // A name GitHub would not take is never sent.
  expect(
    await github.createRepository("no/slash", "Osobní Modul Lazuria."),
  ).toEqual({ kind: "failed" });
  const sent = await calls();
  expect(sent).toHaveLength(4);
  expect(sent[0]).toBe(
    "api --method POST user/repos --raw-field name=notes --raw-field description=Osobní Modul Lazuria. --field private=true --field auto_init=false",
  );
});

test("an Organization's module: its repository created in the Organization, its Teams read and granted Write, the grant read back", async () => {
  const { github, calls } = await fakeGh(`
case "$*" in
  "api --method POST orgs/Acme/repos --raw-field name=portal "*) echo '{"full_name":"Acme/portal","private":true,"archived":false,"owner":{"login":"Acme","id":4242,"type":"Organization"},"permissions":{"admin":true,"pull":true}}' ;;
  "api orgs/Acme/teams/core-builders") echo '{"id":501,"slug":"core-builders","name":"Core builders"}' ;;
  "api orgs/Acme/teams/garbled") echo '{"slug":"garbled"}' ;;
  "api orgs/Acme/teams/gone") echo '{"message":"Not Found","status":"404"}'; exit 1 ;;
  "api --method PUT orgs/Acme/teams/core-builders/repos/Acme/portal --raw-field permission=push") ;;
  "api --header Accept: application/vnd.github.v3.repository+json orgs/Acme/teams/core-builders/repos/Acme/portal") echo '{"full_name":"Acme/portal","private":true,"archived":false,"owner":{"login":"Acme","id":4242,"type":"Organization"},"permissions":{"admin":false,"maintain":false,"push":true,"triage":true,"pull":true}}' ;;
  "api --method PUT orgs/Acme/teams/readers/repos/Acme/portal --raw-field permission=push") ;;
  "api --header Accept: application/vnd.github.v3.repository+json orgs/Acme/teams/readers/repos/Acme/portal") echo '{"full_name":"Acme/portal","private":true,"archived":false,"owner":{"login":"Acme","id":4242,"type":"Organization"},"permissions":{"push":false,"pull":true}}' ;;
  *) exit 1 ;;
esac`);
  expect(
    await github.createRepository("portal", "Modul Lazuria.", "Acme"),
  ).toMatchObject({
    kind: "created",
    repository: {
      fullName: "Acme/portal",
      owner: { login: "Acme", kind: "Organization" },
      private: true,
    },
  });
  // An Organization GitHub would not take is never sent.
  expect(
    await github.createRepository("portal", "Modul Lazuria.", "-bad"),
  ).toEqual({ kind: "failed" });
  expect(await github.team("Acme", "core-builders")).toEqual({
    kind: "observed",
    team: { slug: "core-builders", databaseId: 501 },
  });
  expect(await github.team("Acme", "gone")).toEqual({ kind: "missing" });
  expect(await github.team("Acme", "garbled")).toEqual({
    kind: "unavailable",
  });
  expect(await github.team("Acme", "Not A Slug")).toEqual({
    kind: "unavailable",
  });
  expect(
    await github.grantTeam("Acme", "core-builders", "Acme/portal", "push"),
  ).toBe("granted");
  // GitHub accepted the PUT, but the read-back shows no Write.
  expect(await github.grantTeam("Acme", "readers", "Acme/portal", "push")).toBe(
    "failed",
  );
  expect(await github.grantTeam("Acme", "refused", "Acme/portal", "push")).toBe(
    "failed",
  );
  const sent = await calls();
  expect(sent[0]).toBe(
    "api --method POST orgs/Acme/repos --raw-field name=portal --raw-field description=Modul Lazuria. --field private=true --field auto_init=false",
  );
  expect(sent.some((line) => line.includes("-bad"))).toBe(false);
});

test("a Team Environment's brokered gh: the repository named in GH_REPO outside any checkout, its refusals read by their words, and git's configured helper for a clone (#488)", async () => {
  parent = await realpath(await mkdtemp(join(tmpdir(), "content-gh-")));
  const home = join(parent, "home");
  await mkdir(home);
  const broker = await brokeredGh(parent);
  const github = ghContentGitHub({
    path: `${broker.bin}:${Bun.env.PATH ?? "/usr/bin:/bin"}`,
    home,
    platform: process.platform,
    run: runTool,
  });
  await broker.grant("Example/data");
  // Readable: the App's token answers every permission false, and the
  // answer itself is the read.
  expect(await github.repository("Example", "data")).toMatchObject({
    kind: "observed",
    repository: { fullName: "Example/data", readable: true },
  });
  // No grant of the Team: the broker refuses, which is no access.
  expect(await github.repository("Example", "other")).toEqual({
    kind: "missing",
  });
  // The broker not answering is GitHub not answering now.
  await broker.broker("down");
  expect(await github.repository("Example", "data")).toEqual({
    kind: "unavailable",
  });
  await broker.broker("up");
  // HTTPS (its `config` is refused) with git's own helper: never gh's,
  // whose `auth git-credential` the adapter refuses.
  expect(await github.remote("Example/data")).toEqual({
    url: "https://github.com/Example/data.git",
  });
  const calls = await broker.calls();
  expect(calls.every((call) => call.startsWith("/\t"))).toBe(true);
  expect(calls.slice(0, 3)).toEqual([
    "/\tExample/data\tapi repos/Example/data",
    "/\t\tauth status --json hosts",
    "/\tExample/other\tapi repos/Example/other",
  ]);
  expect(calls.some((call) => call.includes("git-credential"))).toBe(false);
  // The adapter's words: no grant and no repository are no access;
  // anything else is not answering.
  for (const [stderr, denies] of [
    [
      "Brokered gh failed closed: GitHub token broker refused the request\n",
      true,
    ],
    [
      "Brokered gh failed closed: run gh inside a Team repository checkout or pass --repo OWNER/REPO\n",
      true,
    ],
    ["Brokered gh failed closed: GitHub token broker is unavailable\n", false],
    [
      "Brokered gh failed closed: GitHub token broker returned an invalid scoped response\n",
      false,
    ],
    ["gh: Bad credentials (HTTP 401)\n", false],
  ] as const)
    expect(brokeredRefusalDenies(stderr)).toBe(denies);
});

test("a repository that answered is never denied because the identity probe did not answer (Pablo's review of #491)", async () => {
  const { gh } = await fakeGh(`
case "$*" in
  "api repos/Example/data") echo '{"full_name":"Example/data","private":true,"archived":false,"owner":{"login":"Example","id":7,"type":"Organization"},"permissions":{"admin":false,"maintain":false,"push":false,"triage":false,"pull":false}}' ;;
  *) exit 1 ;;
esac`);
  // The read succeeds with an App token's all-false permissions, then the
  // sign-in probe times out: GitHub not answering now, not "no access".
  let probe: "timeout" | "answer" = "timeout";
  const github = ghContentGitHub(
    {
      path: dirname(gh),
      home: join(parent, "home"),
      platform: process.platform,
      run: async (command, ms, env, options) =>
        command[1] === "auth" && probe === "timeout"
          ? "timeout"
          : runTool(command, ms, env, options),
    },
    { sleep: async () => {} },
  );
  expect(await github.repository("Example", "data")).toEqual({
    kind: "unavailable",
  });
  // Once the probe answers (here: no App identity), the answer stands.
  probe = "answer";
  expect(await github.repository("Example", "data")).toMatchObject({
    kind: "observed",
    repository: { fullName: "Example/data", readable: false },
  });
});

test("a person's gh over HTTPS keeps gh as git's credential helper", async () => {
  const { github, gh } = await fakeGh(`
case "$*" in
  "auth status --json hosts") echo '{"hosts":{"github.com":[{"state":"success","active":true,"host":"github.com","login":"example","tokenSource":"keyring","scopes":"repo","gitProtocol":"https"}]}}' ;;
  "config get git_protocol --host github.com") echo https ;;
  *) exit 1 ;;
esac`);
  expect(await github.remote("Example/repo")).toEqual({
    url: "https://github.com/Example/repo.git",
    credentialHelper: `!${JSON.stringify(gh)} auth git-credential`,
  });
});

test("an HTTPS remote takes gh as git's credential helper", async () => {
  const { github, gh } = await fakeGh("exit 1");
  expect(await github.remote("Example/repo")).toEqual({
    url: "https://github.com/Example/repo.git",
    credentialHelper: `!${JSON.stringify(gh)} auth git-credential`,
  });
});

test("git gets the operator's SSH and Git configuration, never a token", () => {
  expect(
    gitEnvironmentOf({
      SSH_AUTH_SOCK: "/tmp/agent",
      GIT_SSH_COMMAND: "ssh -o BatchMode=yes",
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "url.x.insteadOf",
      GIT_CONFIG_VALUE_0: "y",
      GH_TOKEN: "not passed",
      GITHUB_TOKEN: "not passed",
      PATH: "/bin",
    }),
  ).toEqual({
    SSH_AUTH_SOCK: "/tmp/agent",
    GIT_SSH_COMMAND: "ssh -o BatchMode=yes",
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "url.x.insteadOf",
    GIT_CONFIG_VALUE_0: "y",
  });
});

test("declaration snapshots cover every requested repository and reject partial GraphQL results", async () => {
  const data = (nameWithOwner: string) =>
    JSON.stringify({
      r0: {
        id: "id",
        nameWithOwner,
        isArchived: false,
        defaultBranchRef: { name: "main", target: { oid: "a".repeat(40) } },
      },
    });
  const { github, calls } = await fakeGh(`
case "$*" in
  "api graphql "*"partial"*) echo '{"data":${data("Acorn/partial")},"errors":[{"message":"hidden"}]}' ;;
  "api graphql "*) echo '{"data":${data("Acorn/beta")}}' ;;
  *) exit 1 ;;
esac`);
  const fingerprint = await github.declarationSnapshot?.(["Acorn/beta"]);
  // Preserve the SHA-256 of the UTF-8 repository tuple across runtimes.
  expect(fingerprint).toBe(
    "bd9e60e992eeb08b400b4bc07069a3e7d012d34c31e1bee5c4334e54a204adae",
  );
  expect(
    await github.declarationSnapshot?.(["Acorn/beta", "Acorn/other"]),
  ).toBeNull();
  // A complete answer for a different repository, or one with errors.
  expect(await github.declarationSnapshot?.(["Acorn/other"])).toBeNull();
  expect(await github.declarationSnapshot?.(["Acorn/partial"])).toBeNull();
  expect(await github.declarationSnapshot?.(["other/../bad"])).toBeNull();
  expect(await calls()).toHaveLength(4);
});

test("a thousand-repository scan checks 999 other tips in twenty bounded queries", async () => {
  const names = Array.from({ length: 999 }, (_, i) => `Acorn/synthetic${i}`);
  const responses = [];
  for (let i = 0; i < names.length; i += 50) {
    const data = Object.fromEntries(
      names.slice(i, i + 50).map((name, j) => [
        `r${j}`,
        {
          id: `id${i + j}`,
          nameWithOwner: name,
          isArchived: false,
          defaultBranchRef: {
            name: "main",
            target: { oid: "a".repeat(40) },
          },
        },
      ]),
    );
    responses.push(
      '  *"name:\\"synthetic' +
        i +
        '\\""*) echo \'' +
        JSON.stringify({ data }) +
        "' ;;",
    );
  }
  const { github, calls } = await fakeGh(
    ['case "$*" in', ...responses, "  *) exit 1 ;;", "esac"].join("\n"),
  );
  expect(await github.declarationSnapshot?.(names)).toMatch(/^[a-f0-9]{64}$/);
  const queries = await calls();
  expect(queries).toHaveLength(20);
  expect(queries.map((q) => q.match(/:repository\(/g)?.length)).toEqual([
    ...Array(19).fill(50),
    49,
  ]);
});

test("a plain read is one GET, and only GitHub's 404 is missing", async () => {
  const { github, calls } = await fakeGh(`case "$*" in
*orgs/Example) echo '{"id":7}' ;;
*orgs/Nobody) echo '{"message":"Not Found","status":"404"}'; exit 1 ;;
*orgs/Hidden) echo '{"message":"Forbidden","status":"403"}'; exit 1 ;;
*) echo 'no JSON' ;;
esac`);
  const read = (path: string) => github.read?.(path);
  expect(await read("orgs/Example")).toEqual({
    kind: "read",
    value: { id: 7 },
  });
  expect(await read("orgs/Nobody")).toEqual({ kind: "missing" });
  expect(await read("orgs/Hidden")).toEqual({ kind: "unavailable" });
  expect(await read("orgs/Odd")).toEqual({ kind: "unavailable" });
  expect((await calls())[0]).toBe("api --method GET orgs/Example");
});

test("a plain write sends its body whole and keeps GitHub's own refusal", async () => {
  const { github, calls } = await fakeGh(`case "$*" in
*orgs/Example*) /bin/cat > "$HOME/sent" ;;
*orgs/Hidden) echo '{"message":"Must be an owner","status":"403"}'; exit 1 ;;
*orgs/Slow*) exit 1 ;;
esac`);
  // Nested lists of objects, which gh's own fields would take apart.
  const rules = { rules: [{ type: "a", parameters: { x: 1, y: true } }] };
  expect(await github.write?.("POST", "orgs/Example/rules", rules)).toEqual({
    kind: "done",
  });
  expect(
    JSON.parse(await readFile(join(parent, "home", "sent"), "utf8")),
  ).toEqual(rules);
  expect(await github.write?.("DELETE", "orgs/Hidden")).toEqual({
    kind: "refused",
    detail: "HTTP 403 Must be an owner",
  });
  expect(await github.write?.("PATCH", "orgs/Slow", {})).toEqual({
    kind: "unavailable",
  });
  expect(await calls()).toEqual([
    "api --method POST orgs/Example/rules --input -",
    "api --method DELETE orgs/Hidden",
    "api --method PATCH orgs/Slow --input -",
  ]);
});

# A Module ready as an Application

Every Module with an app becomes an Application once it passes this check
(decision [0249](decision-register.md#0249--module-and-application-two-terms-for-people-every-module-with-an-app-becomes-an-application-and-its-development-version-stays-in-the-environment)).
This page says what "ready" means for each generation and how it is checked.
The rules themselves are the [Module Standard](module-standard.md); this page
does not add a second standard, it names which of its rules decide readiness.

## Three parts of the check

1. **Static, from the checkout:** `lazurio module readiness <absolute module
   directory> [--app <package>] [--json]`. From one committed tree at `HEAD` it reads the
   manifest, the app's package, the files, the CI workflows
   and the app's source for markers (read from Git's objects, never through a
   symlink), without running anything and without the network, so
   an agent runs it anywhere. It reads only an app the manifest declares,
   through the start path's reader. It changes
   nothing (decision 0173): an agent fixes the findings in the Module.
2. **Contract tests in the Module's CI**, over the testing helpers of
   `@lazurio/module-kit` (`/tools/testing` and `/testing`): who came and with
   which role, the tool list by role, refusal without a role (`403
   identity_unavailable`), refusal of a write without the writer, a stale
   write ending in `record_changed`, and deep health; and, once its value is
   set, the memory ceiling of an own server (the built App started with
   representative data under a burst of requests stays under it; Module
   Standard, Memory). The static check asks that the Module has them; CI
   proves they pass.
3. **The rollout** on the application host: the release evidence the
   Module's release step asks for (by default a merge to `main` with passing
   checks, or a release where the Module's release step is on), the deployed Application's health, and from outside its gateway's
   `401` with a `scope` on `/mcp`, its protected-resource metadata and the
   host's scope at the issuer. These need the live host and the
   Organization's rule and belong to the rollout, not to the Module.

## Verdicts

| Verdict | Means |
| --- | --- |
| `no-application` | There is no Application: a Module without an app (V0), or a Module whose app is only a tool of the Environment (`"application": false` in `lazurio.module.json`); its tile opens STAGING. A Module with `"application": "trial"` is an Application and is judged as one; its tile opens STAGING until the field goes. Outside V3 that value is the blocker `trial-not-v3`. |
| `not-ready` | A blocker: the Application cannot run from this Module. |
| `ready-for-trial` | It can run as an Application, but live use still needs something (CI or contract tests). |
| `ready-for-live` | Nothing found: people may do their real work in it. |

**Host conditions** are listed apart: what the application host must support
for this Module (a static build, sibling data, a sibling API). They are not
defects of the Module and do not lower its verdict; a rollout checks them
against the host it deploys to and refuses where the host lacks them.

**Portability notes** are listed apart as well (`portability` in the JSON,
`move` in the text): what ties the Module to the space it lives in and would
have to change before it moves, from the personal space into an Organization
or from one Organization to another (Module Standard,
[Portability between spaces](module-standard.md#portability-between-spaces),
`MS-20`). They are markers in the code that runs: its owner in a repository
path or a runtime id (`portability-owner`), an address or one of its leases'
ports written in (`portability-address`), and a sibling read without a
declaration (`portability-sibling`: its origin variable without its Module
slot `workspace/<slug>`, which alone gets one, or its `db/` without either
slot). They are noted for every app that is read, a tool of the Environment
(`"application": false`) included. They do not lower the verdict, and none
found is no proof: whether the data stay in `<module>-data` is the review's.

**A warning** (`warnings` in the JSON, `warn` in the text) says that the Bun
the App pins is not the Environment's Bun, on which it runs here (decision
0267): what was tried here is then not what the production version runs on. It
names the two values to set and does not lower the verdict. Where there is no
`~/.local/bin/bun`, as in CI, there is nothing to compare with.

## Before people see it

None of the three parts says whether a person finds their way in the
Application, and `ready-for-live` is not "done". Before an Application is
shown to people as ready, someone walks through it as a person who sees it for
the first time, on its real data (the agent with the `ui-craft` skill, then
the people who decide):
- within a few seconds it is clear what the page holds and what to do;
- the main action is found without searching;
- long lists and long texts have an order, a filter and a clear first step;
- it works on a phone.

What does not pass is reported with screenshots as not ready, whatever the
verdict says. A larger rebuild of the interface is shown first as a prototype
on real data, before it is built.

## What "ready" means per generation

Every generation with an app needs: a valid manifest and app declaration as
the start path reads them; a built version (`start_script` or
`build_output`); Bun pinned exactly with a committed `bun.lock`; no committed
`.env*` file anywhere in the Module (`.env.example` excepted); and, for live
use, CI on the Module. A release tag is not a requirement of the Module: the
rollout asks for the evidence the Organization's release mode needs.

**What the application host accepts.** The host reads the app's
`lazurio.runtime` before it builds or starts anything and refuses more than
the start path does (HumanAndMachine-ai/Machines v0.12.298,
`workloads/workspace-vm/apps-runtime.py`, `runtime()` and `static_writer()`).
The check reports each of its refusals as the blocker `host-refuses`, with the
host's code (`src/modules/readiness-host.ts`):
- an own server names in `start_script` a script of `package.json` whose
  name matches `^[A-Za-z0-9][A-Za-z0-9:._-]{0,63}$`, and declares no
  `static_fallback`;
- a static build (no `start_script`) declares `build_script` and
  `build_output`, a `static_fallback` of `404` or `spa`, and no secrets;
- a static build never writes: an app with records (V3, V4) needs its own
  server, which `data-without-server` already reports;
- `build_script` names a script of `package.json` like `start_script`;
  `build_output` is a plain relative path of at most 200 characters and only
  with `build_script`;
- exactly one listener, the entrypoint, over `http`, with an `http` health
  path such as `/healthz`;
- secret names match `^[A-Z][A-Z0-9_]{0,63}$`.

The host stays the authority: a change of its rules is a change of
`readiness-host.ts`. The check run `lazurio-readiness` applies them once its
pinned release carries them.

- **V0, no app.** Nothing to deploy; the verdict is `no-application`.
- **Any generation, relying on a person's Environment.** An app whose code that
  runs calls the person's
  GitHub sign-in (`gh`), the Environment's Integrations (`executor`,
  `composio`, `wacli`, `gogcli`), the person's files or Folder (the home
  directory, `~/`) or the Organization's network (the tailnet, an
  Environment's address such as `launchpad.<environment>.<organization>.lazurio.io`;
  an Organization's own service address with fewer labels is none) gets the blocker
  `environment-dependency`, naming those kinds: it has no PROD until it is
  changed (Module Standard, A Module that relies on a person's Environment).
  It is an obstacle to PROD, not a ban: the changed code passes. The code that
  runs is every source file of the app outside tests, fixtures, scripts, skills
  and docs, and every source file of the Module such code imports by a relative
  path, transitively, inside the app directory or outside it: a directory's name
  does not keep an imported file from running. Imported files share the
  app's read bound of 4 MiB. An import that leaves the Module, names a committed
  symlink or submodule (never followed), or reaches past the read bound makes
  the dependency unknown, at blocker level (`source-incomplete`). Without Git
  the dependency is unknown and blocks, a trial too (`source-incomplete`). A
  static check reads markers in code, so a call it does not recognise passes
  and the Module's review stays the evidence. `"application": false` turns the
  verdict into `no-application`.
- **V1, content is part of the app** (a reference app such as a design
  system). Usually a static build: the host condition `static-app` until the
  application host serves static Applications. An own server additionally
  needs `@lazurio/module-kit` 0.3.0 or newer, `appAccess` on every request and
  a health path of its own (not `/`).
- **V2, content beside the app** (a knowledge base, a website). As V1. The
  content is changed only by a pull request to the Module; the Application
  never writes it.
- **V3, repository-db.** An own server is required (`data-without-server` otherwise): all access to the data, `/mcp` and the page tools run in it, and it serves the built interface. The server has module-kit, `appAccess` and deep
  health (503 until the data are open), and the writer rule below. Contract
  tests for live use. A declared sibling's data (`workspace/<slug>/db`) is the
  host condition `data-sibling`; a sibling's API is `api-sibling`. The
  Application reads from a sibling only the contract the sibling documents with
  a version, never its internal files, and says so plainly when the replica is
  missing.
- **V4, a database in Server Services.** As V3, over the same data port
  (`store`). STAGING and DEV work only over the Module's synthetic database,
  never over a copy or a branch of production (decision 0249, addendum of
  2026-12-09). A migration deployed
  automatically only expands the schema; one that drops or narrows goes only
  through an approved release with a restore from backup as the way back.

## The writer rule

On the application host the Application always gets
`LAZURIO_RUNTIME_DATA_WRITER`: with `true` it writes; with `false` or any other
value it neither writes, pulls nor publishes. Without the variable, in STAGING or
DEV in an Environment, only the entries `local` and `environment` and the data
sync host (at start, in the background and after their requests) write there,
while a request from `app` only reads, and a runtime stating
`LAZURIO_RUNTIME_DEPLOYMENT=production` (#1041) never writes without `true`;
this holds until the Module Maintainer switches the Module's writing over to its
Application, also while the Application runs as a trial with
`data.writer: false`. After the switch, production data are written only in the
Application. In `app/v3`, STAGING then writes its Environment's own branch, and
where DEV's data come from is not decided; in `app/v4`, STAGING and DEV work
only over the Module's synthetic database (Module Standard, Applications of an
Organization; decision 0249, addenda of 2026-11-22, 2026-12-06 and 2026-12-09). The App must read the
variable, so the static check looks for it (or module-kit's `dataWriter`) in a
V3 or V4 app's source, and the contract tests prove these cases.

## Publication tools

A tool that publishes (an approval, a signature, a sending, a deletion, a
movement of money, the publication of a draft or data to everyone) is a tool of
its own with `destructiveHint: true`, and an agent calls it on the person's
"Publikuj". "Publikuj" is the person's command to the agent, not a mechanism the
App checks (Module Standard, Effects and publication; decision D1 of LZD-0037 as
settled on 2026-11-22). An Application may therefore offer publication tools in
production too, and records who published and by which channel.

What the module kit does today:

- **`@lazurio/module-kit` 0.6.0** (stack profiles 2027.02) offers every
  `effect: "publish"` on `/mcp` and the page in production too, annotated with
  `destructiveHint: true`, behind the same writer gate as a draft.
- **0.5.0** annotates it the same way but offers no publication on `/mcp` or
  the page where `deployment()` is `production`
  (`AGENT_PUBLICATION_IN_PRODUCTION`): a Module on 0.5.0 offers publication in
  production only in its interface.
- **0.4.x** offers a write that publishes data in production only when the tool
  names `publicationConsent`.

Either way the kit can only keep what a tool declares: a tool that sends,
deletes or publishes but is declared a draft (`effect: "write"` with
`publishesData: false`) is offered as a draft. So the rule rests first on each
tool's declared effect matching what it does.

The static check reads none of this: without a parser it cannot tell a tool's
declaration from other text, and its module-kit floor stays 0.3.0. The evidence
is the Module's:

- **Contract tests per tool that changes anything:** called as the Application
  host's production runtime calls it (`hostedEnvironment()` with the writer,
  through `/mcp` and the page), a draft tool leaves the shared data as it was
  (no commit or push in repository-db, nothing on the shared branch in a
  database), sends or pays nothing outside the App, and removes a record only
  as a draft the person can still take back; and every publication is a tool of
  its own with `destructiveHint: true` that records who published and by which
  channel.
- **Review of each tool:** its declared effect matches what its domain
  operation does, publications other than data included (a sending, a
  signature, a deletion, a movement of money) (`MS-15`, `MS-16`).

Whoever rolls an Application out checks that evidence before `ready-for-live`
is used to show it to people.

## The check run `lazurio-readiness`

The application host deploys a derived Application only from a commit of
`main` that carries a successful check run named `lazurio-readiness` and on
which no other check run failed (HumanAndMachine-ai/Machines, `APPS_READINESS_CHECK` and
"The derived list" in `docs/production-applications.md`). The Module's own CI
produces it: a job of exactly that name in `.github/workflows/check.yml`,
beside the job that runs the Module's tests. `lazurio module create` writes it
only where a freshly generated Module is `ready-for-live`: `vite-react` with
or without data, and `astro` and `astro-starlight` without data
(`scaffoldReadinessStacks`, `src/modules/scaffold.ts`). A fresh `bun-service`
or `python-uv` Module, or an Astro one with data, is `not-ready`, so the job
would fail every pull request of one until its template is fixed (#1481). The job name is the check run's
name, so it is a job of the Module's workflow and not a reusable workflow,
whose check run GitHub names `<caller job> / <job>`.

The job downloads the `lazurio-linux-x64` of one pinned release from GitHub
Releases, checks it against the SHA-256 pinned beside the version
(`scaffoldReadinessLazurio`, `src/modules/scaffold.ts`), runs
`lazurio module readiness "$GITHUB_WORKSPACE" --json` and writes the verdict,
the findings and the host conditions into the run's summary. It decides by the
verdict, not by the exit code, which is non-zero only for `not-ready`:

| Verdict | Push to `main` | Pull request |
| --- | --- | --- |
| `ready-for-live` | success | success |
| `no-application`, a Module without an app (V0) | success: there is nothing to deploy | success |
| `no-application`, an app marked `"application": false` | failure | success with a warning |
| `ready-for-trial` | failure | success with a warning |
| `not-ready` | failure | failure |
| none (the command failed) | failure | failure |

On a pull request a Module that can run but is not yet ready for live use
(`ready-for-trial`) still merges with its other checks green, and a change
that leaves the Application unable to run (`not-ready`, a broken manifest
among them) fails before the merge. On `main` it fails until the Module is
`ready-for-live`, and the host does not deploy that commit. It never
ends `skipped`: where the host requires it (every derived Application), only
`success` lets the commit through. The agreement of HumanAndMachine-ai/Machines#1550 asked for
`neutral` with `no-application`; a job of GitHub Actions cannot end `neutral`,
and a Module without an app has no derived Application to hold back. An app
marked `"application": false` is another case: the host derives its list of
Applications from a nonempty `apps` alone (HumanAndMachine-ai/Machines,
`moduleHasApp` in `cli/apps-manifest.ts`), so it would still list that tool of
the Environment as an Application, and the job fails closed on `main` until
the host leaves such a Module out (HumanAndMachine-ai/Machines#1669).

**What it proves:** that the commit's committed tree passes the static check of
the pinned release: everything this page lists for its generation. The host
holds back a commit on which another check run failed, but it lets one
through when another check run ended `neutral` or `skipped` or never ran. It
therefore proves that the Module's tests passed only when their check run is
named in the Application's `required_checks`; the derived list requires
`lazurio-readiness` alone.

**What it does not prove:**
- that the Module's tests ran and passed (see above);
- that the contract tests test what they should (it finds only that they use
  the module kit's testing helpers);
- that people find their way in the Application ([Before people see it](#before-people-see-it));
- the host conditions, the deployed health and the gateway, which the rollout
  checks;
- who produced it: any job of that name in the Module's repository satisfies
  the host. Whoever can change the job can change the Module's code too, so it
  opens no new way in.

**The pinned release** changes only by a pull request: a new Module gets the
pin of the Platform that created it, and moving the pin to a release with
other readiness rules is a change of the Module of its own, like a new stack
profile release. The version and the SHA-256 move together.

**An existing Module** takes the job in a pull request of its own, in this
order:

1. Run `lazurio module readiness <absolute module directory>` on its `main`.
2. **If the Module already deploys on merge or by a release branch** (an
   Application declared by hand with its own `required_checks`), take the job
   only once that says `ready-for-live`. The host's trigger deploys a commit
   only when every check run on it that is not required completed with
   `success`, `neutral` or `skipped` (HumanAndMachine-ai/Machines,
   `docs/production-applications.md`, On-merge applications, step 4), so a
   red `lazurio-readiness` on `main` stops the Module's deployments even
   though its declaration does not name it. Taking it earlier is a deliberate
   stop of its releases until the findings are fixed.
3. A Module that is not deployed yet may take it at any time.
4. Add this job to its `.github/workflows/check.yml`
   (the pin is Lazurio 0.1.37 here; take the current one from
   `scaffoldReadinessLazurio`), then check that the check run appears on the
   pull request and, after the merge, green on `main`.

```yaml
  # The check run the application host requires on a commit of main before it
  # deploys it (docs/module-readiness.md, "The check run lazurio-readiness" in
  # Lazurio/LazurioPlatform). On main it passes only for ready-for-live; on a
  # pull request it fails only for not-ready. It never ends skipped: the host
  # wants it success where it is required.
  # A Module that already deploys on merge or by a release branch takes this
  # job only once it is ready-for-live: a failure here on main stops its
  # deployments, required or not.
  lazurio-readiness:
    name: lazurio-readiness
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Lazurio 0.1.37
        run: |
          curl --proto '=https' --tlsv1.2 -fsSL -o "$RUNNER_TEMP/lazurio" \
            https://github.com/Lazurio/LazurioPlatform/releases/download/v0.1.37/lazurio-linux-x64
          echo "7f5dfbd454b1ef2f8cb858661253481bdf7b8996403eb062fad615c9e8e0736e  $RUNNER_TEMP/lazurio" | sha256sum -c -
          chmod +x "$RUNNER_TEMP/lazurio"
      - name: Readiness
        run: |
          set +e
          "$RUNNER_TEMP/lazurio" module readiness "$GITHUB_WORKSPACE" --json > "$RUNNER_TEMP/readiness.json"
          code=$?
          set -e
          verdict=$(jq -r '.verdict // empty' "$RUNNER_TEMP/readiness.json" 2>/dev/null || true)
          jq -r '"Verdict: \(.verdict)", (.findings[] | "- \(.level) \(.id): \(.message)"), (.hostConditions[] | "- host \(.id): \(.detail)")' \
            "$RUNNER_TEMP/readiness.json" >> "$GITHUB_STEP_SUMMARY" 2>/dev/null || true
          cat "$RUNNER_TEMP/readiness.json"
          case "$verdict" in
            ready-for-live) ;;
            no-application)
              # Only a Module without an app (V0) has nothing to deploy. An app
              # marked "application": false is still listed by the host from
              # its nonempty apps, so it fails closed on main.
              if [ "$(jq -r '.generation // empty' "$RUNNER_TEMP/readiness.json")" = V0 ]; then
                echo "No app: nothing for the application host to deploy."
              elif [ "$GITHUB_EVENT_NAME" = push ]; then
                echo "::error::lazurio module readiness: no-application for an app marked \"application\": false. The application host still lists it as an Application, so main is held back until the host leaves it out."
                exit 1
              else
                echo "::warning::lazurio module readiness: no-application for an app marked \"application\": false. After the merge this check fails on main until the application host leaves it out."
              fi
              ;;
            not-ready)
              echo "::error::lazurio module readiness: not-ready. The Application cannot run from this commit."
              exit 1
              ;;
            ready-for-trial)
              if [ "$GITHUB_EVENT_NAME" = push ]; then
                echo "::error::lazurio module readiness: ready-for-trial. The application host deploys a commit of main only when ready-for-live."
                exit 1
              fi
              echo "::warning::lazurio module readiness: ready-for-trial. After the merge this check fails on main until the Module is ready-for-live."
              ;;
            *)
              echo "::error::lazurio module readiness gave no verdict (exit $code)."
              exit 1
              ;;
          esac
```

## Limits of the static check

It reads markers, not behaviour: a source that names `appAccess` or the writer
variable is not proof that every route uses them, which the contract tests and
review hold. The generation comes from the data layer the app depends on and
otherwise from its directory `app/v<N>/`. Without Git the committed files and
the source markers are unknown. This blocks an Application even for a trial.
The reader takes regular files from one Git tree by object ID. Changes in the
index or working tree do not change that tree. It never follows committed links.

The reader checks runtime roots and their relative imports first. Each source
counts once, up to 1 MiB per file and 4 MiB in total. Only then can unrelated
tests and other evidence use the remaining bytes. A file over 1 MiB needs to
be smaller. Splitting a file cannot fix a total over 4 MiB. A read error,
unresolved source import or undecidable use is `source-incomplete`. It blocks
a trial when runtime evidence is missing, even alongside a known dependency.
The message names the first five places and, when there are more, their number.
`--json` lists every one of them in the finding's `places`, so a real
dependency cannot hide behind them.
Missing evidence for contract tests alone still affects only live use.

### Client scripts in static Astro pages

A helper under `src/scripts` can reach the browser through a page or component.
For example, export `const greeting = "Welcome"` from `src/scripts/greeting.ts`
and use it in `src/pages/index.astro`:

```html
<h1 id="greeting"></h1>
<script>
  import { greeting } from "../scripts/greeting";
  const heading = document.getElementById("greeting");
  if (heading) heading.textContent = greeting;
</script>
```

The check follows this import whether the build puts the code in HTML or a
separate bundle. It reads ordinary `.astro` frontmatter and script bodies
separately (a `---` line inside a string or a comment does not end the
frontmatter, so a page may show an example of Astro code), follows relative imports and a processed script's literal relative
`src`, and counts shared files once. Each template consumes its full Git size
within the same limits. An unrelated development helper can stay supplementary.
A route like `src/pages/docs/index.astro` is a page even when its URL includes
a directory name normally used for development files. If both `greeting.ts`
and `greeting.js` match an import, the check reports the ambiguous import and
its line. Use an explicit filename to identify the intended source.
Passing an Environment marker to an unknown handler still blocks the check.

A small script that has to run before the page is drawn is often kept in a
constant. The check reads its text as an inline script:

```astro
---
import { THEME_SCRIPT } from "../lib/theme";
const here = `var here = ${JSON.stringify(Astro.url.pathname)};`;
---
<script is:inline set:html={THEME_SCRIPT} />
<script is:inline set:html={here} />
```

The constant is a string or a template string at the top of the frontmatter,
or one that another file of the Module exports under that name. It takes in
data only as `${JSON.stringify(value)}` outside quotes. The check treats such
a value as unknown, so a script that runs it as a program is refused. If the
template uses the constant's name for anything but a whole attribute value,
for example as a parameter, the script stays unresolved.

Use relative source paths for processed client imports, or a name that
`paths` in the app's own committed `tsconfig.json` leads to exactly one file
of the Module. The check reads neither `extends` nor the bundler
configuration, and it does not choose between fallbacks or between patterns
that lead to different files. A dynamic script
source, a client alias the reader cannot resolve or an import in an
`is:inline` script whose URL depends on the page needs more evidence.
The reader does not run Astro, a build or project plugins. It cannot certify
generated markup or other template languages. Compare the browser inputs and
the complete output of a separate build against the same commit when checking
coverage. An output manifest alone cannot establish that coverage.

### Regular expressions and programs

`exec` runs a program or matches a text. It is a match when the receiver is a
regular expression literal or `new RegExp(…)`, a local constant holding one, a
constant that another file of the Module exports (`import { WORD } from
"./patterns"`), or a parameter or variable declared as `RegExp`. The check
relies on the declared type because the Module's own strict type check holds
callers to it. A cast at the call, a local type named `RegExp`, a re-export or
an import from a package proves nothing, and the place stays
`cannot determine the executable`.

### Display and use

For JavaScript and TypeScript the reader distinguishes comments and simple
display uses from executable markers. For example, these names are text:

```ts
document.title = "gh api";
const labels = ["gh", "wacli"];
document.body.textContent = labels.join(", ");
```

Adding `Bun.spawn(["gh", "api", "user"])` still reports the dependency and
its source location. Passing the list to an unknown function leaves its use
unresolved. Quotes alone do not prove that a value is only displayed.
A named import can supply a small list of literal rows. Here both labels
are displayed. Clicking either button highlights the corresponding choice.

```ts
// catalog.ts
export const choices = [
  { id: "gh", title: "gh" },
  { id: "wacli", title: "wacli" },
] as const;
```

```ts
// panel.ts
import { choices } from "./catalog";
const a = document.createElement("button");
const b = document.createElement("button");
a.textContent = choices[0].title;
b.textContent = choices[1].title;
document.body.append(a, b);
a.onclick = () => {
  a.classList.toggle("selected", choices[0].id === "gh");
  b.classList.toggle("selected", choices[1].id === "gh");
};
b.onclick = () => {
  a.classList.toggle("selected", choices[0].id === "wacli");
  b.classList.toggle("selected", choices[1].id === "wacli");
};
```

Each marked value needs a reader, even if another row has the same text.
The check follows numeric indexes and simple `find` or `filter` predicates
with a literal key or boolean field. A comparison that hides a row or toggles
a class can use a string literal or a local constant initialized with one.
For each read, the check follows the value through other importers and
click handlers. Plain JSX text and accessible labels can stay local.
Reading a displayed value back, for example through `document?.title` or
`(document).title`, leaves its use unresolved. The same applies if another
variable receives the document or a handler extracts the title through
destructuring. The check points to the binding where it loses track of
the displayed value. Extracting a different property leaves the title alone.

Passing the same field to a recognized operation can report
`environment-dependency`, including through a local or named imported
function that passes its only parameter directly to that operation.
For a helper named `open`, the check looks inside the function to find
the operation or the point where it loses track of the argument.
An unread value, unknown recipient, mutation or unresolved selection still
reports `source-incomplete`. Look for the source position of the value and,
when available, the read where the check stopped. Both findings block trial
and release.

The reader does not evaluate arbitrary expressions or bundler configuration.
Review the actual distribution and its network use separately. The check
does not read the vault, deployed hosts or GitHub.

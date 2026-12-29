# Stack profiles of Lazurio Modules

**Decided by Matěj (Operator) on 2026-11-03, decision
[F69](decisions.md#f69--stack-profiles-the-exact-tools-a-module-is-built-with-changed-only-by-a-generation-transition-or-a-profile-release).
Current release: `2027.06`.** A stack profile names the exact tools a kind of
Module is built with and why. A Module is born in one profile release, and its
tools change only in one of two planned ways: a transition to the next App
generation or a new release of its profile. Nothing else moves them, so a
Module never has to migrate its code outside a planned step.

This page is the one public place of the profiles. The Marketplace registry
(`Lazurio/marketplace`), every template's repository and every Module that
`lazurio module create` generates refer to it. A reference names the profile
and the release, `<profile>@<release>` (for example `app-data@2026.11`), and
links the profile's section here
(`https://github.com/Lazurio/LazurioPlatform/blob/main/docs/stack-profiles.md#app-data`).
The profiles sit inside the [Lazurio Module Standard](module-standard.md): a
profile never makes an exception to it, and a conflict between the two is
resolved by changing the standard.

## The profiles

| Profile | For | App generations | `lazurio module create --stack` |
| --- | --- | --- | --- |
| [`content`](#content) | Websites, design systems, documentation, knowledge bases | `app/v1`, `app/v2`; `app/v3` with data | `astro`, `astro-starlight` (with `--data` in `app/v3`) |
| [`app`](#app) | Applications and services without a data layer of their own | `app/v1`, `app/v2` | `vite-react`, `bun-service` |
| [`app-data`](#app-data) | Applications with their records in repository-db | `app/v3` | `vite-react --data`, `bun-service --data` |
| [`app-database`](#app-database) | Applications with their records in a Dolt database | `app/v4` | none yet |

In every Module, a template or one `lazurio module create` generates, the App
generation names its data layer, not its quality (Matěj, 2026-11-03; F69,
point 8): `app/v1` and `app/v2` have no data layer of their own (in `app/v1` the
content is part of the App, in `app/v2` it lies beside it in `data/v2/` with a
declared structure), `app/v3` keeps its records in repository-db, and `app/v4` in
Dolt ([Module Standard](module-standard.md#app-generations)). A Dolt database outside the
server (for an Organization with several servers) is a different connection
setting of `app/v4`, not a generation `app/v5`: the code, the schemas and the
migrations are the same.

The rule holds for every generation created from now on. An existing Module
whose App with data lives in `app/v1` or `app/v2` keeps it there and is not
renamed; at its next planned generation transition it gets the generation of
its data layer, `app/v3` or `app/v4`, beside the old one
([Module Standard](module-standard.md#app-generations)).

`lazurio module create` therefore writes a Module without data to `app/v1`
and a Module with data (`--data`) to `app/v3`, with the data layer of
`app-data` (repository-db and Zod): a `vite-react` or `bun-service` Module
with data is born in `app-data`, and an `astro` or `astro-starlight` Module
with data stays in `content` with that data layer. Its manifest declares
`app/v3/package.json` as its only App and `default_app`, and its runtime id is
`<organization>-<module>-v3`
([Module Standard](module-standard.md#app-generations)).

`python-uv` and `none` are outside the profiles: the first has no TypeScript,
the second no App. This repository's own toolchain is not a profile either; it
keeps its pins (`package.json`) and its contracts keep JSON Schema with Ajv
([stack evidence](stack-evidence.md)).

## Common base

Every profile builds on this base. Bun, the runtime, package manager and test
runner of every App, is no part of a profile since 2026-12-29 (decision 0267): a
new Module names the Bun that the Lazurio creating it carries, with `@types/bun`
at the same version, and moves it with its own changes ([Bun is the App's
runtime](module-standard.md#bun-is-the-apps-runtime)). The Bun in the
descriptions of releases up to 2027.06 is what they were tried on.

Bun is to leave this table with
[0267](decision-register.md#0267--one-current-bun-in-every-environment-a-production-version-keeps-the-bun-it-was-released-with)
(decided, not yet deployed): a new Module is to start with the Bun Lazurio carries.

| Tool | Exact pin | Why |
| --- | --- | --- |
| `@biomejs/biome` | `2.6.4` | Lint and format with one tool and one configuration. |
| `@lazurio/module-kit` | `github:Lazurio/module-kit#v0.10.0` | The one runtime library Modules share (`MS-10`): where the App listens (`serveOptions`: the unix socket an Application host names, else host and port), `appAccess`, who came and with which application role (0231) and the view preview of a Module version (`lazurio-view`), the writer rule (`dataWriter`), and the tools for agents with their test helpers (`/tools`, `/webmcp`, `/tools/testing`), which offer a publication as a tool of its own with `destructiveHint`, in production too ([Effects and publication](module-standard.md#effects-and-publication)). |
| Tests | `bun test`, built in | The tests run on the same runtime as the App and add no dependency. |
| CI | the one Linux workflow of the standard ([CI](module-standard.md#ci)) | Unchanged. |

Rules of every profile:

- Every dependency has an exact version, never a range (`^`, `~`), and every
  App commits its `bun.lock`.
- One `biome.json`, the one `lazurio module create` writes
  (`src/modules/templates/_bun/app/v1/biome.json.tmpl`): spaces, width 100,
  the recommended preset with `noExplicitAny` as an error, `.astro` files left
  out. Biome 2.6 also formats Markdown and YAML; both stay off. repository-db
  writes the YAML in `db/` as its canonical form, its structural merge depends
  on it, and the Markdown formatter rewrote the frontmatter of a Starlight
  page in the verification below. Turning either on is a candidate for a later
  release.
- `bun run check` is the one gate: the type check, Biome and the tests, and in
  `app-data` and `app-database` `bun run validate:data`, which checks the
  records the Module's repository carries (`seed/`) against its Zod schemas
  ([Module Standard](module-standard.md#stacks-and-quality)). CI runs
  `bun run check` and nothing else beside the install. CI does not check out
  `db/`; its records are checked by `bun run validate:db` before a
  publication, and by the same schemas as the engine's parsers.

## content

Websites, design systems, documentation and knowledge bases, built statically
(`build_output: "dist"`). Generations `app/v1` and `app/v2`; a content Module
with data (`--data`) is in `app/v3` with the data layer of
[`app-data`](#app-data).

| Tool | Exact pin | Why |
| --- | --- | --- |
| `astro` | `7.4.5` | Astro 7 has the compiler in Rust and Vite 8. Astro 5 is two major versions behind, and Starlight 0.42 requires Astro 7. |
| `@astrojs/starlight` | `0.42.8` | Documentation and knowledge bases only; requires `astro ^7.2.10`. |
| `@astrojs/check` | `0.9.12` | The type check of `.astro` files. Its peer dependency is `typescript ^5 \|\| ^6`. |
| `typescript` | `6.0.3` | TypeScript 7.0 has no programmatic API yet, and `astro check` needs it; Microsoft itself asks Astro, MDX, Vue and Svelte projects to stay on 6.0. |

TypeScript 6 no longer loads every `@types/*` package by default (`types` is
`[]`), so the `tsconfig.json` names `"types": ["bun"]` for the tests.

Left out deliberately:

- **React islands.** A website or a design system does not need them. A
  template that does adds `@astrojs/react` at the React pins of [`app`](#app).
- **Tailwind.** A design system has its own tokens in CSS; a second styling
  system would be a second truth.
- **Biome on `.astro` files.** Left out until a release verifies it.

Planned release: once `@astrojs/check` supports TypeScript 7 (it waits for the
API of TypeScript 7.1), a release of `content` moves to `typescript 7.x`. The
generation does not change.

## app

Applications with an interface (Vite and React, a static build with
`static_fallback: "spa"`) and services (`Bun.serve` without a framework) that
have no data of their own. Generations `app/v1` and `app/v2`.

| Tool | Exact pin | Why |
| --- | --- | --- |
| `typescript` | `7.0.2` | The native `tsc` is several times faster, which shortens an agent's feedback loop. Nothing here needs TypeScript's API: Biome and Vite do not use it. The 6.x line gets no more minor versions, so pinning 6 would only postpone a migration. |
| `vite` | `8.3.5` | Vite 8 with Rolldown. Interface applications only. |
| `@vitejs/plugin-react` | `6.2.1` | |
| `react`, `react-dom` | `19.3.1` | |
| `@types/react`, `@types/react-dom` | `19.3.0` | |

The `tsconfig.json` of the templates names `types`, `moduleResolution:
"Bundler"` and `strict` explicitly, so TypeScript 7's changed defaults do not
change it. A `Bun.serve` server through module-kit is optional in an interface
application.

## app-data

Applications whose records live in repository-db. Generation `app/v3`. It is
[`app`](#app) plus:

| Tool | Exact pin | Why |
| --- | --- | --- |
| `@lazurio/repository-db` | `github:Lazurio/repository-db#v3.4.0` | The engine: `createSyncHost`, Draft & Publish, the Review Surface and `DraftPublishPanel` from `@lazurio/repository-db/ui`. |
| `zod` | `4.6.7` | **The one source of the shape of the data.** A Zod schema is directly the engine's `DocumentParser`, the types come from it (`z.infer`), and `z.toJSONSchema()` derives the JSON Schema (Draft 2020-12) for CI, other languages and documentation. |
| `yaml` | `2.9.1` | Only when the App reads YAML outside the engine, for an import; the engine reads and writes the records. |
| Server | `Bun.serve` and module-kit | All access to the data runs in the App's server; the interface talks only to the Module's own HTTP API. |

No hand-written data types and no second schema: JSON Schema is a generated
output (`bun run schema:export`), and once a Module has it, `check` verifies
that it is current. `lazurio module create --data` writes the dependencies,
`src/domain/collections.ts` (the collections and their Zod schemas, none yet),
`src/validate-data.ts` with its test `tests/data.test.ts`, the empty `seed/`
and the scripts `validate:data` (part of `check`) and `validate:db`, and says
this in the Module's `AGENTS.md`. It writes no store or `schema:export` yet;
those are the Module's own.

The structure that makes the transition to `app/v4` a planned step and not a
rewrite:

```text
app/v3/src/
  domain/                  # Zod schemas and pure domain logic; knows no storage
    collections.ts         # each collection's schemaVersion and record schema
  validate-data.ts         # validate:data (seed/, part of check) and validate:db (db/)
  data/
    store.ts               # the storage port: typed collections, revisions, draft status, publish
    repository-db-store.ts # its implementation over @lazurio/repository-db
  server/                  # Bun.serve and the HTTP API; calls only store.ts
  ui/                      # React; calls only the HTTP API
tests/
  store-contract.ts        # the shared test suite of the storage port
```

- `store.ts` names operations of the domain (`listPlans`, `getPlan`,
  `savePlan(id, plan, baseRevision)`, `status()`, `publish(…)`), never files.
  No YAML path or Git expression crosses it.
- A record has a stable `id` and a flat shape. Free nested maps
  (`Record<string, unknown>`) are not allowed; where one is needed, the schema
  names it. Flat records become table rows mechanically in `app/v4`.
- Draft & Publish (an unpublished change, a review, one publication with its
  author) is the contract of the interface and stays the same in `app/v4`.
- `tests/store-contract.ts` runs against repository-db in a fixture repository
  in `app/v3` and against Dolt in `app/v4`. Both implementations passing the
  same suite is what verifies the transition.
- The App's tools for agents (`/mcp` and WebMCP) call the domain service over
  this port, never the data, so the transition changes no tool. What the port
  holds in both generations (a revision unique per write, `record_changed`,
  author and channel, the read-only mode, no raw database errors) and the
  steps of the transition are in the Module Standard
  ([One data port](module-standard.md#one-data-port-under-the-tools-from-appv3-to-appv4)).

Left out deliberately:

- **JSON Schema with Ajv as the source.** It is the right choice for the
  Platform's own contracts ([stack evidence](stack-evidence.md)), but in a
  Module it gives two truths (a schema and hand-written types) or another type
  generator, and repository-db expects a Zod-style `parse()`.
- **Valibot, ArkType.** Smaller or faster, but they fit the engine's
  `DocumentParser` less directly, have no JSON Schema export in the package and
  are less known to agents. Validation runs on the server, so bundle size does
  not decide.
- **A router (TanStack Router, React Router) and TanStack Query.** The
  existing templates navigate by themselves; a router would rewrite their
  interface and gives the data layer nothing. A candidate for new templates
  with many screens.
- **React Compiler.** Under Vite 8 it needs Babel through another plugin; no
  shown benefit for internal applications.
- **Vitest.** `bun test` covers the tests, components included.

## app-database

Applications whose records live in a Dolt database. Generation `app/v4`. It is
[`app-data`](#app-data) with another implementation of `store.ts` and without
repository-db.

| Tool | Exact pin | Why |
| --- | --- | --- |
| Dolt server | `2.6.2` | Pinned by the services Environment (Prostředí služeb) of the server, not by the Module; the Module names the version it is tested with. |
| `kysely` | `0.29.8` | A typed query builder close to SQL. Dolt's procedures (`CALL DOLT_COMMIT(…)`, `dolt_checkout`, `dolt_diff`) are plain SQL through its `sql` tag, and its `Migrator` runs the migrations. |
| `mysql2` | `3.24.6` | The driver of Kysely's MySQL dialect. |
| `zod` | `4.6.7` | The same schemas as in `app/v3`; they validate the API's input and the database's rows. |

Draft & Publish carries over without changing the interface: Dolt has a working
set (the unpublished change), commits (`DOLT_COMMIT` is the publication with its
author and message), branches and diff tables (the review). This mapping is a
design to prove on a prototype, not verified behavior.

Where Dolt runs is a connection setting of `app/v4`: in the services
Environment of the Organization's server, or outside the server for an
Organization with several servers (what the Marketplace contract called `v5`).
How Lazurio gives a Module that connection without `.env`, and the rest of what
an App of this profile relies on, is the
[module databases contract](module-databases.md)
([#818](https://github.com/Lazurio/LazurioPlatform/issues/818)); no template of this profile exists before
it is accepted and implemented.

Before the first template of this profile:

- A prototype and a CI test of the template: `dolt sql-server` at the pinned
  version and `tests/store-contract.ts` against it. Neither `mysql2` nor Kysely
  is in Dolt's own client test suite, so without that test compatibility is an
  assumption.
- Revisions stay optimistic (`baseRevision`), as in `app/v3`: Dolt does not
  support `SELECT … FOR UPDATE` for fully serializable transactions.
- The current branch is session state, so a pooled connection can stay on
  another branch: one pool per branch, or a check of `active_branch()` at the
  start of each operation.
- In this profile "generation" is the App's directory (`app/v4`) and "data
  branch" is a Git branch of repository-db (`v3`); the two are never mixed up.

Left out deliberately:

- **Drizzle ORM.** Its 1.0 line is still a release candidate and changes the
  API, so a template on 0.45 would have a certain migration; its migration
  generator is untested against Dolt.
- **Prisma.** A third schema (`schema.prisma`) beside Zod and SQL, and a
  generated client.
- **`Bun.SQL`.** No dependency, but open MySQL decoding bugs and untested
  against Dolt.
- **Doltgres.** The PostgreSQL protocol would mix with Neon, which DEV-6657
  uses for other purposes.

## Left out of every profile: Vite+

Vite+ (`vp`, 1.0 since 2026-09-28, MIT) bundles Vite, Rolldown, Oxlint, Oxfmt,
Vitest and tsdown with one configuration. It is not part of any profile now:

1. **Runtime.** Vite+ supports Node.js only; Bun works with it only as a
   package manager. Lazurio runs every App with Bun, without `node`
   or `npx` on the start path (`MS-05`). Tests through `vp test` would run
   on Node while the App and repository-db run on Bun.
2. **Formatter 0.x.** Oxfmt is not at 1.0, so every release of a profile could
   reformat every Module: exactly the unplanned migration the profiles exist to
   prevent.
3. **A modified Vite.** `vite-plus` installs its own core under the name `vite`,
   while Astro 7 depends on upstream `vite ^8.3.5`.
4. **Little gain.** Biome already gives lint and format in one tool, and `tsc`
   does the type check. Task caching and monorepo support serve large
   monorepos; a Module is one small repository.

Oxlint with Oxfmt is left out for the same reasons: two tools and a 0.x
formatter. Vite+ is reopened, as a release of the profiles and never as a
generation transition, once all of these hold: Vite+ supports Bun as its
runtime officially, Oxfmt is at 1.0 or later, and Lazurio supports or
deliberately allows Node beside Bun.

## How a profile changes

Exactly two kinds of change move a Module's tools.

1. **A generation transition** changes the data layer (`app/v3` → `app/v4`). The
   new `app/v<N+1>` is created beside the old one on the current release of its
   profile, a script moves the data, and `default_app` switches on the decision
   of the Module Maintainer or the user
   ([App generations](module-standard.md#app-generations)). The old generation
   stays as the way back.
2. **A profile release** changes the tools within a generation (a new major or
   minor version, a tool added or removed, a configuration change such as
   turning on a formatter). It applies to new Modules at once and reaches
   existing ones only by their own pull request.

Besides these, only a patch version with a security fix changes, inside a
release.

### Releases

- A release is named `YYYY.MM` by the month of its decision; when that name is
  already taken, it takes the first later month whose name is still free. So
  every name is unique, names grow with every release, and the registry's format
  stays valid (a second release decided in November 2026 is `2026.12`; a release
  decided in December 2026 after it is `2027.01`). One
  release covers all four profiles; it may change only some of them, and the
  others carry over unchanged. A security patch inside a release is
  `YYYY.MM.P` (`2026.11.1`) and changes patch versions only. The Marketplace
  registry records the release each template release is built on as
  `stackProfile` (`app-data@2026.11`).
- A release is decided by the Operator and recorded as an addendum of F69,
  with the reason for each change and what an existing Module has to change.
  This page then shows the new release; the tables of every earlier release
  stay below under [Earlier releases](#earlier-releases), so that every
  reference `<profile>@<release>` keeps resolving.
- `lazurio module create` follows the current release in the same pull
  request (`stackProfilesRelease` and the templates in `src/modules/`;
  `tests/module-scaffold.test.ts` holds the exact pins).
- A template publishes the release it adopts as a new release of its own (an
  annotated tag) and records it in its README and in its registry entry. A
  Module adopted from the template takes it by merging the tag. A Module
  created by `lazurio module create` takes it by a pull request that changes
  its pins as the release's addendum says. Neither happens without that
  Module's pull request.

### Earlier releases

Every release before 2027.03 pins `@lazurio/repository-db` at
`github:Lazurio/repository-db#v3.2.6` in `app-data`.

#### 2027.05

Decided on 2026-12-02 (F69, addendum of 2026-12-02). Every table on this page holds for
`2027.05` except one pin of the common base:

| Tool | Exact pin in `2027.05` |
| --- | --- |
| `@lazurio/module-kit` | `github:Lazurio/module-kit#v0.9.0` |

#### 2027.04

Decided on 2026-11-30 (F69, addendum of 2026-11-29). Every table on this page holds for
`2027.04` except one pin of the common base:

| Tool | Exact pin in `2027.04` |
| --- | --- |
| `@lazurio/module-kit` | `github:Lazurio/module-kit#v0.7.0` |

#### 2027.03

Decided on 2026-11-24 (F69, addendum). Every table on this page holds for
`2027.03` except one pin of the common base:

| Tool | Exact pin in `2027.03` |
| --- | --- |
| `@lazurio/module-kit` | `github:Lazurio/module-kit#v0.6.0` |

#### 2027.02

Decided on 2026-11-23 (F69, addendum). Every table on this page holds for
`2027.02` except these pins:

| Tool | Exact pin in `2027.02` |
| --- | --- |
| `@lazurio/module-kit` | `github:Lazurio/module-kit#v0.6.0` |
| `@lazurio/repository-db` (`app-data`) | `github:Lazurio/repository-db#v3.2.6` |

#### 2027.01

Decided on 2026-11-22 (F69, addendum). Every table on this page holds for
`2027.01` except these pins:

| Tool | Exact pin in `2027.01` |
| --- | --- |
| `@lazurio/module-kit` | `github:Lazurio/module-kit#v0.5.0` |
| `@lazurio/repository-db` (`app-data`) | `github:Lazurio/repository-db#v3.2.6` |

#### 2026.12

Decided on 2026-11-17 (F69, addendum). Every table on this page holds for
`2026.12` except these pins:

| Tool | Exact pin in `2026.12` |
| --- | --- |
| `@lazurio/module-kit` | `github:Lazurio/module-kit#v0.4.0` |
| `@lazurio/repository-db` (`app-data`) | `github:Lazurio/repository-db#v3.2.6` |

#### 2026.11

Decided on 2026-11-03 (F69). Every table on this page holds for `2026.11`
except these pins:

| Tool | Exact pin in `2026.11` |
| --- | --- |
| `@lazurio/module-kit` | `github:Lazurio/module-kit#v0.2.0` |
| `@lazurio/repository-db` (`app-data`) | `github:Lazurio/repository-db#v3.2.6` |

## Release 2027.06

Decided on 2026-12-06 (F69, addendum of 2026-12-06; the Operator: „Potvrzuji
vydání profilů 2027.06 (module-kit 0.10.0).“). One change, in the common base: `@lazurio/module-kit` moves from v0.9.0 to
v0.10.0 (for a Python app, `lazurio-module-kit` at the same tag). The profiles
`content`, `app`, `app-data` and `app-database` and the templates do not change
otherwise.

- **Why.** Matěj decided on 2026-12-06 that the label of the version's frame
  is to let whoever has the whole Environment see a Module's app in STAGING as
  an Application User („Přepínač pohledu: postavit teď.“ and
  „Přepínač pohledu: A, ve štítku STAGING“). The switch in the label comes
  with Lazurio's overlay (Lazurio/LazurioPlatform#1464); this release gives
  the app's side of it. An app shows that view only on module-kit 0.10.0 or
  later, which reads the cookie `lazurio-view`, answers `appAccess` as an
  Application User with `preview: "user"`, and says so in `get_app_context`
  (`preview_supported`). A Module created on this release can show the view
  from its first day, once the overlay offers it.
- **What may change for a Module.** Only additions: without the cookie, and in
  production, every answer is as before. With `lazurio-view=user` a person with
  the whole Environment, coming through the Environment's gateway (STAGING),
  gets `entry: "app"` and `appRole: "user"`, and `dataWriter` still decides by
  the real entry. DEV runs on loopback as the local entry and is not changed.
- **What an existing Module changes.** In its own pull request: its pin,
  `"@lazurio/module-kit": "github:Lazurio/module-kit#v0.10.0"`, then
  `bun install` to refresh `bun.lock` and `bun run check`. A Python app moves
  its `tag = "v0.10.0"` of `lazurio-module-kit` in `pyproject.toml`, then
  `uv lock --upgrade-package lazurio-module-kit`, `uv sync --frozen` and
  `bun run check`. A Module still before 2027.05 adopts that release's
  changes too (`serveOptions` instead of `listener`).
- **A template** adopts it in a release of its own, as every release.
- **The name.** `2027.05` is taken, so it takes the next free month,
  `2027.06` ([Releases](#releases)).

## Verification of release 2027.06

On 2026-12-06 on Linux x64 with Bun 1.4.4, the plans of `lazurio module create`
(`planModuleScaffold` with this release's pins) were written out for
`bun-service`, `bun-service --data`, `vite-react`, `vite-react --data` and
`python-uv`. Each Bun app installed `@lazurio/module-kit` 0.10.0 from its tag,
and `bun install` and `bun run check` passed in each (8, 27, 3 and 33 tests);
`bun run build` passed for `vite-react`. The `python-uv` plan, with its pinned
uv 0.11.6, locked `lazurio-module-kit` 0.4.0 at the tag v0.10.0
(`4ad928f8`), synced, and passed `ruff format --check`, `ruff check`,
`pyright` and its 4 tests. Not verified: `astro` and `astro-starlight`, whose
pins do not change beyond module-kit, macOS and Windows, and the existing
Modules and templates, which adopt the release in their own pull requests.

## Release 2027.05

One change, in the common base: `@lazurio/module-kit` moves from v0.7.0 to
v0.9.0 (for a Python app, `lazurio-module-kit` at the same tag), and the
templates with a server of their own (`bun-service` with or without data,
`vite-react --data` and `python-uv`) listen where Lazurio says through
`endpoint` and `serveOptions` instead of `listener`. The profiles `content`,
`app`, `app-data` and `app-database` do not change otherwise.

- **Why.** On an Application host only the gateway may reach an application:
  each one listens on its own unix socket, which only its account and root
  reach (Standard for production Applications, decided by the Owner on
  2026-12-01; HumanAndMachine-ai/Machines, `docs/production-applications.md`,
  "Sockets: only the gateway reaches an application"). The host gives that
  socket to an application built with module-kit 0.9.0 or later and names it
  in `LAZURIO_RUNTIME_LISTENER_<ID>_SOCKET`, with no host and port; an older
  application keeps its loopback port, which every account of the host
  reaches. v0.9.0 listens there (`endpoint`, `serveOptions`), gives a request
  on the server that did not come through the gateway no role in production,
  and knows a sibling Module calling through the gateway (`entry: "service"`,
  never offered tools for agents). v0.8.0, inside this step, adds
  `readAppMode` for the page, `recordWrite` for writes of the App's own API
  and test helpers; it changes nothing that exists.
- **What may change for a Module.** `listener(id)` throws `listener-socket`
  where the runtime names only a socket, which an Application host does for
  every application built on v0.9.0. In production a request to a loopback
  address, or one claiming the Environment's local entry, is `unknown`
  instead of the App's Admin, and so is every request when the runtime states
  no external origin; requests through the gateway count by its statement as
  before, on a socket or a port alike. In an Environment nothing changes.
- **What an existing Module changes.** In its own pull request: its pin,
  `"@lazurio/module-kit": "github:Lazurio/module-kit#v0.9.0"`, then
  `bun install` to refresh `bun.lock`; where its server starts,
  `...serveOptions(id)` in `Bun.serve` instead of `hostname` and `port` from
  `listener(id)`, and `endpoint(id)` wherever it read the listener (its
  external origin, its loopback origins, which exist only on a port); then
  `bun run check`. Nothing a Vite or Astro development server reads changes:
  it runs only in an Environment, where there is always a host and port. A
  Python app (`python-uv`) moves its `tag = "v0.9.0"` of `lazurio-module-kit`
  in `pyproject.toml`, listens on `endpoint(id).socket` when it is set, then
  `uv lock --upgrade-package lazurio-module-kit`, `uv sync --frozen` and
  `bun run check`. A script on the Application host that relied on being the
  App's Admin through its loopback port no longer is.
- **A template** adopts it in a release of its own, as every release.
- **The name.** `2027.04` is taken, so it takes the next free month,
  `2027.05` ([Releases](#releases)).

## Verification of release 2027.05

On 2026-12-02 on Linux x64 with Bun 1.4.4, the plans of `lazurio module create`
(`planModuleScaffold` with this release's pins) were written out for
`vite-react`, `vite-react --data`, `astro`, `astro-starlight`, `bun-service`,
`bun-service --data` and `python-uv`. Each Bun app installed
`@lazurio/module-kit` 0.9.0 from its tag, and `bun install` and `bun run check`
passed in each; `bun run build` passed for the three static stacks and
`vite-react --data`. The `python-uv` plan, with its pinned uv 0.11.6, locked
`lazurio-module-kit` at the tag v0.9.0, synced, and passed `ruff`, `pyright`
and its tests. Started with only `LAZURIO_RUNTIME_LISTENER_<ID>_SOCKET` and an
external origin, as an Application host starts an application built on
v0.9.0, the generated `bun-service`, `bun-service --data`, `vite-react --data`
and `python-uv` answered their health over that socket (`vite-react --data`
503, deep, without its data checkout `db/`; the others 200), their process
trees listened on no TCP port (`ss -ltnp`; the same `bun-service` started with
host and port listened on its port), and each exited 0 on SIGTERM. Not
verified: macOS and Windows, an Application host itself, and the existing
Modules and templates, which adopt the release in their own pull requests.

## Release 2027.04

One change, in the common base: `@lazurio/module-kit` moves from v0.6.0 to
v0.7.0 (for a Python app, `lazurio-module-kit` at the same tag), and the
`vite-react` template wears the DEV frame: served by `vite serve` it
registers `viteDevFramePlugin()`, and with data (`--data`), whose development
run is its own server, that server sends its pages through `devFrameHtml`.
The profiles `content`, `app`, `app-data` and `app-database` do not change
otherwise.

- **Why.** A Module's app in DEV and in STAGING wears a blue frame with a
  label, so work in progress is told from PROD at a glance (decision 0249,
  addendum of 2026-11-22; the Operator asked on 2026-11-28 for a blue frame on
  both). v0.7.0 adds what DEV needs: `viteDevFramePlugin` for an app served by
  `vite serve`, `bunDevFramePlugin` for one whose development run bundles its
  page with Bun, and `devFrameHtml` for a server that sends its own pages.
  Each inserts Lazurio's shell and `<lazurio-buddy version="dev">` only in a
  DEV run, where the agent sets `LAZURIO_RUNTIME_SHELL_SCRIPT` from the
  Environment's manual; Lazurio removes the variable from every run it starts,
  so a build, STAGING and PROD get nothing.
- **What may change for a Module.** Nothing it imports changes: v0.7.0 only
  adds. A Module that registers no plugin behaves exactly as on v0.6.0.
- **What an existing Module changes.** In its own pull request: its pin,
  `"@lazurio/module-kit": "github:Lazurio/module-kit#v0.7.0"`, then
  `bun install` to refresh `bun.lock`, then `bun run check`; and, for the DEV
  frame, `viteDevFramePlugin()` in `vite.config.ts` (a Vite app),
  `bunDevFramePlugin` in `bunfig.toml` (a Bun-bundled page) or `devFrameHtml`
  around the pages its own server sends. A Python app (`python-uv`) moves its
  `tag = "v0.7.0"` of `lazurio-module-kit` in `pyproject.toml`, then
  `uv lock --upgrade-package lazurio-module-kit`, `uv sync --frozen` and
  `bun run check`; the Python package is the same as in v0.6.0.
- **Astro.** Astro renders its pages itself and does not pass them through
  Vite's `transformIndexHtml`, so `viteDevFramePlugin` does not reach an Astro
  page. `astro` and `astro-starlight` take the new pin without a plugin; their
  DEV frame waits for a way module-kit offers for Astro.
- **A template** adopts it in a release of its own, as every release.
- **The name.** `2027.03` is taken, so it takes the next free month,
  `2027.04` ([Releases](#releases)).

## Verification of release 2027.04

On 2026-11-29 on Linux x64 with Bun 1.4.4, the plans of `lazurio module create`
(`planModuleScaffold` with this release's pins) were written out for
`vite-react`, `vite-react --data`, `astro`, `astro-starlight`, `bun-service`
and `python-uv`. Each Bun app installed `@lazurio/module-kit` 0.7.0 from its tag,
and `bun install` and `bun run check` passed in each; `bun run build` passed
for the three static stacks and `vite-react --data`. The `python-uv` plan, with
its pinned uv 0.11.6, locked `lazurio-module-kit` at the tag v0.7.0, synced, and
passed its check and its tests. The generated `vite-react` app, served by
`vite serve` with `LAZURIO_RUNTIME_SHELL_SCRIPT` set, carried
`<lazurio-buddy version="dev">` and `<html data-lazurio-shell="host">`; its
build carried neither. The generated `vite-react --data` app, run by its own
`dev` script (`src/server.ts`) with the variable set, served its page with the
same element, and its test of `staticFiles` checks both a DEV run and any
other. The generated `astro` app with `viteDevFramePlugin`
added to its Vite plugins served its page without the element, which is why
the Astro templates take the pin without a plugin. Not verified: macOS and
Windows, and the existing Modules and templates, which adopt the release in
their own pull requests.

## Release 2027.03

One change, in `app-data`: `@lazurio/repository-db` moves from v3.2.6 to
v3.4.0. The common base and the profiles `content`, `app` and
`app-database` do not change.

- **Why.** The Module Standard ("One data port under the tools") asks every
  write to store a new unique `record.revision`, which the port compares
  together with the content. With v3.2.6 two concurrent edits of different
  fields of a record that both carry a new revision end in a conflict on
  `/record/revision`. v3.4.0 treats `record.revision` as audit metadata beside
  `record.updatedAt` and `record.updatedBy*`, so the semantic merge keeps the
  later bundle, and a merged record gets a new revision of its own. The
  templates with data move to such revisions on this release.
- **What changes for a Module.** v3.3.0 adds only `REPOSITORY_DB_TRANSPORT`, a
  transport for a host without credentials; unset, the engine behaves as
  3.2.6. In v3.4.0 records without `revision` behave as in 3.3.0. A record
  that carries a revision written by one side and kept or dropped by the other
  (a writer that does not store a new revision per write) is refused on
  `/record/revision` instead of merged. So a Module that starts writing a new
  revision per write does so in every writer at once, and its Environments
  run that version before their writes meet.
- **What an existing Module changes.** In its own pull request: its pin,
  `"@lazurio/repository-db": "github:Lazurio/repository-db#v3.4.0"`, then
  `bun install` to refresh `bun.lock`, then `bun run check` and its store
  contract tests.
- **A template** adopts it in a release of its own, as every release.
- **The name.** `2027.02` is taken, so it takes the next free month,
  `2027.03` ([Releases](#releases)).

## Verification of release 2027.03

On 2026-11-24 on Linux x64 with Bun 1.4.4, the plans of `lazurio module create`
(`planModuleScaffold` with this release's pins) were written out for
`vite-react`, `vite-react --data`, `astro`, `astro-starlight` and `bun-service`.
The data module installed `@lazurio/repository-db` 3.4.0 from its tag, and
`bun install` and `bun run check` passed in each (type check, Biome and the
tests; the data module also validated its empty seed). `bun run build` passed
for the three static stacks. The `python-uv` plan names no profile release and
did not change. Not verified: macOS and Windows, `bun-service --data`, and the
existing Modules and templates, which adopt the release in their own pull
requests.

## Release 2027.02

One change, in the common base: `@lazurio/module-kit` moves from v0.5.0 to
v0.6.0.

- **Why.** The Owner settled decision D1 of LZD-0037 on 2026-11-22: "Publikuj"
  is the person's command to the agent, not a mechanism the App checks. v0.6.0
  follows it: a production application offers its publication tools
  (`effect: "publish"`) on `/mcp` and on the page as a development version does.
  Each stays a tool of its own with `destructiveHint: true` and passes the same
  writer gate as a draft, so a read-only copy offers it to nobody
  (`data_read_only`). Every audit line names the tool's `effect` beside
  `subject` and `channel`, and `/tools/testing` gains `mcpTools`, the list with
  annotations ([Effects and publication](module-standard.md#effects-and-publication)).
- **What may change for a Module.** Nothing it imports stops compiling:
  `AGENT_PUBLICATION_IN_PRODUCTION` stays, now `true` and deprecated. A test
  that expected a publication to be missing in production now sees it listed,
  and a consumer that matches audit events exactly sees the new field `effect`.
  A Module whose publication must not be offered in production yet keeps its
  0.5.0 pin.
- **What an existing Module changes.** In its own pull request:
  - a Bun app: its pin, `"@lazurio/module-kit": "github:Lazurio/module-kit#v0.6.0"`,
    then `bun install` to refresh `bun.lock`, then `bun run check`;
  - a Python app (`python-uv`): `tag = "v0.6.0"` of `lazurio-module-kit` in
    `pyproject.toml`, then `uv lock --upgrade-package lazurio-module-kit`, then
    `uv sync --frozen` and `bun run check` as its CI does.
- **A template** adopts it in a release of its own, as every release.
- **The name.** `2027.01` is taken, so it takes the next free month,
  `2027.02` ([Releases](#releases)).

## Verification of release 2027.02

On 2026-11-23 on Linux x64 with Bun 1.4.4, the plans of `lazurio module create`
(`planModuleScaffold` with this release's pins) were written out for
`vite-react`, `vite-react --data`, `astro`, `astro-starlight`, `bun-service`
and `python-uv`. Each Bun app installed `@lazurio/module-kit` 0.6.0 from its tag,
and `bun install` and `bun run check` passed in each (type check, Biome and the
tests; the data module also validated its empty seed). `bun run build` passed
for the three static stacks. The `python-uv` plan, with its pinned uv 0.11.6,
locked `lazurio-module-kit` from the tag v0.6.0 (commit `b3e34fe4`) into
`uv.lock`, and `uv sync --frozen`, ruff, pyright and its pytest tests passed.
Not verified: macOS and Windows, and the existing Modules and templates, which
adopt the release in their own pull requests.

## Release 2027.01

One change, in the common base: `@lazurio/module-kit` moves from v0.4.0 to
v0.5.0.

- **Why.** v0.4.1 makes the writer rule hold in a runtime that states
  `LAZURIO_RUNTIME_DEPLOYMENT=production`: without
  `LAZURIO_RUNTIME_DATA_WRITER=true` it never writes (module-kit#9). v0.5.0 lets
  a tool declare a publication as `effect: "publish"`, gives it
  `destructiveHint`, passes a draft and a publication through the same writer
  gate, and in a production application offers no publication tool on `/mcp`
  or on the page until the Owner decides how the App knows the person's
  "Publikuj" ([Effects and publication](module-standard.md#effects-and-publication)).
  The library itself then keeps that rule of the Standard, not each Module's
  own code ([module readiness](module-readiness.md), "Publication tools").
- **Breaking for one kind of Module.** v0.5.0 refuses at registration a
  publication declared the 0.4 way (`effect: "write"` with `publishesData:
  true`, or `publicationConsent`). A Module that relies on
  `publicationConsent` stays on its 0.4.x pin until that decision. For every
  other Module the pin changes nothing it imports.
- **What an existing Module changes.** In its own pull request:
  - a Bun app: its pin, `"@lazurio/module-kit": "github:Lazurio/module-kit#v0.5.0"`,
    then `bun install` to refresh `bun.lock`, then `bun run check`;
  - a Python app (`python-uv`, outside the profiles, but its scaffold follows the
    same module-kit pin): `tag = "v0.5.0"` of `lazurio-module-kit` in
    `pyproject.toml`, then `uv lock --upgrade-package lazurio-module-kit`, then
    `uv sync --frozen` and `bun run check` as its CI does.
- **A template** adopts it in a release of its own, as every release.
- **The name.** It was decided in November 2026, whose names `2026.11` and
  `2026.12` are taken, so it takes the first later free month, `2027.01`
  ([Releases](#releases)).

## Verification of release 2027.01

On 2026-11-22 on Linux x64 with Bun 1.4.4, the plans of `lazurio module create`
(`planModuleScaffold` with this release's pins) were written out for
`vite-react`, `vite-react --data`, `astro`, `astro-starlight`, `bun-service`
and `python-uv`. Each Bun app installed `@lazurio/module-kit` 0.5.0 from its tag,
and `bun install` and `bun run check` passed in each (type check, Biome and the
tests; the data module also validated its empty seed). `bun run build` passed
for the three static stacks. The `python-uv` plan, with its pinned uv 0.11.6,
locked `lazurio-module-kit` from the tag v0.5.0 (commit `5635d835`) into
`uv.lock`, and `uv sync --frozen`, ruff, pyright and its pytest tests passed;
the Python package inside that tag still names its own version 0.2.0, which
changes nothing for the lock. Not verified: macOS and Windows, and the existing
Modules and templates, which adopt the release in their own pull requests.

## Release 2026.12

One change, in the common base: `@lazurio/module-kit` moves from v0.2.0 to
v0.4.0.

- **Why.** v0.3.0 brought `appAccess`, the only way a Module learns who came and
  with which application role (decision 0231). Every Application needs it on
  every server request, and the check that a Module is ready as an
  Application (`lazurio module readiness`, #1048) asks for 0.3.0 or newer. v0.4.0 adds the one
  tool contract for agents (`/tools`, `/webmcp`) and its test helpers
  (`/tools/testing`), which the Module Standard's tools for agents and the
  contract tests of a V3 or V4 Application use. v0.3.0 and v0.4.0 only add
  exports: nothing a Module already imports changes or disappears.
- **What an existing Module changes.** In its own pull request:
  - a Bun app: its pin, `"@lazurio/module-kit": "github:Lazurio/module-kit#v0.4.0"`,
    then `bun install` to refresh `bun.lock`, then `bun run check`;
  - a Python app (`python-uv`, outside the profiles, but its scaffold follows the
    same module-kit pin): `tag = "v0.4.0"` of `lazurio-module-kit` in
    `pyproject.toml`, then `uv lock --upgrade-package lazurio-module-kit` to
    refresh `uv.lock`, then `uv sync --frozen` and `bun run check` as its CI does.

  Using `appAccess` and the tools is the Module's own change, done when it
  becomes an Application or offers tools; the pin alone changes no behaviour.
- **A template** adopts it in a release of its own, as every release.
- **The name.** It was decided in November 2026, whose name `2026.11` is taken,
  so it takes the first later free month, `2026.12`
  ([Releases](#releases)).

## Verification of release 2026.12

On 2026-11-17 on Linux x64 with Bun 1.4.4, the plans of `lazurio module create`
(`planModuleScaffold` with this release's pins) were written out for
`vite-react`, `vite-react --data`, `astro`, `astro-starlight` and
`bun-service`. Each installed `@lazurio/module-kit` v0.4.0 from its tag
(`/tools`, `/webmcp` and `/tools/testing` present), and `bun install` and
`bun run check` passed in each (type check, Biome and the tests; the data
module also validated its empty seed). `bun run build` passed for the three
static stacks. The `python-uv` plan, with its pinned uv 0.11.6, locked
`lazurio-module-kit` from the tag v0.4.0 (commit `7cc0c4cf`) into `uv.lock`, and
`uv sync --frozen`, ruff, pyright and its pytest tests passed; the Python
package inside that tag still names its own version 0.2.0, which changes nothing
for the lock. Not verified: macOS and Windows, and the existing Modules and
templates, which adopt the release in their own pull requests.

## Verification of release 2026.11

On 2026-11-03 on Linux x64, with Bun 1.4.4, `lazurio module create`'s plan was
written for `vite-react`, `vite-react --data`, `astro`, `astro-starlight` and
`bun-service`. In each, `bun install` and `bun run check` passed (type check,
Biome and the tests, the start contract among them), and `bun run build` passed
for the three static stacks. TypeScript 7.0.2 ran under Bun 1.4.4 and reported
a type error planted for the purpose. In the data module, a Zod 4.6.7 object
schema type-checked as repository-db 3.2.6's `DocumentParser`, and
`z.toJSONSchema` produced Draft 2020-12.

What the verification changed in the templates:

- Biome 2.6 deprecates `"recommended": true`; the templates use
  `"preset": "recommended"`.
- Biome 2.6 formats Markdown by default and inserted a blank line into the
  frontmatter of the Starlight page; the templates turn the Markdown and YAML
  formatters off.
- TypeScript 6 loads no `@types/*` by default; the Astro templates name
  `"types": ["bun"]`.

Not verified: the [`app-database`](#app-database) profile (no prototype yet),
macOS and Windows, and the existing Modules and templates, which adopt the
release in their own pull requests.

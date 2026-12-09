# Module databases: the app/v4 contract

**Status: contract, version 2 of 2026-12-09.**

- **Decided:** its nine open questions (the product owner, 2026-12-09: all nine as recommended); with it, STAGING and DEV only over a synthetic database ([0249][0249], addendum of 2026-12-09, Lazurio/LazurioPlatform#1551).
- **Built:** the Organization's database service, Machines' kind `database` (Dolt 2.6.2, slices M2a, M2b-1, M2b-2 and M2c).
- **Proposed and not built:** the Platform's and `@lazurio/module-kit`'s side, the template, the migrations at deployment and the off-server copy. Every section says which part is which.

It answers [#818](https://github.com/Lazurio/LazurioPlatform/issues/818): how an App of generation `app/v4` gets its database. Apart from the database connection's exception to the vault (0177, F46 and the Standard's runtime secrets, amended with it), it adds no requirement to the [Module Standard](module-standard.md) until that standard is amended.

Version 1 (2026-11-13) predates [0239][0239] and [0249][0249]. It had Environments write into one shared database of the Module, with a draft per Environment, and the production Application did not exist yet. Version 2 keeps its findings and its nine recommendations and puts them on today's ground. The production database belongs to the Application alone (its running version and its approved releases' migrations), and Environments work only over a synthetic database. Where a recommendation needed that change, [Open questions](#open-questions-decided-2026-12-09) says so.

The contract in six sentences:

- **Two databases.** An `app/v4` Module has two databases on the Organization's database service. The production one belongs to its Application alone: its running version writes, and only its approved releases migrate. The synthetic one is used by the Environments for STAGING and DEV.
- **Who creates them.** Machines creates both databases and one SQL user per caller from the server's declaration, reviewed like any change of the server.
- **The connection.** The Application gets its connection as runtime secrets at every start. In an Environment the Platform hands the Module's app the same names from the Environment's grant. App code is the same in both places.
- **Who writes.** Every write of data goes through the Module's server, except what the deployment of an approved release does to the production database with its own migration user: a schema migration (§4) and the one-time import of a v3 → v4 move (§10). In production only the Application writes (and its approved release migrates), and people and agents reach the data only through it. An agent publishes only on a person's word.
- **Migrations.** Migrations of the production database run only with the deployment of an approved release. Those of the synthetic database run on a person's instruction.
- **History.** Every save and every publication is a commit whose author and trailers name the person (or the calling Application, or the release) and the channel, by the Module Standard's rule. This is what the App states. The database itself guarantees only who could write: the production database admits the Application's SQL user and, during the deployment of an approved release, that deployment's migration user (§4), and no Environment.

## What is built, decided and proposed

| Topic | Built or decided | Proposed here |
| --- | --- | --- |
| Generations | `app/v3` keeps records in repository-db, `app/v4` in Dolt. There is no `app/v5`, because Dolt elsewhere is another connection setting ([F69][f69], points 5 and 8) | Nothing |
| Where Dolt runs | **Built:** the kind `database` on the server's services Environment, single-server mode, its data on the guest's disk (Machines `docs/server-services.md` §1.9). A standby on a second server is decided ([0209][0209]) but not built | Nothing |
| Production and Environments | **Decided:** a workspace or preview identity never gets a level on a production application's database (0209, 2026-11-11). Machines refuses a database granted both to an Environment and to an application (`server-services-grant-database-shared`). STAGING and DEV work only over a synthetic database ([0249][0249], addendum of 2026-12-09) | The synthetic database's name and how it is filled: [two databases](#1-two-databases-and-the-declaration) |
| The Application's connection | **Built:** `LAZURIO_RUNTIME_SECRET_LAZURIO_SERVICE_<ID>_HOST`, `_PORT`, `_USER`, `_PASSWORD` and `_DATABASE`, one database per application grant, from custody, never a `.env` (M2b-2) | `@lazurio/module-kit`'s reader: [the connection](#2-the-connection) |
| An Environment's connection | **Built:** `/etc/lazurio/service-grants/<id>/` with `endpoint` (`mysql://…`), `user`, `password` and `databases` (0640, the operator's group) (M2b-1) | The Platform hands the app the same names as the Application gets: [the connection](#2-the-connection) |
| Network | **Built:** a TCP entry (`<id>-entry`, HAProxy) on the server's bridge in 8400–8499 that admits only the granted callers' addresses (M2b-1). **Decided:** an Environment reaches only its own server's services | TLS between the app and Dolt: [network](#8-network) |
| Backups | **Built:** a backup every 15 minutes on the services guest, with users and grants, and a readback (M2c). **Open:** the copy off the server, whose target is not decided (0209: Google Cloud Storage, or a Storage Box after an amendment) | Retention: [backups](#7-backups-and-restore) |
| Stack | Dolt 2.6.2, Kysely 0.29.8, `mysql2` 3.24.6, Zod 4.6.7 ([stack profile](stack-profiles.md#app-database)) | Nothing |
| Secrets | Never in `.env*`, and an App gets only what it declares ([0177][0177], [F46][f46], `MS-07`). The decided answer to question 1 amends F46 for this connection | Nothing |

## Scope

This contract covers Organization Modules whose production Application runs on the Organization's apps host and whose STAGING and DEV run on an Environment of one of the Organization's servers.

- **Not a Personal Module.** A Personalspace App stays in `app/v3` (question 8).
- **Not your computer.** A person's own computer is not on a server's internal network. Development there uses a local Dolt with the Module's synthetic data, see [development](#6-development-tests-and-ci).
- **Not an outside system.** An App that reads a customer's own database, or any other store outside the Organization's database service, reads it through declared `secrets`, as today.

## 1. Two databases and the declaration

**Decided (0249, addendum of 2026-12-09); the names and fields are proposed.**

| Database | Name | Who reaches it | What it holds |
| --- | --- | --- | --- |
| Production | the Module's `id`, with `-` as `_` | only the Application on the apps host, at the level `write`, and the deployment of an approved release for its migration (§4) | the real data |
| Synthetic | `<id>_synthetic` | the Environments the Admin grants, for STAGING and DEV | only the Module's synthetic data |

Database names follow the service's rule `^[a-z][a-z0-9_]{0,31}$`, at most 16 per service (Machines `workloads/workspace-vm/database.ts`, §1.9). A Module whose name does not fit gets its names in the server's declaration, and the App never assumes them: it reads `_DATABASE`.

An App declares that it has a database in `lazurio.runtime`, beside `secrets`:

```json
"runtime": {
  "...": "...",
  "database": {
    "engine": "dolt",
    "tested_version": "2.6.2",
    "migrate_script": "db:migrate",
    "synthetic_script": "db:synthetic"
  }
}
```

| Field | Rule |
| --- | --- |
| `engine` | `dolt`, the only value |
| `tested_version` | the exact Dolt version the App's tests run against. It never pins the server |
| `migrate_script` | a script of the package that applies the App's migrations, see [migrations](#4-migrations) |
| `synthetic_script` | a script that fills an empty, migrated database with the Module's synthetic data |

- **Synthetic data are part of the Module**: a generator or a seed in `app/v4/synthetic/`, reviewed like code. They hold nothing real, so they may be on GitHub (0249, addendum of 2026-12-09).
- **In `lazurio.runtime`, not in `lazurio.module.json`.** A database belongs to an App generation, as secrets do, and `lazurio.module.json`'s closed parser does not change.
- **A static App declares no database.** It has no server to hold the connection. `parseAppRuntime` refuses `database` beside `build_output` without `start_script`.
- **Another Module's database is out of reach.** An App reads a sibling of `app/v4` only through its API. `workspace/<slug>/db` keeps its meaning, a repository-db mount.
- **The schema lives in the App** as the sequence of migrations in `app/v4/migrations/`, derived from the Zod schemas that stay the one source of the data's shape ([F69][f69], point 3).

## 2. The connection

**The Application: built (M2b-2).** The apps host hands the Application `LAZURIO_RUNTIME_SECRET_LAZURIO_SERVICE_<ID>_HOST`, `_PORT`, `_USER`, `_PASSWORD` and `_DATABASE` for its one database. `<ID>` is the database service's id. They join the Application's declared secrets, or the apps runtime refuses it (`apps-application-secret-missing`).

**An Environment: proposed.** The Environment has its grant in `/etc/lazurio/service-grants/<id>/`. At every start of the Module's app in STAGING or DEV, the Platform reads it and passes the app's own server process exactly the same five names. `_DATABASE` is the synthetic database the grant lists for this Module. Nothing else gets them: not the preparation, a build or a sibling. So app code reads one set of names in both places, and `get_app_context` tells it whether it runs in `production` or in an `environment`.

**Where the password comes from (question 1, decided).** It comes from Lazurio directly, not through the Environment's vault: Machines derives it and delivers it as above, and one apply rotates or revokes it. The exception is recorded in [0177][0177] (addendum of 2026-12-09), [F46][f46] and the Module Standard's runtime secrets, in this pull request. Today it holds for the Application (built). For STAGING and DEV it is decided but not built. The password stays a secret by every other rule: never in a finding, a log, a file of the Platform, an error or a page. A changed password applies from the next start.

**`@lazurio/module-kit` gets `database()`**, a fail-closed reader like `listener()`. Without one of the names it throws `environment-missing`, and the process exits with a message naming the variable. It returns the `mysql2` options, so no Module writes them by hand.

**When the connection is missing.** A declared database without a usable connection fails closed. The Platform does not start the app, and the finding `runtime-database-unavailable` names the reason:
- `workstation`;
- `personalspace`;
- `no-service`;
- `not-granted`: this Environment has no grant to this Module's synthetic database;
- `credential-unreadable`.

The finding holds no value. The Launchpad tells the person that the Organization Admin grants access to the Module's synthetic data.

**When the service does not answer.** A running connection can drop in a restart of the services Environment. The App keeps running, answers the data routes with a typed 503, shows the person that the data is unavailable for a moment, and reconnects on the next request with a backoff. It never falls back to another store. Its health path keeps answering 200 for the process. A deep health that reads the data answers 503 until the data are open, as the Standard asks.

## 3. Creating databases and access

**Built for the service; decided (question 3) for who prepares it.** Machines creates what the server's declaration names (`config.databases` of the `database` service) and one SQL user per caller from its grant:
- `e_<machine>` for an Environment;
- `a_<apps host>_<slug>` for an application.

It does this at the services Environment's apply, idempotently, and never drops a database. The agent that creates an `app/v4` Module prepares that pull request in the Organization's infra repository. A person with rights merges it, and the apply follows the server's usual review and Plan.

**Levels (built).**

| Level | SQL |
| --- | --- |
| `read` | `SELECT` |
| `write` | `read` and `INSERT`, `UPDATE`, `DELETE`, `EXECUTE` (the Dolt procedures a draft and a publication need) |
| `migrate` | `write` and `CREATE`, `ALTER`, `DROP`, `INDEX`, `REFERENCES` on that database only |

No level grants `CREATE DATABASE`, `DROP DATABASE`, `GRANT` or the `mysql` schema. An application grant names exactly one database at `read` or `write`, never `migrate`.

**Who gets what (proposed under decided rules):**
- the production database: only the Application, at `write`, and the deployment of an approved release with a migration user for the length of its migration (§4, not built);
- the synthetic database: the Environments the Admin names, at `read` or `write`, and one of them, the Admin's, at `migrate` for the synthetic database's migrations and filling.

**Access does not follow the GitHub grant by itself (question 4, decided).** The Admin changes both, and the Organization overview points out a difference. Code access and data access may differ on purpose ([0196][0196]).

**Never `EXECUTE` on a whole database** where the server's Dolt allows administrative procedures: version 1's run showed that a user with `EXECUTE` on a database could call `dolt_assume_cluster_role`. With a standby that becomes real, so the cluster slice grants procedures by name. It is a requirement of Machines' standby slice, not of single-server mode.

**Taking access away (built).** Removing a database from a grant revokes it at the next apply. Removing the whole grant drops the SQL user and the entry stops admitting the address. A new `token_generation` refuses the old password at once.

## 4. Migrations

**Decided (question 7) for who runs them; proposed for how.** The schema changes only through Kysely migrations in `app/v4/migrations/`, numbered files that export `up` (and `down` where going back is safe), applied in order by Kysely's `Migrator` and recorded in `kysely_migration`.

- **The production database: only the deployment of an approved release.** The deployment runs `migrate_script` with a migration user before the new version starts, after a backup, and rolls back to that backup when the new version does not start. This is Machines' step R3 of HumanAndMachine-ai/Machines#1356 together with M2b-3 of #1063, and **neither is built**. Until they are, an `app/v4` Application whose release changes the schema is not deployed. No Environment and no agent runs a production migration. That follows from the decided rule that only the holder of `migrate` runs migrations, on a person's word: on the production database no Environment and no running Application holds `migrate` (Machines refuses `migrate` in an application grant), only the deployment's migration user for the length of an approved release's migration, and its owner, the Application, changes only through such a release.
- **The synthetic database: the Environment with `migrate` on it**, with the command `lazurio module migrate <Organization>/<module> --synthetic`, which runs `migrate_script` and then `synthetic_script` on an empty database. For an agent it is a step on a person's instruction.
- **Additive by default.** New tables and nullable columns. A step that drops or narrows goes only through an approved release with a restore from backup as the way back (0249).

**The check at a start.** The App compares its last migration with `kysely_migration`:
- if they match, or the database is newer and the change was additive, it runs;
- if the database is behind, its data routes answer the typed 503 `database-schema-behind`.

## 5. Writes, drafts and publication

**Proposed, under decided rules.** Draft & Publish stays the interface it is in `app/v3`. Agents write drafts on their own and publish only after the person's „Publikuj“ (Module Standard D1).

| Operation | In Dolt |
| --- | --- |
| Published state | the branch `main` |
| Draft | in production, a branch `draft/<subject>` per person, created from `main`. In the synthetic database, `draft/<Environment>`, as the Environment is the one identity there |
| Save | a SQL transaction on that branch with the optimistic `baseRevision` of `app/v3`, ended by a commit on the draft's branch that names who saved it and by which channel (§7, the Module Standard's "Effects and publication") |
| Publish | `DOLT_MERGE` of the draft into `main`, with the author and channel of whoever published; the draft's own commits, each with its saver and channel, stay in `main`'s history |
| A colleague published the same record first | the merge reports the conflict and rolls back, and the App answers `record_changed` |
| Discard | a record: its row from `main`; the whole draft: `DOLT_BRANCH('-f', …, 'main')` |
| Undo a publication | `DOLT_REVERT` on `main` |

An App keeps one connection pool per branch and names the branch in the pool's database name (`<database>/<branch>`), so a pooled connection cannot leave it.

## 6. Development, tests and CI

**Proposed.**

- **STAGING and DEV on an Environment** run against the synthetic database, with the same names as the built App ([the connection](#2-the-connection)). A fault that shows only with real data is reproduced through the production Application or in a Sensitive Environment, never by fetching real data (0249, addendum of 2026-12-09).
- **On your computer or without a grant**, `dev:demo` starts the App against a local `dolt sql-server` filled by `synthetic_script`.
- **Tests** start a `dolt sql-server` at `tested_version` on a free loopback port, apply the migrations, run `synthetic_script` and the store contract (`tests/store-contract.ts`). `bun run check` stays the one gate.
- **CI** downloads that Dolt release, checks its published digest and runs `bun run check`, with no secret.
- **The Dolt binary on an Environment** comes from the Platform's runtime cache, as the pinned Bun does (F62).

## 7. History, audit and personal data

**Decided (questions 9, 2 and 6); the details are proposed.**

- **Every change names who made it and by which channel** (question 9), by the Module Standard's rule for Dolt ("Effects and publication", which this contract follows and does not replace). Every save is a commit on its draft's branch, and a publication is the merge into `main`. Each of them is a Dolt commit with `--author` and trailers in its message:

  | Who wrote | `appAccess` | Author and trailers |
  | --- | --- | --- |
  | A person in the page, or an agent for its person over `/mcp` (decision 4 of Auth's agent entry: the agent writes as its person) | `entry` `app` or `environment`, `person.subject` | `--author "<subject> <<subject>@subject.lazurio.invalid>"`, `Lazurio-Subject: <subject>`, `Lazurio-Channel: ui`, `mcp`, `webmcp` or `import` |
  | Another Module's Application over the gateway's socket | `entry` `service`, `service` | the host's identity as author, `Lazurio-Service: <slug>`, `Lazurio-Channel: api` |
  | The deployment of an approved release (a migration, the import of a v3 → v4 move) | none, the deployment's own migration user | the host's identity as author, `Lazurio-Release: <version or commit>` |

  So `main`'s history keeps, for every saved change, who saved it and by which channel, and for every publication who published it, even when one publication merges saves from several channels.
- **In production the identity is required.** `appAccess` never answers `local` there: a loopback request and the gateway's local entry are `unknown`, and `unknown` has no role. The data port also refuses a production write that has none of the three identities above (`identity_unavailable`), so nothing is written that cannot be traced. Where the change came from follows from who may write there: the Application's SQL user, and the deployment's migration user while an approved release runs (§3, §4), never an Environment.
- **In the synthetic database** the Standard's rule "without a subject" applies: a `local` request (an agent or a script in the Environment) takes the Environment's identity as author and leaves out `Lazurio-Subject`. Synthetic data hold nothing real.
- **A statement, not a proof.** Author and trailers are what an honest Module's server records. A user who may commit could write others (0196, point 5). Every write through the Module's server is also one line of `data-write` or `agent-tool` (module-kit `recordWrite`, the tool registry) in the host's journal; a release's migration or import is recorded by its deployment and by its `Lazurio-Release` commit.
- **Erasure of personal data rewrites the history** (question 2):
  - a Machines runbook, the Admin's step, with a short write pause: `dolt filter-branch --all --apply-to-uncommitted`, `dolt gc --full`, and the same on a standby;
  - a Module keeps personal data in rows it can name by a subject key, and lists those tables in its `AGENTS.md`;
  - a commit summary or a branch name never holds personal data;
  - in the synthetic database there is none to erase.
- **Retention: 24 hourly and 14 daily copies** (question 6). An erased person stays in the backups until the last older copy expires, at most 14 days, and a restore from such a copy repeats the erasure from records kept outside the database.

## 8. Network

**Built:** the TCP entry admits only the granted callers' bridge addresses. The SQL user and its password identify the caller, so neither the address alone nor the password alone is enough. **Decided:** an Environment reaches only its own server's services, and the apps host only the services of its own server.

**Proposed:** TLS from the App to Dolt, with the chain and the name verified (`mysql2` `ssl: { ca, rejectUnauthorized: true, verifyIdentity: true }`, which needs a name, not an address, as `_HOST`). The entry in Machines v0.12.301 hands an endpoint `mysql://<bridge address>:<port>` without TLS, so this is a Machines slice to add before the pilot (HumanAndMachine-ai/Machines#1921). **All reads and writes go to the primary** (question 5): a read from a standby can miss what the same person has just saved.

## 9. Limits

**Proposed.** The service has memory, CPU and process limits like every service, and an Organization that uses `app/v4` sizes its services Environment for it. An App keeps at most 5 connections per branch unless it has a measured reason. A large import runs in batches.

## 10. Moving a Module from app/v3 to app/v4

**Proposed:** a generation transition as the stack profile describes it, planned, reviewed and reversible.

1. `app/v4/` starts from `app/v3/`. The domain, server, interface and `tests/store-contract.ts` stay, and `src/data/dolt-store.ts` implements the storage port of the Module Standard ("One data port").
2. Each collection becomes a table, its `id` the primary key, and the Zod schema decides the column types.
3. The infra pull request adds both databases and the grants. The first production migration comes with the first approved release.
4. `tests/store-contract.ts` passes against repository-db and against Dolt.
5. Publication into the data repository stops at a recorded commit. Open drafts are published or discarded first.
6. `migrate:v3-to-v4` reads every record through the v3 store, validates it, writes it to the production database during the deployment of the approved release that brings `app/v4`, with the release's migration user, and makes one commit with `Lazurio-Release` naming the data repository's commit. It proves the counts and a round trip of every record.
7. `default_app` moves to `app/v4/package.json` on the Organization's decision. The synthetic database is filled from the Module's synthetic data, never from the import.
8. The way back: `export:v4-to-v3` writes `main` back as one commit while `app/v3` is kept.

## Verified locally (version 1, 2026-11-05)

Two `dolt sql-server` 2.6.2 nodes in a cluster with TLS on one computer, with `mysql2` 3.24.6 and Kysely 0.29.8 under Bun 1.4.4. It showed:
- encrypted connections with the chain and the name verified (`ssl.servername` is ignored);
- `read` and `write` levels;
- that `EXECUTE` on a database lets a user demote the primary;
- branch permissions and connections on a branch;
- that `--author` replaces the SQL user in a commit;
- conflicting publications refused;
- Kysely's `Migrator`;
- replication of branches, working sets, users and grants;
- backup and restore without users;
- planned and emergency failover;
- erasure by rewriting, and that a backup sync into the same target keeps old files.

Not verified then: a TCP proxy in the path, Google Cloud Storage, `dolt_revert`, real sizes, latency between servers. Machines' own proof (`database_dolt`) covers the single-server service since M2a.

## Phases

1. **Decisions: done.** 0209 with its amendments, 0239, 0249 with the addendum of 2026-12-09, and this contract's nine answers (2026-12-09).
2. **Machines service: done for one server** (M2a, M2b-1, M2b-2, M2c). Still to do:
   - TLS between the caller and Dolt (HumanAndMachine-ai/Machines#1921);
   - M2b-3 and R3 (migrations at deployment, #1356, #1063);
   - the off-server copy (#1593, its target first);
   - the standby slice.
3. **`@lazurio/module-kit`:** `database()` and the Dolt store under the data port.
4. **The Platform:**
   - the declaration;
   - the grant handed to STAGING and DEV;
   - `lazurio module migrate --synthetic`;
   - the Dolt binary for tests;
   - `lazurio module create` for `app/v4`.

   This closes #818.
5. **The first template** of profile `app-database`.
6. **A pilot**, then the other Organizations one by one.

## Open questions (decided 2026-12-09)

The product owner accepted all nine as recommended (2026-12-09, recorded in this pull request). The wording he answered (HumanAndMachine-ai/Machines#1870, comment 7533618372) already put questions 7 and 9 on the ground of 0249; version 2 states each answer that way:

1. **Where the password comes from:** from Lazurio directly, not through the vault. Machines already delivers it this way to the Application (M2b-2), and the Platform hands an Environment's grant to STAGING and DEV the same way. F46 and the Module Standard are amended for this connection.
2. **How personal data is erased:** by rewriting the history, as in §7.
3. **Who creates a Module's database:** Machines from the server's declaration, prepared by the agent that creates the Module.
4. **Whether database access follows the GitHub grant by itself:** not in the first version.
5. **Reads without the primary:** none. Everything goes to the primary until a pilot's numbers say otherwise.
6. **How long copies are kept:** 24 hourly and 14 daily.
7. **Who runs migrations:** the structure of production data changes only with an approved release of the Application, with a backup and a way back; neither an agent nor an Environment changes it on its own (§4). In the synthetic database the Environment the Admin names runs them, on a person's word. Version 1 named the Admin's Environment because Environments then wrote the one shared database.
8. **Personal Modules:** stay in `app/v3`.
9. **Who a commit names:** every change of the data can be traced to where it came from and who made it. Every save and every publication is a commit that names its person (or calling Application, or release) and its channel, by the Module Standard's rule for Dolt. In production the port refuses a write without one of them. In the synthetic database a write without a person names the Environment (§7).

## Related

- [Stack profiles](stack-profiles.md#app-database), the profile `app-database`.
- [Module Standard](module-standard.md), to be amended as this contract is built.
- Machines `docs/server-services.md` §1.9, the kind `database`.

[0177]: decision-register.md#0177--secrets-an-app-needs-at-start-come-from-the-environment-vault-never-from-env-files
[0196]: decision-register.md#0196--module-data-the-environments-ceiling-narrowing-in-the-app-and-a-verified-identity-that-is-not-a-key
[0209]: decision-register.md#0209--server-services-one-services-machine-on-each-organization-server-entered-only-by-its-admins-with-one-container-per-service-including-the-ai-pool-where-the-organization-adds-it
[0239]: decision-register.md#0239--an-organization-publishes-production-applications-on-its-own-server
[0249]: decision-register.md#0249--module-and-application-two-terms-for-people-every-module-with-an-app-becomes-an-application-and-its-development-version-stays-in-the-environment
[f46]: decisions.md#f46--runtime-secrets-declared-names-read-from-the-environment-vault-before-every-start-fail-closed
[f69]: decisions.md#f69--stack-profiles-the-exact-tools-a-module-is-built-with-changed-only-by-a-generation-transition-or-a-profile-release

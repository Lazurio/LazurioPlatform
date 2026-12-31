# A maintainer's Application in production: `lazurio app`

Status: implemented here and tried by hand against a real Komodo over real SSH
in Machines' disposable proof. No server runs that Komodo yet, so on every
Environment today the command answers `not-named`.

A Repository Maintainer sees, reads and restarts their own Application in
production and has a shell in it, by commands from their Work Environment
([decision 0239](decision-register.md), point 5 and its amendment of
2026-12-31). The Application runs on the Organization's apps host under
[Komodo](https://komo.do), which
Machines install and hold to the declaration. This side is a thin command: it
keeps no list of Applications, decides no right and stores nothing but one key.

| Command | What Komodo is asked |
| --- | --- |
| `app list` | the Applications the person maintains, each with its state, Docker's words and its image |
| `app logs <application>` | its last lines, or every kept line with a text |
| `app exec <application> -- <command>` | one command in its container, as the Application's own account |
| `app restart <application>` | the action `restart-<application>`, the only thing a maintainer may run there |
| `app key` | nothing: it makes this Environment's keys and prints the row for the Admin |

Changing a version is not here yet (LZD-0082, task 204).

## The way there

1. `lazurio app key` makes what is missing: the Environment's one SSH key
   (`src/ssh-access/source-key.ts`) and an Ed25519 key for Komodo in
   `~/.config/lazurio/applications-ed25519.pem`. It prints their public parts
   with the Environment's name and its person's GitHub number. An Organization
   Admin adds that row once to the apps host in the Deployment Repo.
2. The apply writes `/etc/lazurio/applications-host.json` here: the apps host's
   address, the account, its SSH host key and Komodo's address behind it. The
   command reads nothing else about where production is.
3. Each command opens SSH to exactly that host key, with a socket in a directory
   of its own as this end, and closes it when it is done. `setpriv --pdeathsig`
   ends SSH with the command however that ends.
4. Every request is signed with the second key. Komodo decides it by the live
   rights of the Environment's person on GitHub, which the host reads. An
   Application they do not maintain is in no answer. How soon a right comes and
   goes, and what happens while GitHub does not answer the host, is the host's
   part (Machines `docs/production-applications.md`).

Whoever works in the Environment has its person's rights there; the product
owner accepted that. A Team's or an Autonomous Environment is not named.

## What to know about `app exec`

- Komodo runs a command in a terminal. The command is therefore wrapped: it
  reads nothing, writes to a pipe and hands its exit status around it. So
  programs behave as in a script, and errors come on the same output. A last
  line behind a random mark tells the exit status, so nothing the command
  writes is taken for it.
- One command is at most 3,500 bytes, because a terminal takes no longer line.
  Every byte of its arguments arrives, new lines at their end too.
- The shell ends with the command. After `--timeout` only the waiting ends.
- If the Application restarts meanwhile, or the right to it ends, Komodo 2.4.0
  leaves its answer open. The command looks every 5 seconds whether its terminal
  is still there and ends with 125.

## Why not Komodo's own client

Komodo and its client library are under the GPL-3.0, which the
[Elastic License](licensing.md) of this product does not allow to be built in.
Its signing library is under the MPL-2.0 and is used as it is; the few requests
are written here against the [documented interface](https://komo.do/docs/ecosystem/api).
Komodo's version is pinned by Machines, so a new one is tried there first.

# The Platform's web

The screens of the Platform that show inside Lazurio Chat. Each one replaces an old page of the Launchpad in time; until then both are there. The Launchpad serves them at `/screen/<name>`, the shell's element `<lazurio-screen>` frames them in Chat (`src/shell/screen-element.ts`), and the two talk through `src/shell/screen-protocol.ts`.

A sign-in, a key or a removal of a screen is a step: a page of the same package at `/step/<name>`, in a tab of its own.

Decided in F36's addenda of 2026-12-26 (the frame) and 2026-12-29 (the step) and F76 (this package), `docs/decisions.md`.

They stand on the same stack as T3 Code, which Chat is built on: React, Tailwind, Base UI, Effect atoms and `gt-react`, at the same versions, with the same components at the same relative paths. A screen therefore looks and behaves like the rest of Chat, and takes its changes with the next release of T3.

## Where things are

| Path | What it is |
| --- | --- |
| `src/components/ui`, `src/index.css` and the other files of `upstream.json` | T3 Code's own files, byte for byte (MIT, `LICENSE.t3code`). Never edited here. |
| `src/icons` | Lazurio's icons. T3's components import `lucide-react`; an alias gives them these. |
| `src/host` | The screen's side of the frame: the place, the language and the look Chat says, a text for a new conversation, how tall a screen is that is one part of a page of Chat, and that the Environment changed (`host.ts`), a link to another place (`PlaceLink.tsx`), reading from the Launchpad and saying to the other tabs that something changed there (`launchpad.ts`), what the tab keeps (`tab.ts`). For a step page the language and look Chat last said (`look.ts`, `step.ts`). |
| `src/components` | What every screen shares: `Page` with its name and search, `Notice`, `SearchField`, `Stale`, `OwnTab`, `Unfinished`. What every step page shares: `StepPage`, `StepWaits`, `StepDone`. |
| `src/screens/<name>` | One screen: its component, its atoms and its pure rules with their tests; its step page in `step`. |
| `src/i18n/translations` | The catalogs. English is the text in the source. |

## Rules of a screen

- **Chat owns the address, the history and the way back.** A screen shows the place in `placeAtom` and asks for another one with `PlaceLink` or `navigate`. It never touches `history` or `location`. A place is one string whose meaning only the screen knows; the empty one is where the screen starts.
- **A screen prepares a message, a person sends it.** `compose(text)` asks Chat for a new conversation with the text in its field, only while `composeAtom` says that this Chat takes one. Otherwise the screen leads to the Launchpad's page that does the same, in its own tab. The text is all it says: no project, no model and no path.
- **A save may change Chat too.** After one that may change the theme or the language of the Environment, call `environmentChanged()`, and Chat takes it at once.
- **The Launchpad owns the data and the rules.** Read through `launchpadAtom` and `askLaunchpad`, with the parsers and pure rules of `src/launchpad/*-view.ts`. Where the API is not enough, extend it there and say why. Do not carry over how the old pages draw.
- **The frame ends with every way to another part of Chat.** What has to wait for the person, a text they write or an upload whose answer nobody heard, stays in the tab (`~/host/tab`). What the Launchpad said never does.
- **Nothing acts on a place it does not show.** While the place Chat already names is read, what still stands goes into `Stale`: dimmed and out of reach.
- **A screen has no clipboard.** The frame does not allow it, and Lazurio App gives writing to Chat's own page only. Show the text so that a person can select it, or hand it over with `compose`.
- **The frame stays on its screen.** A download is a link with `download`, so that a refusal never shows in the frame or adds a step to Chat's history.
- **A sensitive step gets a tab of its own**, never the frame: a sign-in, a consent, a key or a password, a payment, a removal that cannot be undone. `OwnTab` is the only way to one and leads to the step page of the screen (`stepUrl`), never to an old page of the Launchpad. Where only an old page can do it yet, `OwnTab` says that it is meant (`ownPage`), or its address would lead back to Chat. What is not sensitive stays in the frame.
- **A step page does one thing.** It shows only that step, goes on by itself where there is nothing to fill in or decide, says every end in words with the next thing to do, and ends with `StepDone`. Neither its address, the history, a message to Chat nor a log ever has a secret or the result; the screen reads the result itself when the person comes back.
- **After a change in a step, `sayChanged()`.** Every reading of the Launchpad in the other tabs of this browser then reads again at once, so the person comes back to what is true now. It says that something changed, never what.
- **Settings lead to an old page of the Launchpad only for what Chat cannot do yet**: Recovery and the memory map. The tour is not one of them, for it shows the old interface. `src/screens/settings/oldPages.test.ts` holds that list. Connections lead to none (`src/screens/connections/connectionsView.test.ts`).
- **The update of Lazurio restarts the Launchpad.** A screen that shows a failed reading asks `restartingAtom` of Settings first (`ReadingRow` does): that silence is no failure yet, and the reading is tried again. It is one two minutes after this very reading failed first, whatever else the Launchpad answers.
- **A link another tab may open leads to Chat** (`chatAddress`), not to the Launchpad.
- **What is missing is seen.** A control that does nothing yet is disabled and has `Unfinished` beside it. Nothing pretends to work.
- **Use T3's components first**, their sizes and variants as they are. Take over another one by adding it to `upstream.json` and running the script below; do not copy it by hand.
- **Only Settings can be one part of a page of Chat.** A section of it then draws no margins and no scrolling and says how tall it is (`fitAtom`, `sayHeight`). Another screen that is to be one does the same first and then joins `screenFits` (`src/shell/screen-protocol.ts`); until then it fills its place whatever Chat asks.
- **A phone is what Chat says it is.** The variant `phone` of `src/styles.css` follows Chat, `sm` and the others the width of the frame, which is narrow in a dialog and in the right panel too. Sizes that Chat itself has on a phone take `phone`.
- **Icons are Lazurio's** (`<Icon name="…" />`). Lucide only where there is none of ours.
- **Every text goes through `gt`** and has its Czech translation. Czech speaks to the person formally and without guessing their gender.
- A screen works at 390 px as at 1440 px, dark as light, by keyboard, with long names, empty and after a failed read. The shell's script stays free of all this: React never gets into other apps.

## Add a screen

1. Its name in `screenNames` (`src/shell/screen-protocol.ts`) and its title in both languages in `src/shell/screen-element.ts`.
2. Its component as the default export of `src/screens/<name>/<Name>Screen.tsx`, and its line in `src/screens/screens.ts` with the Launchpad's own page of the same thing. An address of that page leads to the screen in Chat: add it to `src/launchpad/chat-pages.ts`.
3. Where a tool of `<lazurio-tools>` leads to it, its `screen` in `panelTools` (`src/shell/view.ts`).

A new section of Settings has its name in `settingsSections` (`src/shell/screen-protocol.ts`), from which Chat knows whether to list it.

An app that asks for a screen this release does not have is told so by the element.

A screen with a sensitive step also has its name in `stepNames` (`src/shell/screen-protocol.ts`) and the default export of `src/screens/<name>/step/<Name>Step.tsx`, one `StepPage`, in `src/screens/steps.ts`. What `at` means there is the screen's own, checked by a pure rule with a test.

The step page of Settings leads each section's steps to the section's own component: `at=vault/…` to `src/screens/vault/step/VaultStep.tsx`.

## Commands

```sh
bun install
bun apps/web/build.ts <directory>          # the built files; without a directory JSON for the executable
bun run --cwd apps/web typecheck          # TypeScript 7 for the web package only
bun test apps/web
bun test tests/shell-screen-browser.test.ts   # the frame in a real browser (LAZURIO_TEST_CHROME)
bun test tests/connections-step-browser.test.ts   # a step in a tab of its own, with stand-ins for the services
bun test tests/chat-pages-browser.test.ts   # an old address of the Launchpad leads to Chat
bun test tests/vault-step-browser.test.ts         # the vault's steps, with a stand-in for Bitwarden
bun test tests/connections-manage-browser.test.ts   # tools, own servers, Applications and disconnecting there
bun test tests/settings-step-browser.test.ts   # the first steps in Settings and the steps they lead to
bun test tests/settings-devices-browser.test.ts   # phone, computer and keys, each in its step
cd apps/web && bunx gt generate            # new texts into the catalogs; `--check` in the checks
```

## Take the next release of T3 Code

```sh
bun apps/web/scripts/upstream.ts <checkout of T3 Code> <release> <commit>
```

It replaces the files named in `upstream.json`, records their hashes and reports adapted files that T3 changed. Raise the versions in `package.json` to those of the same release. Do it together with Chat, so that both have the same components.

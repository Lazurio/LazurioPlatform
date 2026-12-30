// The interface of the shell's elements that apps outside this repository
// build on: the T3 Code and MausBot forks place the elements in their own
// page, the Dashboard embeds them (decision F36, addendum of 2026-10-04).
// Version 1 is a promise: a Launchpad release may add attributes, values,
// events, document attributes, exports or properties and may change
// everything the elements draw, but it never renames or removes anything
// listed here. A change that would is a new version, decided like the
// contract and announced to the forks first. F36's addendum of 2026-10-05
// added, in version 1, what a host page that is no Environment's (the
// Dashboard) needs: the attributes the elements already read, the document
// attributes of a host that provides the documents, and the exports that
// hand them over. F36's addendum of 2026-10-06 added, in version 1, the
// export `parseShellSignedOut`: a host page with nobody signed in hands its
// signed-out document to the same `provideShell`, which accepts it besides
// `lazurio.shell.v1`. Decision F47 (2026-10-11) added, in version 1,
// `<lazurio-new-tab>` with its attributes and its event `lazurio-new-tab`.
// F39's addendum of 2026-10-12 added, in version 1, `<lazurio-environment>`
// with its attributes `environment`, `lang` and `space`. F36's addendum of
// 2026-10-13 (root decision 0200) added, in version 1, what the script
// declares in the app's document (`declares`): the brand fonts' faces, which
// it declared from the start, and the design system's tokens on the root
// with the mark `data-lazurio-theme="light"`, onto which the T3 Code fork maps
// its own tokens. Of the tokens, only the names `declares.tokens` lists are
// promised; adding one is an addition, removing or renaming one a new
// version. F36's addendum of 2026-10-18 (root decision 0208) added, in
// version 1, the Environment theme: what the script declares for it
// (`declares.environmentTheme`: its marks on `<html>`, the custom property
// `--lazurio-color-scheme`, declared with the tokens as `light` and by a
// theme's dark values as `dark`, and the class `dark` a host shows dark
// with), the host's attribute `data-lazurio-appearance` and the event
// `lazurio-theme`. The values a theme gives the promised names are never
// promised, only the names. Decision F56 (2026-10-18) added, in version 1,
// the guide: `<lazurio-buddy>` with its attribute `lang`, the attributes a
// host sets on elements of its page (`marks`: `data-guide`, the element a
// step points at, and `data-guide-help`, the "?" that plays the explanation
// it names), the event `lazurio-guide` and the export `provideGuides`.
// Without explanations handed over and without Buddy's origin the element
// draws nothing and listens to nothing. The ids, the marks and the texts of
// the shell's own explanations are not promised; the message protocol
// between Buddy's frame and the host is versioned on its own
// (guide-protocol.ts). Decision F60 (2026-10-21) added, in version 1, Buddy's
// bubble: the same `<lazurio-buddy>` draws it wherever the page's merged
// document names Buddy's origin (`buddy` of `lazurio.shell.v1` and
// `lazurio.account.v1`, contract.ts), with no attribute of its own, and a
// host moves its launcher off its own controls with the properties
// `--lazurio-buddy-right` and `--lazurio-buddy-bottom` (lengths, the
// launcher's distance from the window's right and bottom edges); the
// standard `hidden` hides the whole element. What the bubble draws, where it
// stands without them and its messages with Buddy's frame
// (buddy-protocol.ts, versioned on its own) are not promised. F60's
// addendum of 2026-10-25 added `--lazurio-buddy-clearance`, which
// `<lazurio-buddy>` sets on the document while its launcher is drawn in its
// corner (since the addendum of 2026-11-14, which lets the person move him),
// as the rail sets `--lazurio-rail-width`: how wide the launcher's corner at
// the window's right edge is, so a page keeps its own controls out of it.
// Since F60's addendum of 2026-12-09 (#1016) it is never written: no page
// makes room for Buddy, the person moves him. It stays declared, since
// interface v1 only grows, and a page that reads it reads nothing (unset).
// F36's addendum of 2026-12-23 added, in version 1, what a Chat that keeps
// one left panel of its own draws there instead of the rail: the elements
// `<lazurio-tools>` and `<lazurio-profile>` with their attributes, their
// `layouts`, the profile's `methods` and the export `subscribePanel`. They
// are off until the Environment's document permits them (`chatPanel`).
// F36's addendum of 2026-12-26 added, in version 1, a screen of the Platform
// inside Chat: the element `<lazurio-screen>` with its attributes and its
// event `lazurio-screen`, on `<lazurio-tools>` the attributes `screens` and
// `current`, and on `<lazurio-profile>` the attribute `screens`. Which
// screens there are only grows; what a place inside one means and the
// messages with its page (screen-protocol.ts, versioned on its own) are not
// promised. A later addition to that addendum gave the element the attribute
// `compose` and its event the kind `compose`, and the next one the attributes
// `phone` and `fit`; F76's addendum of 2026-12-29 gave its class the static
// `settingsSections`. F36's addendum of 2026-12-29 added, in version 1, the
// switch between Lazurio Chat and Lazurio Bots: the element
// `<lazurio-product>` with its attributes and, on `<lazurio-tools>`, the
// attribute `product`. Another of that day lets `<lazurio-profile>` announce a
// newer Lazurio (`updateTo` of the document), which asks nothing of the host;
// one with a control of its own beside the profile may name that room in the
// property `--lazurio-profile-aside`. The one of 2026-12-30 gave
// `<lazurio-product>` its `layout` and the static `layouts`.
// F60's addendum of 2026-12-27 added, in version 1, the
// property `open` of `<lazurio-buddy>` and its event `lazurio-buddy`: a page
// with another window of its own beside Buddy's keeps at most one of them
// open, and until then could only look for the launcher's button in the
// shadow root, which is not promised.
export const shellElementInterface = Object.freeze({
  version: 1,
  /** The script an app loads, on its own origin. */
  script: "/.lazurio/shell.js",
  /** Element names and the attributes a host may set on each. */
  elements: Object.freeze({
    "lazurio-rail": Object.freeze(["lang", "app", "space"]),
    "lazurio-column-head": Object.freeze([
      "active",
      "lang",
      "settings",
      "space",
    ]),
    // Where the guide draws (decision F56) and Buddy's bubble stands
    // (decision F60): the language of the guide.
    // Since decision 0249's addendum of 2026-11-22 (additive in v1) it also
    // draws the page's frame (0248's addendum): `version` names a Module's
    // app ("staging" or "dev"), or "production" for an Application on an
    // application host, which is never framed; absent on any other page.
    // Whoever delivers the element names it. A Module app's page delivered
    // without a version carries `delivered` instead (0249's addendum of
    // 2026-12-06): a deliverer's mark for the narrowed account read
    // (account.ts), never a host's attribute, so not listed here.
    "lazurio-buddy": Object.freeze(["lang", "version"]),
    // Nová karta (decision F47 point 2): the strip the tab is for, the app's
    // tools as JSON (`[{id, label, key?, icon?}]`), whether the address bar
    // takes the keys, and the language.
    "lazurio-new-tab": Object.freeze([
      "strip",
      "tools",
      "focus-address",
      "lang",
    ]),
    // One Environment named as the shell names it (F39's addendum of
    // 2026-10-12): its id (absent: the page's own) and the language.
    "lazurio-environment": Object.freeze(["environment", "lang", "space"]),
    // Chat's own panel (F36's addendum of 2026-12-23).
    // `screens` names the screens the host draws itself and their addresses
    // on its own origin, as JSON (`{"files": "/lazurio/files"}`): such a tool
    // is a link there. `current` is the screen the host shows now.
    // `product`, there or not, says the host has `<lazurio-product>`, so the
    // rows leave out Automate and the tiles call it Lazurio Bots.
    "lazurio-tools": Object.freeze([
      "layout",
      "lang",
      "screens",
      "current",
      "product",
    ]),
    // The profile takes `screens` too, for the Settings of the Environment
    // (`{"settings": "/settings/lazurio/environment"}`).
    "lazurio-profile": Object.freeze(["layout", "lang", "screens"]),
    // The name of the product the page is, which `active` says (`chat` or
    // `automate`), with the switch to the other one where the Environment has
    // it (F36's addendum of 2026-12-29). The name alone is a link to `/`, and
    // so is the current product in the menu: both announce
    // `lazurio-navigate`. Nothing while the document has no `chatPanel`.
    // `layout` (F36's addendum of 2026-12-30): `place` says where the person
    // is and opens the list of Environments, `switch` is the name with the
    // menu again, and nothing where there is one product.
    "lazurio-product": Object.freeze(["active", "lang", "layout"]),
    // One screen of the Platform in the host's main area (F36's addendum of
    // 2026-12-26): its name (`files`), the place inside it, kept by the host
    // in its own address (absent: where the screen starts), the language, and
    // what the host says by an attribute that is there or not: `compose`, it
    // opens a new conversation with a text it is given, unsent; `phone`, it
    // shows itself as on a phone; `fit`, the screen is one part of a page of
    // the host and the element is as tall as what it shows. Only `settings`
    // can be one: any other screen fills the place the host gives it, with
    // `fit` as without.
    "lazurio-screen": Object.freeze([
      "screen",
      "at",
      "lang",
      "compose",
      "phone",
      "fit",
    ]),
  }),
  /** Values of `layout`, the first where it is absent or another: the tools
   * as rows of a wide panel or tiles of a phone's page; the profile as a row
   * with the person's name, as their picture alone, or nothing but the menu
   * and the list of Environments its `methods` open; the product as its name
   * with the menu of both, as the Organization and the Environment the page is
   * in, whose press opens the list of Environments as `showEnvironments` does,
   * or as the name with the menu that is nothing where there is one product. */
  layouts: Object.freeze({
    "lazurio-product": Object.freeze(["menu", "place", "switch"]),
    "lazurio-tools": Object.freeze(["rows", "tiles"]),
    "lazurio-profile": Object.freeze(["row", "icon", "none"]),
  }),
  /** On the registered constructor. `supportsTileSlot`: when true, the
   * unnamed slot in the tiles layout places host children after the links, in
   * document order. `layouts`: the values of `layout` it knows; a script that
   * has none draws the name with the menu whatever `layout` says. */
  staticProperties: Object.freeze({
    "lazurio-product": Object.freeze(["layouts"]),
    "lazurio-tools": Object.freeze(["supportsTileSlot"]),
  }),
  /** Methods a host calls from its own controls: `show` opens the profile's
   * menu, `showEnvironments` the list of Environments (the one ⌘⇧E opens).
   * Neither does anything while the panel is not ready (`subscribePanel`).
   * Closed, the focus returns to the control that had it. */
  methods: Object.freeze({
    "lazurio-profile": Object.freeze(["show", "showEnvironments"]),
  }),
  /** Properties (of the element object, not of CSS) a host reads and sets.
   * `open`, a boolean: whether Buddy's window is in view, the panel or full
   * screen, or in its place the explanation of why he does not reach the page
   * (F60's addendum of 2026-12-30); false without Buddy and while the element
   * is `hidden`. Set to
   * false it closes the window and moves no focus, and what is written inside
   * stays. Set to true it does what a click on the launcher does: his origin
   * is asked first, so it reads true only once the window shows
   * (`lazurio-buddy`), and without Buddy, or `hidden`, nothing happens.
   * Setting the value it already has does nothing. An older v1 script does
   * not have it: `"open" in element`. */
  elementProperties: Object.freeze({
    "lazurio-buddy": Object.freeze(["open"]),
  }),
  /** Values of `active` on `<lazurio-column-head>`: the app the head sits
   * in, or `settings` inside the Settings its gear opens. `automate` beside
   * a Chat with its own panel draws `<lazurio-product layout="switch">` under
   * the Environment. */
  active: Object.freeze(["chat", "apps", "automate", "settings"]),
  /** Composed events: the first two are cancelable and a host may take them
   * over; `lazurio-new-tab` says what Nová karta became (`detail`:
   * `{kind: "page" | "tab", tab, view}` or `{kind: "tool", id}`).
   * `lazurio-theme`, on the document, follows every change of the
   * Environment theme the script declared (`detail`: `{id, revision, dark}`
   * of the theme now declared, or null for none). `lazurio-guide`, on
   * `<lazurio-buddy>`, says an explanation started, was done or was closed
   * (`detail`: `{type: "started" | "done" | "closed", explainer}`).
   * `lazurio-screen`, on `<lazurio-screen>`, asks the host to go to another
   * place of the screen, which it then sets as `at`, or to leave it, which
   * Escape inside the screen asks (`detail`: `{kind: "navigate", at}` or
   * `{kind: "close"}`), or, only with `compose`, to open a new conversation
   * with `text` ready in its field, which the person sends themselves
   * (`{kind: "compose", text}`). `lazurio-buddy`, on `<lazurio-buddy>`,
   * follows every change of its `open`, whoever caused it (`detail`:
   * `{open}`); the way between the panel and full screen is none. */
  events: Object.freeze([
    "lazurio-navigate",
    "lazurio-app",
    "lazurio-new-tab",
    "lazurio-theme",
    "lazurio-guide",
    "lazurio-screen",
    "lazurio-buddy",
  ]),
  /** Attributes a host sets on its document (`<html>`) and their values:
   * `host` says the page provides that document itself (`provideShell`,
   * `provideAccount`) and the elements read nothing of it;
   * `data-lazurio-appearance` says how the host shows an Environment
   * theme's dark values, besides the class `dark`: `device` with the
   * device's `prefers-color-scheme`, `dark` always, `light` never, as
   * without it. */
  document: Object.freeze({
    "data-lazurio-shell": Object.freeze(["host"]),
    "data-lazurio-account": Object.freeze(["host"]),
    "data-lazurio-appearance": Object.freeze(["device", "light", "dark"]),
  }),
  /** Attributes a host sets on elements of its page for the guide (decision
   * F56): `data-guide` names an element a step of an explanation points at;
   * `data-guide-help`, on the "?" beside a page's heading, names the
   * explanation its click plays. Their values are the host's (or the
   * principles' ids of the shell), never promised. */
  marks: Object.freeze(["data-guide", "data-guide-help"]),
  /** What the script declares in the document it is loaded into, once, and
   * not at all where the document has it already (F36's addendum of
   * 2026-10-13): the faces of the font families `fonts`, served at
   * `/.lazurio/fonts/` (the families `--lz-font-sans`, `--lz-font-heading`
   * and `--lz-font-mono` name first); on the root, the vendored `tokens.css`, of which only the
   * custom properties `tokens` are promised, never their values (the design
   * system may change or drop any other `--lz-*` name); and, where those
   * hold, the attribute of `theme` on `<html>` with its value. The names
   * are those T3 Code's mapping needs: surfaces and ink, the accent and the
   * black buttons, the grey steps it uses, the signal colours with the
   * surfaces it shows, the type and the controls' radius. */
  declares: Object.freeze({
    fonts: Object.freeze([
      "Inter Variable",
      "Inter Tight Variable",
      "Geist Mono",
    ]),
    tokens: Object.freeze([
      "--lz-surface",
      "--lz-paper",
      "--lz-ink",
      "--lz-ink-muted",
      "--lz-line",
      "--lz-accent",
      "--lz-accent-button",
      "--lz-accent-button-hover",
      "--lz-on-accent",
      "--lz-gray-50",
      "--lz-gray-100",
      "--lz-red-500",
      "--lz-danger",
      "--lz-danger-bg",
      "--lz-warning",
      "--lz-warning-bg",
      "--lz-green-500",
      "--lz-success",
      "--lz-info",
      "--lz-info-bg",
      "--lz-font-sans",
      "--lz-font-mono",
      "--lz-radius-sm",
    ]),
    theme: Object.freeze({ "data-lazurio-theme": Object.freeze(["light"]) }),
    /** The Environment theme (F36's addendum of 2026-10-18, root decision
     * 0208): the values of `lazurio.shell.v1`'s `theme` for the promised
     * colour names, light on the root, dark where the host shows dark
     * (`darkClass` on `<html>`, or `data-lazurio-appearance` of `document`);
     * where they hold, `marks` on `<html>`: the theme's id, and
     * `data-lazurio-theme-dark` (empty) where it has dark values. Of
     * `properties`, `--lazurio-color-scheme` is declared with the tokens as
     * `light` from the start and `dark` by dark values. */
    environmentTheme: Object.freeze({
      marks: Object.freeze([
        "data-lazurio-environment-theme",
        "data-lazurio-theme-dark",
      ]),
      properties: Object.freeze(["--lazurio-color-scheme"]),
      darkClass: "dark",
    }),
  }),
  /** What the script exports to a host. subscribeAppsLocale(listener)
   * immediately gives the listener only "cs", "en" or null for unknown,
   * then each change, and returns a function that ends the subscription.
   * subscribePanel(listener) does the same with a boolean: true only while
   * this page's own document, read since the page was last shown, permits
   * `<lazurio-tools>` and `<lazurio-profile>`; otherwise they draw nothing. */
  exports: Object.freeze([
    "provideShell",
    "provideAccount",
    "parseShell",
    "parseShellAccount",
    "parseShellSignedOut",
    "provideGuides",
    "subscribeAppsLocale",
    "subscribePanel",
  ]),
  /** Custom properties: the rail sets the first on the document; a host may
   * set the second to override the detected tone, and the next two to move
   * Buddy's launcher (decision F60); the fifth is declared but no longer
   * written (F60's addendum of 2026-12-09, #1016). The sixth is what a host
   * keeps for its own control beside `<lazurio-profile>`; the card above the
   * profile takes that room too (F36's addendum of 2026-12-29). The
   * rest are the colour roles (F36,
   * addendum of 2026-10-04, evening): a host fills them from its own theme on
   * its document (`:root`), each one optional; an unset role keeps the
   * design system's colour, and a set one wins over the tone. */
  properties: Object.freeze([
    "--lazurio-rail-width",
    "--lazurio-host-tone",
    "--lazurio-buddy-right",
    "--lazurio-buddy-bottom",
    "--lazurio-buddy-clearance",
    "--lazurio-profile-aside",
    "--lazurio-surface",
    "--lazurio-ink",
    "--lazurio-ink-muted",
    "--lazurio-line",
    "--lazurio-line-strong",
    "--lazurio-hover",
    "--lazurio-selected",
    "--lazurio-control",
    "--lazurio-raised",
    "--lazurio-overlay",
    "--lazurio-overlay-ink",
    "--lazurio-focus",
  ]),
});

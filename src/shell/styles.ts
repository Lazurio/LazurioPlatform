import { baseCss, hostTokens } from "./base-styles";
import { identityCss } from "./identity-styles";

// The styles of the shell elements' components, inside their shadow roots,
// on the foundations of base-styles.ts (the design system's tokens and the
// colour roles): the rail, the Environment picker and the app switch after
// the shell wireframe (prototypes-lazurio 1acd615, F36's addendum of
// 2026-10-06) and the design system (design-system-lazurio fdcc9b4). They
// mirror its rules: the selected look is a quiet surface one step darker,
// with a hairline in the rail (`lz-rail`, B3) and a check in a list whose
// word only screen readers hear (`lz-menu-item--compact`); no left edge, no
// capitals. Three radii, one per kind of thing: `radius-xs` fields and key
// labels, `radius-sm` controls and marks, `radius-md` free-standing objects;
// an inner corner is the outer minus the gap. One shadow, only for a layer
// floating above the page (`--lz-shadow-float`, always with a hairline): the
// list of Environments, the ⌘⇧E dialog and the rail's label; nothing in the
// flow of the page has one. Nothing here reaches the host page, and the host
// page's styles do not reach in.

/** The width the rail takes, its edge toward the app included, one step of
 * the design system's grid (`--lz-grid-step`, `lz-rail`); the host lays its
 * content beside it with `padding-left: var(--lazurio-rail-width, 0px)`.
 * 72 px until F36's addendum of 2026-10-06. */
export const railWidth = "64px";

/** The list of Environments: under the picker (one space) and as the ⌘⇧E
 * dialog (every space). It floats on the host's overlay colour with a
 * hairline and the one shadow; its lines, hover and selection are mixed from
 * the overlay and its ink, as the wireframe does. One line per Environment
 * (design-system-lazurio `lz-menu-item--compact`): a glyph without a tile,
 * the name and, quieter beside it, who it is for; the current one has the
 * quiet surface and the check. The jump's Organization heads are
 * `lz-menu__head`. */
export const switcherCss = `
dialog.switcher-dialog, .switcher-box {
  --shell-host-muted: color-mix(in oklab, var(--shell-overlay-ink) 62%, var(--lazurio-overlay));
  --shell-host-line: color-mix(in oklab, var(--shell-overlay-ink) 14%, var(--lazurio-overlay));
  --shell-host-line-faint: color-mix(in oklab, var(--shell-overlay-ink) 9%, var(--lazurio-overlay));
  --shell-host-hover: color-mix(in oklab, var(--shell-overlay-ink) 5%, var(--lazurio-overlay));
  --shell-host-selected: color-mix(in oklab, var(--shell-overlay-ink) 10%, var(--lazurio-overlay));
  --shell-ink: var(--shell-overlay-ink);
  --shell-ink-muted: var(--shell-host-muted, var(--lz-ink-muted));
  --shell-line: var(--shell-host-line, var(--lz-line));
  --shell-line-faint: var(--shell-host-line-faint, var(--lz-line-faint));
  --shell-hover: var(--shell-host-hover, var(--lz-gray-50));
  /* An entry under the pointer or the cursor: paper, a step lighter than
     the selected surface, so the two are never confused. */
  --shell-entry-hover: var(--shell-host-hover, var(--lz-paper));
  --shell-selected: var(--shell-host-selected, var(--lz-gray-100));
  --shell-mark: var(--shell-overlay);
  --shell-mark-ink: var(--shell-overlay-ink);
  --shell-mark-line: var(--shell-line);
}
dialog.switcher-dialog { width: min(560px, 92vw); max-height: 64vh; margin: 12vh auto auto; padding: 0; border: 1px solid var(--shell-line); border-radius: var(--lz-radius-md); background: var(--shell-overlay); color: var(--shell-ink); box-shadow: var(--lz-shadow-float); }
dialog.switcher-dialog::backdrop { background: rgb(0 0 0 / 25%); }
.switcher-box { display: flex; flex-direction: column; max-height: inherit; overflow: hidden; background: var(--shell-overlay); }
.switcher-box:focus { outline: none; }
.switcher-popover { position: fixed; inset: auto; margin: 0; padding: 0; max-height: min(72vh, 600px); border: 1px solid var(--shell-line); border-radius: var(--lz-radius-md); color: var(--shell-ink); box-shadow: var(--lz-shadow-float); }
.switcher-search { display: flex; flex: none; align-items: center; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--shell-line); color: var(--shell-ink-muted); }
.switcher-search input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--shell-ink); font-size: 15px; }
.kbd { padding: 1px 6px; border: 1px solid var(--shell-line); border-radius: var(--lz-radius-xs); color: var(--shell-ink-muted); font-family: var(--lz-font-mono); font-size: 11px; }
.switcher-list { overflow: auto; padding: 6px 8px 10px; }
.switcher-popover .switcher-list { padding: 6px; }
.switcher-title { display: flex; align-items: center; gap: 8px; padding: 8px 8px 4px; color: var(--shell-ink-muted); font-size: 12px; font-weight: var(--lz-weight-akce); }
.switcher-head { display: flex; width: 100%; align-items: center; gap: 12px; padding: 8px 12px; border-bottom: 1px solid var(--shell-line-faint); border-radius: var(--lz-radius-sm) var(--lz-radius-sm) 0 0; color: var(--shell-ink); font-size: 14px; font-weight: var(--lz-weight-akce); line-height: normal; text-decoration: none; }
.switcher-head .org-mark { width: 24px; height: 24px; font-size: 10px; }
.switcher-head-meta { display: flex; margin-left: auto; color: var(--shell-ink-muted); font-weight: 400; }
.switcher-row { display: flex; width: 100%; align-items: center; gap: 10px; padding: 7px 8px; border-radius: var(--lz-radius-sm); color: var(--shell-ink); line-height: normal; text-decoration: none; }
.switcher-row:hover, .switcher-head:hover, .is-cursor { background: var(--shell-entry-hover); }
.switcher-row[aria-current="page"], .switcher-head[aria-current="page"] { background: var(--shell-selected); }
.switcher-glyph { display: grid; width: 24px; height: 24px; flex: none; place-items: center; color: var(--shell-ink-muted); font-size: 10px; font-weight: var(--lz-weight-akce); }
/* A person's photo (F36's addendum of 2026-11-03): round, the size of the glyph. */
.switcher-glyph .person-mark { width: 24px; height: 24px; font-size: 10px; }
/* Buddy's picture on the personal Environment's line (F36's addendum of 2026-11-05). */
.switcher-glyph .org-mark { width: 24px; height: 24px; font-size: 10px; }
/* The name and, under it, whom it is for (F36's addendum of 2026-11-03):
   neither is cut; a long one wraps. */
.switcher-copy { display: flex; min-width: 0; flex-direction: column; gap: 1px; }
.switcher-name { font-size: 14px; font-weight: var(--lz-weight-akce); overflow-wrap: anywhere; }
.switcher-who { color: var(--shell-ink-muted); font-size: 13px; line-height: 1.35; overflow-wrap: anywhere; }
/* The headings of an Organization's Environments: Lidé, Týmy, Organizace. */
.switcher-subtitle { padding: 10px 8px 2px; color: var(--shell-ink-muted); font-size: 11px; font-weight: var(--lz-weight-akce); letter-spacing: 0.02em; text-transform: uppercase; }
.switcher-title + .switcher-subtitle, .switcher-head + .switcher-subtitle, .switcher-group > .switcher-subtitle:first-child { padding-top: 4px; }
.switcher-check { display: inline-flex; flex: none; align-items: center; margin-left: auto; color: var(--shell-ink); }
.switcher-empty { margin: 12px 0 0; padding: 6px 8px; color: var(--shell-ink-muted); font-size: 13px; line-height: 1.5; }
.switcher-foot { display: flex; flex: none; align-items: center; gap: 14px; padding: 8px 14px; border-top: 1px solid var(--shell-line); color: var(--shell-ink-muted); font-size: 12px; line-height: normal; white-space: nowrap; }
.switcher-widen { display: flex; align-items: center; gap: 6px; margin-right: auto; padding: 3px 8px; border: 1px solid var(--shell-line); border-radius: var(--lz-radius-sm); background: var(--shell-overlay); color: var(--shell-ink); font-size: 12px; font-weight: 550; cursor: pointer; }
.switcher-widen:hover { background: var(--shell-hover); }
`;

export const railCss = `${hostTokens}
${baseCss}
${switcherCss}
/* The rail is the host's surface, paper without roles like the app's column
   (design-system-lazurio#59). On its edge toward the app it draws one
   hairline in the host's line (Matěj 2026-10-17, amending root decision 0187
   point 2, by which it drew none since 2026-10-04): the role every app maps
   from its own theme, T3 Code from its sidebar's border and MausBot from its
   skin's hairline, the design system's line where a host sets no roles. So
   the line follows light, dark and every theme in every app, and
   a host draws none of its own on that side. It lies inside the rail's own
   width, so the app beside it keeps its place, and it is an inset line, not
   a border: a host's border colour on the rail (T3 Code's sidebar scope,
   which the rail joins, sets one) never reaches it. */
:host {
  --shell-surface: var(--lazurio-surface, var(--lz-paper));
}
:host { position: fixed; inset: 0 auto 0 0; z-index: 40; display: block; width: ${railWidth}; background: var(--shell-surface); box-shadow: inset -1px 0 0 var(--shell-line); }
nav { display: flex; height: 100%; flex-direction: column; align-items: center; gap: 4px; padding: 12px 0; }
/* One corner family (prototypes-lazurio#11): every item is 40 px with
   radius-md around a 32 px mark with radius-sm, so the corners are
   concentric (6 + 4 = 10). Under the pointer an item only brings the
   surface; its shape never changes. */
.item { position: relative; display: grid; width: 40px; height: 40px; flex: none; place-items: center; padding: 0; border: 0; border-radius: var(--lz-radius-md); background: transparent; color: var(--shell-ink-muted); cursor: pointer; text-decoration: none; }
.item:hover { background: var(--shell-hover); color: var(--shell-ink); }
/* A round mark has a round surface (Anna 2026-10-11): the Lazurio disc and
   your account's photo bring a 40 px circle under the pointer and when they
   are the page you are on, concentric with the 32 px disc and the 28 px
   photo, as a square mark has its rounded square. */
.home, .account { border-radius: 50%; }
/* The Lazurio logo sits on a white disc, so it reads the same in every
   app's colours (Matěj 2026-10-04); white whatever the roles say. */
.home .disc { display: grid; width: 32px; height: 32px; place-items: center; border-radius: 50%; background: var(--lz-white); box-shadow: 0 0 0 1px rgb(0 0 0 / 0.08); }
.home img { width: 20px; height: 20px; display: block; }
/* On the personal Dashboard (F36's addendum of 2026-10-05) the logo is the
   page you are on: the design system's selected look (B3), the quiet surface
   with a hairline, as the space you are in has it. */
.home[aria-current="page"] { background: var(--shell-selected); box-shadow: inset 0 0 0 1px var(--shell-line-strong); }
/* The round marks (the logo's disc, the account's photo) take a round
   surface under the pointer, in focus and while open: the surface follows
   the mark's shape (prototypes-lazurio, Anna 2026-10-19). */
.home, .account { border-radius: 50%; }
.divider { width: 24px; height: 1px; margin: 4px 0; flex: none; background: var(--shell-line); }
.scroll { display: flex; width: 100%; min-height: 0; flex: 1; flex-direction: column; align-items: center; gap: 4px; padding: 8px 0 10px; overflow-x: hidden; overflow-y: auto; scrollbar-width: none; }
.scroll::-webkit-scrollbar { display: none; }
.space .org-mark, .space .initials { width: 32px; height: 32px; border-radius: var(--lz-radius-sm); }
.space .org-mark { font-size: 12px; }
/* Your personal space is a monogram like an Organization's without an
   avatar, on the raised colour with a hairline: never an ink block, and
   never the surface of a selected item (lz-rail__mark). */
.space .initials { display: grid; place-items: center; background: var(--shell-mark); box-shadow: inset 0 0 0 1px var(--shell-mark-line); color: var(--shell-mark-ink); font-size: 12px; font-weight: 700; letter-spacing: 0.02em; }
/* The space you are in: the design system's B3 (design-system-lazurio#57,
   lz-rail): the quiet surface around its mark with a hairline, never a ring.
   As in lz-rail, the mark draws them itself with two spread shadows (3 px of
   surface, then 1 px of hairline): exactly the 40 px item, concentric with
   the mark's corners. */
.space[aria-current="true"] .org-mark, .space[aria-current="true"] .initials { box-shadow: inset 0 0 0 1px var(--shell-mark-line), 0 0 0 3px var(--shell-selected), 0 0 0 4px var(--shell-line-strong); }
.add { width: 32px; height: 32px; margin: 4px 0; border: 1px dashed var(--shell-line); border-radius: var(--lz-radius-sm); }
.account .avatar { display: grid; width: 28px; height: 28px; place-items: center; overflow: hidden; border-radius: 50%; background: var(--shell-inverse); color: var(--shell-inverse-ink); font-size: 11px; font-weight: var(--lz-weight-akce); object-fit: cover; }
.account[aria-expanded="true"] { background: var(--shell-selected); }
/* The account's menu (F36's addendum of 2026-10-16, the wireframe's menu of
   the account): the list under the picker's look, one line per entry, beside
   the account. A popover the browser opens and closes; closed it takes no
   room, whatever the list's own display says. */
.account-menu { width: 240px; }
.account-menu:not(:popover-open) { display: none; }
.account-menu .switcher-list { padding: 6px; }
/* With nobody signed in (F36's addendum of 2026-10-06) the sign-in key stands
   at the foot, where a person's account stands, in the items' colours. */
.sign-in { margin-top: auto; }
/* The rail's label floats above the page: the one shadow. It is the item's
   name alone, one line (F36's addendum of 2026-10-16). */
.tip { position: fixed; z-index: 60; display: grid; max-width: 260px; padding: 6px 10px; border-radius: var(--lz-radius-sm); background: var(--shell-inverse); color: var(--shell-inverse-ink); font-size: 13px; line-height: 1.3; pointer-events: none; transform: translateY(-50%); box-shadow: var(--lz-shadow-float); }
.tip strong { font-weight: 600; }
`;

export const columnHeadCss = `${hostTokens}
${baseCss}
${switcherCss}
${identityCss}
:host { display: block; }
.head { display: flex; flex-direction: column; gap: 8px; }
/* The picker and the gear of what it names, side by side (lz-picker-row). */
.row { display: flex; align-items: center; gap: var(--lz-space-4); }
/* The Environment picker (lz-picker): no frame, the quiet surface under the
   pointer and while its list is open. */
.pick { display: flex; flex: 1; min-width: 0; min-height: var(--lz-space-48); align-items: center; gap: var(--lz-space-12); padding: var(--lz-space-8); border: 0; border-radius: var(--lz-radius-md); background: transparent; color: var(--shell-ink); text-align: left; cursor: pointer; }
.pick:hover { background: var(--shell-hover); }
.pick[aria-expanded="true"] { background: var(--shell-selected); }
/* Its glyph, name and who line: the identity's drawing (above). */
/* So a person's name of about twenty characters and "Pracovní Prostředí"
   under it fit the 264 px column (F36's addendum of 2026-11-03): the glyph's
   box is its 24 px mark, the gaps are 8 px, and a longer name wraps to a
   second line before it is cut; the button's title holds the whole of it. */
.pick { gap: var(--lz-space-8); padding-inline: var(--lz-space-8) var(--lz-space-4); }
.pick .identity-glyph { width: var(--lz-space-24); height: var(--lz-space-24); }
.pick .identity-name { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-height: 1.25; overflow-wrap: anywhere; white-space: normal; }
.pick > svg { flex: none; color: var(--shell-ink-muted); transition: transform 0.15s; }
.pick[aria-expanded="true"] > svg { transform: rotate(180deg); }
/* The gear (lz-button--quiet lz-button--icon): a square of the grid's
   48 px, in the picker's ink. Under the pointer it takes the quiet surface
   of the column's other controls. */
.gear { display: grid; width: var(--lz-space-48); height: var(--lz-space-48); flex: none; place-items: center; border-radius: var(--lz-radius-sm); color: var(--shell-ink); text-decoration: none; }
.gear:hover { background: var(--shell-hover); }
.gear[aria-current="page"] { background: var(--shell-selected); }
/* Lazurio Bots beside the new Chat: the product's name in place of the
   switch, its mark in line with the picker's glyph below. The host sets the
   column's head at the very top of the window, so the name brings its own
   room and stands as high as Chat's does. */
.head > lazurio-product { margin: var(--lz-space-12) var(--lz-space-8) 0; }
@media (pointer: coarse) { .head > lazurio-product { --product-height: 2.75rem; margin-block-start: var(--lz-space-4); } }
nav.switch { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2px; padding: 3px; border-radius: var(--lz-radius-md); background: var(--shell-control); }
.tab { display: flex; min-width: 0; flex-direction: column; align-items: center; gap: 2px; padding: 6px 2px 5px; border-radius: calc(var(--lz-radius-md) - 2px); color: var(--shell-ink-muted); font-size: 11px; font-weight: 550; line-height: normal; text-decoration: none; }
/* A label wider than its third of the column ends in "…" instead of
   running over its neighbour: "Automatizace" in Inter at 11 px does not
   fit a narrow column (Anna 2026-11-23). The tab's title keeps the name. */
.tab span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
a.tab:hover { color: var(--shell-ink); }
.tab[aria-current="page"] { background: var(--shell-raised); box-shadow: var(--shell-raised-shadow); color: var(--shell-ink); }
.tab[aria-disabled="true"] { opacity: 0.4; cursor: not-allowed; }
/* The quiet prompt under the switch while the Environment lacks a basic
   (root decision 0201 point 2): one line on the column's control surface,
   in the host's colours, that opens Začínáme. */
.setup-prompt { display: flex; align-items: center; gap: 8px; padding: 7px 10px; border-radius: var(--lz-radius-md); background: var(--shell-control); color: var(--shell-ink); font-size: 12.5px; font-weight: 550; line-height: 1.35; text-decoration: none; }
.setup-prompt:hover { background: var(--shell-hover); }
.setup-prompt > svg { flex: none; color: var(--shell-ink-muted); }
.setup-prompt-text { flex: 1 1 auto; min-width: 0; }
/* The quiet notice under the switch on a public Environment (decision F55,
   the design system's lz-notice--quiet): the dot carries the colour, never a
   band; the words in the column's muted ink, as small as the prompt's. */
.public-notice { display: flex; align-items: flex-start; gap: 8px; margin: 0; padding: 6px 4px 2px; color: var(--shell-ink-muted); font-size: 12px; font-weight: 450; line-height: 1.4; }
.public-notice::before { content: ""; flex: none; width: 8px; height: 8px; margin-top: 4px; border-radius: 50%; background: var(--lz-warning); }
.public-notice-text { flex: 1 1 auto; min-width: 0; }
/* Its link to the terms: the same muted ink, underlined, the picker's ink
   under the pointer. */
.public-notice-terms { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
.public-notice-terms:hover { color: var(--shell-ink); }
/* A dark host without colour roles (data-host-tone="dark", from
   --lazurio-host-tone or the host's background): no frame, light text, a
   translucent hover. A role the host sets wins. The marks and the list
   under the picker keep their colours. */
:host([data-host-tone="dark"]) {
  --shell-ink: var(--lazurio-ink, #fff);
  --shell-ink-muted: var(--lazurio-ink-muted, rgb(255 255 255 / 0.65));
  --shell-hover: var(--lazurio-hover, rgb(255 255 255 / 0.1));
  --shell-selected: var(--lazurio-selected, rgb(255 255 255 / 0.1));
  --shell-control: var(--lazurio-control, rgb(255 255 255 / 0.06));
  --shell-raised: var(--lazurio-raised, rgb(255 255 255 / 0.12));
  --shell-raised-shadow: none;
  --shell-badge-ring: var(--lazurio-surface, #1c1c1e);
}
/* A narrow host (a fork's icon-only sidebar): the glyphs alone. */
:host { container-type: inline-size; }
@container (max-width: 160px) {
  .row { flex-direction: column; align-items: center; }
  .pick { flex: none; justify-content: center; }
  .pick .identity-text, .pick > svg { display: none; }
  nav.switch { grid-template-columns: 1fr; }
  .head > lazurio-product { align-self: center; margin-inline: 0; }
  .tab span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  .setup-prompt-text, .setup-prompt > svg:last-child { display: none; }
  .setup-prompt { justify-content: center; }
  .public-notice { justify-content: center; }
  .public-notice-text { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  /* No link the keyboard would reach where nothing shows it. */
  .public-notice-terms { display: none; }
}
@media (prefers-reduced-motion: reduce) { .pick > svg { transition: none; } }
`;

import { baseCss, hostTokens } from "./base-styles";
import { switcherCss } from "./styles";

// The styles of what a Chat places in its own left panel (F36's addendum of
// 2026-12-23): `<lazurio-tools>` and `<lazurio-profile>`. In the host's
// colour roles, as every element. A host that names no overlay colour gets
// its raised one under the menu and the list, never the design system's
// white, so both stay readable in its dark theme.

const panelCss = `${hostTokens}
${baseCss}
:host { display: block; min-width: 0; -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
:host([hidden]) { display: none; }
`;

export const toolsCss = `${panelCss}
nav { display: grid; }
.tool { display: flex; min-width: 0; min-height: 33px; align-items: center; gap: 10px; padding: 6px 10px; border-radius: 7px; font-size: 13px; font-weight: 450; line-height: 1.3; text-decoration: none; }
.tool svg { width: 17px; height: 17px; flex: none; color: var(--shell-ink-muted); }
.tool span { min-width: 0; overflow-wrap: anywhere; }
.tool:active { background: var(--shell-hover); }
.tool[aria-current] { background: var(--lazurio-selected, var(--shell-hover)); }
.tool[aria-current] svg { color: inherit; }
.tool:focus-visible { outline-offset: -2px; }
:host([layout="tiles"]) nav { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
:host([layout="tiles"]) .tool { min-height: 116px; flex-direction: column; align-items: flex-start; justify-content: space-between; gap: 4px; padding: 13.5px 18px; border: 1px solid var(--shell-line); border-radius: 23px; background: var(--shell-raised); font-size: 18px; font-weight: 555; letter-spacing: -0.012em; line-height: 1.2; }
svg[width="0"] { position: absolute; color-scheme: var(--lazurio-color-scheme, inherit); }
.tool .relief { width: 46px; height: 46px; margin-left: -2px; overflow: visible; fill: none; stroke-linecap: round; stroke-linejoin: round; }
.apps { transform: rotate(-6deg) skewX(-5deg); }
.folder { transform: rotate(-6deg); }
.link { transform: rotate(-32deg); }
.rim { fill: url(#rim); }
.front { fill: url(#glaze); --ice: url(#frost); }
.shine { stroke: url(#shine); stroke-width: .5; }
#tile-apps .ice { fill: var(--ice, inherit); }
#tile-link .ice { stroke: var(--ice, inherit); }
:is(.link, .automate) .rim { stroke: url(#rim); fill: none; }
:is(.link, .automate) .front { stroke: url(#glaze); fill: none; }
:is(.link, .automate) .shine { display: none; }
.automate { stroke-width: 2; }
#frost stop:first-child { stop-color: light-dark(#d2ddfd, white); }
#frost stop:nth-child(2) { stop-color: light-dark(#7083f7, #d2ddfd); }
#frost stop:last-child { stop-color: light-dark(#3a48ef, #7083f7); }
:host([data-tinted]) { --lz-accent: inherit; --glass: color-mix(in oklab, var(--lz-accent) 85%, black); }
:host([data-tinted]) :is(#glaze, #frost) stop:first-child { stop-color: color-mix(in oklab, var(--glass) 22%, white); }
:host([data-tinted]) :is(#glaze, #frost) stop:nth-child(2) { stop-color: color-mix(in oklab, var(--glass) 60%, white); }
:host([data-tinted]) #glaze stop:nth-child(n+3) { stop-color: var(--glass); }
:host([data-tinted]) #frost stop:last-child { stop-color: color-mix(in oklab, var(--glass) 80%, white); }
:host([data-tinted]) #rim stop:first-child { stop-color: color-mix(in oklab, var(--glass) 55%, white); }
:host([data-tinted]) #rim stop:nth-child(n+2) { stop-color: color-mix(in oklab, var(--glass) 62%, black); }
:host([layout="tiles"]) .tool:is(:active, [aria-current]) { background: var(--shell-hover); }
@media (hover: hover) and (pointer: fine) { .tool:hover, :host([layout="tiles"]) .tool:hover { background: var(--shell-hover); } }
@media (pointer: coarse) { .tool { min-height: 44px; } }
`;

export const panelEnvironmentCss = `
@media (max-width: 767px) {
  :host(:not([environment], [space])) :is(.identity-glyph, .identity-who) { display: none; }
  :host(:not([environment], [space])) .identity-text { display: block; overflow: hidden; font-size: 16px; font-weight: 525; text-overflow: ellipsis; white-space: nowrap; }
  :host(:not([environment], [space])) :is(.identity-organization, .identity-name) { display: inline; font: inherit; }
}
`;

// `<lazurio-product>` (F36's addendum of 2026-12-29). The name is Chat's own
// to the pixel, in its rem and its font, so a Chat that takes the switch over
// moves nothing but the arrow. In a narrow column the name gives way first.
export const productCss = `${panelCss}
:host { font-family: inherit; -webkit-font-smoothing: inherit; }
.product { display: flex; width: fit-content; max-width: 100%; height: var(--product-height, 1.75rem); align-items: center; gap: 0.5rem; padding: 0; border: 0; border-radius: 0.375rem; background: transparent; color: var(--shell-ink); text-decoration: none; cursor: pointer; }
.product > img { width: 1.375rem; height: 1.375rem; flex: none; }
.product-name { min-width: 0; overflow: hidden; font-size: 0.9375rem; font-weight: 450; line-height: calc(1.25 / 0.9375); letter-spacing: -0.03em; text-overflow: ellipsis; white-space: nowrap; }
@supports (text-box: trim-both cap alphabetic) { .product-name { padding-block: 0.25rem; text-box: trim-both cap alphabetic; } }
.product > svg { flex: none; margin-inline-start: -0.125rem; color: var(--shell-ink-muted); transition: transform 0.15s; }
button.product[aria-expanded="true"] > svg { transform: rotate(180deg); }
.product:focus-visible { outline-offset: -2px; }

.product-menu { --shell-overlay: var(--lazurio-overlay, var(--lazurio-raised, var(--lz-white))); --shell-overlay-ink: var(--lazurio-overlay-ink, var(--lazurio-ink, var(--lz-ink))); --shell-ink: var(--shell-overlay-ink); --shell-ink-muted: color-mix(in oklab, var(--shell-overlay-ink) 70%, var(--shell-overlay)); --shell-line: color-mix(in oklab, var(--shell-overlay-ink) 14%, var(--shell-overlay)); --shell-hover: color-mix(in oklab, var(--shell-overlay-ink) 7%, var(--shell-overlay));
  position: fixed; inset: auto; width: min(232px, 100vw - 16px); margin: 0; padding: 6px; border: 0; border-radius: 14px; background: var(--shell-overlay); color: var(--shell-ink); box-shadow: 0 0 0 .5px var(--shell-line), 0 12px 32px -8px #0003, 0 2px 6px -2px #0001; }
.product-row { display: flex; min-height: 36px; align-items: center; gap: 12px; padding: 0 10px; border-radius: 8px; font-size: 14px; text-decoration: none; }
.product-row svg { flex: none; color: var(--shell-ink-muted); }
.product-row > :last-child { margin-inline-start: auto; }
.product-row .switcher-check { display: inline-flex; }
.product-row .switcher-check svg { color: inherit; }
.product-row:is(:active, :focus-visible) { background: var(--shell-hover); }
.product-row:focus-visible { outline-offset: -2px; }
@media (hover: hover) and (pointer: fine) { button.product:hover > svg { color: inherit; } .product-row:hover { background: var(--shell-hover); } }
@media (pointer: coarse) { .product-row { min-height: 44px; } }

/* Where the person is, in place of the product's name: the Organization, the
   Environment under it. The hover reaches past the mark, which stays in line
   with the rows under it. */
.place { display: flex; width: calc(100% + 8px); min-height: 40px; align-items: center; gap: 8px; margin-inline-start: -8px; padding: 2px 4px 2px 8px; border: 0; border-radius: 10px; background: transparent; color: var(--shell-ink); text-align: start; cursor: pointer; }
.place > :is(.org-mark, .avatar) { width: 28px; height: 28px; font-size: 11px; }
.place > .avatar { display: grid; flex: none; place-items: center; overflow: hidden; border-radius: 50%; background: var(--shell-mark); box-shadow: inset 0 0 0 1px var(--shell-mark-line); color: var(--shell-mark-ink); font-weight: var(--lz-weight-akce); object-fit: cover; }
.place-words { display: grid; flex: 1; min-width: 0; }
.place-title, .place-sub > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.place-title { font-size: 13.5px; font-weight: 560; line-height: 18px; letter-spacing: -0.02em; }
.place-sub { display: flex; min-width: 0; align-items: center; gap: 4px; color: var(--shell-ink-muted); font-size: 12px; line-height: 16px; }
.place-sub > svg { flex: none; }
.place:active { background: var(--shell-hover); }
.place:focus-visible { outline-offset: -2px; }
@media (hover: hover) and (pointer: fine) { .place:hover { background: var(--shell-hover); } }
@media (pointer: coarse) { .place { min-height: 44px; } }

/* In an icon-only column (the column head is the container): the mark and
   the arrow, the name for assistive technology alone (the button's label). */
@container (max-width: 160px) { .product-name { display: none; } }
@media (prefers-reduced-motion: reduce) { .product > svg { transition: none; } }
`;

export const profileCss = `${panelCss}
${switcherCss}
:host { --panel-overlay: var(--lazurio-overlay, var(--lazurio-raised, var(--lz-white))); --panel-overlay-ink: var(--lazurio-overlay-ink, var(--lazurio-ink, var(--lz-ink))); }
dialog { --lazurio-overlay: var(--panel-overlay); --shell-overlay: var(--panel-overlay); --shell-overlay-ink: var(--panel-overlay-ink); }
/* Nothing of its own, yet on the page, so its dialogs show. */
:host([layout="none"]) { position: absolute; width: 0; height: 0; }
:host([layout="none"]) .profile { display: none; }
.avatar { display: grid; width: 32px; height: 32px; flex: none; place-items: center; overflow: hidden; border-radius: 50%; background: var(--shell-mark); box-shadow: inset 0 0 0 1px var(--shell-mark-line); color: var(--shell-mark-ink); font-size: 11px; font-weight: var(--lz-weight-akce); object-fit: cover; }
/* The Organization's mark on the person's picture, as the Lazurio prototype
   draws it: half its size, parted from it by a ring in the colour under. */
.person-badged { position: relative; display: grid; flex: none; }
.org-badge { position: absolute; right: -4px; bottom: -3px; width: 15px; height: 15px; border-radius: 4px; font-size: 9px; font-weight: 700; letter-spacing: 0; line-height: 1; box-shadow: 0 0 0 2px var(--shell-badge-ring), inset 0 0 0 1px var(--shell-mark-line); }
.profile { display: flex; width: 100%; min-height: 44px; align-items: center; gap: 10px; padding: 6px 8px; border: 0; border-radius: var(--lz-radius-sm); background: transparent; text-align: left; cursor: pointer; }
:host(:not([layout="icon"], [layout="none"])) .profile { min-height: 55px; border-radius: 7px; }
.profile:active, .profile[aria-expanded="true"] { background: var(--shell-hover); }
.profile:focus-visible { outline-offset: -2px; }
:host([layout="icon"]) { width: 44px; }
:host([layout="icon"]) .profile { width: 44px; justify-content: center; padding: 0; border-radius: 50%; }
:host([layout="icon"]) .profile .profile-words { display: none; }
.profile-words { display: grid; min-width: 0; line-height: 1.3; }
.profile-name, .profile-where { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.profile-name { font-size: 13px; font-weight: 560; }
.profile-where { color: color-mix(in oklab, var(--shell-ink) 80%, var(--lazurio-surface, var(--shell-raised))); font-size: 11px; }
.switcher-list { overscroll-behavior: contain; }

/* A newer Lazurio: a quiet card in line with the profile under it. Now and
   then it calls: the card lights up, a ring leaves its mark, the arrow nods. */
.update { position: relative; isolation: isolate; display: flex; align-items: center; margin-block: 5px 8px; margin-inline-end: calc(-1 * var(--lazurio-profile-aside, 0px)); border-radius: 12px; background: color-mix(in oklab, var(--shell-ink) 5%, transparent); font-size: 13px; }
:host(:is([layout="icon"], [layout="none"])) .update { display: none; }
.update::before, .update-mark::after { content: ""; position: absolute; inset: 0; border-radius: inherit; opacity: 0; pointer-events: none; }
.update::before { z-index: -1; background: color-mix(in srgb, var(--shell-focus) 22%, transparent); }
.update-open { display: flex; flex: 1; min-width: 0; min-height: 48px; align-items: center; gap: 12px; padding: 5px 0 5px 10px; border-radius: inherit; text-decoration: none; }
.update-mark { position: relative; display: grid; width: 28px; height: 28px; flex: none; place-items: center; border-radius: 50%; background: color-mix(in srgb, var(--shell-focus) 14%, transparent); color: var(--shell-focus); }
.update-mark::after { border: 2px solid var(--shell-focus); }
.update-words { display: grid; min-width: 0; line-height: 1.35; }
.update-words > * { overflow-wrap: anywhere; }
.update-words > :first-child { font-weight: 560; }
.update-words > :last-child { color: var(--shell-ink-muted); font-size: 12px; }
.update-later { display: grid; width: 32px; min-height: 36px; flex: none; place-items: center; padding: 0; border: 0; border-radius: 9px; background: transparent; color: var(--shell-ink-muted); cursor: pointer; }
.update :is(a, button):focus-visible { outline-offset: -2px; }
.update:has(.update-open:active)::before { opacity: 0.45; }
/* Put off, it keeps a dot at the way to it. */
.profile { position: relative; }
.update-dot { position: absolute; top: calc(50% - 17px); left: 33px; width: 9px; height: 9px; border-radius: 50%; background: var(--shell-focus); }
:host([layout="icon"]) .update-dot { left: 31px; }
@media (min-width: 768px) and (prefers-reduced-motion: no-preference) {
  .update:not(:hover, :focus-within)::before { animation: update-flash 9s ease-out 1.5s infinite; }
  .update:not(:hover, :focus-within) .update-mark::after { animation: update-ring 9s ease-out 1.5s infinite; }
  .update:not(:hover, :focus-within) .update-mark svg { animation: update-nod 9s ease-in-out 1.5s infinite; }
}
@keyframes update-flash { 4% { opacity: 1; } 16% { opacity: 0; } }
@keyframes update-ring { 0% { opacity: 0.7; transform: none; } 13%, 100% { opacity: 0; transform: scale(1.8); } }
@keyframes update-nod { 3%, 9% { transform: translateY(3px); } 6%, 12% { transform: none; } }

.profile-menu { --shell-line: color-mix(in oklab, var(--shell-overlay-ink) 14%, var(--shell-overlay)); --shell-entry-hover: color-mix(in oklab, var(--shell-overlay-ink) 7%, var(--shell-overlay)); --shell-ink: var(--shell-overlay-ink); --shell-mark: var(--shell-overlay); --shell-mark-ink: var(--shell-overlay-ink); --shell-mark-line: var(--shell-line);
  position: fixed; inset: var(--menu-inset, 0); width: min(288px, 100% - 24px); max-width: none; max-height: var(--menu-room, calc(100dvh - 24px)); margin: auto; padding: 0; overflow: auto; overscroll-behavior: contain; border: 0; border-radius: 14px; background: var(--shell-overlay); color: var(--shell-ink); box-shadow: 0 0 0 .5px var(--shell-line), 0 12px 32px -8px #0003, 0 2px 6px -2px #0001; transition: opacity 120ms ease-out, transform 200ms cubic-bezier(0.23, 1, 0.32, 1); }
.profile-menu::backdrop { background: transparent; }
.profile-menu .switcher-list { padding: 6px; }
.profile-menu .switcher-row { min-height: 36px; gap: 12px; padding: 0 10px; border-radius: 8px; border: 0; background: transparent; text-align: left; cursor: pointer; }
.profile-menu .switcher-row:active { background: var(--shell-entry-hover); }
.profile-menu .switcher-row:focus-visible { outline-offset: -2px; }
.profile-menu .switcher-glyph, .profile-menu .switcher-glyph svg { width: 16px; height: 16px; }
.profile-menu .switcher-name { font-weight: 400; }
.profile-menu .switcher-copy { padding-block: 5px; }
.profile-menu hr { height: 1px; margin: 6px -6px; border: 0; background: var(--shell-line); }
.profile-head { display: flex; min-width: 0; align-items: center; gap: 12px; margin: -6px -6px 6px; padding: 16px 16px 14px; border-bottom: 1px solid var(--shell-line); }
.profile-head { --shell-badge-ring: var(--shell-overlay); }
.profile-head .avatar { width: 40px; height: 40px; font-size: 14px; }
.profile-head .org-badge { width: 18px; height: 18px; border-radius: 5px; font-size: 10px; }
.profile-head .profile-name { font-size: 15px; font-weight: 500; line-height: 20px; }
.profile-head .profile-where { font-size: 13px; line-height: 18px; color: var(--shell-ink-muted); }
.sheet-head { display: none; }
.switcher-box, .profile-menu { --shell-ink-muted: color-mix(in oklab, var(--shell-overlay-ink) 80%, var(--shell-overlay)); }
.switcher-search input::placeholder { color: var(--shell-ink-muted); opacity: 1; }
.switcher-search:focus-within { box-shadow: inset 0 -2px var(--shell-focus); }
.switcher-dialog :is(a, button):focus-visible { outline-offset: -2px; }
@starting-style { .profile-menu[open] { opacity: 0; } }

@media (hover: hover) and (pointer: fine) {
  .profile:hover { background: var(--shell-hover); }
  .update:has(.update-open:hover)::before { opacity: 0.45; }
  .update-later:hover { color: inherit; }
  .profile-menu .switcher-row:hover { background: var(--shell-entry-hover); }
}
/* Without a precise pointer: rows for a finger, a field that does not make
   the phone zoom, and no key hints. */
@media (pointer: coarse) {
  .switcher-row, .switcher-head, .profile-menu .switcher-row { min-height: 44px; }
  .update-later { width: 44px; min-height: 44px; }
  .switcher-search input { font-size: 16px; }
  .switcher-search .kbd, .switcher-foot { display: none; }
}
/* On a phone the menu comes from the bottom edge, whatever opened it. */
@media (max-width: 767px) {
  dialog.switcher-dialog { inset: auto 0 0; width: 100%; max-width: none; max-height: min(82dvh, 100dvh - 24px); margin: 0; padding: 6px 0 env(safe-area-inset-bottom, 0px); border: 0; border-radius: 22px 22px 0 0; overflow: hidden; }
  dialog.switcher-dialog[open] { display: flex; flex-direction: column; }
  .switcher-dialog::before { content: ""; flex: none; width: 36px; height: 5px; margin: 2px auto 4px; background: var(--shell-line); border-radius: 5px; }
  .sheet-head { display: flex; flex: none; align-items: center; gap: 8px; padding: 4px 8px 4px 17px; }
  .sheet-head h2 { flex: 1; margin: 0; font-size: 17px; font-weight: 600; }
  .sheet-head button { display: grid; width: 44px; height: 44px; place-items: center; border: 0; border-radius: 50%; background: var(--shell-selected); cursor: pointer; }
  .sheet-head button:active { background: var(--shell-entry-hover); }
  .switcher-search input { font-size: 16px; min-height: 28px; }
  .switcher-search .kbd, .switcher-foot { display: none; }
  .switcher-row, .switcher-head { min-height: 44px; }
  .switcher-head { flex-wrap: wrap; gap: 6px 10px; font-size: 13px; overflow-wrap: anywhere; }
  .switcher-head-name { flex: 1; min-width: 0; }
  .switcher-row { border-radius: 7px; }
  .switcher-name { font-weight: 550; line-height: 20px; }
  .profile-menu { inset: auto 0 0; width: 100%; max-height: calc(100dvh - 48px); margin: 0; border-width: 1px 0 0; border-radius: var(--lz-radius-md) var(--lz-radius-md) 0 0; padding-bottom: env(safe-area-inset-bottom, 0px); }
  .profile-menu::backdrop { background: rgb(0 0 0 / 25%); }
  @starting-style { .profile-menu[open] { opacity: 1; transform: translateY(100%); } }
}
@media (prefers-reduced-motion: reduce) { .profile-menu { transition: none; } }
`;

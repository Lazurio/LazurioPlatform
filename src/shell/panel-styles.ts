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
nav { display: grid; gap: 2px; }
.tool { display: flex; min-width: 0; min-height: 36px; align-items: center; gap: 8px; padding: 6px 10px; border-radius: var(--lz-radius-sm); font-size: 14px; line-height: 1.3; text-decoration: none; }
.tool svg { width: 16px; height: 16px; flex: none; color: var(--shell-ink-muted); }
.tool span { min-width: 0; overflow-wrap: anywhere; }
.tool:active, .tool[aria-current] { background: var(--shell-hover); }
.tool[aria-current] { font-weight: var(--lz-weight-akce); }
.tool[aria-current] svg { color: inherit; }
.tool:focus-visible { outline-offset: -2px; }
:host([layout="tiles"]) nav { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 12px; }
:host([layout="tiles"]) .tool { min-height: 104px; flex-direction: column; align-items: flex-start; justify-content: space-between; padding: 14px; border-radius: var(--lz-radius-md); background: var(--shell-raised); box-shadow: inset 0 0 0 1px var(--shell-line); font-size: 15px; font-weight: var(--lz-weight-akce); }
:host([layout="tiles"]) .tool svg { width: 24px; height: 24px; }
:host([layout="tiles"]) .tool:is(:active, [aria-current]) { background: var(--shell-hover); }
@media (hover: hover) and (pointer: fine) { .tool:hover, :host([layout="tiles"]) .tool:hover { background: var(--shell-hover); } }
@media (pointer: coarse) { .tool { min-height: 44px; } }
`;

export const profileCss = `${panelCss}
${switcherCss}
:host { --panel-overlay: var(--lazurio-overlay, var(--lazurio-raised, var(--lz-white))); --panel-overlay-ink: var(--lazurio-overlay-ink, var(--lazurio-ink, var(--lz-ink))); }
dialog { --lazurio-overlay: var(--panel-overlay); --shell-overlay: var(--panel-overlay); --shell-overlay-ink: var(--panel-overlay-ink); }
/* Nothing of its own, yet on the page, so its dialogs show. */
:host([layout="none"]) { position: absolute; width: 0; height: 0; }
:host([layout="none"]) .profile { display: none; }
.avatar { display: grid; width: 28px; height: 28px; flex: none; place-items: center; overflow: hidden; border-radius: 50%; background: var(--shell-mark); box-shadow: inset 0 0 0 1px var(--shell-mark-line); color: var(--shell-mark-ink); font-size: 11px; font-weight: var(--lz-weight-akce); object-fit: cover; }
.profile { display: flex; width: 100%; min-height: 44px; align-items: center; gap: 10px; padding: 6px 8px; border: 0; border-radius: var(--lz-radius-sm); background: transparent; text-align: left; cursor: pointer; }
.profile:active, .profile[aria-expanded="true"] { background: var(--shell-hover); }
.profile:focus-visible { outline-offset: -2px; }
:host([layout="icon"]) { width: 44px; }
:host([layout="icon"]) .profile { width: 44px; justify-content: center; padding: 0; border-radius: 50%; }
:host([layout="icon"]) .profile .profile-words { display: none; }
.profile-words { display: grid; min-width: 0; line-height: 1.3; }
.profile-name, .profile-where { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.profile-name { font-size: 14px; font-weight: var(--lz-weight-akce); }
.profile-where { color: var(--shell-ink-muted); font-size: 12px; }
.switcher-list { overscroll-behavior: contain; }

.profile-menu { --shell-line: color-mix(in oklab, var(--shell-overlay-ink) 14%, var(--shell-overlay)); --shell-ink-muted: color-mix(in oklab, var(--shell-overlay-ink) 62%, var(--shell-overlay)); --shell-entry-hover: color-mix(in oklab, var(--shell-overlay-ink) 7%, var(--shell-overlay)); --shell-ink: var(--shell-overlay-ink); --shell-mark: var(--shell-overlay); --shell-mark-ink: var(--shell-overlay-ink); --shell-mark-line: var(--shell-line);
  position: fixed; inset: var(--menu-inset, 0); width: min(288px, 100% - 24px); max-width: none; max-height: var(--menu-room, calc(100dvh - 24px)); margin: auto; padding: 0; overflow: auto; overscroll-behavior: contain; border: 1px solid var(--shell-line); border-radius: var(--lz-radius-md); background: var(--shell-overlay); color: var(--shell-ink); box-shadow: var(--lz-shadow-float); transition: opacity 120ms ease-out, transform 200ms cubic-bezier(0.23, 1, 0.32, 1); }
.profile-menu::backdrop { background: transparent; }
.profile-menu .switcher-list { padding: 6px; }
.profile-menu .switcher-row { min-height: 36px; border: 0; background: transparent; text-align: left; cursor: pointer; }
.profile-menu .switcher-row:active { background: var(--shell-entry-hover); }
.profile-menu .switcher-row:focus-visible { outline-offset: -2px; }
.profile-menu .switcher-name { font-weight: 400; }
.profile-menu hr { height: 1px; margin: 6px 8px; border: 0; background: var(--shell-line); }
.profile-head { display: flex; min-width: 0; align-items: center; gap: 10px; padding: 8px 8px 10px; }
/* The row beside the menu already says who and where. */
:host(:not([layout="icon"], [layout="none"])) .profile-head { display: none; }
@starting-style { .profile-menu[open] { opacity: 0; } }

@media (hover: hover) and (pointer: fine) {
  .profile:hover { background: var(--shell-hover); }
  .profile-menu .switcher-row:hover { background: var(--shell-entry-hover); }
}
/* Without a precise pointer: rows for a finger, a field that does not make
   the phone zoom, and no key hints. */
@media (pointer: coarse) {
  .switcher-row, .switcher-head, .profile-menu .switcher-row { min-height: 44px; }
  .switcher-search input { font-size: 16px; }
  .switcher-search .kbd, .switcher-foot { display: none; }
}
/* On a phone the menu comes from the bottom edge, whatever opened it. */
@media (max-width: 767px) {
  .profile-menu { inset: auto 0 0; width: 100%; max-height: calc(100dvh - 48px); margin: 0; border-width: 1px 0 0; border-radius: var(--lz-radius-md) var(--lz-radius-md) 0 0; padding-bottom: env(safe-area-inset-bottom, 0px); }
  .profile-menu::backdrop { background: rgb(0 0 0 / 25%); }
  @starting-style { .profile-menu[open] { opacity: 1; transform: translateY(100%); } }
}
@media (prefers-reduced-motion: reduce) { .profile-menu { transition: none; } }
`;

import {
  identityJson,
  viewIdentityElementId,
} from "../../shell/identity-protocol";
import type { EnvironmentIdentity } from "../../shell/view";

/** The page of the people's view (decision F39 point 1), one document for
 * `/` and for `/t/<id>`: a thin bar (the Environment's name, back, forward,
 * reload, the address, Kvalita obrazu and, inside an app's frame, Otevřít
 * samostatně: F39's addendum of 2026-10-13), a row for a page's new tab, and
 * the page area. The script (`/assets/view.js`, `client.ts`) does the rest:
 * it names the Environment, opens a remote tab for `/`, fills in the words in
 * the person's language, runs the bar's menu and draws the remote tab. No
 * inline script and nothing from another origin in the document: the
 * service's policy is `script-src 'self'`, and only icons (the page's and the
 * Environment's) come over https:. The Environment's name is the shell's
 * `<lazurio-environment>` (F39's addendum of 2026-10-12), first from the
 * identity the service puts into the page as data
 * (`<script type="application/json">`, never run). */

// Icons drawn for this page, in the current colour, hidden from assistive
// technology (each button names itself).
const icon = (paths: string, className = "", size = 18) =>
  `<svg${className === "" ? "" : ` class="${className}"`} viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

const cross = '<path d="M7 7l10 10M17 7L7 17"/>';
// A screen with "HD" on it, as the wireframe marks Kvalita obrazu.
const hd =
  '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 8.5v7M10 8.5v7M6 12h4M13.5 8.5v7H15a3.5 3.5 0 0 0 0-7z"/>';
// A box with an arrow out of its corner: open on its own.
const external =
  '<path d="M13.5 4.5h6v6M19.5 4.5l-8 8"/><path d="M18 13.5V18a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18V7a1.5 1.5 0 0 1 1.5-1.5H10"/>';
const check = '<path d="M5 12.5l4.5 4.5L19 7.5"/>';

// The page's icon until the remote page has one of its own (a globe).
const defaultIcon =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2380808a' stroke-width='1.6'%3E%3Ccircle cx='12' cy='12' r='9'/%3E%3Cpath d='M3 12h18M12 3c2.4 2.5 3.6 5.5 3.6 9s-1.2 6.5-3.6 9c-2.4-2.5-3.6-5.5-3.6-9s1.2-6.5 3.6-9z'/%3E%3C/svg%3E";

const styles = `
*, *::before, *::after { box-sizing: border-box; }
[hidden] { display: none !important; }
:root {
  color-scheme: light dark;
  --version: #3e63dd;
  --chrome: #f3f3f4; --line: #dcdcdf; --text: #1d1d1f; --muted: #6e6e73;
  --field: #ffffff; --hover: rgba(0, 0, 0, 0.07); --accent: #2563eb;
  --on-accent: #ffffff; --page: #e9e9eb; --panel: #ffffff; --notice: #eef2fb;
  --veil: rgba(233, 233, 235, 0.92); --error: #c5221f;
  --shadow: 0 8px 28px rgba(0, 0, 0, 0.16), 0 1px 3px rgba(0, 0, 0, 0.1);
  /* The shell's colour roles (interface v1), so <lazurio-environment> takes
     the bar's colours in both schemes, as in any app that hosts it. */
  --lazurio-ink: var(--text); --lazurio-ink-muted: var(--muted);
  --lazurio-line: var(--line); --lazurio-raised: var(--field);
  --lazurio-surface: var(--chrome);
}
@media (prefers-color-scheme: dark) {
  :root {
    --chrome: #2a2a2d; --line: #3d3d42; --text: #ececef; --muted: #a1a1a8;
    --field: #1c1c1e; --hover: rgba(255, 255, 255, 0.09); --accent: #7aa2ff;
    --on-accent: #111114; --page: #18181a; --panel: #2f2f33; --notice: #26304a;
    --veil: rgba(24, 24, 26, 0.9); --error: #f28b82;
    --shadow: 0 8px 28px rgba(0, 0, 0, 0.5);
  }
}
html, body { height: 100%; margin: 0; }
body {
  overflow: hidden; overscroll-behavior: none; background: var(--page);
  color: var(--text); -webkit-text-size-adjust: 100%;
  font: 13px/1.35 system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
}
.view { position: fixed; inset: 0; display: flex; flex-direction: column; }
.bar {
  flex: none; display: flex; align-items: center; gap: 2px; height: 40px;
  padding: 0 6px; background: var(--chrome); border-bottom: 1px solid var(--line);
}
#version-label {
  display: inline-flex; align-items: center; flex: none; margin-left: 4px;
  background: var(--version); color: white; border-radius: 6px;
  font-size: 12px; font-weight: 600; letter-spacing: 0.04em;
}
#version-text { padding: 4px 6px 4px 8px; }
#version-help {
  display: inline-grid; place-items: center; width: 30px; height: 30px;
  color: inherit; text-decoration: none; font-size: 15px; border-radius: 0 6px 6px 0;
  border-left: 1px solid rgb(255 255 255 / 45%);
}
#version-help:hover { background: rgb(0 0 0 / 15%); }
#version-help:focus-visible { outline: 2px solid white; outline-offset: -3px; }
.area[data-version] { border: 3px solid var(--version); }
.area[data-version="dev"] { border-style: dashed; }
/* Keep the version, address and remaining actions together on a second row. */
@media (max-width: 600px) {
  .bar:has(#version-label:not([hidden])) {
    display: grid; grid-template-columns: auto 1fr repeat(3, auto);
    height: auto; padding-block: 4px; row-gap: 4px;
  }
  .bar:has(#version-label:not([hidden])) .environment { grid-column: 1 / 3; min-width: 0; max-width: none; }
  #back { grid-column: 3; }
  #version-label { grid-column: 1; }
  .address { grid-column: 2 / 4; }
}
.environment {
  flex: none; display: inline-flex; align-items: center; max-width: 34%;
  height: 28px; margin-right: 4px; padding: 0 10px 0 4px;
  border-right: 1px solid var(--line);
}
.tool {
  flex: none; display: inline-grid; place-items: center; width: 30px; height: 30px;
  padding: 0; border: 0; border-radius: 50%; background: transparent;
  color: var(--text); cursor: pointer;
}
.tool:hover:not(:disabled) { background: var(--hover); }
.tool:disabled { opacity: 0.35; cursor: default; }
.tool:focus-visible, .button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
#reload[data-state="reload"] .stop-icon, #reload[data-state="stop"] .reload-icon { display: none; }
/* Kvalita obrazu: its button, marked while Data saver is on or its menu is
   open, and the menu under it. */
.picture { position: relative; flex: none; display: flex; margin-left: 6px; }
#picture[data-picture="saver"], #picture[aria-expanded="true"] { background: var(--hover); }
.menu {
  position: absolute; z-index: 10; top: calc(100% + 6px); right: 0;
  width: max-content; min-width: 220px; max-width: min(320px, calc(100vw - 12px)); padding: 6px;
  border: 1px solid var(--line); border-radius: 10px; background: var(--panel);
  box-shadow: var(--shadow);
}
.menu-title { padding: 6px 8px 4px; color: var(--muted); font-size: 12px; font-weight: 600; }
.menu-item {
  display: flex; align-items: flex-start; gap: 8px; width: 100%; padding: 7px 8px;
  border: 0; border-radius: 6px; background: transparent; color: var(--text);
  font: inherit; font-size: 13.5px; text-align: left; cursor: pointer;
}
.menu-item:hover, .menu-item:focus-visible { background: var(--hover); }
.menu-item:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.menu-item .check { flex: none; margin-top: 1px; }
.menu-item[aria-checked="false"] .check { visibility: hidden; }
.menu-text { display: grid; gap: 1px; min-width: 0; }
.menu-hint { color: var(--muted); font-size: 12px; }
.address {
  flex: 1; min-width: 0; height: 30px; margin-left: 4px; padding: 0 12px;
  border: 1px solid var(--line); border-radius: 15px; background: var(--field);
  color: var(--text); font: inherit; font-size: 14px; outline: none;
}
.address:focus { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.address::placeholder { color: var(--muted); }
.address:disabled { opacity: 0.6; }
.notice {
  flex: none; display: flex; align-items: center; gap: 8px; min-height: 36px;
  padding: 3px 4px 3px 12px; background: var(--notice); border-bottom: 1px solid var(--line);
}
.notice-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.area {
  position: relative; flex: 1; min-height: 0; overflow: hidden; background: var(--page);
  touch-action: none; user-select: none; -webkit-user-select: none;
  -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent;
}
.page { position: absolute; inset: 0; overflow: hidden; }
.screen { position: absolute; inset: 0; display: block; width: 100%; height: 100%; touch-action: none; }
.keys {
  position: absolute; left: 0; top: 0; width: 1px; height: 1px; margin: 0; padding: 0;
  border: 0; opacity: 0; resize: none; overflow: hidden; white-space: pre;
  color: transparent; background: transparent; caret-color: transparent;
  font-size: 16px; pointer-events: none;
}
.status, .banner {
  position: absolute; left: 50%; max-width: calc(100% - 24px); overflow: hidden;
  text-overflow: ellipsis; white-space: nowrap; border-radius: 999px;
  background: var(--panel); box-shadow: var(--shadow); pointer-events: none;
}
.status { top: 50%; transform: translate(-50%, -50%); padding: 7px 14px; color: var(--muted); }
.banner { z-index: 4; top: 10px; transform: translateX(-50%); padding: 6px 12px; font-size: 12px; }
/* Files dragged over the page area (#973): an outline round the page, which
   stays visible so the person sees where they drop, and what happens at its
   top; the upload's status under the page. Neither takes the pointer, so the
   drag stays the page's. */
.drop-veil {
  position: absolute; inset: 6px; z-index: 1; display: flex; justify-content: center;
  align-items: flex-start; padding: 10px; border: 2px dashed var(--accent); border-radius: 10px;
  background: color-mix(in srgb, var(--accent) 6%, transparent); pointer-events: none;
  animation: drop-in 150ms cubic-bezier(0.23, 1, 0.32, 1);
}
.drop-label {
  max-width: 100%; padding: 8px 14px; border-radius: 12px; background: var(--panel);
  box-shadow: var(--shadow); text-align: center;
}
.drop-title { margin: 0; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.drop-hint { margin: 2px 0 0; color: var(--muted); overflow-wrap: anywhere; }
@keyframes drop-in { from { opacity: 0; } }
.transfer {
  position: absolute; z-index: 4; left: 50%; bottom: calc(12px + env(safe-area-inset-bottom));
  max-width: calc(100% - 24px); transform: translateX(-50%); padding: 7px 14px;
  border-radius: 16px; background: var(--panel); box-shadow: var(--shadow);
  text-align: center; overflow-wrap: anywhere; pointer-events: none;
}
.transfer.failed { color: var(--error); }
@media (prefers-reduced-motion: reduce) { .drop-veil { animation: none; } }
.popups { position: absolute; inset: 0; z-index: 2; display: grid; place-items: center; pointer-events: none; }
.popup {
  grid-area: 1 / 1; display: flex; flex-direction: column; overflow: hidden;
  border: 1px solid var(--line); border-radius: 10px; background: var(--panel);
  box-shadow: var(--shadow); pointer-events: auto;
}
.popup-head {
  flex: none; display: flex; align-items: center; gap: 6px; height: 34px;
  padding: 0 2px 0 12px; background: var(--chrome); border-bottom: 1px solid var(--line);
}
.popup-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); }
.popup-body { position: relative; flex: none; width: 480px; height: 600px; background: var(--page); }
.end {
  position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: 14px; padding: 24px;
  text-align: center; background: var(--veil);
}
.end p { margin: 0; font-size: 15px; }
.button {
  height: 30px; padding: 0 14px; border: 1px solid var(--line); border-radius: 8px;
  background: var(--field); color: var(--text); font: inherit; cursor: pointer; white-space: nowrap;
}
.button.primary { border-color: var(--accent); background: var(--accent); color: var(--on-accent); }
.button:disabled { opacity: 0.55; cursor: default; }
.modal {
  width: min(420px, calc(100vw - 32px)); padding: 18px; border: 1px solid var(--line);
  border-radius: 12px; background: var(--panel); color: var(--text); box-shadow: var(--shadow);
}
.modal::backdrop { background: rgba(0, 0, 0, 0.32); }
.modal h2 { margin: 0 0 10px; font-size: 15px; font-weight: 600; }
.modal .message { margin: 0 0 14px; max-height: 50vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
.modal .field {
  display: block; width: 100%; height: 32px; margin: 0 0 14px; padding: 0 10px;
  border: 1px solid var(--line); border-radius: 8px; background: var(--field);
  color: var(--text); font: inherit; font-size: 16px;
}
.modal input[type="file"] { display: block; width: 100%; margin: 0 0 14px; }
.modal .error { margin: 0 0 12px; color: var(--error); }
.actions { display: flex; justify-content: flex-end; gap: 8px; }
/* The view's own pickers for the pop-ups a screencast never shows (#970): a
   list at the control, or a sheet at the bottom on a touch screen. */
.picker-veil { position: absolute; inset: 0; z-index: 5; }
.picker-veil.sheet { display: flex; flex-direction: column; justify-content: flex-end; background: rgba(0, 0, 0, 0.32); }
.picker {
  position: absolute; display: flex; flex-direction: column; overflow: hidden;
  border: 1px solid var(--line); border-radius: 10px; background: var(--panel);
  color: var(--text); box-shadow: var(--shadow); transform-origin: top left;
  animation: picker-in 120ms cubic-bezier(0.23, 1, 0.32, 1);
}
.picker[data-side="above"] { transform-origin: bottom left; }
.sheet .picker {
  position: relative; max-height: min(70%, 520px); border-radius: 14px 14px 0 0;
  border-width: 1px 0 0; transform-origin: bottom center;
  animation: picker-sheet-in 200ms cubic-bezier(0.23, 1, 0.32, 1);
}
@keyframes picker-in { from { opacity: 0; transform: scale(0.97); } }
@keyframes picker-sheet-in { from { transform: translateY(24px); opacity: 0.6; } }
@media (prefers-reduced-motion: reduce) { .picker, .sheet .picker { animation: none; } }
.picker-title { flex: none; padding: 14px 16px 8px; font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
.picker-list { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 4px; outline: none; font-size: 14px; }
.picker-group-label { padding: 6px 10px 2px; color: var(--muted); font-size: 12px; font-weight: 600; }
.picker-item {
  display: flex; align-items: baseline; gap: 8px; min-height: 30px; padding: 6px 10px;
  border-radius: 6px; cursor: default; overflow-wrap: anywhere; touch-action: manipulation;
}
.picker-group .picker-item { padding-left: 20px; }
.picker-item[aria-selected="true"] { font-weight: 600; }
.picker-item.active { background: var(--accent); color: var(--on-accent); }
.picker-item[aria-disabled="true"] { opacity: 0.45; }
.picker-hint { color: var(--muted); font-size: 12px; }
.picker-item.active .picker-hint { color: inherit; opacity: 0.8; }
.picker-empty { padding: 10px; color: var(--muted); }
.sheet .picker-list { font-size: 16px; padding: 4px 8px 12px; }
.sheet .picker-item { min-height: 48px; align-items: center; padding: 10px 12px; }
.sheet .picker-group .picker-item { padding-left: 24px; }
.picker-form { display: flex; flex-direction: column; gap: 10px; padding: 12px; }
.sheet .picker-form { padding: 4px 16px 16px; }
.picker-field {
  display: block; width: 100%; min-height: 36px; padding: 4px 10px;
  border: 1px solid var(--line); border-radius: 8px; background: var(--field);
  color: var(--text); font: inherit; font-size: 16px;
}
.picker-field[type="color"] { height: 44px; padding: 4px; }
.picker-error { margin: 0; color: var(--error); }
.sheet .picker-form .button { height: 44px; padding: 0 18px; font-size: 15px; }
`;

const page = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content">
<meta name="color-scheme" content="light dark">
<title></title>
<link id="icon" rel="icon" href="${defaultIcon}">
<style>${styles}</style>
</head>
<body>
<div class="view">
<header class="bar">
<lazurio-environment id="environment" class="environment" hidden></lazurio-environment>
<button id="back" class="tool" type="button" disabled>${icon('<path d="M15 5l-7 7 7 7"/>')}</button>
<button id="forward" class="tool" type="button" disabled>${icon('<path d="M9 5l7 7-7 7"/>')}</button>
<button id="reload" class="tool" type="button" data-state="reload">${icon('<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/>', "reload-icon")}${icon(cross, "stop-icon")}</button>
<span id="version-label" hidden><span id="version-text"></span><a id="version-help" target="_blank" rel="noopener noreferrer">?</a></span>
<input id="address" class="address" type="text" inputmode="url" enterkeyhint="go" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
<div id="picture-box" class="picture">
<button id="picture" class="tool" type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="picture-menu" data-picture="standard">${icon(hd)}</button>
<div id="picture-menu" class="menu" role="menu" hidden>
<div id="picture-title" class="menu-title" aria-hidden="true"></div>
<button class="menu-item" type="button" role="menuitemradio" aria-checked="true" data-picture="standard" tabindex="-1" aria-labelledby="picture-standard">${icon(check, "check", 16)}<span class="menu-text"><span id="picture-standard" class="menu-label"></span></span></button>
<button class="menu-item" type="button" role="menuitemradio" aria-checked="false" data-picture="saver" tabindex="-1" aria-labelledby="picture-saver" aria-describedby="picture-saver-hint">${icon(check, "check", 16)}<span class="menu-text"><span id="picture-saver" class="menu-label"></span><span id="picture-saver-hint" class="menu-hint"></span></span></button>
</div>
</div>
<button id="alone" class="tool" type="button" hidden disabled>${icon(external)}</button>
</header>
<div id="notice" class="notice" role="status" hidden>
<span id="notice-text" class="notice-text"></span>
<button id="notice-open" class="button" type="button"></button>
<button id="notice-close" class="tool" type="button">${icon(cross)}</button>
</div>
<main id="area" class="area">
<div id="banner" class="banner" role="status" hidden></div>
</main>
</div>
<script type="module" src="/assets/view.js"></script>
</body>
</html>
`;

// The Environment's identity goes right before the script that reads it.
const script = page.indexOf('<script type="module"');

/** The complete document of the view page, carrying its Environment's
 * identity (`identityJson`) when the service has one; without it the view
 * waits for the app around it, or names none. */
export function viewPage(identity: EnvironmentIdentity | null = null): string {
  if (identity === null) return page;
  return `${page.slice(0, script)}<script type="application/json" id="${viewIdentityElementId}">${identityJson(identity)}</script>
${page.slice(script)}`;
}

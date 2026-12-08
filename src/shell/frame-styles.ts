import { hostTokens } from "./base-styles";

// The look of `<lazurio-frame>` (frame-element.ts), the approved prototype's
// (LazurioDevelopment prototypes-lazurio#149): a 3 px frame inside the
// window's edge, blue or red, solid or dashed, and one label at the top
// centre, the version first and never shortened, then whose Environment it
// is, which gives way on a narrow screen. The frame never takes a click and
// never moves; printing leaves it out.
export const frameCss = `${hostTokens}
:host {
  position: fixed;
  inset: 0;
  z-index: 2147483000;
  pointer-events: none;
  display: block;
}
.frame {
  position: absolute;
  inset: 0;
  box-sizing: border-box;
  border: 3px solid var(--frame-tone);
  pointer-events: none;
  --frame-tone: #3e63dd;
}
.frame[data-tone="red"] { --frame-tone: #e5484d; }
.frame[data-dashed] { border-style: dashed; }
.label {
  position: absolute;
  top: -3px;
  left: 50%;
  display: flex;
  max-width: calc(100% - 32px);
  overflow: hidden;
  border-radius: 0 0 8px 8px;
  background: var(--frame-tone);
  color: #fff;
  font: 600 12px / 1.4 "Inter Tight Variable", "Inter Tight", system-ui, sans-serif;
  white-space: nowrap;
  transform: translateX(-50%);
}
.version {
  flex: none;
  padding: 2px 8px 3px 10px;
  letter-spacing: 0.04em;
}
.version:only-child { padding-right: 10px; }
.environment {
  min-width: 0;
  padding: 2px 10px 3px 8px;
  overflow: hidden;
  border-left: 1px solid rgb(255 255 255 / 35%);
  font-weight: 500;
  text-overflow: ellipsis;
}
.environment:only-child {
  padding-left: 10px;
  border-left: 0;
  font-weight: 600;
}
/* The view preview (view-preview.ts), as the approved prototype draws it
   (Matěj, 2026-12-06: „Přepínač pohledu: A, ve štítku STAGING“): the label
   is the one part of the frame that takes a click. */
.label { pointer-events: auto; }
.label button {
  all: unset;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  touch-action: manipulation;
}
.label button:focus-visible { outline: 2px solid #fff; outline-offset: -3px; border-radius: 4px; }
.label button:active { transform: scale(0.97); }
.chev { width: 10px; height: 10px; flex: none; transition: transform 160ms cubic-bezier(0.23, 1, 0.32, 1); }
.label[data-open] .chev { transform: rotate(180deg); }
.preview {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 6px 3px 8px;
  background: #fff;
  color: var(--frame-tone);
  border-left: 1px solid rgb(255 255 255 / 35%);
}
.preview .x { display: inline-grid; place-items: center; width: 16px; height: 16px; border-radius: 4px; }
.preview .x:focus-visible { outline-color: var(--frame-tone); }
@media (hover: hover) and (pointer: fine) { .preview .x:hover { background: rgb(62 99 221 / 12%); } }
.menu {
  position: absolute;
  top: 24px;
  left: 50%;
  box-sizing: border-box;
  width: min(300px, calc(100% - 32px));
  padding: 6px;
  background: #fff;
  color: #1b1b18;
  border: 1px solid #e3e3de;
  border-radius: 10px;
  box-shadow: 0 10px 30px rgb(0 0 0 / 0.14);
  font: 400 14px / 1.4 "Inter Tight Variable", "Inter Tight", system-ui, sans-serif;
  opacity: 0;
  pointer-events: none;
  transform: translateX(-50%) scale(0.97);
  transform-origin: top center;
  /* Closed, it leaves the accessibility tree once it has faded. */
  visibility: hidden;
  transition: opacity 160ms cubic-bezier(0.23, 1, 0.32, 1), transform 160ms cubic-bezier(0.23, 1, 0.32, 1), visibility 0s linear 160ms;
}
.menu[data-open] { opacity: 1; pointer-events: auto; transform: translateX(-50%) scale(1); visibility: visible; transition-delay: 0s; }
.menu .title { padding: 6px 10px 4px; color: #64645c; font-size: 12px; font-weight: 600; }
.menu button {
  all: unset;
  box-sizing: border-box;
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  min-height: 44px;
  padding: 6px 10px;
  border-radius: 6px;
  cursor: pointer;
  touch-action: manipulation;
}
.menu button small { display: block; color: #64645c; font-size: 12px; }
.menu button[aria-checked="true"]::after { content: "✓"; color: #3e63dd; font-weight: 600; }
.menu button[aria-disabled="true"] { color: #a3a39b; cursor: default; }
.menu button:focus-visible { outline: 2px solid #3e63dd; outline-offset: -2px; }
@media (hover: hover) and (pointer: fine) {
  .menu button:not([aria-disabled="true"]):hover { background: #f1f1ee; }
}
.menu .note { margin-top: 4px; padding: 8px 10px 4px; border-top: 1px solid #e3e3de; color: #64645c; font-size: 12px; }
@media (prefers-reduced-motion: reduce) { .menu, .chev { transition: none; } }
/* The gateway's "no access" card over the page (Machines noAccessPage):
   the same words, drawn with the design system's tokens. */
.card-page {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 24px 16px;
  box-sizing: border-box;
  pointer-events: auto;
  background-color: var(--lz-paper, #faf9f7);
  background-image:
    linear-gradient(var(--lz-line-faint, rgb(0 0 0 / 4%)) 1px, transparent 1px),
    linear-gradient(90deg, var(--lz-line-faint, rgb(0 0 0 / 4%)) 1px, transparent 1px);
  background-size: 128px 128px;
  color: var(--lz-ink, #0b0b0b);
  font-family: var(--lz-font-sans, "Inter Tight Variable", "Inter Tight", system-ui, sans-serif);
}
.card-inner { display: grid; justify-items: center; gap: 28px; width: min(420px, 100%); }
.card-logo svg { display: block; width: 132px; height: auto; }
.card {
  box-sizing: border-box;
  width: 100%;
  padding: 28px 24px 20px;
  background: var(--lz-white, #fff);
  border: 1px solid var(--lz-line, #e5e5e5);
  border-radius: var(--lz-radius-lg, 16px);
  text-align: center;
}
.card h1 { margin: 0 0 12px; font: 700 24px / 1.2 var(--lz-font-heading, "Inter Tight Variable", system-ui, sans-serif); text-wrap: balance; }
.card p { margin: 0 0 24px; color: var(--lz-ink-muted, #555); font-size: 16px; line-height: 1.5; text-wrap: pretty; }
.card-button {
  all: unset;
  box-sizing: border-box;
  display: block;
  width: 100%;
  min-height: 46px;
  padding: 12px 16px;
  border-radius: var(--lz-radius-sm, 8px);
  background: var(--lz-black, #0b0b0b);
  color: var(--lz-white, #fff);
  font-weight: 700;
  font-size: 16px;
  cursor: pointer;
  touch-action: manipulation;
}
.card-button:focus-visible, .card-link:focus-visible { outline: 2px solid var(--lz-accent, #3e63dd); outline-offset: 2px; }
.card-button:active { transform: scale(0.97); }
.card-link { display: inline-block; margin-top: 18px; color: inherit; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; touch-action: manipulation; }
.card .card-code { margin: 18px 0 0; color: var(--lz-ink-muted, #555); font: 12px / 1.4 var(--lz-font-mono, ui-monospace, monospace); }
@media print { :host { display: none; } }
`;

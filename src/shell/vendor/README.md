# Vendored brand assets of the Lazurio shell

Byte-for-byte copies; never edited here. A change is a new copy from the pinned
source with new hashes in this file, reviewed like code (decision F36).
`tests/apps-view.test.ts` ("every vendored file has the hash its README records") checks every file below against its hash.

## Lazurio design system

Source: `HumanAndMachine-ai/design-system-lazurio` at commit
`fdcc9b40ba29e334cf0d5187dd73ea99d7ff63fd` (2026-10-06, "Prvky: compact menu
item; the picker carries no Organization head; a check without the word
(#62)"). Since the previous pin `5bbc1f78fc5a10f0dcf8936bf54d27da2e2eeafb`
(#54) only `tokens.css` of the files below changed, in #58 and #59 (Anička,
2026-10-04): the comment on the radii now names three radii, one per kind of
thing (`radius-xs` fields, `radius-sm` controls and marks, `radius-md`
free-standing objects), and the token `--lz-shadow-float` (0 8px 24px, ink at
10 %) is new, the one shadow of a layer floating above the page. The logo
symbol, the stones and Iconoir's licence are byte-for-byte as before. The
shell draws its own components from the tokens and mirrors the design
system's rules in `src/shell/styles.ts`: #54's selection (`lz-picker`, the
quiet selected surface), #57's rail (B3, `lz-rail`), #58's three radii, #59's
floating layer and paper frame, and #62's compact menu item
(`lz-menu-item--compact`, the check with its word for screen readers only,
`lz-menu__head` only in the jump to any Environment). Matěj allowed publishing
these brand assets in this public repository (2026-10-03).

| File | Source path | SHA-256 |
| --- | --- | --- |
| `lazurio/tokens.css` | `tokens.css` | `4137293738cc818ff6fea6b8ccb6682fcae527507093b3ffe1e05398f7c32c52` |
| `lazurio/tokens-dark.css` | `tokens-dark.css` | `a0725ab973622d6166213c8ed9fd253b5c192a0fda906186a962e379243cad98` |
| `lazurio/symbol-color.svg` | `content/brand/logo/symbol-color.svg` | `657d021e5fab5f28df6b10488d68f567149783ec51d44f44ba18b129ce9c1941` |
| `lazurio/lockup-color.svg` | `content/brand/logo/lockup-color.svg` | `56148f482211a3bdb62311ccabb9f943f61440c7b2c23101f120fb1e0f02aefe` |

The lockup was added on 2026-10-17 from the same pinned commit, where it is
byte-for-byte the file on the design system's `main` of that day (unchanged since
the pin). It is the Launchpad page's, not the shell's: the band on top of its left
column (Apps and Settings, decision F36's addendum of 2026-10-17) draws it whole at
its smallest size, 18 px tall, as `content/brand/logo/logo.md` requires; it is never
rebuilt from the symbol and a word. The shell elements draw only the symbol.

Only the tokens, the logo symbol, the lockup and the module stones (below) are vendored:
the shell and the Launchpad page draw their own components from the tokens, so
`components.css` is not needed. The tokens declare their values on `:root`; inside a shadow root the
shell applies the same text to `:host` (`src/shell/base-styles.ts`), so the file
stays byte-for-byte and the tokens work inside the elements, as the design
system asks for the rail in the forks.

Since F36's addendum of 2026-10-13 (root decision 0200) the shell also puts the
file, without its comments, on the root of an app's document that has no tokens
of its own, marked `data-lazurio-theme="light"` (`src/shell/tokens.ts`): the
T3 Code fork maps its standard light look onto a short list of its names
(`declares.tokens` in `src/shell/interface.ts`). A new copy therefore reaches
every Environment's apps with the Platform. Both uses rely on the file's shape,
and `tests/shell-tokens.test.ts` fails when a copy is anything but one `:root`
rule of `--lz-*` custom properties, or lacks a promised name (dropping or
renaming one is an interface change, decided and announced first, not a
re-vendor). A changed value, a new name, or a change to a name nobody is
promised needs no other edit. Since F36's addendum of 2026-10-18 (root decision
0208) the shell ends that text with one rule of its own, `:root {
--lazurio-color-scheme: light; }`, the scheme of the values, and the
Environment's theme gives the promised colour names other values over them; the
theme Lazurio is this file's own values (`src/theme/palettes.ts`), so a new copy
reaches it too. Since F36's addendum of 2026-11-17 (2) its dark appearance is the
design system's dark scheme Grafit, `lazurio/tokens-dark.css` (one
`[data-scheme="dark"]` rule over the same names), resolved over this file
(`src/theme/design-tokens-dark.ts`); the shell never puts that file into a
document.

## Module stones

Source revision: `146cce364ecd17c3e79f970a2caa76da59bd6738`. The 27 module icons use the cut lazurite artwork from the design system
(`content/brand/icons`, 96 × 96 transparent PNG). The previous multicolour
stones are deprecated. Keep the existing filenames and generic semantic
selection in `src/shell/stones.ts`. When a file changes, update `stonesRevision`
there, so browsers load the new drawing at once. The table records the exact source bytes.

| File | Source path | SHA-256 |
| --- | --- | --- |
| `stones/automations-96.png` | `content/brand/icons/automations-96.png` | `999d5049da7be2b30e7ff0d30b503b98503dee3e6a2f5f6b6e831c724dd70000` |
| `stones/brainstorm-96.png` | `content/brand/icons/brainstorm-96.png` | `d70c889fb557e72b9d369e0357a565499d2344c0afbfcb4ccddc4bf149447b7c` |
| `stones/cash-96.png` | `content/brand/icons/cash-96.png` | `a110052503b94ddbb935f500599fad0337fab4e020d02448fe9ad1ddd33dcd32` |
| `stones/clients-96.png` | `content/brand/icons/clients-96.png` | `6ef95d2801cda332d16b667cfddf6c849be46a5b6a24f6bf127abd46b0e5df5c` |
| `stones/content-96.png` | `content/brand/icons/content-96.png` | `60191f22282d814e2015177872f803597f7035ee1b2b740919e4f2c946ec0878` |
| `stones/deals-96.png` | `content/brand/icons/deals-96.png` | `90f06d94f99c6a978b2fa4e6456cc2d2fee9be4ad15692efe744edab5b5f8db9` |
| `stones/documentation-96.png` | `content/brand/icons/documentation-96.png` | `19a8d79e31a4d50eba1c990bb14b011b9f0c4b1700e691c0cc9c0535107f7c37` |
| `stones/exports-96.png` | `content/brand/icons/exports-96.png` | `93025709878cf95dff3abeb6a1b3df6f864cd29cef174d9f0cbaa6828075ef35` |
| `stones/finance-96.png` | `content/brand/icons/finance-96.png` | `f244fe55eed9fb40be72e232a4dbaf32a478938db56da69c7f0c3f2fafd760d8` |
| `stones/guide-96.png` | `content/brand/icons/guide-96.png` | `a74a55e23f4c5309007a105266a4e389b683b5e39a8f1821604cd3f643a52748` |
| `stones/installation-96.png` | `content/brand/icons/installation-96.png` | `11806d21dbb046abfe79334e1c1a4bc72d92b6e2231677a6fb935033f8888a90` |
| `stones/invoices-96.png` | `content/brand/icons/invoices-96.png` | `9d468beed6b53794dbed2cfd400a8a2987179f3bbfb53624ae53a6c15b8d7e2d` |
| `stones/knowledgebase-96.png` | `content/brand/icons/knowledgebase-96.png` | `e6115fbf150bb629bfd12153e1d9413218c07bdfa64c5f98637306d095fca00f` |
| `stones/lazurio-design-system-96.png` | `content/brand/icons/lazurio-design-system-96.png` | `84a415dba5f6740dfd6a4bb7420e30b5655ef7fdf71050cb98084a59ffbc5274` |
| `stones/legal-96.png` | `content/brand/icons/legal-96.png` | `0336f9a5c0cc67d179b64614feb37e78359c8e7986d3f4fd602ec1b6baccfd88` |
| `stones/mission-control-96.png` | `content/brand/icons/mission-control-96.png` | `ad71afdee9373bca5951721e7e7d79b6ef47cae28ee4e4017c44e840f5e50b97` |
| `stones/presentation-96.png` | `content/brand/icons/presentation-96.png` | `c6a7e97ff8015876daf69282c28187ea1859126364f8dc023cff61ccdc74bdf0` |
| `stones/pricebook-96.png` | `content/brand/icons/pricebook-96.png` | `2029dd8b11814d48a1a5dffc55a559b28e85a27163adbd7689e855b01f4778ba` |
| `stones/profitability-96.png` | `content/brand/icons/profitability-96.png` | `d7540c70a6541d9cd5d3b7d6c9bc8b6c7061c82487ba53023a5c459e15de8f0e` |
| `stones/projects-96.png` | `content/brand/icons/projects-96.png` | `7727ae0d968668a2f91a51f4059cb48744cccf19b008e2ffebddadeee171b532` |
| `stones/prototypes-96.png` | `content/brand/icons/prototypes-96.png` | `227f40ec3ea0306035b1bfda050c1bed5997cdc0da7ec2098cb7090fb659d8f2` |
| `stones/schedule-96.png` | `content/brand/icons/schedule-96.png` | `39004fcb92441f3102b712b656d64fe25908145482f9afd903c8c2b1956d4b87` |
| `stones/settings-96.png` | `content/brand/icons/settings-96.png` | `8e4c940aa512a134640406d822440d32adcace7270a4ae862715212030f2bdd3` |
| `stones/shifts-96.png` | `content/brand/icons/shifts-96.png` | `dccc29f4ce58b3779b33068c52a9d1c59fd90871569833cda28870bf3cbab23c` |
| `stones/warehouse-96.png` | `content/brand/icons/warehouse-96.png` | `17baa260ff10257557ae7219d69d30e11e6a1dd1ea62afecde78ea75e0adb71b` |
| `stones/website-lazurio-96.png` | `content/brand/icons/website-lazurio-96.png` | `c2924168aa160fcd9041f28f7ed000b35ffbb4bc20c48f3b38090c35f87b94c4` |
| `stones/wiki-96.png` | `content/brand/icons/wiki-96.png` | `c9b188af411ccbb675cec266accc05bcf372739cc4a03d24097c52bd7335237e` |

## Fonts

The design system's type is Inter for text and Inter Tight for headings (both
variable) with Geist Mono (`--lz-font-sans`, `--lz-font-heading`,
`--lz-font-mono` in `tokens.css`, since its clean look of 2026-10-21; Inter
Tight was the text font before); the design system hosts all three from
Fontsource. Only the Latin and Latin Extended subsets (Czech needs the latter)
of the upright styles are vendored. All three fonts are under the SIL Open Font
License 1.1, whose text is copied next to them.

Source: the npm tarballs `@fontsource-variable/inter@5.3.0`
(integrity `sha512-OupL48va4JNofb97w6NYeF9S7W/kHNKM0Er8Dem5nqi4jeOLrVJDoE8tZEpnMJmtkvNbB1EIPPwHcdkF6b1oUA==`,
the version the design system's viewer locks; added 2026-11-17),
`@fontsource-variable/inter-tight@5.3.0`
(integrity `sha512-ZhZZ29sNZ15P1K+cUt13GeBRYON0akgmNiftshUeDLos7X7zGcRgPzt434879Xhq1QbwlW3M/apBMk7jWabwvA==`)
and `@fontsource/geist-mono@5.3.0`
(integrity `sha512-UtJ1BBBCVpMYdIcW7nEB45UAoAw5M53ZXs2t0ciPW+IokuAAIc56M8+kW5tXbRJCTpDw4XTtU7proT6NdQAHTg==`),
files from `package/files/` and `package/LICENSE`.

| File | SHA-256 |
| --- | --- |
| `fonts/inter-latin-wght-normal.woff2` | `3100e775e8616cd2611beecfa23a4263d7037586789b43f035236a2e6fbd4c62` |
| `fonts/inter-latin-ext-wght-normal.woff2` | `34b9c504cab7a73e37b746343a449132e56cf7b5481af2cb81dc74dcff25c956` |
| `fonts/inter-tight-latin-wght-normal.woff2` | `77fefe8ca19b9f69b5284832c519e0493127c1f091f0a8936884be7721c4e618` |
| `fonts/inter-tight-latin-ext-wght-normal.woff2` | `fd9beddaaec644945809da574cf1caf342073c7e4b46a2ea5bd136c8cf1a9eca` |
| `fonts/geist-mono-latin-400-normal.woff2` | `3f98383b122fe015a48536cd4a1cda855a201718923ffe74931a01597107b9b5` |
| `fonts/geist-mono-latin-ext-400-normal.woff2` | `8ede9cb664d0e0446ed066201d58e444f6147645ae0cb1108f765f68c54fe0a4` |
| `fonts/LICENSE-inter.txt` | `3b0a5fca3d17942cde889069889dedbbbd075e9b599968c82a95f4d944e9b345` |
| `fonts/LICENSE-inter-tight.txt` | `1e1c8b3dc6dfcbd5498a33f17fcc68ff2d39c599f6e8195fbf14601261dbef6a` |
| `fonts/LICENSE-geist-mono.txt` | `cc815ed4fc045f0e991abb10395b7932bd028c6a067deb13316d6002105074e6` |

## Interface icons

The shell and the Launchpad page draw their interface icons from Iconoir
(MIT, https://iconoir.com), the set the design system mandates for the
interface (`content/brand/icons/icons.md`). The path data is copied exactly as
the shell wireframe draws it (`HumanAndMachine-ai/prototypes-lazurio` 1acd615,
`app/v1/src/Icon.tsx`, `iconoir-react` 7.12.1), at the wireframe's stroke of
1.6, into `src/shell/icons.ts` and the page's inlined symbols. The page's `i-browser` (the right panel's Browser
toggle), which the wireframe does not draw, is Iconoir's `app-window` exactly
as `iconoir-react` 7.12.1 ships it (`AppWindow`). Iconoir's licence is copied
byte-for-byte from the design system at the pinned commit
(`content/brand/icons/LICENSE-iconoir.txt`). The phone tool tiles in
`src/shell/icons.ts` also use Iconoir (MIT, [licence](LICENSE-iconoir.txt)),
with shapes and relief adapted from the Lazurio Chat prototype (e0d2d362).

| File | Source path | SHA-256 |
| --- | --- | --- |
| `LICENSE-iconoir.txt` | `content/brand/icons/LICENSE-iconoir.txt` | `869b60da1ada5b896d1f285c3c24ca193d612e308d1710a77a58f2f572eb4fa2` |

## Svěží palette refresh (2026-10-19)

`tokens.css` was a byte-for-byte copy from `HumanAndMachine-ai/design-system-lazurio`
commit `f3eb7117e81ea52b341a03b0d45a8842a9b81525` (reviewed PR #99). Success, warning and danger
use the approved semantic foreground, background and border values. Other assets
retain the provenance recorded above.

## The clean look (2026-11-17)

`tokens.css` is a byte-for-byte copy from `HumanAndMachine-ai/design-system-lazurio`
commit `51f32033fed379ae6b74abc69121496b4355dcdf` (PR #125). It keeps the Svěží
values and brings the design system's clean look of 2026-10-21, which its owner
decided for the product too: text in Inter (`--lz-font-sans`, served from
`fonts/inter-*.woff2` above), headings in Inter Tight through the new
`--lz-font-heading`, heading weights 600 instead of 700 (`--lz-weight-title`,
`--lz-weight-hero`) and the tracking that goes with them (`--lz-track-*`). The
Launchpad page sets its titles in `--lz-font-heading`; every other change
arrives through the values alone. New names nobody is promised: the deep band
(`--lz-deep-*`), `--lz-radius-lg`, the web's `--lz-size-section` and
`--lz-leading-section`, `--lz-weight-medium` and the steps of the dark scheme
Grafit (`--lz-grafit-*`, 2026-11-08). The file is one `:root` rule as before:
the design system keeps Grafit's roles in its own `tokens-dark.css`, copied
from the same commit for the theme Lazurio's dark appearance (F36's addendum of
2026-11-17 (2)).

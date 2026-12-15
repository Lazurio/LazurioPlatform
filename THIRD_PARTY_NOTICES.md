# Third-party notices

Lazurio Platform's own code is under Elastic License 2.0 ([LICENSE](LICENSE),
[NOTICE](NOTICE)). This file lists the components of other authors that the
repository and its release executables contain, and where their licences are.
They keep their own licences; [docs/licensing.md](docs/licensing.md) explains
the boundaries.

## The Bun runtime in release executables

A release executable is built with `bun build --compile`
([scripts/release-build.ts](scripts/release-build.ts)), so it contains the Bun
runtime of the version in `packageManager` of [package.json](package.json).
Bun itself is MIT-licensed. It statically links JavaScriptCore and WebKit,
which are under LGPL-2, and further libraries under their own licences. Bun
lists them, with the way to rebuild its WebKit, at
<https://bun.com/docs/project/licensing>.

## npm packages

The production dependencies in [package.json](package.json) and everything
they depend on, as installed from [bun.lock](bun.lock). Their full licence
texts are in [THIRD_PARTY_LICENSES.txt](THIRD_PARTY_LICENSES.txt), generated
by [generate-license-file](https://www.npmjs.com/package/generate-license-file).
Development tools (Biome, TypeScript, type definitions, test mocks) are not
shipped and are not listed.

| Package | Version | Licence |
| --- | --- | --- |
| `@gar/promise-retry` | 1.0.3 | MIT |
| `@sigstore/bundle` | 5.0.0 | Apache-2.0 |
| `@sigstore/core` | 4.0.1 | Apache-2.0 |
| `@sigstore/protobuf-specs` | 0.5.2 | Apache-2.0 |
| `@sigstore/tuf` | 5.0.0 | Apache-2.0 |
| `@sigstore/verify` | 4.1.2 | Apache-2.0 |
| `@tufjs/canonical-json` | 2.0.0 | MIT |
| `@tufjs/models` | 5.0.0 | MIT |
| `ajv` | 8.20.0 | MIT |
| `balanced-match` | 4.0.4 | MIT |
| `brace-expansion` | 5.0.9 | MIT |
| `debug` | 4.4.3 | MIT |
| `fast-deep-equal` | 3.1.3 | MIT |
| `fast-uri` | 3.1.8 | BSD-3-Clause |
| `json-schema-traverse` | 1.0.0 | MIT |
| `minimatch` | 10.2.6 | BlueOak-1.0.0 |
| `ms` | 2.1.3 | MIT |
| `require-from-string` | 2.0.2 | MIT |
| `tuf-js` | 6.0.0 | MIT |
| `uqr` | 0.1.3 | MIT |

## Files copied into the repository

| What | Where | Licence |
| --- | --- | --- |
| Inter, Inter Tight and Geist Mono fonts | `src/shell/vendor/fonts/` | SIL Open Font License 1.1, texts beside the fonts |
| Iconoir icons, drawn in the shell and the Launchpad's pages | in `src/` where they are used | MIT, [LICENSE-iconoir.txt](src/shell/vendor/LICENSE-iconoir.txt) |
| T3 Code's theme palettes | `src/theme/vendor/t3code/` | MIT, [LICENSE](src/theme/vendor/t3code/LICENSE) |
| Brand icons of the Integrations catalog and Claude's mark | `src/integrations/catalog.json`, `src/launchpad/index.html` | simple-icons, CC0-1.0 |
| OpenAI's Blossom mark | `src/launchpad/index.html` | OpenAI trademark under its brand guidelines; see [docs/licensing.md](docs/licensing.md#bundled-third-party-assets) |

## Updating this file

When a production dependency changes, regenerate the licence texts from the
repository root after `bun install --frozen-lockfile`:

```sh
npx generate-license-file@4.2.5 --input package.json --output THIRD_PARTY_LICENSES.txt --overwrite --ci --eol lf
```

and update the table above to match. A new copied file gets a row here and in
[docs/licensing.md](docs/licensing.md).

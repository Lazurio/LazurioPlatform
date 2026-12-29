// Builds the Platform's web: its page and the hashed files it loads. Run by
// the same Bun as everything here; Tailwind is compiled as its Vite plugin
// does it, with the same two packages, so the stylesheet T3 Code gave is the
// one these pages get.
import { readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { compile, optimize } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import type { BuildMetafile, BunPlugin } from "bun";
import { webFilesPath } from "../../src/launchpad/web-build";

const root = import.meta.dir;

export type WebBuild = Readonly<{
  /** The page, which names its script and its stylesheet. */
  page: string;
  /** Every other file by its name, which carries a hash of its content. */
  files: Readonly<Record<string, string>>;
}>;

// Tailwind already produces the final CSS. Hand it straight to the browser:
// Bun 1.4.2 cannot parse T3's @supports test for min() in relative oklch().
async function stylesheet(): Promise<string> {
  const base = resolve(root, "src");
  const compiler = await compile(
    await Bun.file(resolve(base, "styles.css")).text(),
    {
      base,
      onDependency: () => {},
    },
  );
  const scanner = new Scanner({
    sources: [{ base, pattern: "**/*", negated: false }, ...compiler.sources],
  });
  return optimize(compiler.build(scanner.scan()), { minify: true }).code;
}

/** The licences of the packages these files carry code of, T3 Code's first:
 * whoever gets the files gets the notices with them. Read from what was
 * really bundled, so the list never falls behind `package.json`. */
async function licenses({ inputs }: BuildMetafile): Promise<string> {
  const packages = new Map<string, string>([
    // The stylesheet's reset, which Tailwind puts in.
    [
      "tailwindcss",
      resolve(Bun.resolveSync("tailwindcss/package.json", root), ".."),
    ],
  ]);
  for (const input of Object.keys(inputs)) {
    const at = input.lastIndexOf("node_modules/") + "node_modules/".length;
    const name = /^(?:@[^/]+\/)?[^/]+/.exec(input.slice(at))?.[0];
    if (at >= "node_modules/".length && name !== undefined)
      packages.set(name, resolve(input.slice(0, at), name));
  }
  const parts = [
    `T3 Code\n\n${await Bun.file(resolve(root, "LICENSE.t3code")).text()}`,
  ];
  for (const name of [...packages.keys()].sort()) {
    const directory = packages.get(name) as string;
    const { version, license } = await Bun.file(
      resolve(directory, "package.json"),
    ).json();
    const file = (await readdir(directory)).find((entry) =>
      /^licen[cs]e(?:\.\w+)?$/i.test(entry),
    );
    if (file === undefined && typeof license !== "string")
      throw new Error(`${name} does not say its licence`);
    const text =
      file === undefined
        ? ""
        : `\n\n${await Bun.file(resolve(directory, file)).text()}`;
    parts.push(`${name} ${version}, ${license}${text}`);
  }
  return `${parts.map((part) => part.trim()).join(`\n\n${"-".repeat(72)}\n\n`)}\n`;
}

/** A picture is part of the script that shows it: every file here is a text. */
const pictures: BunPlugin = {
  name: "pictures",
  setup: (build) => {
    build.onLoad({ filter: /\.webp$/ }, async ({ path }) => {
      const picture = Buffer.from(await Bun.file(path).arrayBuffer());
      return {
        loader: "js",
        contents: `export default "data:image/webp;base64,${picture.toString("base64")}";`,
      };
    });
  },
};

export async function buildWeb(): Promise<WebBuild> {
  const result = await Bun.build({
    entrypoints: [resolve(root, "index.html")],
    target: "browser",
    format: "esm",
    splitting: true,
    minify: true,
    publicPath: webFilesPath,
    naming: {
      entry: "[name].[ext]",
      chunk: "chunk-[hash].[ext]",
      asset: "[name]-[hash].[ext]",
    },
    plugins: [pictures],
    define: { "process.env.NODE_ENV": '"production"' },
    metafile: true,
  });
  let page: string | null = null;
  const files: Record<string, string> = {};
  for (const output of result.outputs) {
    const name = output.path.replace(/^\.?[\\/]/, "");
    if (name === "index.html") page = await output.text();
    else files[name] = await output.text();
  }
  if (page === null || result.metafile === undefined)
    throw new Error("The web app did not build a page");
  const css = await stylesheet();
  const style = `styles-${Bun.hash(css).toString(36)}.css`;
  files[style] = css;
  const notices = await licenses(result.metafile);
  const name = `licenses-${Bun.hash(notices).toString(36)}.txt`;
  files[name] = notices;
  page = page.replace(
    "</head>",
    `  <link rel="stylesheet" href="${webFilesPath}${style}" />\n  <link rel="license" href="${webFilesPath}${name}" />\n  </head>`,
  );
  return { page, files };
}

if (import.meta.main) {
  // `bun build.ts <directory>` writes the files; without one, JSON on stdout
  // for the macro that puts them into the executable.
  const build = await buildWeb();
  const directory = process.argv[2];
  if (directory === undefined)
    await Bun.write(Bun.stdout, JSON.stringify(build));
  else
    for (const [name, text] of [
      ["index.html", build.page],
      ...Object.entries(build.files),
    ] as const)
      await Bun.write(resolve(directory, name), text);
}

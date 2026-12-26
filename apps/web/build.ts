// Builds the Platform's web: its page and the hashed files it loads. Run by
// the same Bun as everything here; Tailwind is compiled as its Vite plugin
// does it, with the same two packages, so the stylesheet T3 Code gave is the
// one these pages get.
import { resolve } from "node:path";
import { compile, optimize } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import type { BunPlugin } from "bun";
import { webFilesPath } from "../../src/launchpad/web-build";

const root = import.meta.dir;

export type WebBuild = Readonly<{
  /** The page, which names its script and its stylesheet. */
  page: string;
  /** Every other file by its name, which carries a hash of its content. */
  files: Readonly<Record<string, string>>;
}>;

const tailwind: BunPlugin = {
  name: "tailwind",
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/]styles\.css$/ }, async ({ path }) => {
      const base = resolve(path, "..");
      const compiler = await compile(await Bun.file(path).text(), {
        base,
        onDependency: () => {},
      });
      const scanner = new Scanner({
        sources: [
          { base, pattern: "**/*", negated: false },
          ...compiler.sources,
        ],
      });
      const { code } = optimize(compiler.build(scanner.scan()), {
        minify: true,
      });
      return { contents: code, loader: "css" };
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
    define: { "process.env.NODE_ENV": '"production"' },
    external: ["/.lazurio/fonts/*"],
    plugins: [tailwind],
  });
  let page: string | null = null;
  const files: Record<string, string> = {};
  for (const output of result.outputs) {
    const name = output.path.replace(/^\.?[\\/]/, "");
    if (name === "index.html") page = await output.text();
    else files[name] = await output.text();
  }
  if (page === null) throw new Error("The web app did not build a page");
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

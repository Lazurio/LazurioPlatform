/** How the product is compiled, besides its entry, target, identity and output:
 * the same for a release, a development candidate, the update qualification and
 * the compiled product the tests run, so what is qualified is what is shipped.
 *
 * `--bytecode` embeds the parsed program beside its source, so a command does
 * not parse the whole product at every start. The program uses top-level await,
 * which bytecode supports only as `--format=esm`.
 */
export const bytecodeFlags = ["--bytecode", "--format=esm"] as const;
export const productCompileFlags = [
  "--compile",
  // Leave out the unused Bun command line without changing the product runtime.
  "--trim",
  ...bytecodeFlags,
  // The product never loads a `.env` or `bunfig.toml` of the directory it runs in.
  "--no-compile-autoload-dotenv",
  "--no-compile-autoload-bunfig",
] as const;

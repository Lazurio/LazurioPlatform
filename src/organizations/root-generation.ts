/** The generation of an Organization root, decided in this one place
 * (LZD-0101): a root is GEN4 when its `root_repository.locator` ends in
 * `_GEN4`. So is a manifest of kind template, which the standard of a GEN4
 * root refuses. Every other root is GEN3 and keeps the
 * behaviour it had. The distinction is removed, with everything it selects
 * for GEN3, once the last Organization is converted. */
export type RootGeneration = "gen3" | "gen4";

const field = (input: unknown, key: string): unknown =>
  input !== null && typeof input === "object" && !Array.isArray(input)
    ? (input as Readonly<Record<string, unknown>>)[key]
    : undefined;

/** From `lazurio.organization.json` as written, valid or not. A document
 * that says nothing of its root is GEN3. */
export function rootGeneration(canonical: unknown): RootGeneration {
  const locator = field(field(canonical, "root_repository"), "locator");
  return field(canonical, "kind") === "template" ||
    (typeof locator === "string" && locator.endsWith("_GEN4"))
    ? "gen4"
    : "gen3";
}

/** From a root's documents as observed; null where nothing says it. Only a
 * GEN3 root has `company.gen3.json`, so it tells where the manifest cannot be
 * read. */
export function observedRootGeneration(
  documents: Readonly<{
    canonical: Readonly<{ kind: string; value?: unknown }>;
    legacy: Readonly<{ kind: string }>;
  }>,
): RootGeneration | null {
  if (documents.canonical.kind === "present")
    return rootGeneration(documents.canonical.value);
  return documents.legacy.kind === "missing" ? null : "gen3";
}

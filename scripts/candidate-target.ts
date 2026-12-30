import { artifactTargets } from "./artifact-identity";

export function candidateTarget(
  requested: string | undefined,
  platform: string,
  arch: string,
) {
  const native = `${platform}-${arch}`;
  const target = requested ?? native;
  if (!(artifactTargets as readonly string[]).includes(target))
    throw new Error("Unsupported candidate build target");
  return Object.freeze({
    target,
    bunTarget: requested ? `bun-${target}` : null,
    filename: "lazurio",
  });
}

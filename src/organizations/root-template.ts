import { substitute, templateTargetPath } from "../modules/scaffold";
import agents from "./root-template/AGENTS.md.tmpl" with { type: "text" };
import claude from "./root-template/CLAUDE.md.tmpl" with { type: "text" };
import editorconfig from "./root-template/dot-editorconfig.tmpl" with {
  type: "text",
};
import gitattributes from "./root-template/dot-gitattributes.tmpl" with {
  type: "text",
};
import codeowners from "./root-template/dot-github/CODEOWNERS.tmpl" with {
  type: "text",
};
import check from "./root-template/dot-github/workflows/check.yml.tmpl" with {
  type: "text",
};
import gitignore from "./root-template/dot-gitignore.tmpl" with {
  type: "text",
};
import readme from "./root-template/README.md.tmpl" with { type: "text" };

// The root of a new Organization (docs/organization-root-standard.md "The
// template", decision 0251): texts named and filled in like the templates of
// a Module (`src/modules/templates/README.md`). Used once. Its two manifests
// are data, so founding-plan.ts writes them.

const texts = {
  "AGENTS.md.tmpl": agents,
  "CLAUDE.md.tmpl": claude,
  "README.md.tmpl": readme,
  "dot-editorconfig.tmpl": editorconfig,
  "dot-gitattributes.tmpl": gitattributes,
  "dot-github/CODEOWNERS.tmpl": codeowners,
  "dot-github/workflows/check.yml.tmpl": check,
  "dot-gitignore.tmpl": gitignore,
};

/** The files of the root besides its manifests, by their paths in it. */
export const rootTexts = (
  values: Readonly<Record<"name" | "login" | "team" | "steward", string>>,
): [path: string, content: string][] =>
  Object.entries(texts).map(([path, text]) => [
    templateTargetPath(path),
    substitute(text, values, path),
  ]);

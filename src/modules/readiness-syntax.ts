import ts from "typescript";

type Use = "display" | "runtime" | "unknown";

function isTextAssignment(node: ts.Node): boolean {
  const parent = node.parent;
  if (
    !ts.isBinaryExpression(parent) ||
    parent.right !== node ||
    parent.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
    !ts.isExpressionStatement(parent.parent) ||
    !ts.isPropertyAccessExpression(parent.left)
  )
    return false;
  const { expression, name } = parent.left;
  if (name.text === "title")
    return ts.isIdentifier(expression) && expression.text === "document";
  return name.text === "textContent" || name.text === "innerText";
}

/** Only a direct text assignment or a literal list joined into one.
 * An alias, export, argument, mutation or any second use needs evidence. */
function useOf(node: ts.Node, references: Map<string, ts.Identifier[]>): Use {
  if (isTextAssignment(node)) return "display";
  if (ts.isJsxText(node) && ts.isJsxElement(node.parent)) {
    const tag = node.parent.openingElement.tagName;
    if (
      ts.isIdentifier(tag) &&
      /^[a-z]+$/.test(tag.text) &&
      !/^(?:script|style)$/.test(tag.text)
    )
      return "display";
  }
  if (ts.isArrayLiteralExpression(node.parent)) node = node.parent;
  const decl = node.parent;
  if (
    ts.isVariableDeclaration(decl) &&
    decl.initializer === node &&
    ts.isIdentifier(decl.name) &&
    ts.isVariableDeclarationList(decl.parent) &&
    decl.parent.flags & ts.NodeFlags.Const &&
    ts.isVariableStatement(decl.parent.parent) &&
    !decl.parent.parent.modifiers?.length
  ) {
    const uses = (references.get(decl.name.text) ?? []).filter(
      (ref) => ref !== decl.name,
    );
    const allText =
      uses.length > 0 &&
      uses.every((ref) => {
        if (!ts.isArrayLiteralExpression(node)) return isTextAssignment(ref);
        const access = ref.parent;
        return (
          ts.isPropertyAccessExpression(access) &&
          access.expression === ref &&
          access.name.text === "join" &&
          ts.isCallExpression(access.parent) &&
          access.parent.expression === access &&
          isTextAssignment(access.parent)
        );
      });
    if (allText) return "display";
    if (uses.some(inRuntimeCall)) return "runtime";
  }
  return inRuntimeCall(node) ? "runtime" : "unknown";
}

function inRuntimeCall(node: ts.Node): boolean {
  for (
    let parent = node.parent;
    parent && !ts.isStatement(parent);
    parent = parent.parent
  ) {
    if (ts.isTaggedTemplateExpression(parent)) return true;
    if (ts.isCallExpression(parent) || ts.isNewExpression(parent)) {
      const callee = parent.expression;
      // A receiver such as labels in labels.join() is not a path argument.
      if (ts.isPropertyAccessExpression(callee) && callee.expression === node)
        continue;
      const name = ts.isPropertyAccessExpression(callee)
        ? callee.name.text
        : ts.isIdentifier(callee)
          ? callee.text
          : "";
      if (
        /^(?:exec(?:File)?(?:Sync)?|spawn(?:Sync)?|fetch|WebSocket|connect|request|readFile(?:Sync)?|writeFile(?:Sync)?|file|open|join|resolve|homedir)$/.test(
          name,
        )
      )
        return true;
    }
  }
  return false;
}

export function inspectSyntax(
  path: string,
  source: string,
  markers: ReadonlyArray<readonly [string, RegExp]>,
) {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const imports = new Set<string>();
  const dependencies = new Map<string, number>();
  const unknown = new Set<string>();
  const line = (pos: number) =>
    file.getLineAndCharacterOfPosition(pos).line + 1;
  // createSourceFile recovers a partial tree after a syntax error.
  const diagnostics = (
    file as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] }
  ).parseDiagnostics;
  if (diagnostics.length)
    unknown.add(
      `cannot parse source at line ${line(diagnostics[0]?.start ?? 0)}`,
    );
  const hits = markers
    .flatMap(([kind, re]) =>
      [...source.matchAll(new RegExp(re.source, "g"))].map((m) => ({
        kind,
        pos: m.index,
      })),
    )
    .sort((a, b) => a.pos - b.pos);
  const references = new Map<string, ts.Identifier[]>();
  const literals = new Map<number, ts.Node>();
  const comments = new Set<number>();
  let cursor = 0;
  function collect(node: ts.Node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier))
        imports.add(node.moduleSpecifier.text);
    } else if (
      ts.isExternalModuleReference(node) ||
      (ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) &&
            node.expression.text === "require")))
    ) {
      const arg = ts.isExternalModuleReference(node)
        ? node.expression
        : node.arguments[0];
      if (arg && ts.isStringLiteralLike(arg)) imports.add(arg.text);
      else
        unknown.add(`unresolved import at line ${line(node.getStart(file))}`);
    }
    if (hits.length) {
      if (ts.isIdentifier(node)) {
        const refs = references.get(node.text);
        if (refs) refs.push(node);
        else references.set(node.text, [node]);
      }
      if (node.kind <= ts.SyntaxKind.LastToken) {
        const start = node.getStart(file);
        while (cursor < hits.length) {
          const hit = hits[cursor];
          if (!hit || hit.pos >= node.end) break;
          if (hit.pos >= node.pos && hit.pos < start) comments.add(hit.pos);
          else if (
            hit.pos >= start &&
            (ts.isStringLiteralLike(node) ||
              ts.isTemplateLiteralToken(node) ||
              ts.isJsxText(node))
          )
            literals.set(hit.pos, node);
          cursor++;
        }
      }
    }
    // Include punctuation and keywords when locating a marker in trivia.
    // forEachChild alone skips e.g. the const token after a leading comment.
    if (hits.length) {
      for (const child of node.getChildren(file))
        if (!ts.isJSDoc(child)) collect(child);
    } else ts.forEachChild(node, collect);
  }
  collect(file);
  for (const { kind, pos } of hits) {
    if (comments.has(pos)) continue;
    const value = literals.get(pos);
    const use = value ? useOf(value, references) : "runtime";
    if (use === "runtime")
      dependencies.set(kind, dependencies.get(kind) ?? line(pos));
    if (use === "unknown")
      unknown.add(`cannot determine how ${kind} is used at line ${line(pos)}`);
  }
  return { imports, dependencies, unknown };
}

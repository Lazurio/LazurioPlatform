import ts from "typescript";
import {
  type Catalog,
  constant,
  inRuntimeCall,
  type inspectSyntax,
  isTextAssignment,
} from "./readiness-syntax";

type Scan = ReturnType<typeof inspectSyntax>;
type Reader = { site: ts.Node; scan: Scan };

function at(node: ts.Node) {
  const file = node.getSourceFile();
  return `${file.fileName}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
}

function display(node: ts.Node, scan: Scan, reads: Set<string>) {
  const parent = node.parent;
  if (ts.isJsxExpression(parent)) {
    const target = parent.parent;
    const tag = ts.isJsxElement(target)
      ? target.openingElement.tagName
      : ts.isJsxAttribute(target) && target.name.getText() === "aria-label"
        ? target.parent.parent.tagName
        : undefined;
    return (
      tag &&
      ts.isIdentifier(tag) &&
      /^[a-z]+$/.test(tag.text) &&
      !/^(script|style)$/.test(tag.text)
    );
  }
  if (
    !ts.isBinaryExpression(parent) ||
    parent.right !== node ||
    parent.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
    !ts.isExpressionStatement(parent.parent) ||
    !ts.isPropertyAccessExpression(parent.left)
  )
    return false;
  const { name, expression } = parent.left;
  const root =
    ts.isPropertyAccessExpression(expression) && expression.name.text === "body"
      ? expression.expression
      : expression;
  if (
    !ts.isIdentifier(root) ||
    root.text !== "document" ||
    !scan.isGlobal(root)
  )
    return false;
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind !== ts.SyntaxKind.QuestionQuestionToken
  )
    return name.text === "hidden" && !reads.has(parent.left.getText());
  return isTextAssignment(node, reads);
}

// Only a direct field test may select the row. A callback with statements,
// extra parameters or another destination needs independent evidence.
function localFind(call: ts.CallExpression) {
  const fn = call.arguments[0];
  if (
    call.arguments.length !== 1 ||
    !fn ||
    !ts.isArrowFunction(fn) ||
    fn.parameters.length !== 1 ||
    fn.modifiers
  )
    return false;
  const param = fn.parameters[0];
  if (
    !param ||
    !ts.isIdentifier(param.name) ||
    param.initializer ||
    param.dotDotDotToken
  )
    return false;
  const body = fn.body;
  const test =
    ts.isBinaryExpression(body) &&
    body.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
    (ts.isStringLiteralLike(body.right) || ts.isIdentifier(body.right))
      ? body.left
      : body;
  return ts.isPropertyAccessExpression(test) &&
    ts.isIdentifier(test.expression) &&
    test.expression.text === param.name.text
    ? test.name.text
    : undefined;
}

// Index the import edges already resolved by the Git reader. A second
// importer can invalidate a display proof, even if it is visited last.
export function catalogReader() {
  const readers = new Map<string, Reader[]>();
  const sources = new Map<string, Scan>();
  const reads = new Set<string>();
  function add(path: string, scan: Scan) {
    if (scan.catalogs.size) sources.set(path, scan);
    for (const key of scan.reads) reads.add(key);
  }

  function connect(target: string, scan: Scan, specifier: string) {
    const list = readers.get(target) ?? [];
    for (const site of scan.importSites.get(specifier) ?? [])
      list.push({ site, scan });
    readers.set(target, list);
  }

  function finish(locations: Map<string, string>, unknown: Set<string>) {
    for (const [path, scan] of sources) {
      for (const [array, catalog] of scan.catalogs) {
        try {
          inspect(
            array,
            catalog,
            scan,
            readers.get(path) ?? [],
            reads,
            locations,
            unknown,
          );
        } catch {
          unknown.add(`${path} (cannot verify catalog uses)`);
        }
      }
    }
  }
  return { add, connect, finish };
}

function inspect(
  array: ts.ArrayLiteralExpression,
  catalog: Catalog,
  scan: Scan,
  readers: Reader[],
  reads: Set<string>,
  locations: Map<string, string>,
  unknown: Set<string>,
) {
  const { name, fields } = catalog;
  const kinds = [
    ...new Set([...fields.values()].flatMap((field) => [...field.all])),
  ].join(", ");
  let seen = false;
  function stop(site: ts.Node, reason: string) {
    unknown.add(`${at(array)} (${kinds}: ${reason} at ${at(site)})`);
  }
  function row(node: ts.Node, source: Scan, item?: ts.Expression) {
    const field = node.parent;
    if (!ts.isPropertyAccessExpression(field) || field.expression !== node)
      return stop(node, "cannot trace the selected row");
    let value: ts.Node = field;
    const parent = field.parent;
    if (
      ts.isBinaryExpression(parent) &&
      parent.left === field &&
      ts.isStringLiteralLike(parent.right) &&
      [
        ts.SyntaxKind.QuestionQuestionToken,
        ts.SyntaxKind.EqualsEqualsEqualsToken,
        ts.SyntaxKind.ExclamationEqualsEqualsToken,
      ].includes(parent.operatorToken.kind)
    )
      value = parent;
    const origins = fields.get(field.name.text);
    const markers =
      item === undefined
        ? [...(origins?.all ?? [])]
        : (origins?.rows.get(item) ?? []);
    if (display(value, source, reads)) {
      seen ||= markers.length > 0;
      return;
    }
    if (markers.length && inRuntimeCall(field)) {
      for (const kind of markers)
        if (!locations.has(kind)) locations.set(kind, at(field));
      seen = true;
      if (ts.isCallExpression(parent) || ts.isNewExpression(parent)) return;
    }
    stop(field, "cannot prove local use of this field");
  }
  function visit(binding: ts.Identifier, source: Scan) {
    const refs = source.referencesTo(binding);
    if (!refs.complete) stop(binding, "ambiguous catalog binding");
    for (const ref of refs.uses) {
      const access = ref.parent;
      if (
        ts.isElementAccessExpression(access) &&
        access.expression === ref &&
        ts.isNumericLiteral(access.argumentExpression)
      ) {
        const index = Number(access.argumentExpression.text);
        if (!array.elements[index]) stop(access, "row outside the catalog");
        else row(access, source, array.elements[index]);
        continue;
      }
      const call = access.parent;
      const key =
        ts.isPropertyAccessExpression(access) &&
        access.expression === ref &&
        access.name.text === "find" &&
        ts.isCallExpression(call) &&
        call.expression === access &&
        localFind(call);
      if (!key) {
        stop(ref, "cannot trace this catalog use");
        continue;
      }
      seen ||= fields.has(key);
      const decl = constant(call);
      if (decl && !decl.statement.modifiers) {
        const selected = source.referencesTo(decl.name);
        if (!selected.complete || !selected.uses.length)
          stop(decl.name, "cannot trace the selection");
        for (const use of selected.uses) row(use, source);
      } else row(call, source);
    }
  }
  visit(name, scan);
  for (const reader of readers) {
    const site = reader.site;
    const bindings = ts.isImportDeclaration(site)
      ? site.importClause?.namedBindings
      : undefined;
    if (!bindings || !ts.isNamedImports(bindings)) {
      stop(site, "cannot trace this import");
      continue;
    }
    for (const item of bindings.elements)
      if ((item.propertyName ?? item.name).text === name.text)
        visit(item.name, reader.scan);
  }
  if (!seen) stop(array, "no proven reader for the marked fields");
}

import { isBuiltin } from "node:module";
import ts from "typescript";
import {
  type Catalog,
  constant,
  displayKey,
  type inspectSyntax,
  isTextAssignment,
  runtimeCallee,
  sourceLine,
} from "./readiness-syntax";

type Scan = ReturnType<typeof inspectSyntax>;
type Reader = { site: ts.Node; scan: Scan };

function at(node: ts.Node) {
  const file = node.getSourceFile();
  const { character } = file.getLineAndCharacterOfPosition(node.getStart());
  return `${file.fileName}:${sourceLine(file, node.getStart())}:${character + 1}`;
}

function documentRoot(node: ts.Node, scan: Scan) {
  return (
    ts.isIdentifier(node) && node.text === "document" && scan.isGlobal(node)
  );
}

function toggle(node: ts.Node) {
  if (!ts.isPropertyAccessExpression(node) || node.name.text !== "classList")
    return;
  const method = node.parent;
  if (!ts.isPropertyAccessExpression(method) || method.name.text !== "toggle")
    return;
  const call = method.parent;
  if (
    ts.isCallExpression(call) &&
    call.expression === method &&
    ts.isExpressionStatement(call.parent) &&
    call.arguments.length === 2 &&
    call.arguments[0] &&
    ts.isStringLiteralLike(call.arguments[0])
  )
    return call;
}

// A property named "hidden" on an arbitrary object is not proof of a DOM
// update. Only accept a locally created element with no escaping references.
function localElement(node: ts.Node, scan: Scan) {
  if (!ts.isIdentifier(node)) return false;
  const init = scan.initializer(node);
  if (
    !init ||
    !ts.isCallExpression(init) ||
    !ts.isPropertyAccessExpression(init.expression) ||
    init.expression.name.text !== "createElement" ||
    !documentRoot(init.expression.expression, scan) ||
    init.arguments.length !== 1 ||
    !init.arguments[0] ||
    !ts.isStringLiteralLike(init.arguments[0]) ||
    !/^[a-z]+$/.test(init.arguments[0].text) ||
    /^(script|style)$/.test(init.arguments[0].text)
  )
    return false;
  const decl = constant(init);
  if (!decl || decl.statement.modifiers) return false;
  const refs = scan.referencesTo(decl.name);
  return (
    refs.complete &&
    refs.uses.every((ref) => {
      const access = ref.parent;
      if (
        ts.isCallExpression(access) &&
        ts.isPropertyAccessExpression(access.expression)
      ) {
        const body = access.expression.expression;
        return (
          access.expression.name.text === "append" &&
          ts.isPropertyAccessExpression(body) &&
          body.name.text === "body" &&
          documentRoot(body.expression, scan)
        );
      }
      if (!ts.isPropertyAccessExpression(access) || access.expression !== ref)
        return false;
      if (toggle(access)) return true;
      const write = access.parent;
      return (
        /^(hidden|textContent|innerText|onclick)$/.test(access.name.text) &&
        ts.isBinaryExpression(write) &&
        write.left === access &&
        write.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isExpressionStatement(write.parent)
      );
    })
  );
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
  const comparison =
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind !== ts.SyntaxKind.QuestionQuestionToken;
  if (
    comparison &&
    ts.isCallExpression(parent) &&
    parent.arguments[1] === node &&
    ts.isPropertyAccessExpression(parent.expression)
  ) {
    const list = parent.expression.expression;
    return (
      ts.isPropertyAccessExpression(list) &&
      toggle(list) === parent &&
      localElement(list.expression, scan)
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
  const body =
    ts.isPropertyAccessExpression(expression) &&
    expression.name.text === "body" &&
    documentRoot(expression.expression, scan);
  if (
    !body &&
    !documentRoot(expression, scan) &&
    !localElement(expression, scan)
  )
    return false;
  if (comparison)
    return name.text === "hidden" && !reads.has(displayKey(parent.left));
  return isTextAssignment(node, reads);
}

function localString(node: ts.Expression, scan: Scan) {
  const value = ts.isIdentifier(node) ? scan.initializer(node) : node;
  return value && ts.isStringLiteralLike(value) ? value : undefined;
}

// Only a direct field test may select the row. A callback with statements,
// extra parameters or another destination needs independent evidence.
function selection(call: ts.CallExpression, scan: Scan) {
  const fn = call.arguments[0];
  if (
    call.arguments.length !== 1 ||
    !fn ||
    !ts.isArrowFunction(fn) ||
    fn.parameters.length !== 1 ||
    fn.modifiers
  )
    return;
  const param = fn.parameters[0];
  if (
    !param ||
    !ts.isIdentifier(param.name) ||
    param.initializer ||
    param.dotDotDotToken
  )
    return;
  let test = fn.body;
  let key: string | undefined;
  if (
    ts.isBinaryExpression(test) &&
    test.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
  ) {
    const value = localString(test.right, scan);
    if (!value) return;
    key = value.text;
    test = test.left;
  }
  if (
    ts.isPropertyAccessExpression(test) &&
    ts.isIdentifier(test.expression) &&
    test.expression.text === param.name.text
  )
    return { field: test.name.text, key };
}

// Inspect only the immediate argument. An enclosing operation cannot tell
// us what an intervening function does with the value it receives.
function directCall(node: ts.Expression, source: Scan) {
  while (ts.isParenthesizedExpression(node.parent)) node = node.parent;
  const array = node.parent;
  if (
    ts.isArrayLiteralExpression(array) &&
    array.elements[0] === node &&
    ts.isCallExpression(array.parent) &&
    ts.isPropertyAccessExpression(array.parent.expression) &&
    /^(spawn|spawnSync)$/.test(array.parent.expression.name.text)
  )
    node = array;
  const parent = node.parent;
  if (
    (ts.isCallExpression(parent) || ts.isNewExpression(parent)) &&
    parent.arguments?.[0] === node &&
    runtimeCallee(parent.expression)
  ) {
    const callee = parent.expression;
    // A local helper may have the same name as a runtime operation.
    // Only the runtime itself or a built-in import establishes that identity.
    const receiver = ts.isPropertyAccessExpression(callee)
      ? callee.expression
      : callee;
    if (!ts.isIdentifier(receiver)) return;
    if (source.isGlobal(receiver)) {
      if (
        receiver === callee ||
        /^(Bun|window|globalThis)$/.test(receiver.text)
      )
        return parent;
      return;
    }
    const binding = source.declaration(receiver);
    if (!binding) return;
    let clause: ts.ImportClause | undefined;
    if (receiver === callee) {
      if (
        ts.isImportSpecifier(binding) &&
        !binding.isTypeOnly &&
        !binding.propertyName
      )
        clause = binding.parent.parent;
    } else if (ts.isNamespaceImport(binding)) clause = binding.parent;
    else if (ts.isImportClause(binding)) clause = binding;
    if (!clause || clause.isTypeOnly) return;
    const spec = clause.parent.moduleSpecifier;
    if (ts.isStringLiteralLike(spec) && isBuiltin(spec.text)) return parent;
  }
}

type Helper = (
  callee: ts.Identifier,
  source: Scan,
) => { operation: ts.Node | undefined; read: ts.Node } | undefined;

// Index the import edges already resolved by the Git reader. A second
// importer can invalidate a display proof, even if it is visited last.
export function catalogReader() {
  const readers = new Map<string, Reader[]>();
  const sources = new Map<string, Scan>();
  const targets = new Map<ts.Node, string>();
  // One named function, one plain parameter, one direct operation.
  const forwarded: Helper = (callee, source) => {
    let decl = source.declaration(callee);
    if (decl && ts.isImportSpecifier(decl)) {
      if (decl.isTypeOnly || decl.parent.parent.isTypeOnly) return;
      const target = targets.get(decl.parent.parent.parent);
      const imported = target && sources.get(target);
      if (!imported) return;
      const name = (decl.propertyName ?? decl.name).text;
      const matches = imported.file.statements.filter(
        (s) =>
          ts.isFunctionDeclaration(s) &&
          s.name?.text === name &&
          s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) &&
          !s.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword),
      );
      if (
        matches.length !== 1 ||
        !matches[0] ||
        !ts.isFunctionDeclaration(matches[0])
      )
        return;
      decl = matches[0];
      source = imported;
    }
    if (
      !decl ||
      !ts.isFunctionDeclaration(decl) ||
      !decl.name ||
      source.declaration(decl.name) !== decl ||
      decl.asteriskToken ||
      decl.parameters.length !== 1 ||
      decl.body?.statements.length !== 1
    )
      return;
    const param = decl.parameters[0];
    const stmt = decl.body.statements[0];
    if (
      !param ||
      !ts.isIdentifier(param.name) ||
      param.initializer ||
      param.dotDotDotToken ||
      !stmt ||
      !(ts.isReturnStatement(stmt) || ts.isExpressionStatement(stmt))
    )
      return;
    const refs = source.referencesTo(param.name);
    const ref = refs.uses[0];
    if (!refs.complete || refs.uses.length !== 1 || !ref) return;
    const op = directCall(ref, source);
    return { read: ref, operation: op === stmt.expression ? op : undefined };
  };
  const reads = new Set<string>();
  const captures = new Map<string, ts.Node>();
  function add(path: string, scan: Scan) {
    sources.set(path, scan);
    for (const key of scan.reads) reads.add(key);
    for (const [key, site] of scan.captures) captures.set(key, site);
  }

  function connect(target: string, scan: Scan, specifier: string) {
    const list = readers.get(target) ?? [];
    for (const site of scan.importSites.get(specifier) ?? []) {
      targets.set(site, target);
      list.push({ site, scan });
    }
    readers.set(target, list);
  }

  function constantIn(scan: Scan, name: string, exported: boolean) {
    const matches = scan.file.statements.flatMap((s) =>
      ts.isVariableStatement(s) &&
      s.declarationList.flags & ts.NodeFlags.Const &&
      (!exported ||
        s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
        ? s.declarationList.declarations.filter(
            (d) => ts.isIdentifier(d.name) && d.name.text === name,
          )
        : [],
    );
    const value = matches.length === 1 && matches[0]?.initializer;
    if (value) return { value, scan };
  }

  /** The value of a constant another file of the Module exports. */
  function importedConstant(name: ts.ImportSpecifier) {
    if (name.isTypeOnly || name.parent.parent.isTypeOnly) return;
    const target = targets.get(name.parent.parent.parent);
    const scan = target && sources.get(target);
    if (!scan) return;
    return constantIn(scan, (name.propertyName ?? name.name).text, true);
  }

  /** The value of a constant an Astro template can name: declared at the top
   * of its frontmatter or imported there. */
  function pageConstant(frontmatter: Scan, name: string) {
    for (const s of frontmatter.file.statements) {
      const bindings =
        ts.isImportDeclaration(s) && s.importClause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings))
        for (const item of bindings.elements)
          if (item.name.text === name) return importedConstant(item);
    }
    return constantIn(frontmatter, name, false);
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
            captures,
            forwarded,
            locations,
            unknown,
          );
        } catch {
          unknown.add(`${path} (cannot verify catalog uses)`);
        }
      }
    }
  }
  return { add, connect, importedConstant, pageConstant, finish };
}

function inspect(
  array: ts.ArrayLiteralExpression,
  catalog: Catalog,
  scan: Scan,
  readers: Reader[],
  reads: Set<string>,
  captures: Map<string, ts.Node>,
  forwarded: Helper,
  locations: Map<string, string>,
  unknown: Set<string>,
) {
  const { name, rows, markers } = catalog;
  const unread = new Set(markers.keys());
  function stop(site: ts.Node, reason: string, origin?: ts.Expression) {
    const start = origin && markers.has(origin) ? origin : array;
    const kinds = origin && markers.get(origin);
    unknown.add(
      `${at(start)} (${kinds ? kinds.join(", ") + ": " : ""}${reason} at ${at(site)})`,
    );
  }
  type Row = Catalog["rows"][number];
  function row(node: ts.Node, source: Scan, item: Row | undefined) {
    if (!item) return stop(node, "no matching catalog row");
    const field = node.parent;
    if (!ts.isPropertyAccessExpression(field) || field.expression !== node)
      return stop(node, "cannot trace the selected row");
    const origin = item.get(field.name.text);
    if (!origin) return stop(field, "field missing from selected row");
    unread.delete(origin);
    let value: ts.Node = field;
    const parent = field.parent;
    if (
      ts.isBinaryExpression(parent) &&
      parent.left === field &&
      (parent.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
        ? ts.isStringLiteralLike(parent.right)
        : (parent.operatorToken.kind ===
            ts.SyntaxKind.EqualsEqualsEqualsToken ||
            parent.operatorToken.kind ===
              ts.SyntaxKind.ExclamationEqualsEqualsToken) &&
          localString(parent.right, source))
    )
      value = parent;
    if (display(value, source, reads)) {
      // Check the property and its owners, including document for a write
      // to document.body. A copied owner can expose any of its properties.
      if (ts.isBinaryExpression(value.parent)) {
        let target: ts.Expression = value.parent.left;
        while (true) {
          const site = captures.get(displayKey(target));
          if (site)
            return stop(
              site,
              "cannot trace further use of the display object",
              origin,
            );
          if (!ts.isPropertyAccessExpression(target)) break;
          target = target.expression;
        }
      }
      return;
    }
    const kinds = markers.get(origin);
    let op: ts.Node | undefined = directCall(field, source);
    if (
      !op &&
      ts.isCallExpression(parent) &&
      parent.arguments.length === 1 &&
      parent.arguments[0] === field &&
      ts.isIdentifier(parent.expression)
    ) {
      const helper = forwarded(parent.expression, source);
      if (helper && !helper.operation)
        return stop(
          helper.read,
          `cannot trace helper argument from ${at(field)}`,
          origin,
        );
      op = helper?.operation;
    }
    if (op && kinds) {
      for (const kind of kinds)
        if (!locations.has(kind)) locations.set(kind, at(op));
    } else stop(field, "cannot prove local use of this field", origin);
  }
  function selectionUses(node: ts.Node, source: Scan) {
    const decl = constant(node);
    const refs =
      decl && !decl.statement.modifiers
        ? source.referencesTo(decl.name)
        : { complete: true, uses: [node] };
    if (!refs.complete || !refs.uses.length)
      stop(node, "cannot trace the selection");
    return refs.uses;
  }
  function selected(node: ts.Node, source: Scan, item?: Row) {
    for (const ref of selectionUses(node, source)) row(ref, source, item);
  }
  function filtered(node: ts.Node, source: Scan, items: Row[]) {
    for (const ref of selectionUses(node, source)) {
      const access = ref.parent;
      if (
        !ts.isElementAccessExpression(access) ||
        access.expression !== ref ||
        !ts.isNumericLiteral(access.argumentExpression)
      ) {
        stop(ref, "cannot trace filtered rows");
        continue;
      }
      selected(access, source, items[Number(access.argumentExpression.text)]);
    }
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
        const item = rows[Number(access.argumentExpression.text)];
        selected(access, source, item);
        continue;
      }
      const call = access.parent;
      const test =
        ts.isPropertyAccessExpression(access) &&
        access.expression === ref &&
        (access.name.text === "find" || access.name.text === "filter") &&
        ts.isCallExpression(call) &&
        call.expression === access &&
        selection(call, source);
      if (!test) {
        stop(ref, "cannot trace this catalog use");
        continue;
      }
      const list = access.name.text === "filter";
      const items: Row[] = [];
      for (const item of rows) {
        const value = item.get(test.field);
        if (!value) {
          stop(access, "missing selection field");
          break;
        }
        unread.delete(value);
        if (
          test.key !== undefined
            ? ts.isStringLiteralLike(value) && value.text === test.key
            : value.kind === ts.SyntaxKind.TrueKeyword
        ) {
          items.push(item);
          if (!list) break;
        } else if (
          test.key === undefined &&
          value.kind !== ts.SyntaxKind.FalseKeyword
        ) {
          stop(access, "selection is not a literal boolean", value);
          break;
        }
      }
      if (list) filtered(call, source, items);
      else selected(call, source, items[0]);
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
  for (const origin of unread)
    unknown.add(
      `${at(origin)} (${markers.get(origin)?.join(", ")}: no proven reader for this value)`,
    );
}

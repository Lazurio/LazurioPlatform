import ts from "typescript";

type Use = "display" | "runtime" | "unknown";

function propertyName(
  access: ts.PropertyAccessExpression | ts.ElementAccessExpression,
) {
  if (ts.isPropertyAccessExpression(access)) return access.name.text;
  let key = access.argumentExpression;
  while (ts.isParenthesizedExpression(key)) key = key.expression;
  return ts.isStringLiteralLike(key) ? key.text : undefined;
}

export function isRegExp(
  value: ts.Expression,
  isGlobal: (name: ts.Identifier) => boolean,
) {
  return (
    ts.isRegularExpressionLiteral(value) ||
    (ts.isNewExpression(value) &&
      ts.isIdentifier(value.expression) &&
      value.expression.text === "RegExp" &&
      isGlobal(value.expression))
  );
}

function wrapsExpression(node: ts.Node) {
  return (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isNonNullExpression(node)
  );
}

// A read can observe the same property through grouping, optional access
// or a literal subscript. Compare the same sequence of names on both sides.
export function displayKey(node: ts.Expression, field?: string): string {
  const parts = field === undefined ? [] : [field];
  while (true) {
    if (wrapsExpression(node)) node = node.expression;
    else if (
      ts.isPropertyAccessExpression(node) ||
      ts.isElementAccessExpression(node)
    ) {
      const field = propertyName(node);
      if (field === undefined) break;
      parts.push(field);
      node = node.expression;
    } else break;
  }
  parts.push(ts.isIdentifier(node) ? node.text : node.getText());
  return JSON.stringify(parts);
}

export function isTextAssignment(
  node: ts.Node,
  reads: ReadonlySet<string>,
): boolean {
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
  if (reads.has(displayKey(parent.left))) return false;
  if (name.text === "title")
    return ts.isIdentifier(expression) && expression.text === "document";
  return name.text === "textContent" || name.text === "innerText";
}

function joinsIntoText(node: ts.Node, reads: ReadonlySet<string>): boolean {
  const access = node.parent;
  return (
    ts.isPropertyAccessExpression(access) &&
    access.expression === node &&
    access.name.text === "join" &&
    ts.isCallExpression(access.parent) &&
    access.parent.expression === access &&
    isTextAssignment(access.parent, reads)
  );
}

export function constant(node: ts.Node) {
  const decl = node.parent;
  if (
    ts.isVariableDeclaration(decl) &&
    decl.initializer === node &&
    ts.isIdentifier(decl.name) &&
    ts.isVariableDeclarationList(decl.parent) &&
    decl.parent.flags & ts.NodeFlags.Const &&
    ts.isVariableStatement(decl.parent.parent)
  )
    return { name: decl.name, statement: decl.parent.parent };
}

// No spreads, getters, computed keys or calls that could change the rows.
export type Catalog = {
  name: ts.Identifier;
  rows: Map<string, ts.Expression>[];
  markers: Map<ts.Expression, string[]>;
};

function plainCatalog(
  array: ts.ArrayLiteralExpression,
  markers: ReadonlyArray<readonly [string, RegExp]>,
): Catalog | undefined {
  const init = ts.isAsExpression(array.parent) ? array.parent : array;
  const decl = constant(init);
  if (
    !decl ||
    !ts.isSourceFile(decl.statement.parent) ||
    !decl.statement.modifiers?.some(
      (m) => m.kind === ts.SyntaxKind.ExportKeyword,
    )
  )
    return;
  const rows: Catalog["rows"] = [];
  const marked: Catalog["markers"] = new Map();
  for (const row of array.elements) {
    if (!ts.isObjectLiteralExpression(row)) return;
    const fields = new Map<string, ts.Expression>();
    rows.push(fields);
    for (const prop of row.properties) {
      if (
        !ts.isPropertyAssignment(prop) ||
        !ts.isIdentifier(prop.name) ||
        fields.has(prop.name.text) ||
        prop.name.text === "__proto__"
      )
        return;
      fields.set(prop.name.text, prop.initializer);
      const value = prop.initializer;
      if (
        !ts.isStringLiteralLike(value) &&
        !ts.isNumericLiteral(value) &&
        value.kind !== ts.SyntaxKind.TrueKeyword &&
        value.kind !== ts.SyntaxKind.FalseKeyword
      )
        return;
      if (!ts.isStringLiteralLike(value)) continue;
      // Use the same literal markers for every field, including the last
      // property when the author leaves off the trailing comma.
      const text = `${JSON.stringify(value.text)},`;
      const kinds = markers
        .filter(([, pattern]) => pattern.test(text))
        .map(([kind]) => kind);
      if (kinds.length) marked.set(value, kinds);
    }
  }
  if (marked.size) return { name: decl.name, rows, markers: marked };
}

/** Prove only simple display uses. Every reference to a local constant must
 * lead to text. An alias, export, mutation or read back needs more evidence. */
function useOf(
  node: ts.Node,
  referencesTo: (name: ts.Identifier) => {
    uses: ts.Identifier[];
    complete: boolean;
  },
  reads: ReadonlySet<string>,
): Use {
  if (isTextAssignment(node, reads)) return "display";
  if (ts.isJsxText(node) && ts.isJsxElement(node.parent)) {
    const tag = node.parent.openingElement.tagName;
    if (
      ts.isIdentifier(tag) &&
      /^[a-z]+$/.test(tag.text) &&
      !/^(?:script|style)$/.test(tag.text)
    )
      return "display";
  }
  if (ts.isArrayLiteralExpression(node.parent)) {
    node = node.parent;
    if (joinsIntoText(node, reads)) return "display";
  }
  const decl = constant(node);
  if (decl && !decl.statement.modifiers?.length) {
    const { uses, complete } = referencesTo(decl.name);
    const allText =
      complete &&
      uses.length > 0 &&
      uses.every((ref) =>
        ts.isArrayLiteralExpression(node)
          ? joinsIntoText(ref, reads)
          : isTextAssignment(ref, reads),
      );
    if (allText) return "display";
    if (uses.some(inRuntimeCall)) return "runtime";
  }
  return inRuntimeCall(node) ? "runtime" : "unknown";
}

function callName(callee: ts.Expression): string {
  return ts.isPropertyAccessExpression(callee)
    ? callee.name.text
    : ts.isIdentifier(callee)
      ? callee.text
      : "";
}

export function runtimeCallee(callee: ts.Expression) {
  return /^(?:exec(?:File)?(?:Sync)?|spawn(?:Sync)?|fetch|WebSocket|connect|request|readFile(?:Sync)?|writeFile(?:Sync)?|file|open|join|resolve|homedir)$/.test(
    callName(callee),
  );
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
      if (runtimeCallee(callee)) return true;
    }
  }
  return false;
}

// Bind only the parsed Git blob. Never load a compiler configuration, a
// library or another file to resolve a local name (including shadowing).
function localBindings(file: ts.SourceFile) {
  return ts
    .createProgram(
      [file.fileName],
      {
        allowJs: true,
        allowNonTsExtensions: true,
        noLib: true,
        noResolve: true,
        types: [],
      },
      {
        getSourceFile: (name) => (name === file.fileName ? file : undefined),
        getDefaultLibFileName: () => "",
        getCurrentDirectory: () => "",
        getCanonicalFileName: (name) => name,
        useCaseSensitiveFileNames: () => true,
        getNewLine: () => "\n",
        fileExists: (name) => name === file.fileName,
        readFile: () => undefined,
        writeFile: () => {},
      },
    )
    .getTypeChecker();
}

const pageOffsets = new WeakMap<ts.SourceFile, number>();

export function sourceLine(file: ts.SourceFile, pos: number) {
  const offset = pageOffsets.get(file) ?? 0;
  return file.getLineAndCharacterOfPosition(pos).line + 1 + offset;
}

export function inspectSyntax(
  path: string,
  source: string,
  markers: ReadonlyArray<readonly [string, RegExp]>,
  firstLine = 1,
) {
  const file = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    path.endsWith(".astro") ? ts.ScriptKind.TS : undefined,
  );
  if (firstLine !== 1) pageOffsets.set(file, firstLine - 1);
  const importSites = new Map<string, ts.Node[]>();
  function imported(specifier: string, site: ts.Node) {
    const sites = importSites.get(specifier) ?? [];
    sites.push(site);
    importSites.set(specifier, sites);
  }
  const dependencies = new Map<string, number>();
  const unknown = new Set<string>();
  const line = (pos: number) => sourceLine(file, pos);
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
  let candidates: Map<string, ts.Identifier[]> | undefined;
  function index(node: ts.Node) {
    if (ts.isIdentifier(node) && candidates) {
      const refs = candidates.get(node.text) ?? [];
      refs.push(node);
      candidates.set(node.text, refs);
    }
    ts.forEachChild(node, index);
  }
  const literals = new Map<number, ts.Node>();
  const comments = new Set<number>();
  let cursor = 0;
  const reads = new Set<string>();
  let bindings: ts.TypeChecker | undefined;
  const commandUses = new Map<ts.Node, number>();
  // Spelling narrows the search only. A nested scope may declare its own
  // constant, while a closure can still read the outer one.
  function referencesTo(name: ts.Identifier) {
    bindings ??= localBindings(file);
    const target = bindings.getSymbolAtLocation(name);
    const uses: ts.Identifier[] = [];
    if (target?.declarations?.length !== 1) return { uses, complete: false };
    let complete = true;
    if (!candidates) {
      candidates = new Map();
      index(file);
    }
    for (const ref of candidates.get(name.text) ?? []) {
      if (ref === name) continue;
      const parent = ref.parent;
      if (ts.isPropertyAccessExpression(parent) && parent.name === ref)
        continue;
      // Shorthand properties and exports have their own symbols. Follow
      // the local value they pass on, even when the export is renamed.
      const symbol =
        ts.isShorthandPropertyAssignment(parent) && parent.name === ref
          ? bindings.getShorthandAssignmentValueSymbol(parent)
          : ts.isExportSpecifier(parent)
            ? bindings.getExportSpecifierLocalTargetSymbol(parent)
            : bindings.getSymbolAtLocation(ref);
      if (!symbol) complete = false;
      else if (symbol === target) uses.push(ref);
    }
    return { uses, complete };
  }
  function declaration(ref: ts.Identifier) {
    bindings ??= localBindings(file);
    const declarations = bindings.getSymbolAtLocation(ref)?.declarations;
    return declarations?.length === 1 ? declarations[0] : undefined;
  }
  function initializer(ref: ts.Identifier) {
    const decl = declaration(ref);
    if (
      decl &&
      ts.isVariableDeclaration(decl) &&
      ts.isVariableDeclarationList(decl.parent) &&
      decl.parent.flags & ts.NodeFlags.Const
    )
      return decl.initializer;
  }
  // The isolated checker has no library declarations. A local binding
  // named RegExp may be a different constructor.
  function isGlobal(name: ts.Identifier) {
    bindings ??= localBindings(file);
    return !bindings.getSymbolAtLocation(name);
  }
  function isRegExpExec(callee: ts.Expression) {
    if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== "exec")
      return false;
    const receiver = callee.expression;
    if (!ts.isIdentifier(receiver)) return isRegExp(receiver, isGlobal);
    const pattern = initializer(receiver);
    if (pattern && isRegExp(pattern, isGlobal)) return true;
    // The Module's own type check holds the declared type against its value.
    const decl = declaration(receiver);
    const type =
      decl && (ts.isParameter(decl) || ts.isVariableDeclaration(decl))
        ? decl.type
        : undefined;
    return (
      type !== undefined &&
      ts.isTypeReferenceNode(type) &&
      ts.isIdentifier(type.typeName) &&
      type.typeName.text === "RegExp" &&
      // An unresolved type has a symbol here, but no declaration.
      !bindings?.getSymbolAtLocation(type.typeName)?.declarations?.length
    );
  }
  // Whether an imported name is a regular expression is known only once its
  // own file is read.
  const importedPatterns: { name: ts.ImportSpecifier; reason: string }[] = [];
  function inspectCommand(callee: ts.Expression, arg: ts.Expression) {
    // RegExp.exec consumes text regardless of how that text was computed.
    if (isRegExpExec(callee)) return;
    const executable = ts.isArrayLiteralExpression(arg) ? arg.elements[0] : arg;
    const location = line((executable ?? arg).getStart(file));
    const value =
      executable && ts.isIdentifier(executable)
        ? initializer(executable)
        : executable;
    if (!value || !ts.isStringLiteralLike(value)) {
      const reason = `cannot determine the executable at line ${location}`;
      const receiver =
        ts.isPropertyAccessExpression(callee) &&
        callee.name.text === "exec" &&
        ts.isIdentifier(callee.expression) &&
        declaration(callee.expression);
      if (receiver && ts.isImportSpecifier(receiver))
        importedPatterns.push({ name: receiver, reason });
      else unknown.add(reason);
      return;
    }
    if (value !== executable) commandUses.set(value, location);
    if (value.text === "gh") dependencies.set("GitHub sign-in", location);
    if (/^(?:executor|composio|wacli|gogcli|neonctl)$/.test(value.text))
      dependencies.set("Integrations", location);
  }
  const catalogs = new Map<ts.ArrayLiteralExpression, Catalog>();
  // A second binding can read a displayed property without another
  // property access on the original receiver. Keep the point of escape.
  const captures = new Map<string, ts.Node>();
  function capture(root: ts.Identifier) {
    let owner: ts.Expression = root;
    while (true) {
      const use = owner.parent;
      if (wrapsExpression(use)) owner = use;
      else if (
        (ts.isPropertyAccessExpression(use) ||
          ts.isElementAccessExpression(use)) &&
        use.expression === owner
      ) {
        const field = propertyName(use);
        if (field === undefined) break;
        if (field !== "body") return; // Direct reads are recorded below.
        owner = use;
      } else break;
    }
    bindings ??= localBindings(file);
    if (bindings.getSymbolAtLocation(root)) return;
    const parent = owner.parent;
    if (
      ts.isVariableDeclaration(parent) &&
      ts.isObjectBindingPattern(parent.name)
    ) {
      for (const binding of parent.name.elements) {
        const name = binding.propertyName ?? binding.name;
        if (
          binding.dotDotDotToken ||
          !(ts.isIdentifier(name) || ts.isStringLiteralLike(name))
        ) {
          captures.set(displayKey(owner), binding);
          return;
        }
        captures.set(displayKey(owner, name.text), binding);
      }
    } else captures.set(displayKey(owner), owner);
  }
  function collect(node: ts.Node) {
    if (
      ts.isIdentifier(node) &&
      node.text === "document" &&
      !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)
    )
      capture(node);
    if (ts.isArrayLiteralExpression(node)) {
      const catalog = plainCatalog(node, markers);
      if (catalog) catalogs.set(node, catalog);
    }
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier))
        imported(node.moduleSpecifier.text, node);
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
      if (arg && ts.isStringLiteralLike(arg)) imported(arg.text, node);
      else
        unknown.add(`unresolved import at line ${line(node.getStart(file))}`);
    }
    if (ts.isCallExpression(node)) {
      const arg = node.arguments[0];
      if (
        arg &&
        /^(?:exec(?:File)?|spawn)(?:Sync)?$/.test(callName(node.expression))
      )
        inspectCommand(node.expression, arg);
    }
    if (
      ts.isPropertyAccessExpression(node) ||
      ts.isElementAccessExpression(node)
    ) {
      const field = propertyName(node);
      if (
        field &&
        /^(title|textContent|innerText|hidden)$/.test(field) &&
        !(
          ts.isPropertyAccessExpression(node) &&
          ts.isBinaryExpression(node.parent) &&
          node.parent.left === node &&
          node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken
        )
      ) {
        reads.add(displayKey(node));
      }
    }
    if (hits.length && node.kind <= ts.SyntaxKind.LastToken) {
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
    const useSite = value && commandUses.get(value);
    const use =
      value && !useSite ? useOf(value, referencesTo, reads) : "runtime";
    if (use === "runtime")
      dependencies.set(kind, dependencies.get(kind) ?? useSite ?? line(pos));
    if (use !== "unknown") continue;
    // Defer only marked literals identified in the closed shape. A marker
    // elsewhere on that line must retain its independent finding.
    if (
      value &&
      ts.isStringLiteralLike(value) &&
      ts.isPropertyAssignment(value.parent) &&
      value.parent.initializer === value &&
      ts.isIdentifier(value.parent.name) &&
      ts.isArrayLiteralExpression(value.parent.parent.parent)
    ) {
      const array = value.parent.parent.parent;
      if (catalogs.get(array)?.markers.get(value)?.includes(kind)) continue;
    }
    unknown.add(`cannot determine how ${kind} is used at line ${line(pos)}`);
  }
  return {
    dependencies,
    unknown,
    catalogs,
    importSites,
    file,
    declaration,
    initializer,
    referencesTo,
    reads,
    captures,
    importedPatterns,
    isGlobal,
  };
}

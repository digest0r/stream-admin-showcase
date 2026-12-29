// Checks the rules of docs/coding-standards.md that a script can: module order (§2), blank lines (§3), `T[]` arrays
// and deprecated symbols (§4). `node scripts/standards.mjs` reports and exits 1 on a violation; `--write` fixes order,
// blank lines and arrays, then reports the rest. Run `pnpm fix` after `--write`: Biome formats the moved code.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

// TypeScript is a dependency of both packages; the root has none of its own.
const ts = createRequire(new URL("../web/package.json", import.meta.url))("typescript");

const SOURCE = /\.(ts|tsx)$/;
const SKIPPED = /\.generated\.ts$|\.d\.ts$|^worker\/test\/fixtures\//;
/** The TypeScript projects whose files are checked for deprecated symbols. */
const PROJECTS = ["web/tsconfig.app.json", "worker/tsconfig.json", "simulator/tsconfig.json"];

// Groups of top-level statements, in the order a module lists them.
const IMPORTS = 0;
const TYPES = 1;
const CONSTANTS = 2;
const EXPORTED = 3;
const INTERNAL = 4;

const write = process.argv.includes("--write");
const only = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const listed = only.length
  ? only
  : execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" }).split("\n");
const files = listed.filter((file) => SOURCE.test(file) && !SKIPPED.test(file));

let problems = 0;
for (const file of files) {
  const original = readFileSync(file, "utf8");
  let text = shorthandArrays(file, original);
  if (text !== original && !write) report(file, ["write arrays as T[], not Array<T>"]);
  const ordered = orderModule(file, text);
  if (ordered.problems.length) report(file, ordered.problems);
  if (ordered.text !== text && !write)
    report(file, ["module order: types, constants, exported functions, then internal"]);
  text = ordered.text;
  const spaced = spaceStatements(file, text);
  if (!write)
    report(
      file,
      spaced.lines.map((line) => `line ${line}: needs a blank line above`),
    );
  text = spaced.text;
  if (write && text !== original) writeFileSync(file, text);
}
if (!only.length) for (const project of PROJECTS) report("", deprecatedUses(project));
if (problems) {
  console.log(`\n${problems} problem(s). See docs/coding-standards.md.`);
  process.exit(1);
}

function report(file, messages) {
  for (const message of messages) console.log(file ? `${file}: ${message}` : message);
  problems += messages.length;
}

function parse(file, text) {
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
}

/** Where a statement begins, its leading comments included. */
function blockStart(text, node) {
  const comments = ts.getLeadingCommentRanges(text, node.pos) ?? [];
  return comments.length ? comments[0].pos : node.getStart();
}

/** Where a statement ends, a comment on its last line included. */
function blockEnd(text, node) {
  const comments = ts.getTrailingCommentRanges(text, node.end) ?? [];
  return comments.length ? comments.at(-1).end : node.end;
}

// --- §3 Blank lines ------------------------------------------------------------------------------------------------

function spaceStatements(file, text) {
  const source = parse(file, text);
  const line = (pos) => source.getLineAndCharacterOfPosition(pos).line;
  const multiLine = (node) => line(blockStart(text, node)) !== line(node.end);
  const isImport = (node) =>
    ts.isImportDeclaration(node) ||
    ts.isImportEqualsDeclaration(node) ||
    (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined);
  const leaves = (node) =>
    ts.isReturnStatement(node) ||
    ts.isThrowStatement(node) ||
    ts.isContinueStatement(node) ||
    ts.isBreakStatement(node);
  const isGuard = (node) => {
    if (!ts.isIfStatement(node) || node.elseStatement || multiLine(node)) return false;
    const then = node.thenStatement;
    return leaves(then) || (ts.isBlock(then) && then.statements.length === 1 && leaves(then.statements[0]));
  };
  const isType = (node) => ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node);
  const needsBlank = (a, b) => {
    if (isImport(a) && isImport(b)) return false;
    // The types end with a blank line, as the imports do.
    const groupEnds = isImport(a) || (ts.isSourceFile(a.parent) && isType(a) && !isType(b));
    return groupEnds || multiLine(a) || multiLine(b) || isGuard(a);
  };

  const inserts = [];
  const visitList = (list) => {
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1];
      const b = list[i];
      const start = blockStart(text, b);
      if (line(a.end) === line(start)) continue; // two statements on one line: Biome's business
      if (/\n[ \t]*\r?\n/.test(text.slice(a.end, start))) continue;
      if (needsBlank(a, b)) inserts.push(text.lastIndexOf("\n", start - 1) + 1);
    }
  };
  const visit = (node) => {
    if (ts.isSourceFile(node) || ts.isBlock(node) || ts.isModuleBlock(node) || ts.isCaseClause(node))
      visitList(node.statements);
    else if (ts.isDefaultClause(node)) visitList(node.statements);
    else if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) visitList(node.members);
    ts.forEachChild(node, visit);
  };
  visit(source);

  const unique = [...new Set(inserts)].sort((a, b) => b - a);
  let fixed = text;
  for (const pos of unique) fixed = `${fixed.slice(0, pos)}\n${fixed.slice(pos)}`;
  return { text: fixed, lines: unique.map((pos) => line(pos) + 1).reverse() };
}

// --- §2 Order inside a module --------------------------------------------------------------------------------------

function orderModule(file, text) {
  const source = parse(file, text);
  const statements = [...source.statements];
  const line = (pos) => source.getLineAndCharacterOfPosition(pos).line;
  const exported = (node) => (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export) !== 0;

  /** A top-level `const name = (…) => …` or `function` expression that spans several lines. */
  const functionConst = (node) => {
    if (!ts.isVariableStatement(node) || node.declarationList.declarations.length !== 1) return null;
    const [declaration] = node.declarationList.declarations;
    const init = declaration.initializer;
    if (!init || !(ts.isArrowFunction(init) || ts.isFunctionExpression(init))) return null;
    if (!ts.isIdentifier(declaration.name) || line(node.getStart()) === line(node.end)) return null;
    return declaration.name.text;
  };

  /** Names used while the module loads (outside any function body) by a statement. */
  const usedAtLoad = (node) => {
    const names = new Set();
    if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isTypeAliasDeclaration(node)) return names;
    const walk = (child) => {
      if (ts.isFunctionLike(child)) return;
      if (ts.isIdentifier(child)) names.add(child.text);
      ts.forEachChild(child, walk);
    };
    ts.forEachChild(node, walk);
    return names;
  };

  // A `const` function that builds a constant while the module loads is a constant helper and stays among them.
  const loadTime = new Set(statements.filter((node) => !functionConst(node)).flatMap((node) => [...usedAtLoad(node)]));

  const group = (node) => {
    if (ts.isImportDeclaration(node) || ts.isImportEqualsDeclaration(node)) return IMPORTS;
    if (ts.isExportDeclaration(node) && node.moduleSpecifier) return IMPORTS;
    if (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) return TYPES;
    if (ts.isModuleDeclaration(node) && node.modifiers?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword))
      return TYPES;
    if (ts.isFunctionDeclaration(node) && node.body) return exported(node) ? EXPORTED : INTERNAL;
    const name = functionConst(node);
    if (name && !loadTime.has(name)) return exported(node) ? EXPORTED : INTERNAL;
    return CONSTANTS;
  };

  const groups = statements.map(group);
  const sorted = statements
    .map((node, index) => ({ node, index, group: groups[index] }))
    .sort((a, b) => a.group - b.group || a.index - b.index);
  if (sorted.every((entry, index) => entry.index === index)) return { text, problems: [] };

  // A `const` function must not move below a statement that calls it while the module loads (temporal dead zone).
  const problems = [];
  for (const [position, entry] of sorted.entries()) {
    const name = functionConst(entry.node);
    if (!name) continue;
    const before = sorted.slice(0, position).filter((other) => other.index > entry.index);
    const user = before.find((other) => usedAtLoad(other.node).has(name));
    if (user)
      problems.push(`line ${line(entry.node.getStart()) + 1}: "${name}" is used while the module loads; move by hand`);
  }
  if (problems.length) return { text, problems };

  // Neighbours that stay neighbours keep what separated them; the blank-line pass spaces the rest.
  // The file's own comment (separated from the first statement by a blank line) stays at the top.
  const firstComments = ts.getLeadingCommentRanges(text, statements[0].pos) ?? [];
  const detached = firstComments.filter((comment, i) => {
    const next = firstComments[i + 1]?.pos ?? statements[0].getStart();
    return /\n[ \t]*\r?\n/.test(text.slice(comment.end, next));
  });
  const headerEnd = detached.length ? detached.at(-1).end : 0;
  const header = text.slice(0, headerEnd) + (headerEnd ? "\n\n" : "");
  const startOf = (node) =>
    node === statements[0] ? Math.max(blockStart(text, node), headerEnd) : blockStart(text, node);
  const last = statements.at(-1);
  const tail = text.slice(blockEnd(text, last)).trim();
  let body = "";
  for (const [position, { node, index }] of sorted.entries()) {
    const previous = sorted[position - 1];
    if (previous) {
      const neighbours = previous.index === index - 1;
      body += neighbours ? text.slice(blockEnd(text, previous.node), startOf(node)) : "\n";
    }
    body += text.slice(startOf(node), blockEnd(text, node)).replace(/^\s+/, "");
  }
  return { text: `${header}${body}\n${tail ? `${tail}\n` : ""}`, problems: [] };
}

// --- §4 Arrays and deprecated symbols -------------------------------------------------------------------------------

/** Rewrites `Array<T>` as `T[]` and `ReadonlyArray<T>` as `readonly T[]`, innermost first. */
function shorthandArrays(file, text) {
  for (;;) {
    const source = parse(file, text);
    let found = null;
    const visit = (node) => {
      if (found) return;
      ts.forEachChild(node, visit);
      if (found || !ts.isTypeReferenceNode(node) || !ts.isIdentifier(node.typeName)) return;
      const name = node.typeName.text;
      if ((name !== "Array" && name !== "ReadonlyArray") || node.typeArguments?.length !== 1) return;
      const [element] = node.typeArguments;
      const bare =
        ts.isTypeReferenceNode(element) ||
        ts.isTypeLiteralNode(element) ||
        ts.isArrayTypeNode(element) ||
        ts.isTupleTypeNode(element) ||
        ts.isIndexedAccessTypeNode(element) ||
        ts.isLiteralTypeNode(element) ||
        ts.isParenthesizedTypeNode(element) ||
        ts.isTypeQueryNode(element) ||
        (element.kind >= ts.SyntaxKind.FirstKeyword && element.kind <= ts.SyntaxKind.LastKeyword);
      const inner = element.getText(source);
      const array = `${bare ? inner : `(${inner})`}[]`;
      found = { start: node.getStart(source), end: node.end, text: name === "Array" ? array : `readonly ${array}` };
    };
    visit(source);
    if (!found) return text;
    text = text.slice(0, found.start) + found.text + text.slice(found.end);
  }
}

/** Uses of symbols marked `@deprecated`, as the editor shows them struck through. */
function deprecatedUses(project) {
  const config = ts.getParsedCommandLineOfConfigFile(
    project,
    {},
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic() {} },
  );
  const host = {
    getScriptFileNames: () => config.fileNames,
    getScriptVersion: () => "0",
    getScriptSnapshot: (name) =>
      ts.sys.fileExists(name) ? ts.ScriptSnapshot.fromString(ts.sys.readFile(name)) : undefined,
    getCurrentDirectory: () => path.dirname(path.resolve(project)),
    getCompilationSettings: () => config.options,
    getDefaultLibFileName: (options) => ts.getDefaultLibFilePath(options),
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
  };
  const service = ts.createLanguageService(host);
  const root = process.cwd();
  return service
    .getProgram()
    .getSourceFiles()
    .filter((source) => !source.fileName.includes("/node_modules/") && source.fileName.startsWith(root))
    .flatMap((source) =>
      service
        .getSuggestionDiagnostics(source.fileName)
        .filter((diagnostic) => diagnostic.reportsDeprecated)
        .map((diagnostic) => {
          const { line } = source.getLineAndCharacterOfPosition(diagnostic.start);
          const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, " ");
          return `${path.relative(root, source.fileName)}: line ${line + 1}: deprecated: ${message}`;
        }),
    );
}

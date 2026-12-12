import ts from "typescript";
export const sdk = "@lemonsqueezy/lemonsqueezy.js";
export type Note = {
  line: number;
  message: string;
  kind: "edit" | "review" | "check";
};
export class Review extends Error {
  constructor(
    message: string,
    readonly node?: ts.Node,
  ) {
    super(message);
  }
}
export function expect(
  ok: unknown,
  message: string,
  node?: ts.Node,
): asserts ok {
  if (!ok) throw new Review(message, node);
}
export function walk(root: ts.Node) {
  const nodes: ts.Node[] = [];
  function visit(n: ts.Node) {
    nodes.push(n);
    ts.forEachChild(n, visit);
  }
  visit(root);
  return nodes;
}

export function source(path: string, text: string) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const nodes = walk(file);
  const ids = nodes.filter(ts.isIdentifier);
  const notes: Note[] = [];
  const edits: { start: number; end: number; text: string }[] = [];
  const env = new Set<string>();
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  // Bind only this file. No reads from the user's workspace or lib.d.ts.
  const options: ts.CompilerOptions = {
    noLib: true,
    strictNullChecks: true,
    noResolve: true,
    allowJs: true,
    types: [],
  };
  const program = ts.createProgram([path], options, {
    getSourceFile: (name) => (name === path ? file : undefined),
    fileExists: (name) => name === path,
    getDefaultLibFileName: () => "",
    readFile: () => undefined,
    writeFile: () => {},
    getCurrentDirectory: () => "",
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => nl,
  });
  const checker = program.getTypeChecker();
  function refs(id: ts.Identifier) {
    const sym = checker.getSymbolAtLocation(id);
    expect(sym, "Cannot resolve " + id.text);
    return ids.filter(
      (i) =>
        i !== id &&
        i.text === id.text &&
        (checker.getSymbolAtLocation(i) === sym ||
          (ts.isShorthandPropertyAssignment(i.parent) &&
            checker.getShorthandAssignmentValueSymbol(i.parent) === sym) ||
          (ts.isExportSpecifier(i.parent) &&
            checker.getExportSpecifierLocalTargetSymbol(i.parent) === sym)),
    );
  }
  function note(n: ts.Node, message: string, kind: Note["kind"] = "edit") {
    notes.push({
      line: file.getLineAndCharacterOfPosition(n.getStart(file)).line + 1,
      message,
      kind,
    });
  }
  function replace(n: ts.Node, value: string, last = n) {
    let end = last.end;
    if (!value && text.startsWith(nl, end)) end += nl.length;
    if (!value && ts.isExpressionStatement(n) && text.startsWith(nl, end))
      end += nl.length;
    edits.push({
      start: n.getStart(file),
      end,
      text: value.replaceAll(/\r?\n/g, nl),
    });
  }
  function finish() {
    let result = text,
      edge = text.length;
    for (const edit of edits.sort((a, b) => b.start - a.start)) {
      expect(
        edit.end <= edge,
        "Overlapping edits. Split these statements first.",
      );
      result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
      edge = edit.start;
    }
    return result;
  }
  return {
    file,
    nodes,
    ids,
    env,
    notes,
    refs,
    note,
    replace,
    finish,
    program,
    edits,
    nl,
  };
}
export type Source = ReturnType<typeof source>;
export function pathOf(n: ts.Node): string {
  if (ts.isNonNullExpression(n) || ts.isParenthesizedExpression(n))
    return pathOf(n.expression);
  if (ts.isIdentifier(n)) return n.text;
  if (ts.isPropertyAccessExpression(n))
    return pathOf(n.expression) + "." + n.name.text;
  if (
    ts.isElementAccessExpression(n) &&
    ts.isStringLiteral(n.argumentExpression)
  )
    return pathOf(n.expression) + "." + n.argumentExpression.text;
  return "";
}
export function access(id: ts.Identifier) {
  let n: ts.Expression = id;
  while (
    (ts.isNonNullExpression(n.parent) ||
      ts.isPropertyAccessExpression(n.parent) ||
      ts.isElementAccessExpression(n.parent)) &&
    n.parent.expression === n
  )
    n = n.parent;
  return n;
}
export function unique(s: Source, base: string) {
  let result = base,
    suffix = 1;
  while (s.ids.some((i) => i.text === result)) result = base + ++suffix;
  return result;
}
export function envName(node: ts.Node) {
  return pathOf(node).match(/^process\.env\.(LEMON_?SQUEEZY_\w+)$/)?.[1];
}

import ts from "typescript";
import { contentNotes, risks } from "./risks";
import { isCode, isContent } from "./paths";
import { createTwoFilesPatch, FILE_HEADERS_ONLY } from "diff";
import { type Note, source, sdk, expect, Review, unique, envName } from "./ast";
import { migrateSdk } from "./sdk";
import { webhook } from "./webhook";
import { events, reviewEvents } from "./events";
import type { Mapping } from "./mapping";

export type Input = { path: string; before: string };
export type FileResult = Input & {
  after: string;
  notes: Note[];
  env: string[];
  removedSetup?: boolean;
  hunks?: string[];
};
const relevant =
  /lemonsqueezy|lemon_squeezy|x-signature|\b(?:checkout_data|checkoutData|variant_id|order_created|order_refunded|license_key_(?:created|updated)|lemon\.js|subscription_[a-z_]+)\b/i;
const review = (message: string, line = 1): Note => ({
  kind: "review",
  line,
  message,
});

function transform(input: Input, map: Mapping): FileResult {
  const { path, before } = input;
  const result: FileResult = { ...input, after: before, notes: [], env: [] };
  if (!relevant.test(before)) return result;
  const s = source(path, before);
  const imports = s.file.statements.filter(ts.isImportDeclaration);
  const ls = imports.filter(
    (i) =>
      ts.isStringLiteral(i.moduleSpecifier) && i.moduleSpecifier.text === sdk,
  );
  const strings = s.nodes.filter(ts.isStringLiteralLike);
  const signatures = strings.filter(
    (n) => n.text.toLowerCase() === "x-signature",
  );
  const eventNames = strings.filter(
    (n) =>
      Object.hasOwn(events, n.text) ||
      Object.hasOwn(reviewEvents, n.text) ||
      (/^subscription_/.test(n.text) && ts.isCaseClause(n.parent)),
  );
  const vars = s.nodes.filter(
    (n) =>
      (envName(n) && ts.isPropertyAccessExpression(n)) ||
      (ts.isElementAccessExpression(n) && envName(n)),
  );
  for (const id of s.ids) {
    if (/^LEMON_?SQUEEZY_/.test(id.text) && ts.isBindingElement(id.parent))
      vars.push(id);
  }
  const triggers = [
    ...ls,
    ...signatures,
    ...vars,
    ...eventNames,
    ...strings.filter(
      (n) => n.text.includes(sdk) || n.text.includes("lemonsqueezy.com"),
    ),
  ];
  const { findings, blocksRewrite } = risks(s, triggers.length > 0);
  if (!triggers.length && !findings.length) return result;
  const lineOf = (node: ts.Node) =>
    s.file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  const manual = () => [
    ...findings.map((n): Note => ({ ...n, kind: "review" })),
    ...vars.map((n) =>
      review(
        (envName(n) ??
          (ts.isIdentifier(n) ? n.text : "Lemon Squeezy variable")) +
          " unchanged",
        lineOf(n),
      ),
    ),
    ...eventNames
      .filter(
        (n) =>
          !Object.hasOwn(events, n.text) &&
          !Object.hasOwn(reviewEvents, n.text),
      )
      .map((n) =>
        review(
          "Unknown subscription event. Verify routing and payload.",
          lineOf(n),
        ),
      ),
  ];
  if (blocksRewrite || (!ls.length && !signatures.length && findings.length)) {
    result.notes = manual();
    return result;
  }
  try {
    expect(
      /\.[cm]?tsx?$/.test(path),
      "JavaScript detected. Convert this module to TypeScript first.",
    );
    expect(
      !s.program.getSyntacticDiagnostics(s.file).length,
      "Fix syntax errors before migration.",
    );
    expect(
      !s.file.statements.some(
        (n) =>
          ts.isExpressionStatement(n) &&
          ts.isStringLiteral(n.expression) &&
          n.expression.text === "use client",
      ),
      "Move payment secrets into a server module.",
    );
    const shadow = s.ids.find((i) => {
      if (!["process", "Object", "Error"].includes(i.text)) return false;
      const p = i.parent;
      return (
        (ts.isVariableDeclaration(p) ||
          ts.isBindingElement(p) ||
          ts.isParameter(p) ||
          ts.isFunctionDeclaration(p) ||
          ts.isClassDeclaration(p) ||
          ts.isImportClause(p) ||
          ts.isImportSpecifier(p) ||
          ts.isNamespaceImport(p)) &&
        p.name === i
      );
    });
    expect(!shadow, "Review shadowed globals.", shadow);
    const ctor = unique(s, "DodoPayments"),
      client = unique(s, "dodo");
    const removedSetup = ls.length
      ? migrateSdk(s, ls, map, client + "()")
      : false;
    expect(
      signatures.length <= 1,
      "Review additional X-Signature checks in this module.",
      signatures[1],
    );
    if (signatures.length) webhook(s);
    expect(
      ls.length || signatures.length,
      "Port the remaining Lemon Squeezy integration manually.",
    );
    for (const n of triggers) {
      expect(
        s.edits.some((e) => e.start <= n.getStart() && e.end >= n.end),
        "Review remaining Lemon Squeezy references before switching.",
        n,
      );
    }
    if (ls.length) {
      s.env.add("DODO_PAYMENTS_API_KEY");
      s.env.add("DODO_PAYMENTS_ENVIRONMENT");
      const insert = imports[0].getStart();
      s.edits.push({
        start: insert,
        end: insert,
        text: "import " + ctor + ' from "dodopayments";' + s.nl,
      });
    }
    let output = s.finish();
    if (ls.length) {
      const parsed = ts.createSourceFile(
        path,
        output,
        ts.ScriptTarget.Latest,
        true,
      );
      const last = parsed.statements.filter(ts.isImportDeclaration).at(-1)!;
      const trailing = ts.getTrailingCommentRanges(output, last.end)?.at(-1);
      const end = trailing?.end ?? last.end;
      const factory = [
        "",
        "",
        "function " + client + "() {",
        "  const mode = process.env.DODO_PAYMENTS_ENVIRONMENT;",
        "  return new " + ctor + "({",
        '    environment: mode === "live_mode" ? "live_mode" : "test_mode",',
        "  });",
        "}",
        "",
      ].join(s.nl);
      const rest = output.slice(end).replace(/^(?:[ \t]*\r?\n)+/, "");
      output = output.slice(0, end) + factory + s.nl + rest;
    }
    const checked = source(path, output);
    expect(
      !checked.program.getSyntacticDiagnostics(checked.file).length &&
        !checked.nodes.some((n) => envName(n)),
      "Review generated syntax and remaining Lemon Squeezy variables.",
    );
    result.after = output;
    result.removedSetup = removedSetup;
    result.notes = [
      ...s.notes,
      ...findings.filter(
        (n) =>
          !eventNames.some(
            (e) => lineOf(e) === n.line && n.message.startsWith(e.text + " → "),
          ),
      ),
    ];
    if (ls.length)
      result.notes.push({
        kind: "check",
        line: lineOf(ls[0]),
        message:
          "Start in test_mode. Match keys, products and webhook credentials to the same environment.",
      });
    result.env = [...s.env];
  } catch (e) {
    if (!(e instanceof Review)) throw e;
    const first = e.node ?? triggers[0];
    result.notes.push(
      review(
        e.message,
        s.file.getLineAndCharacterOfPosition(first.getStart()).line + 1,
      ),
    );
    result.notes.push(...manual());
  }
  return result;
}

export function migrate(inputs: Input[], map: Mapping = new Map()) {
  const files = inputs
    .filter((i) => isCode(i.path))
    .map((i) => transform(i, map));
  // Only runtime consumers depend on shared LS setup. Documentation can
  // mention the package and have real checkout links at the same time.
  let pending = files.some(
    (f) => f.before === f.after && f.notes.length && f.before.includes(sdk),
  );
  for (const input of inputs.filter(
    (i) => isContent(i.path) && relevant.test(i.before),
  )) {
    const notes = contentNotes(input.before);
    if (
      /\.(?:vue|svelte|astro|html?|mdx)$/i.test(input.path) &&
      input.before.includes(sdk)
    ) {
      const imports = ts.preProcessFile(input.before, true, true).importedFiles;
      for (const ref of imports.filter((r) => r.fileName === sdk)) {
        pending = true;
        notes.push(
          review(
            "Port this embedded SDK import before removing shared Lemon Squeezy setup.",
            input.before.slice(0, ref.pos).split("\n").length,
          ),
        );
      }
    }
    files.push({ ...input, after: input.before, notes, env: [] });
  }
  if (pending) {
    for (const f of files)
      if (f.removedSetup) {
        f.after = f.before;
        f.env = [];
        f.removedSetup = false;
        f.notes = [
          review(
            "Keep shared SDK setup until other Lemon Squeezy consumers are ported.",
          ),
          ...f.notes
            .filter((n) => n.kind === "check")
            .map((n): Note => ({ ...n, kind: "review" })),
        ];
      }
  }
  const env = [...new Set(files.flatMap((f) => f.env))].sort();
  const manifests = inputs.filter(
    (i) => i.path.split("/").pop() === "package.json",
  );
  const changed = files.filter((f) => f.after !== f.before);
  const owner = (file: Input) =>
    manifests
      .filter((m) =>
        file.path.startsWith(m.path.slice(0, -"package.json".length)),
      )
      .sort((a, b) => b.path.length - a.path.length)[0];
  const needsWebhook = (f: FileResult) =>
    f.env.includes("DODO_PAYMENTS_WEBHOOK_KEY");
  for (const input of manifests) {
    const f: FileResult = { ...input, after: input.before, env: [], notes: [] };
    files.push(f);
    try {
      const data = JSON.parse(input.before);
      if (!changed.length) {
        if (data.dependencies?.[sdk] || data.devDependencies?.[sdk])
          f.notes.push(review("Lemon Squeezy dependency retained."));
        continue;
      }
      const owned = changed.filter((c) => owner(c) === input);
      if (!owned.length) {
        if (data.dependencies?.[sdk] || data.devDependencies?.[sdk])
          f.notes.push(
            review(
              "Lemon Squeezy dependency retained. No migrated files in this package.",
            ),
          );
        continue;
      }
      for (const name of [
        "dodopayments",
        ...(owned.some(needsWebhook) ? ["standardwebhooks"] : []),
      ]) {
        if (data.devDependencies?.[name]) {
          data.dependencies ??= {};
          data.dependencies[name] ??= data.devDependencies[name];
          delete data.devDependencies[name];
          f.notes.push({
            kind: "edit",
            line: 1,
            message: "Move " + name + " into runtime dependencies.",
          });
        }
      }
      if (owned.some(needsWebhook) && !data.dependencies?.standardwebhooks) {
        data.dependencies ??= {};
        data.dependencies.standardwebhooks = "^1.4.2";
        f.notes.push({
          kind: "edit",
          message: "Add standardwebhooks for local signature verification.",
          line: 1,
        });
      }
      if (!data.dependencies?.dodopayments) {
        data.dependencies ??= {};
        data.dependencies.dodopayments = "^2.65.0";
        f.notes.push({
          kind: "edit",
          message:
            "Add dodopayments ^2.65.0 and refresh the lockfile after applying.",
          line: 1,
        });
      } else
        f.notes.push({
          kind: "check",
          message:
            "Confirm the installed Dodo SDK supports the generated calls (tested with 2.65.0).",
          line: 1,
        });
      if (pending && (data.dependencies?.[sdk] || data.devDependencies?.[sdk]))
        f.notes.push({
          kind: "check",
          message:
            "Keep the Lemon Squeezy SDK while other modules still import it.",
          line: 1,
        });
      if (!pending) {
        for (const deps of [data.dependencies, data.devDependencies])
          if (deps?.[sdk]) {
            delete deps[sdk];
            f.notes.push({ kind: "edit", message: "Remove " + sdk, line: 1 });
          }
      }
      if (f.notes.some((n) => n.kind === "edit")) {
        const nl = f.before.includes("\r\n") ? "\r\n" : "\n";
        f.after =
          JSON.stringify(
            data,
            null,
            f.before.match(/\n([ \t]+)"/)?.[1] ?? 2,
          ).replaceAll("\n", nl) + (f.before.endsWith("\n") ? nl : "");
      }
    } catch {
      f.notes.push(
        review("Check package.json and install dodopayments ^2.65.0 manually."),
      );
    }
  }
  for (const f of changed)
    if (!owner(f)) {
      f.notes.push({
        kind: "check",
        line: 1,
        message:
          "Install dodopayments ^2.65.0" +
          (needsWebhook(f) ? " and standardwebhooks ^1.4.2" : "") +
          " in the consuming package.",
      });
    }
  for (const f of files)
    f.notes.sort(
      (a, b) =>
        a.line - b.line ||
        Number(b.kind === "edit") - Number(a.kind === "edit"),
    );
  const visible = files.filter((f) => f.notes.length);
  const edits = visible.filter((f) => f.before !== f.after);
  const patch = edits
    .map((f) => {
      const diff = createTwoFilesPatch(
        "a/" + f.path,
        "b/" + f.path,
        f.before,
        f.after,
        undefined,
        undefined,
        { headerOptions: FILE_HEADERS_ONLY },
      );
      // Only line ranges enter the prompt. Context lines can contain secrets.
      f.hunks = diff.match(/^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/gm) ?? [];
      return diff;
    })
    .join("");
  return {
    files: visible,
    env,
    patch,
    changed: edits.length,
    checks: visible.flatMap((f) => f.notes).filter((n) => n.kind === "check")
      .length,
    review: visible.filter((f) => f.notes.some((n) => n.kind === "review"))
      .length,
  };
}
export type Report = ReturnType<typeof migrate>;

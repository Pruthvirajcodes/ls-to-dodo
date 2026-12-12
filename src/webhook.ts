import ts from "typescript";
import {
  access,
  expect,
  pathOf,
  type Source,
  walk,
  unique,
  envName,
} from "./ast";

import { events, type EventName } from "./events";

function variable(n: ts.Statement | undefined) {
  expect(
    n &&
      ts.isVariableStatement(n) &&
      n.declarationList.declarations.length === 1 &&
      n.declarationList.flags & ts.NodeFlags.Const,
    "Expected a local const in the verification block.",
    n,
  );
  const decl = n.declarationList.declarations[0];
  expect(
    ts.isIdentifier(decl.name) && decl.initializer && !decl.type,
    "Review typed or destructured webhook data.",
    decl,
  );
  return { id: decl.name, expr: decl.initializer };
}

// Match the complete syntax tree, ignoring trivia and string quote style.
// Refuse to discard extra conditions, body reads or application side effects.
function shape(n: ts.Node): string {
  if (ts.isStringLiteral(n)) return JSON.stringify(n.text);
  const children = n
    .getChildren()
    .filter((c) => c.kind !== ts.SyntaxKind.SemicolonToken);
  return children.length
    ? n.kind + "(" + children.map(shape).join(" ") + ")"
    : n.getText();
}
function matches(node: ts.Node, statement: string) {
  return (
    shape(node) ===
    shape(
      ts.createSourceFile("pattern.ts", statement, ts.ScriptTarget.Latest, true)
        .statements[0],
    )
  );
}

function postHandler(file: ts.SourceFile) {
  for (const n of file.statements) {
    if (ts.isFunctionDeclaration(n) && n.name?.text === "POST") return n;
    if (ts.isVariableStatement(n))
      for (const d of n.declarationList.declarations) {
        if (
          ts.isIdentifier(d.name) &&
          d.name.text === "POST" &&
          d.initializer &&
          ts.isArrowFunction(d.initializer)
        )
          return d.initializer;
      }
  }
}

export function webhook(s: Source) {
  const fn = postHandler(s.file);
  expect(
    fn?.body &&
      ts.isBlock(fn.body) &&
      fn.parameters.length === 1 &&
      ts.isIdentifier(fn.parameters[0].name),
    "Review webhook verification. Use raw request text and the three Standard Webhooks headers.",
    fn,
  );
  const req = fn.parameters[0].name.text;
  const statements = fn.body.statements;
  const index = statements.findIndex(
    (n) =>
      ts.isVariableStatement(n) &&
      n.declarationList.declarations.some(
        (d) =>
          d.initializer &&
          ts.isAwaitExpression(d.initializer) &&
          ts.isCallExpression(d.initializer.expression) &&
          pathOf(d.initializer.expression.expression) === req + ".text",
      ),
  );
  expect(
    index >= 0 && statements.length >= index + 6,
    "Review raw body parsing and signature verification.",
    fn,
  );
  const raw = variable(statements[index]);

  const secrets = [...s.file.statements, ...statements].filter(
    (n) =>
      ts.isVariableStatement(n) &&
      n.declarationList.declarations.some(
        (d) =>
          d.initializer &&
          /_(WEBHOOK_SECRET|SIGNING_SECRET)$/.test(
            envName(d.initializer) ?? "",
          ),
      ),
  );
  expect(secrets.length <= 1, "Review multiple signing secrets.", secrets[1]);
  const secret = secrets[0] && variable(secrets[0]);
  if (secret)
    expect(
      !ts.getModifiers(secrets[0] as ts.VariableStatement)?.length,
      "Review exported signing secret.",
      secrets[0],
    );
  const start = index + (secrets[0] === statements[index + 1] ? 2 : 1);
  const separateHmac =
    !!statements[start + 2] && ts.isVariableStatement(statements[start + 2]);

  const guardIndex = start + (separateHmac ? 3 : 2);
  const hmac = separateHmac ? variable(statements[start]) : undefined;
  const sig = variable(statements[start + (separateHmac ? 2 : 0)]);
  const hash = variable(statements[start + 1]);
  const guard = statements[guardIndex],
    parsed = statements[guardIndex + 1],
    event = variable(parsed);
  const crypto = s.file.statements.find(
    (n) =>
      ts.isImportDeclaration(n) &&
      ts.isStringLiteral(n.moduleSpecifier) &&
      ["node:crypto", "crypto"].includes(n.moduleSpecifier.text),
  );
  expect(
    crypto &&
      ts.isImportDeclaration(crypto) &&
      crypto.importClause &&
      !crypto.importClause.isTypeOnly,
    "Review crypto imports and custom HMAC logic.",
    crypto,
  );
  const { name: defaultImport, namedBindings } = crypto.importClause;
  const ids: ts.Identifier[] = [];
  function method(name: string) {
    if (
      namedBindings &&
      ts.isNamespaceImport(namedBindings) &&
      !defaultImport
    ) {
      if (!ids.length) ids.push(namedBindings.name);
      return namedBindings.name.text + "." + name;
    }
    if (defaultImport && !namedBindings) {
      if (!ids.length) ids.push(defaultImport);
      return defaultImport.text + "." + name;
    }
    expect(
      !defaultImport &&
        namedBindings &&
        ts.isNamedImports(namedBindings) &&
        namedBindings.elements.length === 2,
      "Review mixed crypto imports.",
      namedBindings,
    );
    const spec = namedBindings.elements.find(
      (i) => (i.propertyName ?? i.name).text === name,
    );
    expect(spec, "Review crypto bindings.", namedBindings);
    ids.push(spec.name);
    return spec.name.text;
  }
  const createHmac = method("createHmac"),
    equal = method("timingSafeEqual");
  const key =
    secret?.id.text ??
    walk((hmac ?? hash).expr)
      .find(
        (n) =>
          ts.isNonNullExpression(n) &&
          /_(WEBHOOK_SECRET|SIGNING_SECRET)$/.test(envName(n) ?? ""),
      )
      ?.getText();
  const failure =
    "Custom HMAC block. Verify the unmodified body with Standard Webhooks and preserve other guards.";
  expect(
    key && ts.isIfStatement(guard) && !guard.elseStatement,
    failure,
    guard,
  );
  const reject =
    ts.isBlock(guard.thenStatement) &&
    guard.thenStatement.statements.length === 1
      ? guard.thenStatement.statements[0]
      : guard.thenStatement;
  expect(ts.isReturnStatement(reject), failure, reject);
  const create = `${createHmac}("sha256", ${key})`;
  const digest = `${hmac?.id.text ?? create}.update(${raw.id.text}).digest("hex")`;
  const compare = hmac
    ? `!${equal}(${hash.id.text}, ${sig.id.text})`
    : `!${sig.id.text} || !${equal}(Buffer.from(${sig.id.text}), Buffer.from(${hash.id.text}))`;
  expect(
    matches(statements[index], `const ${raw.id.text} = await ${req}.text()`) &&
      (!hmac ||
        matches(statements[start], `const ${hmac.id.text} = ${create}`)) &&
      ["X-Signature", "x-signature"].some((header) => {
        const read = `${req}.headers.get("${header}")`;
        const candidates = hmac
          ? [
              "Buffer.from(" + read + ' || "", "utf8")',
              "Buffer.from(" + read + ' ?? "", "utf8")',
            ]
          : [read, read + ' ?? ""', read + ' || ""'];
        return candidates.some((value) =>
          matches(
            statements[guardIndex - (hmac ? 1 : 2)],
            "const " + sig.id.text + " = " + value,
          ),
        );
      }) &&
      matches(
        statements[start + 1],
        `const ${hash.id.text} = ${hmac ? `Buffer.from(${digest}, "utf8")` : digest}`,
      ) &&
      matches(parsed, `const ${event.id.text} = JSON.parse(${raw.id.text})`) &&
      [
        compare,
        compare.replace(
          "!" + equal,
          sig.id.text + ".length !== " + hash.id.text + ".length || !" + equal,
        ),
      ].some((test) =>
        matches(guard, `if (${test}) ${guard.thenStatement.getText()}`),
      ),
    failure,
    guard,
  );
  for (const id of [
    sig.id,
    hash.id,
    ...ids,
    raw.id,
    ...(hmac ? [hmac.id] : []),
    ...(secret ? [secret.id] : []),
  ])
    expect(
      s
        .refs(id)
        .every(
          (ref) =>
            ref.getStart() >= statements[index + 1].getStart() &&
            ref.end <= parsed.end &&
            !(
              ref.getStart() >= guard.thenStatement.getStart() &&
              ref.end <= guard.end
            ),
        ),
      "Signature variables or crypto are used elsewhere.",
      id,
    );
  if (secret && secrets[0] !== statements[index + 1]) s.replace(secrets[0], "");
  const sw = statements[guardIndex + 2];
  const name = event.id.text;
  expect(
    sw &&
      ts.isSwitchStatement(sw) &&
      pathOf(sw.expression) === name + ".meta.event_name",
    "Review custom event routing.",
    sw,
  );
  s.replace(sw.expression, name + ".type");
  const handled = new Set<ts.Identifier>();
  const refs = s.refs(event.id);
  for (const [i, clause] of sw.caseBlock.clauses.entries()) {
    const last = clause.statements.at(-1);
    expect(
      i === sw.caseBlock.clauses.length - 1 ||
        (last &&
          (ts.isBreakStatement(last) ||
            ts.isReturnStatement(last) ||
            ts.isThrowStatement(last))),
      "Review fallthrough between webhook cases.",
      clause,
    );
    if (ts.isDefaultClause(clause)) continue;
    expect(
      ts.isStringLiteral(clause.expression) &&
        Object.hasOwn(events, clause.expression.text),
      "No direct Dodo event. Review this switch manually.",
      clause,
    );
    const from = clause.expression.text as EventName;
    const [to, caution] = events[from];
    s.replace(clause.expression, JSON.stringify(to));
    s.note(clause, from + " → " + to);
    s.note(clause, caution, "check");
    for (const ref of refs.filter(
      (r) => clause.getStart() <= r.getStart() && r.end <= clause.end,
    )) {
      const expr = access(ref);
      const field = pathOf(expr).slice(name.length + 1);
      const id =
        to === "license_key.created"
          ? "id"
          : to.startsWith("payment.")
            ? "payment_id"
            : to.startsWith("refund.")
              ? "refund_id"
              : "subscription_id";
      expect(
        !to.startsWith("refund.") || field !== "data.id",
        "Lemon sends the order ID, Dodo sends a refund and a payment ID. Match your stored records manually.",
        expr,
      );
      const custom =
        /^meta\.custom_data(?:\.[a-zA-Z_$][\w$]*)?$/.test(field) &&
        /^(payment|subscription)\./.test(to);
      const target = custom
        ? "metadata" + field.slice("meta.custom_data".length)
        : field === "data.id"
          ? id
          : field === "data.attributes.user_email" &&
              /^(subscription|payment)\./.test(to)
            ? "customer.email"
            : undefined;
      expect(target, "Review unsupported event payload field.", expr);
      const accessPath = name + ".data." + target;
      if (custom) {
        s.note(
          expr,
          "Confirm metadata keys and value types. Dodo permits strings, numbers and booleans.",
          "check",
        );
        // JSON.parse previously erased the field type. A consumer accepting
        // strings alone cannot safely receive Dodo's scalar union.
        const logging =
          ts.isCallExpression(expr.parent) &&
          [
            "console.info",
            "console.log",
            "console.debug",
            "console.warn",
            "console.error",
          ].includes(pathOf(expr.parent.expression)) &&
          expr.parent.arguments.includes(expr);
        expect(
          logging ||
            (ts.isVariableDeclaration(expr.parent) && expr.parent.type),
          "Validate the metadata field as a string, number or boolean before passing it to application code.",
          expr,
        );
        if (ts.isVariableDeclaration(expr.parent) && expr.parent.type) {
          const decl = expr.parent,
            type = decl.type!.getText();
          const stmt = decl.parent.parent;
          expect(
            ["string", "number", "boolean"].includes(type) &&
              field !== "meta.custom_data" &&
              ts.isVariableStatement(stmt) &&
              ts.isCaseClause(stmt.parent),
            "Review typed custom metadata.",
            expr,
          );
          const start = stmt.getStart();
          const indent = " ".repeat(
            s.file.getLineAndCharacterOfPosition(start).character,
          );
          s.edits.push({
            start,
            end: start,
            text:
              "if (typeof " +
              accessPath +
              ' !== "' +
              type +
              '") throw new Error("Invalid Dodo metadata");' +
              s.nl +
              indent,
          });
        }
      }
      s.replace(expr, accessPath);
      handled.add(ref);
    }
  }
  expect(
    refs.every(
      (r) => handled.has(r) || r === walk(sw.expression).find(ts.isIdentifier),
    ),
    "Review webhook payload references outside mapped cases.",
    sw,
  );
  const indent = " ".repeat(
    s.file.getLineAndCharacterOfPosition(parsed.getStart()).character,
  );

  const signingKey = unique(s, "signingKey"),
    verifier = unique(s, "verifier"),
    err = unique(s, "verificationError");
  const hook = unique(s, "Webhook"),
    failureType = unique(s, "WebhookVerificationError"),
    payload = unique(s, "UnwrapWebhookEvent");
  const alias = (orig: string, id: string) =>
    orig === id ? id : orig + " as " + id;
  const imports = [
    "import { " +
      alias("Webhook", hook) +
      ", " +
      alias("WebhookVerificationError", failureType) +
      ' } from "standardwebhooks";',
    "import type { " +
      alias("UnwrapWebhookEvent", payload) +
      ' } from "dodopayments/resources/webhooks";',
  ];
  s.replace(crypto, imports.join("\n"));
  s.replace(
    statements[index + 1],
    [
      `const ${signingKey} = process.env.DODO_PAYMENTS_WEBHOOK_KEY;`,
      `if (!${signingKey}) throw new Error("Missing DODO_PAYMENTS_WEBHOOK_KEY");`,
      `const ${verifier} = new ${hook}(${signingKey});`,
      `let ${name}: ${payload};`,
      "try {",
      `  ${name} = ${verifier}.verify(${raw.id.text}, {`,
      ...["webhook-id", "webhook-timestamp", "webhook-signature"].map(
        (header) =>
          '    "' +
          header +
          '": ' +
          req +
          '.headers.get("' +
          header +
          '") ?? "",',
      ),
      "  }) as " + payload + ";",
      `} catch (${err}) {`,
      `  if (!(${err} instanceof ${failureType})) throw ${err};`,
      "  " + reject.getText(),
      "}",
    ].join("\n" + indent),
    parsed,
  );
  s.env.add("DODO_PAYMENTS_WEBHOOK_KEY");
  s.note(guard, "X-Signature → Standard Webhooks verification");
}

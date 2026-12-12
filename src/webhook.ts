import ts from "typescript";
import { access, expect, pathOf, type Source, walk } from "./ast";

import { events, type EventName } from "./events";

function variable(n: ts.Statement | undefined) {
  expect(
    n &&
      ts.isVariableStatement(n) &&
      n.declarationList.declarations.length === 1 &&
      n.declarationList.flags & ts.NodeFlags.Const,
    "Expected a local const in the verification block.",
  );
  const decl = n.declarationList.declarations[0];
  expect(
    ts.isIdentifier(decl.name) && decl.initializer && !decl.type,
    "Review typed or destructured webhook data.",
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

export function webhook(s: Source, client: string) {
  const fn = s.file.statements.find(
    (n) => ts.isFunctionDeclaration(n) && n.name?.text === "POST",
  );
  expect(
    fn &&
      ts.isFunctionDeclaration(fn) &&
      fn.body &&
      fn.parameters.length === 1 &&
      ts.isIdentifier(fn.parameters[0].name),
    "Review webhook verification. Use raw request text and the three Standard Webhooks headers.",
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
  );
  const raw = variable(statements[index]);
  const separateHmac = ts.isVariableStatement(statements[index + 3]);
  const guardIndex = index + (separateHmac ? 4 : 3);
  const hmac = separateHmac ? variable(statements[index + 1]) : undefined;
  const sig = variable(statements[index + (separateHmac ? 3 : 1)]);
  const hash = variable(statements[index + 2]);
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
      crypto.importClause?.name &&
      !crypto.importClause.namedBindings,
    "Review crypto imports and custom HMAC logic.",
  );
  const c = crypto.importClause.name;
  const key = walk((hmac ?? hash).expr)
    .map(pathOf)
    .find((p) =>
      /^process\.env\.LEMON_?SQUEEZY_(WEBHOOK_SECRET|SIGNING_SECRET)$/.test(p),
    );
  const failure =
    "Custom HMAC block. Verify the unmodified body with dodo.webhooks.unwrap and preserve other guards.";
  expect(key && ts.isIfStatement(guard) && !guard.elseStatement, failure);
  const reject =
    ts.isBlock(guard.thenStatement) &&
    guard.thenStatement.statements.length === 1
      ? guard.thenStatement.statements[0]
      : guard.thenStatement;
  expect(ts.isReturnStatement(reject), failure);
  const create = `${c.text}.createHmac("sha256", ${key}!)`;
  const digest = `${hmac?.id.text ?? create}.update(${raw.id.text}).digest("hex")`;
  const compare = hmac
    ? `!${c.text}.timingSafeEqual(${hash.id.text}, ${sig.id.text})`
    : `!${sig.id.text} || !${c.text}.timingSafeEqual(Buffer.from(${sig.id.text}), Buffer.from(${hash.id.text}))`;
  expect(
    matches(statements[index], `const ${raw.id.text} = await ${req}.text()`) &&
      (!hmac ||
        matches(statements[index + 1], `const ${hmac.id.text} = ${create}`)) &&
      ["X-Signature", "x-signature"].some((header) => {
        const read = `${req}.headers.get("${header}")`;
        const value = hmac ? `Buffer.from(${read} || "", "utf8")` : read;
        return matches(
          statements[guardIndex - (hmac ? 1 : 2)],
          `const ${sig.id.text} = ${value}`,
        );
      }) &&
      matches(
        statements[index + 2],
        `const ${hash.id.text} = ${hmac ? `Buffer.from(${digest}, "utf8")` : digest}`,
      ) &&
      matches(parsed, `const ${event.id.text} = JSON.parse(${raw.id.text})`) &&
      matches(guard, `if (${compare}) ${guard.thenStatement.getText()}`),
    failure,
  );
  for (const id of [sig.id, hash.id, c, raw.id, ...(hmac ? [hmac.id] : [])])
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
    );
  const sw = statements[guardIndex + 2];
  const name = event.id.text;
  expect(
    sw &&
      ts.isSwitchStatement(sw) &&
      pathOf(sw.expression) === name + ".meta.event_name",
    "Review custom event routing.",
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
    );
    if (ts.isDefaultClause(clause)) continue;
    expect(
      ts.isStringLiteral(clause.expression) &&
        Object.hasOwn(events, clause.expression.text),
      "No direct Dodo event. Review this switch manually.",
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
      const id = to.startsWith("payment.")
        ? "payment_id"
        : to.startsWith("refund.")
          ? "refund_id"
          : "subscription_id";
      expect(
        !to.startsWith("refund.") || field !== "data.id",
        "Lemon sends the order ID, Dodo sends a refund and a payment ID. Match your stored records manually.",
      );
      const target =
        field === "data.id"
          ? id
          : field === "data.attributes.user_email" && !to.startsWith("refund.")
            ? "customer.email"
            : undefined;
      expect(target, "Review event payload field " + expr.getText() + ".");
      s.replace(expr, name + ".data." + target);
      handled.add(ref);
    }
  }
  expect(
    refs.every(
      (r) => handled.has(r) || r === walk(sw.expression).find(ts.isIdentifier),
    ),
    "Review webhook payload references outside mapped cases.",
  );
  const indent = " ".repeat(
    s.file.getLineAndCharacterOfPosition(parsed.getStart()).character,
  );
  s.replace(crypto, "");
  s.replace(
    statements[index + 1],
    [
      "let " + name + ";",
      "try {",
      "  " + name + " = " + client + ".webhooks.unwrap(" + raw.id.text + ", {",
      "    headers: Object.fromEntries(" + req + ".headers),",
      "  });",
      "} catch {",
      "  " + reject.getText(),
      "}",
    ].join("\n" + indent),
    parsed,
  );
  s.env.add("DODO_PAYMENTS_WEBHOOK_KEY");
  s.note(guard, "X-Signature → Standard Webhooks verification");
}

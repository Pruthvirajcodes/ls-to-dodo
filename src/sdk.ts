import ts from "typescript";
import { type Source, expect, pathOf, access, envName, sdk } from "./ast";
import type { Mapping } from "./mapping";

function fields(n: ts.Expression | undefined, allowed: string[]) {
  const result = new Map<string, ts.Expression>();
  if (!n) return result;
  expect(
    ts.isObjectLiteralExpression(n),
    "Inline checkout options to check their values.",
    n,
  );
  for (const p of n.properties) {
    expect(
      (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) &&
        (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)),
      "Review computed or spread options.",
      p,
    );
    const key = p.name.text;
    expect(
      allowed.includes(key) && !result.has(key),
      /^[a-zA-Z0-9_]{1,48}$/.test(key)
        ? "Review option “" + key + "” before switching SDKs."
        : "Review unsupported checkout option.",
      p,
    );
    result.set(key, ts.isPropertyAssignment(p) ? p.initializer : p.name);
  }
  return result;
}

function checkout(
  s: Source,
  call: ts.CallExpression,
  map: Mapping,
  client: string,
) {
  const [store, variant, options] = call.arguments;
  expect(
    call.arguments.length >= 2 &&
      call.arguments.length <= 3 &&
      (ts.isStringLiteral(store) ||
        ts.isNumericLiteral(store) ||
        envName(store)?.endsWith("_STORE_ID") ||
        ts.isIdentifier(store)),
    "Review the checkout store and arguments.",
    call,
  );
  let product: string;
  if (ts.isStringLiteral(variant) || ts.isNumericLiteral(variant)) {
    const target = map.get(variant.text);
    expect(
      target,
      "Link variant " +
        (/^\d+$/.test(variant.text) ? variant.text : "ID") +
        " to a pdt_ ID in --map. Product IDs alone cannot identify a variant.",
      variant,
    );
    product = JSON.stringify(target);
    s.note(
      variant,
      "Confirm variant " +
        variant.text +
        " → " +
        target +
        " in the target environment.",
      "check",
    );
  } else {
    const key = envName(variant);
    expect(
      key && /_VARIANT_ID$/.test(key),
      "Map the dynamic variant to a Dodo product before checkout.",
      variant,
    );
    const target = key
      .replace(/^LEMON_?SQUEEZY_/, "DODO_PAYMENTS_")
      .replace(/VARIANT_ID$/, "PRODUCT_ID");
    product = "process.env." + target + "!";
    s.env.add(target);
  }
  const opts = fields(options, ["checkoutData", "productOptions"]);
  const data = fields(opts.get("checkoutData"), ["email", "name", "custom"]);
  const redirect = fields(opts.get("productOptions"), ["redirectUrl"]).get(
    "redirectUrl",
  );
  const pairs = [
    "product_cart: [{ product_id: " + product + ", quantity: 1 }]",
  ];
  const email = data.get("email"),
    name = data.get("name"),
    custom = data.get("custom");
  expect(!name || email, "Dodo needs a customer email with a name.", name);
  for (const value of [email, name, redirect]) {
    if (value)
      expect(
        ts.isStringLiteralLike(value) ||
          ts.isTemplateExpression(value) ||
          ts.isIdentifier(value) ||
          ts.isPropertyAccessExpression(value) ||
          ts.isNonNullExpression(value),
        "Check checkout field types and evaluation order.",
        value,
      );
  }
  if (email) {
    const address = email.getText();
    const customer =
      "{ email: " +
      address +
      (name ? ", name: " + name.getText() + " ?? null" : "") +
      " }";
    if (ts.isStringLiteralLike(email)) pairs.push("customer: " + customer);
    else {
      expect(
        ts.isIdentifier(email) ||
          ts.isPropertyAccessExpression(email) ||
          ts.isNonNullExpression(email),
        "Review how the customer email is computed.",
        email,
      );
      pairs.push("customer: " + address + " ? " + customer + " : null");
      s.note(
        email,
        "Checkout collects the customer details when email is missing.",
        "check",
      );
    }
  }
  if (custom) {
    expect(
      ts.isObjectLiteralExpression(custom) &&
        custom.properties.every((p) => {
          if (
            (!ts.isPropertyAssignment(p) &&
              !ts.isShorthandPropertyAssignment(p)) ||
            ts.isComputedPropertyName(p.name)
          )
            return false;
          const v = ts.isShorthandPropertyAssignment(p)
            ? p.name
            : p.initializer;
          if (ts.isStringLiteralLike(v)) return true;
          if (!ts.isIdentifier(v) && !ts.isPropertyAccessExpression(v))
            return false;
          const type = s.program.getTypeChecker().getTypeAtLocation(v);
          return (type.isUnion() ? type.types : [type]).every((t) =>
            Boolean(t.flags & ts.TypeFlags.StringLike),
          );
        }),
      "Review nested, optional or non-string custom data. Confirm flat metadata and read-side types.",
      custom,
    );
    pairs.push("metadata: " + custom.getText());
    s.note(
      custom,
      "Verify dynamic metadata is flat, defined and compatible with the webhook consumer.",
      "check",
    );
  }
  if (redirect) {
    pairs.push("return_url: " + redirect.getText());
    s.note(
      redirect,
      "Handle unsuccessful returns too. Grant access only after a verified payment.",
      "check",
    );
  }
  const indent = " ".repeat(
    s.file.getLineAndCharacterOfPosition(
      call.parent.parent.parent.parent.getStart(),
    ).character,
  );
  return (
    client +
    ".checkoutSessions.create({\n" +
    pairs.map((p) => indent + "  " + p + ",").join("\n") +
    "\n" +
    indent +
    "})"
  );
}

function rewriteResult(
  s: Source,
  call: ts.CallExpression,
  method: string,
  replacement: string,
) {
  const parent = call.parent;
  expect(
    ts.isAwaitExpression(parent),
    "Await the SDK call directly before migration.",
    call,
  );
  if (method === "cancelSubscription") {
    s.note(
      call,
      "Dodo keeps the subscription active until renewal. Check cancel_at_next_billing_date for scheduled cancellations.",
      "check",
    );
    expect(
      ts.isExpressionStatement(parent.parent),
      "Review how the cancellation result is used.",
      call,
    );
  } else {
    const decl = parent.parent;
    expect(
      ts.isVariableDeclaration(decl) &&
        !decl.type &&
        ts.isVariableDeclarationList(decl.parent) &&
        !!(decl.parent.flags & ts.NodeFlags.Const) &&
        decl.parent.declarations.length === 1 &&
        ts.isVariableStatement(decl.parent.parent) &&
        !decl.parent.parent.modifiers,
      "Use a local const for the awaited SDK response.",
      call,
    );
    let errorGuard: ts.IfStatement | undefined;
    let errorName = "";
    let result: ts.Identifier,
      prefix = "data.data.";
    if (ts.isObjectBindingPattern(decl.name)) {
      const elements = decl.name.elements;
      const binding = elements.find(
        (b) => (b.propertyName ?? b.name).getText() === "data",
      );
      const err = elements.find(
        (b) => (b.propertyName ?? b.name).getText() === "error",
      );
      if (err) {
        const stmt = decl.parent.parent;
        const block = stmt.parent;
        expect(
          ts.isBlock(block) &&
            ts.isIdentifier(err.name) &&
            !err.initializer &&
            !err.dotDotDotToken,
          "Review the error binding.",
          err,
        );
        const guard = block.statements[block.statements.indexOf(stmt) + 1];
        const reason =
          "Keep the existing error branch. Dodo rejects on SDK errors.";
        expect(
          guard &&
            ts.isIfStatement(guard) &&
            !guard.elseStatement &&
            ts.isIdentifier(guard.expression) &&
            guard.expression.text === err.name.text,
          reason,
          guard ?? stmt,
        );
        const branch =
          ts.isBlock(guard.thenStatement) &&
          guard.thenStatement.statements.length === 1
            ? guard.thenStatement.statements[0]
            : guard.thenStatement;
        expect(
          ts.isReturnStatement(branch) || ts.isThrowStatement(branch),
          reason,
          guard,
        );
        expect(
          s
            .refs(err.name)
            .every(
              (r) =>
                r === guard.expression ||
                (r.getStart() >= branch.getStart() &&
                  r.end <= branch.end &&
                  (access(r) === r ||
                    pathOf(access(r)) === r.text + ".message")),
            ),
          reason,
          guard,
        );
        expect(
          !s
            .refs(err.name)
            .some(
              (r) =>
                r !== guard.expression &&
                access(r) === r &&
                !ts.isThrowStatement(r.parent),
            ),
          "Review how the error is exposed.",
          guard,
        );
        errorGuard = guard;
        errorName = err.name.text;
        s.note(guard, "Preserve the error branch with try/catch.");
      }
      expect(
        binding &&
          elements.length === (err ? 2 : 1) &&
          ts.isIdentifier(binding.name) &&
          !binding.initializer &&
          !binding.dotDotDotToken &&
          (binding.propertyName ?? binding.name).getText() === "data",
        "Review destructuring and error handling. Dodo throws on API errors.",
        decl,
      );
      result = binding.name;
      if (!errorGuard) s.replace(decl.name, result.text);
      prefix = "data.";
    } else {
      expect(ts.isIdentifier(decl.name), "Review result binding.", decl);
      result = decl.name;
    }
    const refs = s.refs(result);
    expect(refs.length, "Check the unused SDK result.", decl);
    for (const ref of refs) {
      const expr = access(ref);
      const field = pathOf(expr).slice(result.text.length + 1);
      if (method === "createCheckout" && field === prefix + "attributes.url")
        s.replace(expr, result.text + ".checkout_url");
      else if (
        method === "getCustomer" &&
        field === prefix + "attributes.urls.customer_portal"
      )
        s.replace(expr, result.text + ".link");
      else if (
        method === "getSubscription" &&
        field === prefix + "attributes.status"
      ) {
        expect(
          ts.isReturnStatement(expr.parent),
          "Review subscription status comparisons. Trial, unpaid and cancellation states differ.",
          expr,
        );
        s.replace(expr, result.text + ".status");
        s.note(
          expr,
          "Compare Dodo states (pending, active, on_hold, past_due, paused, failed, cancelled, expired) with your access rules.",
          "check",
        );
      } else
        expect(
          false,
          "Review " +
            method +
            " response and error handling. Dodo throws on API errors.",
          expr,
        );
    }
    // Preserve the caller's fallback or error response before adding our own.
    const checkedUrl = (ref: ts.Identifier, followAlias: boolean): boolean => {
      let expr: ts.Node = access(ref);
      while (ts.isParenthesizedExpression(expr.parent)) expr = expr.parent;
      const p = expr.parent;
      if (
        followAlias &&
        ts.isVariableDeclaration(p) &&
        p.initializer === expr &&
        ts.isIdentifier(p.name) &&
        ts.isVariableDeclarationList(p.parent) &&
        p.parent.flags & ts.NodeFlags.Const
      ) {
        return s.refs(p.name).some((use) => checkedUrl(use, false));
      }
      if (ts.isIfStatement(p)) return p.expression === expr;
      if (ts.isConditionalExpression(p)) return p.condition === expr;
      if (ts.isPrefixUnaryExpression(p))
        return p.operator === ts.SyntaxKind.ExclamationToken;
      if (!ts.isBinaryExpression(p)) return false;
      const op = p.operatorToken.kind;
      if (
        [
          ts.SyntaxKind.QuestionQuestionToken,
          ts.SyntaxKind.BarBarToken,
          ts.SyntaxKind.AmpersandAmpersandToken,
        ].includes(op)
      )
        return p.left === expr;
      const other = p.left === expr ? p.right : p.left;
      return (
        [
          ts.SyntaxKind.EqualsEqualsToken,
          ts.SyntaxKind.EqualsEqualsEqualsToken,
          ts.SyntaxKind.ExclamationEqualsToken,
          ts.SyntaxKind.ExclamationEqualsEqualsToken,
        ].includes(op) &&
        (other.kind === ts.SyntaxKind.NullKeyword ||
          (ts.isIdentifier(other) && other.text === "undefined"))
      );
    };
    const needsUrlGuard =
      method === "createCheckout" && !refs.some((ref) => checkedUrl(ref, true));
    const stmt = decl.parent.parent;
    const pad = " ".repeat(
      s.file.getLineAndCharacterOfPosition(stmt.getStart()).character,
    );
    if (errorGuard) {
      const guard = errorGuard;
      expect(
        !refs.some((r) => r.getStart() <= guard.end),
        "Review data references inside the error branch.",
        guard,
      );
      const branch = ts.isBlock(guard.thenStatement)
        ? guard.thenStatement.statements[0]
        : guard.thenStatement;
      const lines = [
        "let " + result.text + ";",
        "try {",
        "  " +
          result.text +
          " = await " +
          replacement.replaceAll("\n", "\n  ") +
          ";",
        "} catch (" + errorName + ") {",
        "  if (!(" + errorName + " instanceof Error)) throw " + errorName + ";",
        "  " + branch.getText(),
        "}",
      ];
      if (needsUrlGuard)
        lines.push(
          "if (!" +
            result.text +
            '.checkout_url) throw new Error("Missing Dodo checkout URL");',
        );
      s.replace(stmt, lines.join("\n" + pad), guard);
      return;
    }
    if (needsUrlGuard) {
      const indent = " ".repeat(
        s.file.getLineAndCharacterOfPosition(stmt.getStart()).character,
      );
      s.edits.push({
        start: stmt.end,
        end: stmt.end,
        text:
          s.nl +
          indent +
          "if (!" +
          result.text +
          '.checkout_url) throw new Error("Missing Dodo checkout URL");',
      });
    }
  }
  s.replace(call, replacement);
}

export function migrateSdk(
  s: Source,
  imports: ts.ImportDeclaration[],
  map: Mapping,
  client: string,
) {
  let used = false,
    removedSetup = false;
  for (const imp of imports) {
    const bindings = imp.importClause?.namedBindings;
    expect(
      bindings &&
        ts.isNamedImports(bindings) &&
        !imp.importClause?.name &&
        !imp.importClause?.isTypeOnly,
      "Use named SDK imports or port this import manually.",
      imp,
    );
    for (const spec of bindings.elements) {
      expect(
        !spec.propertyName || ts.isIdentifier(spec.propertyName),
        "Review quoted SDK imports manually.",
        spec,
      );
      const method = (spec.propertyName ?? spec.name).text;
      const refs = s.refs(spec.name);
      expect(
        refs.length && !spec.isTypeOnly,
        "Review unused or type-only SDK import " + method + ".",
        spec,
      );
      for (const id of refs) {
        const call = id.parent;
        expect(
          ts.isCallExpression(call) &&
            call.expression === id &&
            !call.typeArguments,
          "Review indirect SDK usage of " + method + ".",
          id,
        );
        if (method === "lemonSqueezySetup") {
          const config = fields(call.arguments[0], ["apiKey"]);
          const key = config.get("apiKey");
          expect(
            call.arguments.length === 1 &&
              key &&
              envName(key)?.endsWith("_API_KEY") &&
              ts.isExpressionStatement(call.parent) &&
              call.parent.parent === s.file,
            "Review SDK initialization and how credentials are selected.",
            call,
          );
          removedSetup = true;
          s.replace(call.parent, "");
          s.note(call, "Remove global Lemon Squeezy setup.");
          continue;
        }
        used = true;
        let replacement: string;
        if (method === "createCheckout") {
          expect(
            ts.isAwaitExpression(call.parent) &&
              ts.isVariableDeclaration(call.parent.parent),
            "Assign the awaited checkout to a local const.",
            call,
          );
          replacement = checkout(s, call, map, client);
        } else {
          expect(
            ["cancelSubscription", "getSubscription", "getCustomer"].includes(
              method,
            ),
            "Port " + method + " manually.",
            call,
          );
          const arg = call.arguments[0],
            customer = method === "getCustomer";
          const key = customer ? "CUSTOMER_ID" : "SUBSCRIPTION_ID";
          const idName = customer ? "dodoCustomerId" : "dodoSubscriptionId";
          const reason =
            "Resolve a Dodo " +
            (customer ? "customer" : "subscription") +
            " ID before calling " +
            method +
            ". Use " +
            idName +
            " for the mapped value.";
          expect(call.arguments.length === 1 && arg, reason, call);
          let input: string;
          const old = envName(arg);
          if (old?.endsWith("_" + key)) {
            const target = old.replace(/^LEMON_?SQUEEZY_/, "DODO_PAYMENTS_");
            s.env.add(target);
            input = "process.env." + target + "!";
          } else {
            expect(pathOf(arg).split(".").at(-1) === idName, reason, arg);
            input = arg.getText();
            s.note(
              arg,
              "Confirm " +
                idName +
                " belongs to the authenticated account in this environment.",
              "check",
            );
          }
          if (customer)
            replacement =
              client + ".customers.customerPortal.create(" + input + ")";
          else if (method === "getSubscription")
            replacement = client + ".subscriptions.retrieve(" + input + ")";
          else
            replacement =
              client +
              ".subscriptions.update(" +
              input +
              ", { cancel_at_next_billing_date: true })";
        }
        rewriteResult(s, call, method, replacement);
        s.note(
          call,
          method +
            " → " +
            replacement.slice(
              client.length + 1,
              replacement.indexOf("(", client.length),
            ),
        );
      }
    }
    s.replace(imp, "");
  }
  expect(
    used,
    "Keep standalone " + sdk + " setup until all callers have moved.",
  );
  return removedSetup;
}

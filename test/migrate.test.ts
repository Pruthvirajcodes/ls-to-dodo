import { apply } from "../src/write";
import { test, expect, describe } from "bun:test";
import {
  cpSync,
  mkdirSync,
  symlinkSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { Webhook } from "standardwebhooks";
import { parseMapping } from "../src/mapping";
import { migrate } from "../src/migrate";
import { sdk } from "../src/ast";

const read = (path: string) => readFileSync(path, "utf8");
const checkout = read("fixtures/saas/app/api/checkout/route.ts");
const hook = read("fixtures/saas/app/api/webhook/route.ts");
const map = parseMapping(JSON.parse(read("fixtures/saas/ids.json")));
const run = (before: string) => migrate([{ path: "billing.ts", before }], map);
const cmd = (args: string[], cwd: string, input?: string) => {
  const res = spawnSync(args[0], args.slice(1), {
    cwd,
    input,
    encoding: "utf8",
  });
  if (res.status !== 0) throw Error(res.stderr + res.stdout);
  return res.stdout;
};

describe("binding and mapping", () => {
  test("variant IDs never implicitly match product IDs", () => {
    const products = [
      { metadata: { ls_product_id: "481205" }, product_id: "pdt_test" },
    ];
    expect(parseMapping(products).size).toBe(0);
    expect(
      migrate([{ path: "pay.ts", before: checkout }], parseMapping(products))
        .review,
    ).toBe(1);
    expect(parseMapping({ "481205": "pdt_monthly" }).get("481205")).toBe(
      "pdt_monthly",
    );
    expect(() => parseMapping({ "42": 'pdt_"; foo()' })).toThrow();
    expect(() =>
      parseMapping({ items: products, variantProducts: { "1": "222" } }),
    ).toThrow();
  });
  test("preserves shadows, directives and line endings", () => {
    const before =
      '"use server";\n' +
      checkout +
      "\nfunction echo(createCheckout: () => void) { createCheckout() }\n";
    const result = run(before.replaceAll("\n", "\r\n")).files[0].after;
    expect(result.startsWith('"use server";\r\nimport DodoPayments')).toBe(
      true,
    );
    expect(result).toContain("createCheckout() }");
    expect(result).not.toMatch(/(?<!\r)\n/);
  });
  test("ignores strings in comments and unrelated methods", () => {
    expect(
      run("// " + sdk + '\nstore.createCheckout("order")').files,
    ).toHaveLength(0);
  });
  for (const [reason, before] of Object.entries({
    client: '"use client";\n' + checkout,
    callback: checkout + "\nuse(createCheckout)",
    error: checkout.replace(
      "return Response.json",
      "if(checkout.error) throw checkout.error; return Response.json",
    ),
    spread: checkout.replace("productOptions:", "...custom, productOptions:"),
    discount: checkout.replace(
      "productOptions:",
      "customPrice: 1200, productOptions:",
    ),
    "event shape": hook.replace("event.data.id", "event.data.attributes.total"),
    "unknown event": hook.replace("order_created", "dispute_created"),
    "additional guard": hook.replace(
      "!signature ||",
      "!session || !signature ||",
    ),
    "extra work": hook.replace("const event =", "record(); const event ="),
  }))
    test("keeps the whole file on " + reason, () => {
      expect(run(before).review).toBe(1);
      expect(run(before).patch).toBe("");
    });
});

for (const scenario of ["saas", "store"])
  test(
    scenario + " CLI dry run, git apply, --write, strict SDK types and rerun",
    async () => {
      const dir = mkdtempSync(resolve(".fixture-"));
      try {
        cpSync("fixtures/" + scenario, dir, { recursive: true });
        cmd(["git", "init", "-q"], dir);
        const args = [
          process.execPath,
          resolve("src/cli.ts"),
          ".",
          ...(scenario === "saas" ? ["--map", "ids.json"] : []),
        ];
        const compile = () =>
          cmd(
            [
              process.execPath,
              resolve("node_modules/typescript/bin/tsc"),
              "--noEmit",
            ],
            dir,
          );
        writeFileSync(
          join(dir, "tsconfig.json"),
          JSON.stringify({
            compilerOptions: {
              module: "esnext",
              moduleResolution: "bundler",
              target: "es2022",
              strict: true,
              skipLibCheck: true,
              types: ["node"],
            },
          }),
        );
        compile();
        const patch = cmd(args, dir);
        expect(patch).toContain("checkoutSessions.create");
        expect(read(join(dir, "package.json"))).not.toContain("dodopayments");
        cmd(["git", "apply", "--check", "-"], dir, patch);
        cmd([...args, "--write"], dir);
        cmd(["git", "apply", "--reverse", "--check", "-"], dir, patch);
        compile();
        expect(cmd(args, dir)).toBe("");
        const deps = JSON.parse(read(join(dir, "package.json"))).dependencies;
        expect(!!deps[sdk]).toBe(scenario === "store");
        if (scenario === "saas") {
          const key =
            "whsec_" +
            Buffer.from("test key for local webhook").toString("base64");
          const previous = { ...process.env };
          process.env.DODO_PAYMENTS_WEBHOOK_KEY = key;
          process.env.DODO_PAYMENTS_API_KEY = "test_key";
          const { POST } = await import(join(dir, "app/api/webhook/route.ts"));
          const body = JSON.stringify({
            type: "payment.succeeded",
            data: { payment_id: "pay_test" },
          });
          const request = (payload: string, date = new Date()) =>
            new Request("https://example.org", {
              method: "POST",
              body: payload,
              headers: {
                "webhook-id": "msg_test",
                "webhook-timestamp": String(Math.floor(+date / 1000)),
                "webhook-signature": new Webhook(key).sign(
                  "msg_test",
                  date,
                  body,
                ),
              },
            });
          try {
            await exerciseSdk(dir);
            delete process.env.DODO_PAYMENTS_API_KEY;
            delete process.env.DODO_PAYMENTS_WEBHOOK_KEY;
            await expect(POST(request(body))).rejects.toThrow(
              "Missing DODO_PAYMENTS_WEBHOOK_KEY",
            );
            process.env.DODO_PAYMENTS_WEBHOOK_KEY = key;
            expect((await POST(request(body))).status).toBe(204);
            expect((await POST(request(body + " "))).status).toBe(401);
            expect((await POST(request(body, new Date(0)))).status).toBe(401);
          } finally {
            for (const k of [
              "DODO_PAYMENTS_WEBHOOK_KEY",
              "DODO_PAYMENTS_API_KEY",
            ]) {
              if (previous[k] == null) delete process.env[k];
              else process.env[k] = previous[k];
            }
          }
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    30000,
  );

async function exerciseSdk(dir: string) {
  const originalFetch = globalThis.fetch;
  const env = {
    DODO_PAYMENTS_CUSTOMER_ID: "cus_test",
    DODO_PAYMENTS_SUBSCRIPTION_ID: "sub_test",
    DODO_PAYMENTS_ENVIRONMENT: "test_mode",
  };
  const previous = { ...process.env };
  Object.assign(process.env, env);
  const calls: unknown[] = [];
  const replies = [
    { checkout_url: "https://checkout.example/session" },
    { checkout_url: null },
    { link: "https://portal.example/session" },
    { status: "active" },
    { cancel_at_next_billing_date: true },
  ];
  globalThis.fetch = (async (input, init) => {
    const req = new Request(input, init);
    calls.push([req.method, req.url, req.body ? await req.json() : null]);
    return Response.json(replies.shift());
  }) as typeof fetch;
  try {
    const checkout = await import(join(dir, "app/api/checkout/route.ts"));
    const portal = await import(join(dir, "app/api/portal/route.ts"));
    const plan = await import(join(dir, "lib/subscription.ts"));
    expect(await (await checkout.POST()).json()).toEqual({
      url: "https://checkout.example/session",
    });
    await expect(checkout.POST()).rejects.toThrow("Missing Dodo checkout URL");
    expect(await (await portal.POST()).json()).toEqual({
      url: "https://portal.example/session",
    });
    expect(await plan.currentStatus()).toBe("active");
    await plan.cancelAtRenewal();
    const base = "https://test.dodopayments.com";
    const order = [
      "POST",
      base + "/checkouts",
      {
        product_cart: [{ product_id: "pdt_ProMonthly", quantity: 1 }],
        return_url: "https://acme.dev/billing",
      },
    ];
    expect(calls).toEqual([
      order,
      order,
      ["POST", base + "/customers/cus_test/customer-portal/session", null],
      ["GET", base + "/subscriptions/sub_test", null],
      [
        "PATCH",
        base + "/subscriptions/sub_test",
        { cancel_at_next_billing_date: true },
      ],
    ]);
  } finally {
    globalThis.fetch = originalFetch;
    for (const k of Object.keys(env)) {
      if (previous[k] == null) delete process.env[k];
      else process.env[k] = previous[k];
    }
  }
}

test("unported modules retain their shared Lemon Squeezy setup", () => {
  const r = migrate(
    [
      { path: "checkout.ts", before: checkout },
      { path: "license.ts", before: read("fixtures/store/license.ts") },
    ],
    map,
  );
  expect(r.patch).not.toContain("-lemonSqueezySetup");
  expect(r.files[0].notes[0].message).toContain("setup");
});
test("handles standalone calls, unsupported billing comparisons and destructured keys without guessing", () => {
  const direct =
    'import {createCheckout} from "' + sdk + '"; createCheckout("1",481205)';
  expect(run(direct).review).toBe(1);
  const status = read("fixtures/saas/lib/subscription.ts").replace(
    "attributes.status;",
    'attributes.status === "on_trial";',
  );
  expect(run(status).review).toBe(1);
  expect(
    run("const { LEMONSQUEEZY_API_KEY: secret } = process.env").review,
  ).toBe(1);
});
test("does not keep old keys hidden inside converted options", () => {
  expect(
    run(
      checkout.replace(
        '"https://acme.dev/billing"',
        "process.env.LEMONSQUEEZY_RETURN_URL!",
      ),
    ).review,
  ).toBe(1);
});
test("leaves grouped payment and subscription payloads for review", () => {
  expect(
    run(hook.replace('console.info("Paid", event.data.id);\n      break;', ""))
      .review,
  ).toBe(1);
});

test("matches the split createHmac and Buffer.from signature pattern", () => {
  const alternate =
    hook.slice(0, hook.indexOf("  const signature")) +
    `
  const hmac = crypto.createHmac("sha256",process.env.LEMONSQUEEZY_SIGNING_SECRET!);
  const digest = Buffer.from(hmac.update(raw).digest("hex"), "utf8");
  const signature = Buffer.from(request.headers.get("X-Signature") || "", "utf8");
  if (!crypto.timingSafeEqual(digest, signature)) {
    return new Response(null, {status:401});
  }
` +
    hook.slice(hook.indexOf("  const event"));
  expect(run(alternate).patch).toContain(".verify(raw");
  expect(
    run(
      alternate.replace(
        "!crypto.timingSafeEqual",
        "!authorized || !crypto.timingSafeEqual",
      ),
    ).patch,
  ).toBe("");
});

test("CLI skips secrets, ignored files, dependencies and symlinks", () => {
  const dir = mkdtempSync(resolve(".fixture-"));
  try {
    const snippet = read("fixtures/store/checkout.ts");
    writeFileSync(join(dir, ".gitignore"), "private.ts\n");
    writeFileSync(join(dir, "private.ts"), snippet);
    writeFileSync(
      join(dir, ".env.local"),
      "LEMONSQUEEZY_API_KEY=SECRET_DO_NOT_PRINT",
    );
    writeFileSync(join(dir, "pay.ts"), snippet);
    symlinkSync("private.ts", join(dir, "link.ts"));
    mkdirSync(join(dir, "node_modules"));
    writeFileSync(join(dir, "node_modules/other.ts"), snippet);
    const args = [process.execPath, resolve("src/cli.ts")];
    const audit = spawnSync(args[0], [...args.slice(1), "--audit"], {
      cwd: dir,
      encoding: "utf8",
    });
    expect(audit.stdout).toBe("");
    expect(audit.stderr).not.toContain("SECRET_DO_NOT_PRINT");
    expect(audit.stderr).toContain("1 scanned");
    cmd([...args, "--write"], dir);
    for (const name of ["private.ts", "link.ts", "node_modules/other.ts"])
      expect(read(join(dir, name))).toBe(snippet);
    expect(read(join(dir, "pay.ts"))).toContain("checkoutSessions.create");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("changed input aborts all --write edits before the first rename", () => {
  const dir = mkdtempSync(resolve(".fixture-"));
  try {
    const report = migrate(
      ["a.ts", "b.ts"].map((path) => ({ path, before: hook })),
    );
    writeFileSync(join(dir, "a.ts"), hook);
    writeFileSync(join(dir, "b.ts"), "concurrent edit");
    expect(() => apply(dir, report.files)).toThrow("b.ts changed");
    expect(read(join(dir, "a.ts"))).toBe(hook);
    expect(read(join(dir, "b.ts"))).toBe("concurrent edit");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("recognizes arrow routes, named crypto, length guard, secret and tenant metadata", () => {
  const before = hook
    .replace("import crypto", "import {createHmac,timingSafeEqual}")
    .replaceAll("crypto.", "")
    .replace(
      "export async function POST(request: Request) {",
      "export const POST = async (request: Request) => {",
    )
    .replace("process.env.LEMONSQUEEZY_WEBHOOK_SECRET!", "secret")
    .replace(
      "const raw =",
      "const secret = process.env.LEMONSQUEEZY_WEBHOOK_SECRET!;\n  const raw =",
    )
    .replace(
      "!signature ||",
      "!signature || signature.length !== digest.length ||",
    )
    .replace("event.data.id", "event.meta.custom_data.user_id");
  const r = run(before);
  expect(r.env).toEqual(["DODO_PAYMENTS_WEBHOOK_KEY"]);
  expect(r.patch).toContain("event.data.metadata.user_id");
  expect(r.patch).not.toContain("new DodoPayments");
});
test("only auto-uses explicitly mapped database IDs", () => {
  const before = read("fixtures/saas/app/api/portal/route.ts").replace(
    "process.env.LEMONSQUEEZY_CUSTOMER_ID!",
    "accountRow.customerId",
  );
  expect(run(before).review).toBe(1);
  expect(run(before.replace("customerId", "dodoCustomerId")).patch).toContain(
    "customerPortal.create(accountRow.dodoCustomerId)",
  );
});
test("audits refunds in isolation and edits only the owning package", () => {
  expect(run('switch (e) {case "order_refunded": break}').review).toBe(1);
  for (const extra of [[], [{ path: "package.json", before: "{}" }]]) {
    const r = migrate(
      [
        ...extra,
        { path: "apps/web/payment.ts", before: checkout },
        {
          path: "apps/web/package.json",
          before: read("fixtures/saas/package.json"),
        },
      ],
      map,
    );
    expect(r.patch).toContain("--- a/apps/web/package.json");
    expect(r.files[1].after).not.toContain(sdk);
    expect(
      r.files[0].notes.some((n) => n.message.includes("consuming package")),
    ).toBe(false);
  }
});

test("CLI single-file patches, invalid maps and parent ignore rules", () => {
  const dir = mkdtempSync(resolve(".fixture-"));
  try {
    mkdirSync(join(dir, ".git"));
    mkdirSync(join(dir, "web"));
    writeFileSync(join(dir, ".gitignore"), "web/private.ts\n");
    writeFileSync(join(dir, "web/private.ts"), hook);
    writeFileSync(join(dir, "web/route.ts"), hook);
    const args = [process.execPath, resolve("src/cli.ts")];
    expect(cmd([...args, "web"], dir)).not.toContain("private.ts");
    expect(cmd([...args, "web/route.ts"], dir)).toContain("--- a/route.ts");
    expect(() => cmd([...args, "--map", "web/route.ts"], dir)).toThrow(
      "Invalid --map",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("inserts imports correctly after removing a hoisted setup", () => {
  const statement = checkout.slice(
    checkout.indexOf("lemonSqueezySetup({"),
    checkout.indexOf("export async"),
  );
  const output = run(statement + checkout.replace(statement, "")).files[0]
    .after;
  expect(output.trimStart().startsWith("import DodoPayments")).toBe(true);
  expect(output).toContain("checkoutSessions.create");
});

describe("real-world billing routes", () => {
  test("keeps the client factory below all imports and allows object properties named Error", () => {
    const before =
      'import {URL} from "node:url";\n' +
      checkout +
      '\nconst labels = {Error: "failed"};\n';
    const after = run(before).files[0].after;
    expect(after).toContain("function dodo()");
    expect(after.lastIndexOf("import ")).toBeLessThan(
      after.indexOf("function dodo()"),
    );
    expect(run("const process = {env:{}};\n" + checkout).review).toBe(1);
  });
  test("retains defensive URL branches", () => {
    const before = checkout.replace(
      "return Response.json",
      "if (!checkout.data?.data.attributes.url) return new Response(null, {status:502}); return Response.json",
    );
    const after = run(before).files[0].after;
    expect(after).toContain("if (!checkout.checkout_url) return new Response");
    expect(after).not.toContain("Missing Dodo checkout URL");
  });
  test("points at the specific option that stopped migration", () => {
    const before = checkout.replace(
      "productOptions:",
      "customPrice: 999, productOptions:",
    );
    const reason = run(before).files[0].notes.find((n) =>
      n.message.includes("customPrice"),
    )!;
    expect(before.split("\n")[reason.line - 1]).toContain("customPrice");
  });
  test("understands namespace crypto and default signature values but refuses leftover signatures", () => {
    const before = hook
      .replace("import crypto", "import * as crypto")
      .replace('get("X-Signature")', 'get("X-Signature") ?? ""');
    expect(run(before).changed).toBe(1);
    expect(
      run(before + '\nconst extra = headers.get("X-Signature")').review,
    ).toBe(1);
  });
  test("typed custom fields and optional emails compile under strict TS", () => {
    const dir = mkdtempSync(resolve(".fixture-"));
    try {
      const typed = hook.replace(
        'console.info("Paid", event.data.id);',
        "const uid:string=event.meta.custom_data.user_id; console.info(uid);",
      );
      const optional = read("fixtures/store/checkout.ts").replace(
        "email: string",
        "email: string | undefined",
      );
      for (const [i, code] of [typed, optional].entries()) {
        const result = run(code);
        expect(result.changed).toBe(1);
        writeFileSync(join(dir, i + ".ts"), result.files[0].after);
      }
      cmd(
        [
          process.execPath,
          resolve("node_modules/typescript/bin/tsc"),
          "--strict",
          "--skipLibCheck",
          "--noEmit",
          "--target",
          "es2022",
          "--module",
          "esnext",
          "--moduleResolution",
          "bundler",
          "--types",
          "node",
          "0.ts",
          "1.ts",
        ],
        dir,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 15000);
});

test("keeps the original 502 branch when the checkout URL is assigned to a local", () => {
  const before = checkout
    .replace(
      "return Response.json({",
      "const url=checkout.data?.data.attributes.url;\n  if (!url) return new Response(null,{status:502});\n  return Response.json({",
    )
    .replace("url: checkout.data?.data.attributes.url", "url");
  const after = run(before).files[0].after;
  expect(after).toContain("const url=checkout.checkout_url");
  expect(after).not.toContain("Missing Dodo checkout URL");
});

test("documentation links do not hold SDK setup or block dependency cleanup", () => {
  const app = [
    { path: "route.ts", before: checkout },
    { path: "package.json", before: read("fixtures/saas/package.json") },
  ];
  const r = migrate(
    [
      ...app,
      {
        path: "README.md",
        before: "Uses " + sdk + " and https://shop.lemonsqueezy.com/checkout",
      },
    ],
    map,
  );
  expect(r.changed).toBe(2);
  expect(r.review).toBe(1);
  expect(r.files.find((f) => f.path === "package.json")?.after).not.toContain(
    sdk,
  );
  const embedded = migrate(
    [
      ...app,
      {
        path: "billing.vue",
        before:
          '<script setup lang="ts">import { getCustomer } from "' +
          sdk +
          '";</script>',
      },
    ],
    map,
  );
  expect(embedded.patch).toBe("");
});

test("using a URL as a result does not count as checking it", () => {
  for (const use of [
    'process.env.NODE_ENV ? url : "/mock"',
    "fallback ?? url",
    "enabled && url",
    "fallback || url",
  ]) {
    const before = checkout
      .replace(
        "return Response.json",
        "const url=checkout.data?.data.attributes.url; return Response.json",
      )
      .replace("url: checkout.data?.data.attributes.url", "url: " + use);
    expect(run(before).files[0].after).toContain("Missing Dodo checkout URL");
  }
});
test("review webhook metadata before passing its union type to application logic", () => {
  for (const code of [
    "grant(event.meta.custom_data.user_id);",
    "const uid=event.meta.custom_data.user_id; grant(uid);",
  ]) {
    const r = run(
      hook.replace('console.info("Paid", event.data.id);', code) +
        "\ndeclare function grant(uid: string): void;",
    );
    expect(r.patch).toBe("");
    expect(
      r.files[0].notes.some(
        (n) => n.kind === "review" && n.message.includes("metadata"),
      ),
    ).toBe(true);
  }
});

import { test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  readFileSync,
  readdirSync,
  mkdtempSync,
  rmSync,
  cpSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { agentPrompt, skill } from "../src/prompt";
import { lifecycle } from "../src/events";
import { migrate } from "../src/migrate";

const read = (file: string) => readFileSync(file, "utf8");
const run = (before: string, path = "route.ts") => migrate([{ before, path }]);
const notes = (before: string, path?: string) =>
  run(before, path)
    .files.flatMap((f) => f.notes)
    .map((n) => [n.line, n.message].join(" "))
    .join("\n");

test("standalone skill and prompt match the shared runbook", () => {
  expect(read("SKILL.md")).toBe(skill(agentPrompt()));
  expect(read("AGENT_PROMPT.md")).toBe(agentPrompt());
  expect(run(agentPrompt(), "RUNBOOK.md").files).toHaveLength(0);
});
test("transfer fixture compiles, CLI emits every finding, and writes only the requested file", () => {
  const dir = mkdtempSync(resolve(".fixture-"));
  const cli = (...args: string[]) =>
    spawnSync(
      process.execPath,
      [resolve("src/cli.ts"), ".", "--map", "ids.json", ...args],
      { cwd: dir, encoding: "utf8" },
    );
  try {
    cpSync("fixtures/transfer", dir, { recursive: true });
    const inputs = readdirSync(dir).map((path) => ({
      path,
      before: read(join(dir, path)),
    }));
    const r = migrate(inputs, new Map([["301", "pdt_TeamMonthly"]]));
    expect(r.review).toBe(4);
    expect(r.changed).toBe(2);
    const p = cli("--prompt");
    expect(p.status).toBe(0);
    expect(p.stdout).toBe(agentPrompt(r));
    expect(p.stdout).toContain("2 patch hunks");
    expect(p.stdout).toContain("Patch ranges `@@ -1,6 +1,13 @@`");
    expect(p.stdout).toEqual(
      agentPrompt(
        migrate([...inputs].reverse(), new Map([["301", "pdt_TeamMonthly"]])),
      ),
    );
    for (const f of r.files)
      for (const n of f.notes) {
        const loc = f.path + ":" + n.line;
        expect(p.stdout).toContain("`" + loc + "` " + n.message);
        if (n.kind !== "edit")
          expect(p.stdout).toContain(
            "[ ] " +
              (n.kind === "review" ? "Review" : "Check") +
              " `" +
              loc +
              "`",
          );
      }
    expect(p.stdout).toContain("renewals.ts:17");
    expect(p.stdout).toContain("upgrade.html:2");
    expect(p.stdout).toContain("metered billing");
    expect(p.stdout).toContain("proration");
    expect(p.stdout).toContain("first-party domain");
    expect(p.stdout).not.toContain("Buffer.from(");
    expect(cli("--prompt-out", "SKILL.md").stdout).toBe("");
    expect(read(join(dir, "SKILL.md"))).toBe(skill(p.stdout));
    expect(cli("--prompt-out", "MIGRATE_WITH_AGENT.md").status).toBe(0);
    expect(read(join(dir, "MIGRATE_WITH_AGENT.md"))).toBe(p.stdout);
    expect(cli("--prompt-out", "SKILL.md").status).toBe(1);
    expect(cli("--prompt-out", "billing.ts").status).toBe(1);
    expect(cli("--write", "--prompt").status).toBe(1);
    for (const f of inputs) expect(read(join(dir, f.path))).toBe(f.before);
    for (const stage of ["before", "after"]) {
      if (stage === "after") expect(cli("--write").status).toBe(0);
      const result = spawnSync(
        process.execPath,
        [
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
          ...inputs.filter((f) => f.path.endsWith(".ts")).map((f) => f.path),
        ],
        { cwd: dir, encoding: "utf8" },
      );
      expect(result.status, result.stdout + result.stderr).toBe(0);
    }
    for (const f of r.files) expect(read(join(dir, f.path))).toBe(f.after);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);

test("unknown switch payloads keep the whole lifecycle audit", () => {
  const before = Object.keys(lifecycle)
    .map((e) => 'handle("' + e + '");')
    .join("\n");
  const r = run(before);
  expect(r.patch).toBe("");
  for (const [i, [from, [to]]] of Object.entries(lifecycle).entries()) {
    expect(
      r.files[0].notes.some(
        (n) => n.line === i + 1 && n.message.includes(from + " → " + to),
      ),
    ).toBe(true);
  }
});
test("audits overlay scripts, literals, template links and raw-body middleware without rewriting", () => {
  expect(notes("window.LemonSqueezy.Url.Open(url)")).toContain(
    "Overlay Checkout",
  );
  expect(
    notes(
      "const url = `https://shop.lemonsqueezy.com/checkout/buy/${id}?aff=partner`",
    ),
  ).toContain("first-party");
  expect(
    notes(
      '<script src="https://app.lemonsqueezy.com/js/lemon.js" />',
      "page.tsx",
    ),
  ).toContain("Overlay Checkout");
  expect(
    notes('app.post("/", express.raw(), req=>req.get("X-Signature"))'),
  ).toContain("express.raw before express.json");
  expect(
    notes(
      'export const config={api:{bodyParser:false}};\nread(req.headers["x-signature"])',
    ),
  ).toContain("1 Next.js Pages Router");
  expect(notes('await c.req.text();\nc.req.header("X-Signature")')).toContain(
    "1 In Hono",
  );
  expect(
    notes('const data=await req.json();\nreq.headers.get("X-Signature")'),
  ).toContain("1 App Router");
  expect(
    notes(
      'const url="https://example.com"; // window.LemonSqueezy.Url.Open(url)',
    ),
  ).toBe("");
});
test("nested or primitive non-string custom values require review and prompts exclude source context", () => {
  const checkout = read("fixtures/store/checkout.ts");
  for (const value of ["{ nested: 3 }", "true", "42"]) {
    const r = run(checkout.replace("user_id: userId", "teamId: " + value));
    expect(r.patch).toBe("");
    expect(r.files[0].notes.some((n) => n.message.includes("non-string"))).toBe(
      true,
    );
  }
  const r = run(checkout.replace("email,", "email: 'private@example.com',"));
  expect(r.patch).toContain("private@example.com");
  expect(agentPrompt(r)).not.toContain("private@example.com");
  expect(agentPrompt(run("export const x=1"))).toContain("Skip git apply");
});

test("review remains conservative with mixed modules, REST payloads and optional custom fields", () => {
  const checkout = read("fixtures/store/checkout.ts");
  expect(
    run(
      checkout +
        "\nconst href = `https://shop.lemonsqueezy.com/checkout/${id}`",
    ).patch,
  ).toBe("");
  expect(run(checkout.replace("userId: string", "userId?: string")).patch).toBe(
    "",
  );
  expect(notes("const opts={checkout_data: {custom: {userId: 23}}}")).toContain(
    "flat metadata",
  );
  expect(notes('fetch("https://api.lemonsqueezy.com/v1/checkouts")')).toContain(
    "REST call",
  );
  expect(
    notes("const opts={variant_id:4,usage_based:true,license_key:license}"),
  ).toContain("metered billing");
  expect(
    agentPrompt(
      run('switch (ev) { case "subscription_untrusted details": break; }'),
    ),
  ).not.toContain("untrusted details");
  expect(
    agentPrompt(
      run(
        'import {"untrusted details" as fn} from "@lemonsqueezy/lemonsqueezy.js"; fn()',
      ),
    ),
  ).not.toContain("untrusted details");
});

test("keep mapped customer expressions local to the patch", () => {
  const before = read("fixtures/transfer/portal.ts").replace(
    "getCustomer(dodoCustomerId)",
    'getCustomer(row["private label"].dodoCustomerId)',
  );
  const r = run(before);
  expect(r.patch).toContain('row["private label"].dodoCustomerId');
  expect(agentPrompt(r)).not.toContain("private label");
});
test("ignore documentation hosts without missing checkout links on the same line", () => {
  const docs = "[Guide](https://docs.lemonsqueezy.com/help/checkout)";
  expect(notes(docs, "README.md")).toBe("");
  expect(
    notes(
      docs + " [Buy](https://shop.lemonsqueezy.com/checkout/buy/123)",
      "README.md",
    ),
  ).toContain("first-party");
});

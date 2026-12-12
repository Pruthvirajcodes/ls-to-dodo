import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { migrate } from "../src/migrate";
import { parseMapping } from "../src/mapping";

// The landing page shows tool output as static HTML. These checks fail when
// the tool's output drifts, so the page can't show a diff the tool won't make.
const html = readFileSync("web/index.html", "utf8");
const path = "app/api/checkout/route.ts";
const report = migrate(
  [
    "app/api/portal/route.ts",
    "app/api/webhook/route.ts",
    "lib/subscription.ts",
    "package.json",
    path,
  ].map((file) => ({
    path: file,
    before: readFileSync("fixtures/saas/" + file, "utf8"),
  })),
  parseMapping(JSON.parse(readFileSync("fixtures/saas/ids.json", "utf8"))),
);
const file = report.files.find((f) => f.path === path)!;

async function collect(selector: string) {
  const found: string[] = [];
  await new HTMLRewriter()
    .on(selector, {
      element() {
        found.push("");
      },
      text(chunk) {
        found[found.length - 1] += chunk.text;
      },
    })
    .transform(new Response(html))
    .text();
  return found.map((text) =>
    text
      .replaceAll("&quot;", '"')
      .replaceAll("&gt;", ">")
      .replaceAll("&lt;", "<")
      .replaceAll("&amp;", "&")
      .replace(/\s+/g, " ")
      .trim(),
  );
}
const squash = (text: string) =>
  text
    .split("\n")
    .map((row) => row.replace(/\s+/g, " ").trim())
    .join("\n");

test("the hero diff is a real hunk from the Next.js example", async () => {
  const removed = await collect("#proofDiff .del code");
  const added = await collect("#proofDiff .add code");
  expect(html).toContain('<div class="file">' + path + "</div>");
  expect(removed.length).toBeGreaterThan(0);
  expect(squash(file.before)).toContain(removed.join("\n"));
  expect(squash(file.after)).toContain(added.join("\n"));
  expect(squash(file.after)).not.toContain(removed.join("\n"));
});

test("the hero audit notes and counts match the tool's report", async () => {
  const kinds = await collect("#proofNotes b");
  const lines = await collect("#proofNotes i");
  const messages = await collect("#proofNotes span");
  expect(kinds.length).toBe(3);
  const notes = file.notes.map((n) => [n.kind, n.line, n.message].join(" "));
  kinds.forEach((kind, i) =>
    expect(notes).toContain([kind, lines[i], messages[i]].join(" ")),
  );
  const [caption] = await collect("#proofCaption");
  expect(caption).toContain("edits " + report.changed + " files");
  expect(caption).toContain("lists " + report.checks + " things to check");
});

import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { migrate } from "../src/migrate";
import { viewer } from "../web/viewer";

test("each original line has exactly one audit target after diff alignment", async () => {
  const path = "app/api/webhook/route.ts";
  const before = readFileSync("fixtures/saas/" + path, "utf8");
  const { after } = migrate([{ path, before }]).files[0];
  const original = before.trimEnd().split("\n");
  for (const unified of [false, true]) {
    const targets: number[] = [];
    const html = viewer(before, after, path, unified);
    const parser = new HTMLRewriter().on("[data-old]", {
      element(node) {
        targets.push(Number(node.getAttribute("data-old")));
      },
    });
    await parser.transform(new Response(html)).text();
    expect(targets).toEqual(original.map((_, i) => i + 1));
  }
});

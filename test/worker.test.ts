import { describe, expect, test } from "bun:test";
import worker from "../worker/index";

function makeEnv() {
  const seen: string[] = [];
  const env = {
    ASSETS: {
      async fetch(req: Request) {
        const u = new URL(req.url);
        seen.push(u.pathname + u.search);
        return new Response("ok:" + u.pathname, { status: 200 });
      },
    },
  };
  return { env, seen };
}

describe("ls-to-dodo worker routing", () => {
  test("redirects /ls-to-dodo to /ls-to-dodo/ preserving query string", async () => {
    const { env, seen } = makeEnv();
    const res = await worker.fetch(new Request("https://pruthvii.com/ls-to-dodo?ref=x"), env);
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("https://pruthvii.com/ls-to-dodo/?ref=x");
    expect(seen).toEqual([]);
  });

  test("strips /ls-to-dodo prefix for root and assets", async () => {
    const { env, seen } = makeEnv();
    await worker.fetch(new Request("https://pruthvii.com/ls-to-dodo/"), env);
    await worker.fetch(new Request("https://pruthvii.com/ls-to-dodo/ls-to-dodo.tgz"), env);
    await worker.fetch(new Request("https://pruthvii.com/ls-to-dodo/mark.svg"), env);
    expect(seen).toEqual(["/", "/ls-to-dodo.tgz", "/mark.svg"]);
  });

  test("serves root directly on workers.dev", async () => {
    const { env, seen } = makeEnv();
    const res = await worker.fetch(new Request("https://ls-to-dodo.example.workers.dev/"), env);
    expect(res.status).toBe(200);
    expect(seen).toEqual(["/"]);
  });
});

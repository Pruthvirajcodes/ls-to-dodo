#!/usr/bin/env node
import { readFileSync, readdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { parseArgs } from "node:util";
import ignore from "ignore";
import { migrate, isCode, type Input } from "./migrate";
import { assignment } from "./environment";
import { parseMapping } from "./mapping";
import { apply } from "./write";

const usage = `ls-to-dodo [directory] [--map ids.json] [--write | --audit]

Default: print a unified patch on stdout and the audit on stderr.
--map    Link LS variant IDs to Dodo product IDs.
--audit  Only show the report.
--write  Apply the displayed changes to disk. Review files stay untouched.
`;
function scan(root: string) {
  const inputs: Input[] = [];
  const skip = new Set([
    "node_modules",
    ".git",
    ".next",
    "dist",
    "build",
    "coverage",
    ".turbo",
    ".venv",
    ".output",
    ".cache",
  ]);
  function visit(dir: string, parents: ((p: string) => boolean)[]) {
    const entries = readdirSync(join(root, dir), { withFileTypes: true });
    const filters = parents.slice();
    if (entries.some((e) => e.isFile() && e.name === ".gitignore")) {
      const rules = ignore().add(
        readFileSync(join(root, dir, ".gitignore"), "utf8"),
      );
      filters.push((p) => rules.ignores(p.slice(dir.length)));
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const path = dir + entry.name;
      if (
        skip.has(entry.name) ||
        entry.isSymbolicLink() ||
        filters.some((f) => f(path + (entry.isDirectory() ? "/" : "")))
      )
        continue;
      if (entry.isDirectory()) visit(path + "/", filters);
      else if (
        entry.isFile() &&
        (isCode(path) || entry.name === "package.json")
      ) {
        if (/[\x00-\x1f\\]/.test(path))
          throw Error("Unsupported character in path.");
        inputs.push({ path, before: readFileSync(join(root, path), "utf8") });
      }
    }
  }
  visit("", []);
  return inputs;
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      map: { type: "string" },
      write: { type: "boolean" },
      audit: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return console.log(usage);
  if (positionals.length > 1 || (values.write && values.audit))
    throw Error(usage);
  const root = resolve(positionals[0] ?? ".");
  const map = values.map
    ? parseMapping(JSON.parse(readFileSync(values.map, "utf8")))
    : undefined;
  const inputs = scan(root);
  const report = migrate(inputs, map);
  console.error(
    "ls-to-dodo · " +
      inputs.length +
      (values.write ? " scanned · " : " scanned (dry run) · ") +
      report.changed +
      " changed · " +
      report.review +
      (report.review === 1 ? " file skipped · " : " files skipped · ") +
      report.checks +
      (report.checks === 1 ? " follow-up check" : " follow-up checks"),
  );
  for (const f of report.files) {
    console.error("\n" + f.path);
    for (const n of f.notes)
      console.error("  " + n.line + "  " + n.kind.padEnd(7) + " " + n.message);
  }
  if (report.env.length)
    console.error(
      "\nConfigure before testing (SDK reads API and webhook keys automatically)\n" +
        report.env.map(assignment).join("\n") +
        "\nInstall dependencies, typecheck and verify in test mode. Dodo API errors throw.",
    );
  if (values.write) {
    const edits = report.files.filter((f) => f.before !== f.after);
    apply(root, edits);
    console.error("Wrote " + edits.length + " files.");
  } else if (!values.audit) process.stdout.write(report.patch);
}
try {
  main();
} catch (e) {
  console.error("ls-to-dodo:", e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
}

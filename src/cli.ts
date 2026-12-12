#!/usr/bin/env node
import {
  readFileSync,
  writeFileSync,
  readdirSync,
  existsSync,
  lstatSync,
} from "node:fs";
import { resolve, join, dirname, relative, basename, sep } from "node:path";
import { parseArgs } from "node:util";
import ignore from "ignore";
import { version } from "../package.json";
import { isSource, skip } from "./paths";
import { migrate, type Input } from "./migrate";
import { assignment } from "./environment";
import { parseMapping } from "./mapping";
import { agentPrompt, skill } from "./prompt";
import { apply } from "./write";

const usage = `ls-to-dodo [directory or file] [--map ids.json] [--write | --audit | --prompt | --prompt-out FILE]

Default: print a unified patch on stdout and the audit on stderr.
--map    Link LS variant IDs to Dodo product IDs.
--audit  Only show the report.
--prompt Print a repo-specific migration prompt instead of a patch.
--prompt-out FILE  Create a Markdown runbook (use SKILL.md for skill frontmatter).
-v       Show version.
--write  Apply the displayed changes to disk. Review files stay untouched.
`;
function scan(root: string) {
  const inputs: Input[] = [];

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
        (isSource(path) || entry.name === "package.json")
      ) {
        if (/[\x00-\x1f\\]/.test(path))
          throw Error("Unsupported character in path.");
        inputs.push({ path, before: readFileSync(join(root, path), "utf8") });
      }
    }
  }
  const ancestors: ((p: string) => boolean)[] = [];
  const dirs: string[] = [];
  for (let dir = root; dirname(dir) !== dir; dir = dirname(dir)) {
    if (dir !== root) dirs.push(dir);
    if (existsSync(join(dir, ".git"))) {
      for (const parent of dirs.reverse()) {
        const file = join(parent, ".gitignore");
        if (!existsSync(file) || !lstatSync(file).isFile()) continue;
        const rules = ignore().add(readFileSync(file, "utf8"));
        const prefix = relative(parent, root).split(sep).join("/") + "/";
        ancestors.push((path) => rules.ignores(prefix + path));
      }
      break;
    }
  }
  visit("", ancestors);
  return inputs;
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      map: { type: "string" },
      write: { type: "boolean" },
      audit: { type: "boolean" },
      prompt: { type: "boolean" },
      "prompt-out": { type: "string" },
      version: { type: "boolean", short: "v" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.version) return console.log(version);
  if (values.map === "") throw Error("Provide a path to the --map JSON file.");
  if (values.help) return console.log(usage);
  const out = values["prompt-out"];
  if (out !== undefined && !/\.md$/i.test(out))
    throw Error("--prompt-out requires a new .md file.");
  if (
    positionals.length > 1 ||
    [values.write, values.audit, values.prompt, out].filter(Boolean).length > 1
  )
    throw Error(usage);
  const target = resolve(positionals[0] ?? ".");
  if (!existsSync(target)) throw Error("No such file or directory: " + target);
  const stat = lstatSync(target);
  if (
    !stat.isDirectory() &&
    (!stat.isFile() ||
      !isSource(target) ||
      /[\x00-\x1f\\]/.test(basename(target)))
  )
    throw Error("Select a repository directory, source file or template.");
  const root = stat.isDirectory() ? target : dirname(target);
  let map;
  if (values.map !== undefined) {
    try {
      map = parseMapping(JSON.parse(readFileSync(values.map, "utf8")));
    } catch (err) {
      throw Error(
        "Invalid --map " +
          values.map +
          ": " +
          (err instanceof SyntaxError
            ? "expected JSON"
            : err instanceof Error
              ? err.message
              : "cannot read file"),
      );
    }
  }
  const inputs = stat.isDirectory()
    ? scan(root)
    : [{ path: basename(target), before: readFileSync(target, "utf8") }];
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
      console.error(
        "  " +
          String(n.line).padStart(4) +
          "  " +
          n.kind.padEnd(7) +
          " " +
          n.message,
      );
  }
  if (report.env.length)
    console.error(
      "\nSet these server variables before testing\n" +
        report.env.map(assignment).join("\n") +
        "\nInstall dependencies, typecheck and verify in test mode. Dodo API errors throw.",
    );
  if (values.prompt || out) {
    const prompt = agentPrompt(report);
    if (!out) process.stdout.write(prompt);
    else {
      if (existsSync(out))
        throw Error("--prompt-out refuses to overwrite " + out);
      writeFileSync(
        out,
        basename(out) === "SKILL.md" ? skill(prompt) : prompt,
        { flag: "wx", mode: 0o600 },
      );
      console.error("Wrote " + out);
    }
  } else if (values.write) {
    const edits = report.files.filter((f) => f.before !== f.after);
    apply(root, edits);
    console.error(
      "Wrote " + edits.length + (edits.length === 1 ? " file." : " files."),
    );
  } else if (!values.audit) process.stdout.write(report.patch);
}
try {
  main();
} catch (e) {
  console.error("ls-to-dodo:", e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
}

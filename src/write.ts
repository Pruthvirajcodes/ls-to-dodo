import {
  lstatSync,
  readFileSync,
  writeFileSync,
  renameSync,
  rmSync,
  chmodSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { FileResult } from "./migrate";

// Stage every file before replacing any original. Keep each rename on the same
// filesystem so an interrupted write cannot leave a truncated source file.
export function apply(root: string, edits: FileResult[]) {
  const staged: { path: string; target: string }[] = [];
  try {
    for (const f of edits) {
      const target = join(root, f.path);
      const stat = lstatSync(target);
      if (
        !stat.isFile() ||
        stat.nlink !== 1 ||
        readFileSync(target, "utf8") !== f.before
      )
        throw Error(f.path + " changed or has multiple links. Aborting.");
      const path = target + "." + randomUUID() + ".tmp";
      staged.push({ path, target });
      writeFileSync(path, f.after, { mode: 0o600, flag: "wx" });
      chmodSync(path, stat.mode);
    }
    for (const f of staged) renameSync(f.path, f.target);
  } finally {
    for (const f of staged) rmSync(f.path, { force: true });
  }
}

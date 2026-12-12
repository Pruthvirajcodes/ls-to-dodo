import hljs from "highlight.js/lib/core";
import ts from "highlight.js/lib/languages/typescript";
import { diffArrays } from "diff";
hljs.registerLanguage("ts", ts);
export function escape(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
function lines(text: string) {
  return text.replace(/\r?\n$/, "").split(/\r?\n/);
}
function line(value: string | undefined, index: number, kind = "") {
  if (value === undefined) return '<div class="blank"></div>';
  return (
    '<div class="line ' +
    kind +
    '"><span>' +
    index +
    "</span><b>" +
    (kind === "add" ? "+" : kind === "del" ? "−" : "") +
    "</b><code>" +
    hljs.highlight(value, { language: "ts" }).value +
    "</code></div>"
  );
}
export function viewer(before: string, after?: string) {
  if (!after || before === after)
    return (
      '<div class="scroll single">' +
      lines(before)
        .map((v, i) => line(v, i + 1))
        .join("") +
      "</div>"
    );
  const chunks = diffArrays(lines(before), lines(after));
  if (matchMedia("(max-width: 760px)").matches) {
    let a = 1,
      b = 1;
    return (
      '<div class="splithead"><span>− Lemon Squeezy</span><span>+ Dodo Payments</span></div><div class="scroll single">' +
      chunks
        .map((c) =>
          c.value
            .map((v) => {
              if (c.removed) return line(v, a++, "del");
              if (c.added) return line(v, b++, "add");
              a++;
              return line(v, b++);
            })
            .join(""),
        )
        .join("") +
      "</div>"
    );
  }
  let left = 1,
    right = 1,
    html = "";
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    if (!chunk.added && !chunk.removed) {
      for (const v of chunk.value) html += line(v, left++) + line(v, right++);
    } else {
      const a = chunk.removed ? chunk.value : [];
      const b = chunk.added
        ? chunk.value
        : chunks[i + 1]?.added
          ? chunks[++i].value
          : [];
      for (let j = 0; j < Math.max(a.length, b.length); j++) {
        html +=
          line(a[j], j < a.length ? left++ : left, "del") +
          line(b[j], j < b.length ? right++ : right, "add");
      }
    }
  }
  return (
    '<div class="splithead"><span>− &nbsp; Lemon Squeezy</span><span>+ &nbsp; Dodo Payments</span></div><div class="scroll split">' +
    html +
    "</div>"
  );
}

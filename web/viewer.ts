import hljs from "highlight.js/lib/core";
import ts from "highlight.js/lib/languages/typescript";
import json from "highlight.js/lib/languages/json";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import markdown from "highlight.js/lib/languages/markdown";
import { isCode } from "../src/paths";
import { diffArrays } from "diff";
hljs.registerLanguage("xml", xml);
hljs.registerLanguage("yaml", yaml);
hljs.registerLanguage("md", markdown);
hljs.registerLanguage("ts", ts);
hljs.registerLanguage("json", json);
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
// Highlight whole files. Reopen multiline token spans across numbered rows.
function highlight(text: string, language: string) {
  if (!language) return lines(text).map(escape);
  const stack: string[] = [];
  return lines(hljs.highlight(text, { language }).value).map((row) => {
    const prefix = stack.join("");
    for (const [tag] of row.matchAll(/<span [^>]*>|<\/span>/g)) {
      if (tag === "</span>") stack.pop();
      else stack.push(tag);
    }
    return prefix + row + "</span>".repeat(stack.length);
  });
}
function line(
  value: string | undefined,
  number: string | number,
  kind: "" | "del" | "add" | "updated" = "",
  second?: string | number,
) {
  if (value === undefined) return '<div class="blank"></div>';
  const sign = kind === "del" ? "−" : kind === "add" ? "+" : "";
  return (
    "<div" +
    (kind === "add" || kind === "updated" ? "" : ' data-old="' + number + '"') +
    ' class="line ' +
    kind +
    '"><span>' +
    number +
    "</span>" +
    (second === undefined ? "" : "<span>" + second + "</span>") +
    "<b>" +
    sign +
    "</b><code>" +
    value +
    "</code></div>"
  );
}
export function viewer(
  before: string,
  after?: string,
  path = "",
  unified = matchMedia("(max-width:760px)").matches,
) {
  const language = /\.json$/i.test(path)
    ? "json"
    : /\.mdx?$/i.test(path)
      ? "md"
      : /\.ya?ml$/i.test(path)
        ? "yaml"
        : /\.(?:html?|vue|svelte|astro|liquid|mjml)$/i.test(path)
          ? "xml"
          : !path || isCode(path)
            ? "ts"
            : "";
  const old = highlight(before, language);
  if (!after || before === after)
    return (
      '<div class="scroll single">' +
      old.map((row, i) => line(row, i + 1)).join("") +
      "</div>"
    );
  const updated = highlight(after, language);
  const chunks = diffArrays(lines(before), lines(after));
  let a = 0,
    b = 0,
    html = "";
  if (unified) {
    for (const chunk of chunks)
      for (let j = 0; j < chunk.value.length; j++) {
        if (chunk.removed) html += line(old[a], ++a, "del", "");
        else if (chunk.added) html += line(updated[b], "", "add", ++b);
        else html += line(old[a], ++a, "", ++b);
      }
    return '<div class="scroll unified">' + html + "</div>";
  }
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    if (!chunk.added && !chunk.removed) {
      for (let j = 0; j < chunk.value.length; j++)
        html += line(old[a], ++a) + line(updated[b], ++b, "updated");
    } else {
      const deletes = chunk.removed ? chunk.value.length : 0;
      const adds = chunk.added
        ? chunk.value.length
        : chunks[i + 1]?.added
          ? chunks[++i].value.length
          : 0;
      for (let j = 0; j < Math.max(deletes, adds); j++) {
        html +=
          (j < deletes ? line(old[a], ++a, "del") : line(undefined, "")) +
          (j < adds ? line(updated[b], ++b, "add") : line(undefined, ""));
      }
    }
  }
  return (
    '<div class="splithead"><span>− &nbsp; Lemon Squeezy</span><span>+ &nbsp; Dodo Payments</span></div><div class="scroll split">' +
    html +
    "</div>"
  );
}

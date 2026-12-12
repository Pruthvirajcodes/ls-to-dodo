import { agentPrompt, skill } from "../src/prompt";
import { isCode, isSource, skip } from "../src/paths";
import { assignment, describeKey } from "../src/environment";
import "./style.css";
import {
  createIcons,
  ArrowRight,
  Clipboard,
  SquareTerminal,
  ChevronDown,
  FolderGit2,
  Upload,
  LockKeyhole,
  X,
  FileCode2,
  Download,
  RotateCcw,
  Check,
  Braces,
  FileDiff,
  ListChecks,
  Webhook,
  KeyRound,
  Maximize2,
  Minimize2,
} from "lucide";
import type { Report, Input } from "../src/migrate";
import { events, reviewEvents } from "../src/events";
import { birdArt, lemonArt } from "./art";
import { escape as esc, viewer } from "./viewer";

const icons = {
  ArrowRight,
  Clipboard,
  SquareTerminal,
  ChevronDown,
  FolderGit2,
  Upload,
  LockKeyhole,
  X,
  FileCode2,
  Download,
  RotateCcw,
  Check,
  Braces,
  FileDiff,
  ListChecks,
  Webhook,
  KeyRound,
  Maximize2,
  Minimize2,
};
const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const icon = (key: string) => '<i data-lucide="' + key + '"></i>';
const examples = import.meta.glob("../fixtures/**/*.{ts,json,html}", {
  eager: true,
  query: "?raw",
  import: "default",
}) as Record<string, string>;
const sample = $<HTMLSelectElement>("sample"),
  desk = $("desk"),
  go = $<HTMLButtonElement>("go"),
  workspace = document.querySelector(".workspace")!;
const fileInput = $<HTMLInputElement>("files"),
  dialog = $<HTMLDialogElement>("input");
let inputs: Input[] = [],
  map = "",
  index = 0,
  report: Report | undefined,
  tab = "Diff",
  worker: Worker | undefined;
const completed = new Set<string>();
desk.addEventListener("change", (e) => {
  const key = e.target;
  if (key instanceof HTMLInputElement && key.type === "checkbox") {
    if (key.checked) completed.add(key.value);
    else completed.delete(key.value);
  }
});
const showWorkspace = () =>
  workspace.scrollIntoView({
    block: "start",
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth",
  });
let toastTimer: number;
function toast(text: string) {
  $("toast").hidden = false;
  $("toast").textContent = text;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => ($("toast").hidden = true), 3800);
}
function copy(text: string, from: HTMLElement, done: string, failed: string) {
  const fallback = () => {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.cssText = "position:fixed;inset:0;opacity:0";
    document.body.append(area);
    area.select();
    try {
      toast(document.execCommand("copy") ? done : failed);
    } finally {
      area.remove();
      from.focus();
    }
  };
  if (navigator.clipboard)
    navigator.clipboard.writeText(text).then(() => toast(done), fallback);
  else fallback();
}
function loadExample() {
  const base = "../fixtures/" + sample.value + "/";
  inputs = Object.entries(examples)
    .filter(([p]) => p.startsWith(base) && !p.endsWith("ids.json"))
    .map(([p, before]) => ({ path: p.slice(base.length), before }));
  map = examples[base + "ids.json"] || "";
  sample.querySelector("[value=custom]")?.remove();
  reset();
}
function reset() {
  completed.clear();
  report = undefined;
  index = 0;
  tab = "Diff";
  render();
}
function custom(source: Input[], ids: string) {
  if (
    source.some(
      (f) => f.before.length > 120000 || f.before.split("\n").length > 2500,
    ) ||
    ids.length > 500000
  ) {
    toast("Use the CLI for files over 120 KB or 2,500 lines.");
    return false;
  }
  if (!sample.querySelector("[value=custom]"))
    sample.add(new Option("Your files", "custom"));
  sample.value = "custom";
  inputs = source;
  map = ids;
  reset();
  return true;
}
function finish() {
  go.disabled = false;
  for (const el of [
    sample,
    $<HTMLButtonElement>("tryPaste"),
    $<HTMLButtonElement>("paste"),
    $<HTMLButtonElement>("upload"),
  ])
    el.disabled = false;
  render();
}
function migrate() {
  if (!worker) {
    worker = new Worker(new URL("./worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = ({ data }) => {
      if (data.error) toast(data.error);
      else {
        report = data.report;
        index = Math.max(
          0,
          report?.files.findIndex((f) => f.before !== f.after) ?? 0,
        );
        tab = report?.changed ? "Diff" : "Audit";
      }
      finish();
      if (report) showWorkspace();
    };
    worker.onerror = () => {
      toast("The preview failed. Reload the page or run the CLI.");
      worker?.terminate();
      worker = undefined;
      finish();
    };
  }
  go.textContent = "Scanning…";
  $<HTMLButtonElement>("mapping").disabled = true;
  for (const el of [
    go,
    sample,
    $<HTMLButtonElement>("tryPaste"),
    $<HTMLButtonElement>("paste"),
    $<HTMLButtonElement>("upload"),
  ])
    el.disabled = true;
  worker.postMessage({ inputs, map });
}

function panel(r: Report) {
  if (tab === "Agent Prompt") {
    const text = agentPrompt(r);
    const lines = text
      .split("\n")
      .filter((line) => !line.startsWith("<!--"))
      .map((line) => {
        const kind = line.startsWith("#")
          ? "heading"
          : line.startsWith("**")
            ? "warning"
            : "";
        const content = esc(line).replace(/`([^`]+)`/g, "<code>$1</code>");
        return kind
          ? '<span class="run-' + kind + '">' + content + "</span>"
          : content;
      });
    return (
      '<section class="runbook"><h2>Migration runbook</h2><p>Use this prompt in your coding agent. It includes audit notes and file paths. Source code stays out.</p>' +
      '<div class="actions"><button id="copyPrompt">' +
      icon("clipboard") +
      'Copy Agent Prompt</button><button id="skill">' +
      icon("download") +
      "Download SKILL.md</button></div>" +
      '<pre tabindex="0" aria-label="Agent prompt preview">' +
      lines.join("\n") +
      "</pre></section>"
    );
  }
  if (tab === "Events")
    return (
      "<h2>Webhook reference</h2><p>These events differ in timing and payload. See Audit for the changes in your files.</p>" +
      Object.entries({ ...events, ...reviewEvents })
        .map(
          ([from, [to, note]]) =>
            '<div class="mapping"><code>' +
            from +
            "</code><span>→</span><code>" +
            to +
            "</code><p>" +
            note +
            "</p></div>",
        )
        .join("")
    );
  if (tab === "Environment")
    return (
      "<h2>Environment</h2><p>Set these on your server. Keep your existing Lemon Squeezy keys until the cutover.</p>" +
      (sample.value === "saas"
        ? "<p>This example serves one account. For multiple tenants, load the mapped customer and subscription IDs from the authenticated account.</p>"
        : "") +
      (r.env
        .map(
          (key) =>
            '<label class="key"><input type="checkbox" value="' +
            key +
            '" ' +
            (completed.has(key) ? "checked" : "") +
            "><span><code>" +
            assignment(key) +
            "</code><small>" +
            describeKey(key) +
            "</small></span></label>",
        )
        .join("") || "No new variables required.") +
      (r.env.length
        ? '<button id="template">' +
          icon("download") +
          "Download .env.example</button>"
        : "")
    );
  return (
    "<h2>Migration audit</h2>" +
    (!r.files.length
      ? "<p>No Lemon Squeezy code found. Try a file that imports the Lemon Squeezy SDK or handles its webhooks.</p>"
      : r.changed
        ? "<p><b>edit</b> is in the patch. <b>check</b> is behavior to verify after you apply it. <b>review</b> means the file was left alone for you to port. Dodo throws on API errors, so test each change in test mode.</p>"
        : "<p>Nothing here matched a pattern the tool rewrites, so there is no patch. Each <b>review</b> note is a place to port by hand. The Agent Prompt tab turns this list into a runbook for a coding agent.</p>") +
    r.files
      .map(
        (f, fileIndex) =>
          "<h3>" +
          esc(f.path) +
          "</h3>" +
          f.notes
            .map(
              (n) =>
                '<button data-jump="' +
                fileIndex +
                '" data-line="' +
                n.line +
                '" class="note ' +
                n.kind +
                '"><b>' +
                n.kind +
                "<i>" +
                n.line +
                "</i></b><span>" +
                esc(n.message) +
                "</span>" +
                icon("arrow-right") +
                "</button>",
            )
            .join(""),
      )
      .join("")
  );
}
function render() {
  const files = report?.files.length ? report.files : inputs,
    f = files[index];
  const diff = report?.files[index];
  const expanded = workspace.classList.contains("expanded");
  if (!go.disabled)
    go.innerHTML = report ? icon("rotate-ccw") + "Reset" : "Preview migration";
  go.classList.toggle("reset", !!report);
  $("tryExample").textContent =
    sample.value === "custom" ? "Back to your code" : "Try the example";
  $<HTMLButtonElement>("mapping").disabled = go.disabled;
  $("stat").textContent = report
    ? report.changed +
      " edited, " +
      report.review +
      " to review, " +
      report.checks +
      (report.checks === 1 ? " check" : " checks")
    : inputs.length +
      (inputs.length === 1 ? " file" : " files") +
      (map ? ", map loaded" : "");
  const nav = report
    ? '<div class="nav">' +
      Object.entries({
        Diff: "file-diff",
        Audit: "list-checks",
        Events: "webhook",
        Environment: "key-round",
        "Agent Prompt": "square-terminal",
      })
        .map(
          ([t, i]) =>
            '<button data-tab="' +
            t +
            '" class="' +
            (tab === t ? "active" : "") +
            '">' +
            icon(i) +
            t +
            "</button>",
        )
        .join("") +
      (report.patch
        ? '<button id="save" aria-label="Download patch">' +
          icon("download") +
          "<span>Download patch</span><small>Patch</small></button>"
        : "") +
      "</div>"
    : "";
  const list = files
    .map((item, i) => {
      const ext = item.path.endsWith(".json");
      return (
        '<button data-file="' +
        i +
        '" class="' +
        (i === index ? "selected" : "") +
        '">' +
        (ext
          ? icon("braces")
          : !isCode(item.path)
            ? icon("file-code-2")
            : /\.[cm]?jsx?$/.test(item.path)
              ? "<b>JS</b>"
              : "<b>TS</b>") +
        esc(item.path.replace(/^app\/api\//, "").replace(/^lib\//, "")) +
        (report?.files.length
          ? "<em>" +
            (item.before === report.files[i].after ? "!" : icon("check")) +
            "</em>"
          : "") +
        "</button>"
      );
    })
    .join("");
  const zoom =
    '<button id="zoom" aria-label="' +
    (expanded ? "Exit full screen" : "Full screen") +
    '">' +
    icon(expanded ? "minimize-2" : "maximize-2") +
    "</button>";
  const view =
    tab === "Diff" && f
      ? '<div class="editor"><aside><div class="bar">Files</div>' +
        list +
        '</aside><div class="pane"><div class="bar">' +
        icon("file-code-2") +
        "<span>" +
        esc(f.path) +
        "</span>" +
        (report ? "" : "<em>before<span>, Lemon Squeezy</span></em>") +
        zoom +
        "</div>" +
        (diff && diff.before === f.before && diff.after === f.before
          ? '<div class="reason">' +
            esc(
              (
                diff.notes.find((n) => !n.message.endsWith(" unchanged")) ??
                diff.notes[0]
              ).message,
            ) +
            "</div>"
          : "") +
        viewer(f.before, diff?.after, f.path) +
        "</div></div>"
      : report
        ? '<div class="details">' + zoom + panel(report) + "</div>"
        : "";
  desk.innerHTML = nav + view;
  createIcons({ icons });
  const selected = desk.querySelector<HTMLElement>("aside .selected");
  if (selected && selected.parentElement)
    selected.parentElement.scrollLeft =
      selected.offsetLeft - selected.parentElement.offsetLeft - 8;
}
desk.addEventListener("click", (e) => {
  const el = (e.target as HTMLElement).closest("button");
  if (!el) return;
  if (el.dataset.jump !== undefined) {
    index = Number(el.dataset.jump);
    tab = "Diff";
    render();
    const target = desk.querySelector<HTMLElement>(
      '[data-old="' + el.dataset.line + '"]',
    );
    if (target) {
      const scroller = target.parentElement!;
      scroller.scrollTop +=
        target.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top -
        scroller.clientHeight / 3;
      target.classList.add("focused");
    }
    return;
  }
  if (el.dataset.file) index = Number(el.dataset.file);
  else if (el.dataset.tab) tab = el.dataset.tab;
  else if (el.id === "zoom") {
    workspace.classList.toggle("expanded");
    const y = desk.querySelector(".scroll,.details")?.scrollTop ?? 0;
    render();
    desk.querySelector(".scroll,.details")?.scrollTo(0, y);
    return;
  } else if (el.id === "copyPrompt" && report) {
    copy(
      agentPrompt(report),
      el,
      "Agent prompt copied",
      "Copy unavailable. Download SKILL.md instead.",
    );
    return;
  } else if (["save", "template", "skill"].includes(el.id) && report) {
    const template = el.id === "template";
    const url = URL.createObjectURL(
      new Blob(
        [
          el.id === "skill"
            ? skill(agentPrompt(report))
            : template
              ? report.env.map(assignment).join("\n") + "\n"
              : report.patch,
        ],
        { type: "text/plain" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download =
      el.id === "skill" ? "SKILL.md" : template ? ".env.example" : "dodo.patch";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  render();
  if (e.detail === 0)
    desk
      .querySelector<HTMLElement>(
        el.dataset.file ? "aside .selected" : ".nav .active",
      )
      ?.focus({ preventScroll: true });
});
document.addEventListener("keydown", (e) => {
  if (
    e.key === "Escape" &&
    workspace.classList.contains("expanded") &&
    !document.querySelector("dialog[open]")
  ) {
    workspace.classList.remove("expanded");
    render();
  }
});

const mapDialog = $<HTMLDialogElement>("mapDialog");
const mapText = $<HTMLTextAreaElement>("mapText");
$("mapping").onclick = () => {
  mapText.value = map;
  mapDialog.showModal();
};
mapDialog.querySelector("form")!.onsubmit = (e) => {
  e.preventDefault();
  if (mapText.value.length > 500000) {
    mapText.setCustomValidity("Use the CLI for large ID maps.");
    mapText.reportValidity();
    return;
  }
  map = mapText.value.trim();
  mapDialog.close();
  reset();
  migrate();
};
mapText.oninput = () => mapText.setCustomValidity("");
$("paste").onclick = () => dialog.showModal();
document
  .querySelectorAll("[data-close]")
  .forEach((b) =>
    b.addEventListener("click", () => b.closest("dialog")?.close()),
  );
dialog.querySelector("form")!.onsubmit = (e) => {
  e.preventDefault();
  dialog.close();
  if (
    custom(
      [{ path: "billing.ts", before: $<HTMLTextAreaElement>("code").value }],
      $<HTMLTextAreaElement>("ids").value,
    )
  )
    migrate();
};
const choose = $<HTMLDialogElement>("choose");
$("upload").onclick = () => choose.showModal();
const folder = $<HTMLInputElement>("folder");
for (const [button, input] of [
  ["chooseFiles", fileInput],
  ["chooseFolder", folder],
] as const) {
  $(button).onclick = () => {
    choose.close();
    input.click();
  };
  input.onchange = async () => {
    const items = Array.from(input.files ?? [], (file) => ({
      file,
      path: file.webkitRelativePath
        ? file.webkitRelativePath.split("/").slice(1).join("/")
        : file.name,
    }));
    input.value = "";
    if (!items.length) return;
    const files = items.filter(
      ({ path }) =>
        !path.split("/").some((part) => skip.has(part)) &&
        (isSource(path) ||
          path.endsWith("/package.json") ||
          path === "package.json" ||
          path === "ids.json"),
    );
    if (!files.some((f) => f.path !== "ids.json" && isSource(f.path)))
      return toast(
        "Select source files or templates with optional package.json and ids.json.",
      );
    if (
      files.some(
        (f) => /[\x00-\x1f\\]/.test(f.path) || f.path.split("/").includes(".."),
      )
    )
      return toast("Unsupported file path.");
    if (new Set(files.map((f) => f.path)).size !== files.length)
      return toast(
        "Select the containing folder to preserve duplicate filenames.",
      );
    if (
      files.length > 150 ||
      files.reduce((n, f) => n + f.file.size, 0) > 500000
    )
      return toast("Use the CLI for projects over 150 files or 500 KB.");
    try {
      const source = await Promise.all(
        files
          .filter((f) => f.path !== "ids.json")
          .map(async (f) => ({ path: f.path, before: await f.file.text() })),
      );
      if (
        custom(
          source,
          (await files.find((f) => f.path === "ids.json")?.file.text()) || "",
        )
      )
        migrate();
    } catch {
      toast("Could not read the selection. Try selecting the files again.");
    }
  };
}
go.onclick = () => (report ? reset() : migrate());
sample.onchange = loadExample;
$("tryExample").onclick = () => {
  showWorkspace();
  if (!report && !go.disabled) migrate();
};
$("tryPaste").onclick = () => dialog.showModal();
// Show the download URL for wherever this copy of the page is served.
$("tgzUrl").textContent = new URL(
  "ls-to-dodo.tgz",
  location.href.split(/[?#]/)[0],
).href;
$("copyCli").onclick = () =>
  copy(
    $("cliSetup").textContent ?? "",
    $("copyCli"),
    "Install and audit commands copied",
    "Copy unavailable. Select the commands instead.",
  );
$("lemon").innerHTML = lemonArt;
$("bird").innerHTML = birdArt;
loadExample();
matchMedia("(max-width: 760px)").addEventListener("change", render);

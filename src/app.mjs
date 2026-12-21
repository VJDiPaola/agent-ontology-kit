// The offline build puts the shared modules in one module scope, with no imports.
const byId = id => document.getElementById(id);
const modal = byId("panel");
const form = byId("form");
const main = byId("main");
const filter = byId("search");
let data = validate(JSON.parse(byId("registry").textContent));
let selected = data.projects[0]?.id;
let dirty = false;
let editing = false;
let changed = false;

function notify(message = "", warning = false) {
  byId("status").classList.toggle("warning", warning);
  byId("status").textContent = message;
}

function download(name, text, type) {
  const href = URL.createObjectURL(new Blob([text], { type }));
  const a = element("a");
  a.download = name;
  a.href = href;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 30000);
}

function cancel() {
  if (!changed || confirm("Discard these form edits?")) modal.close();
}

byId("close").onclick = cancel;
modal.oncancel = event => { event.preventDefault(); cancel(); };
form.oninput = () => { if (editing) changed = true; };
window.addEventListener("beforeunload", event => {
  if (dirty || (modal.open && changed)) {
    event.preventDefault();
    event.returnValue = true;
  }
});

function panel(title, content, submit, action, extras = []) {
  editing = Boolean(submit);
  changed = false;
  byId("problem").textContent = "";
  byId("panel-title").textContent = title;
  byId("body").replaceChildren(...content);
  byId("body").scrollTop = 0;
  byId("bar").replaceChildren(...extras);
  if (submit) {
    const save = element("button", submit, "primary");
    save.type = "submit";
    byId("bar").append(button("Cancel", cancel), save);
  } else if (!extras.length) byId("bar").append(button("Done", cancel, "primary"));
  form.onsubmit = event => {
    event.preventDefault();
    if (!action) return;
    try { action(); } catch (error) { byId("problem").textContent = error.message; }
  };
  if (!modal.open) modal.showModal();
  const first = byId("body").querySelector("input,textarea");
  if (editing && first) first.focus();
  else byId("close").focus();
}

function commit(next, id = selected) {
  data = validate(next);
  selected = id;
  modal.close();
  filter.value = "";
  dirty = true;
  notify("Changes are in this tab. Save JSON to keep them, then open that file next time.");
  refresh();
  window.scrollTo(0, 0);
}

function choose(id) {
  selected = id;
  filter.value = "";
  modal.close();
  renderList();
  main.focus({ preventScroll: true });
  if (matchMedia("(max-width: 740px)").matches || main.getBoundingClientRect().top < 0) {
    main.scrollIntoView({ block: "start" });
  }
}

function showBrief(project) {
  const text = brief(trace(data, project));
  const area = element("textarea", undefined, "brief");
  area.setAttribute("aria-label", "Markdown brief");
  area.value = text;
  area.readOnly = true;
  const info = element("p", "Review before sharing. This includes project sources, evidence and shared rules.", "help");
  const copy = button("Copy brief", async () => {
    try {
      await navigator.clipboard.writeText(text);
      info.textContent = "Copied to your clipboard.";
    } catch {
      area.focus();
      area.select();
      info.textContent = "Text selected. Press Ctrl+C or Command+C to copy.";
    }
  }, "primary");
  panel("Agent brief", [info, area], null, null, [
    button("Save Markdown", () => download("brief-" + project.id.slice(8) + ".md", text, "text/markdown")), copy
  ]);
}

function compareEvidence(project) {
  const content = [element("p", "Each row looks for a primary record at that exact level. A blank row means the map has no such evidence. Check current status at the source.", "help")];
  for (const [level, definition] of Object.entries(levels)) {
    const { receipts } = evidence(project, level);
    const item = group("entry", group("tags", element("span", level, receipts.length ? "tag" : "tag amber")),
      element("p", definition));
    if (!receipts.length) item.append(element("p", "No primary record.", "muted"));
    for (const r of receipts) item.append(element("p", r.claim + " (" + r.checked + ")", "receipt"));
    content.push(item);
  }
  panel("Evidence levels", content);
}

function library() {
  const content = [];
  if (!data.sources.length) content.push(element("p", "Add your first project to create a source."));
  for (const s of data.sources) {
    const parent = data.sources.find(a => a.id === s.mirrorOf);
    const entry = group("entry", element("div", parent ? "Copy of " + parent.name : "Original", "eyebrow"),
      element("h3", s.name), element("p", s.location), element("small", s.id));
    const users = data.projects.filter(p => p.topics.some(t => t.source === (s.mirrorOf ?? s.id)));
    if (users.length) entry.append(element("p", "Used by " + users.map(p => p.name).join(", "), "help"));
    if (!data.example) {
      const actions = group("buttons", button("Edit", () => sourceEditor(data, s, parent, panel, commit), "text"));
      if (!parent) actions.append(button("+ Add a copy", () => sourceEditor(data, null, s, panel, commit), "text"));
      if (!users.length || parent) actions.append(button("Remove", () => {
        if (!confirm("Remove this source" + (parent ? "" : " and its copies") + " from this map?")) return;
        const next = structuredClone(data);
        next.sources = next.sources.filter(a => a.id !== s.id && a.mirrorOf !== s.id);
        commit(next);
      }, "text remove"));
      entry.append(actions);
    }
    content.push(entry);
  }
  panel("Source library", content);
}

function reviewQueue() {
  const content = [element("p", "Recheck primary evidence older than 90 days before using it for current status. A historical observation can still be correct.", "help")];
  const issues = review(data);
  if (!issues.length) content.push(element("p", "No items to review."));
  for (const issue of issues) {
    const item = group("entry", element("div", issue.kind, "eyebrow"), element("p", issue.detail));
    const buttons = group("buttons");
    for (const id of issue.projects) buttons.append(button(id, () => choose(id), "text"));
    if (!issue.projects.length) buttons.append(button("Inspect sources", library, "text"));
    item.append(buttons);
    content.push(item);
  }
  if (data.example) return panel("Review queue", content);
  const picker = element("input");
  picker.type = "file";
  picker.accept = ".json,application/json";
  picker.hidden = true;
  picker.onchange = async () => {
    const file = picker.files[0];
    if (!file) return;
    try {
      const older = parseRegistry(await file.text());
      const changes = compare(older, data);
      const description = element("p", file.name + " → current tab. Nothing was replaced. New or deleted records appear once by ID.", "help");
      const rows = changes.map(change => element("p", describeChange(change), "entry"));
      if (!rows.length) rows.push(element("p", "No record changes."));
      panel("Compare maps", [description, ...rows]);
    } catch (error) {
      byId("problem").textContent = "Could not compare. " + error.message;
    }
    picker.value = "";
  };
  panel("Review queue", [...content, picker], null, null,
    [button("Compare with older JSON", () => picker.click()), button("Done", cancel, "primary")]);
}

function sharedRules() {
  if (data.example) return panel("Shared rules", data.rules.map(r => element("p", r)));
  const rules = field("Rules for every brief, one per line", data.rules, "Get approval before sending messages.", "lines");
  panel("Shared rules", [element("p", "These appear in every project brief. Keep project-specific limits on each project.", "help"),
    rules.node], "Apply changes", () => commit({ ...data, rules: rules.read() }));
}

function guide() {
  panel("How to use this kit", [
    element("h3", "1. Start in chat"),
    element("p", "Open Agent Ontology Kit in your coding assistant and say “Build my ontology.” It looks back at accessible work, asks questions and saves a private map after your approval. Choose Build from history to copy the request with a link to the kit."),
    element("h3", "2. Review here if you prefer"),
    element("p", "Use Build from history to try sample drafts or compare your own files. Check proposed matches, fill gaps and choose the original when sources disagree. Save your review to keep the reasoning behind your decisions."),
    element("h3", "3. Keep evidence specific"),
    element("p", "Record the event and the day you checked it. Mark secondhand notes provisional. If an old claim changes, keep its record as superseded and add a new one."),
    element("h3", "4. Save JSON and reopen it"),
    element("p", "Save outside a public repository. This page stores nothing after you close it. Open your latest JSON to continue. Keep prior versions for recovery."),
    element("h3", "5. Share only what you intend"),
    element("p", "Review the agent brief and remove sensitive details before pasting into an assistant. Ask it to cite the source, state the limit and flag missing information. The kit never contacts the sources.")
  ]);
}

function icon(path) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const line = document.createElementNS(ns, "path");
  line.setAttribute("d", path);
  svg.append(line);
  return svg;
}

const glyphs = {
  folder: "M3 6c0-1 .7-2 2-2h5l2 3h7a2 2 0 0 1 2 2v1H7l-4 9ZM3 19l4-9h15l-4 10H4Z",
  file: "M5 3h9l5 5v13H5ZM14 3v6h5M9 13h6M9 17h4",
  database: "M4 6c0-5 16-5 16 0S4 11 4 6v12c0 5 16 5 16 0V6M4 12c0 5 16 5 16 0",
  layers: "m12 3 10 5-10 5L2 8ZM2 12l10 5 10-5M2 16l10 5 10-5",
  review: "M4 5h16v15H4ZM4 14h5l1 2h4l1-2h5M9 9l2 2 4-4",
  rules: "M3 6h6m4 0h8M3 12h11m4 0h3M3 18h4m4 0h10M9 4h4v4H9ZM14 10h4v4h-4ZM7 16h4v4H7Z",
  help: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 4 3l-1 1v1m0 3h.01",
  plus: "M12 5v14M5 12h14",
  save: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  tag: "M3 4v8l9 9 9-9-9-9H4ZM8 8h.01",
  calendar: "M4 5h16v16H4ZM8 3v4M16 3v4M4 10h16",
  check: "m5 12 4 4 10-10",
  branch: "M5 3v9a5 5 0 0 0 5 5h10m-4-4 4 4-4 4",
  diamond: "m12 3 9 9-9 9-9-9Z",
  arrow: "m9 6 6 6-6 6",
  idea: "M8 16c0-3-4-3-4-8a8 8 0 0 1 16 0c0 5-4 5-4 8ZM9 20h6m-5 3h4"
};
for (const [id, path] of Object.entries({
  open: "folder", save: "save", start: "plus", sources: "layers", review: "review", rules: "rules", guide: "help"
})) byId(id).prepend(icon(glyphs[path]));
document.addEventListener("keydown", event => {
  if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || document.querySelector("dialog[open]") || event.target === filter) return;
  event.preventDefault();
  filter.focus();
});

function revealSection(target) {
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  target.classList.add("highlight");
  setTimeout(() => target.classList.remove("highlight"), 1800);
}

function card(title, path, tone = "") {
  const node = element("section", undefined, "card " + tone);
  const heading = element("h2", title);
  heading.prepend(icon(path));
  node.append(heading);
  return node;
}

function bullets(items) {
  const ul = element("ul");
  for (const s of items) ul.append(element("li", s));
  return ul;
}

function projectPage(p) {
  const scoped = trace(data, p);
  const getBrief = button("Get agent brief ↗", () => showBrief(p), "primary");
  getBrief.prepend(icon(glyphs.file));
  const tools = group("tools", getBrief);
  if (!data.example) tools.append(button("Edit project", () => projectEditor(data, p, panel, commit), "quiet"));
  const aliases = group("aliases");
  if (p.aliases.length || p.externalIds.length) aliases.append(icon(glyphs.tag), element("span", "Also known as", "sr-only"));
  for (const s of [...p.aliases, ...p.externalIds]) {
    aliases.append(button(s, () => { filter.value = s; renderList(); filter.focus(); }, "chip"));
  }
  const facts = new Map();
  const sources = card("Where to check", glyphs.layers, "sources");
  for (const t of p.topics) {
    const s = scoped.sources.find(s => s.id === t.source);
    const record = group("record", element("div", t.topic, "eyebrow"), element("h3", s.name), element("p", s.location, "muted"));
    if (t.lastVerified) record.append(element("p", "Last verified as original · " + t.lastVerified, "muted"));
    const item = group("entry source-row", group("symbol", icon(glyphs.database)), record);
    for (const m of scoped.sources.filter(a => a.mirrorOf === s.id)) {
      record.append(group("mirror", icon(glyphs.branch), element("span", m.name), element("small", "Copy only")));
      facts.set(m.id, item);
    }
    if (!facts.has(s.id)) facts.set(s.id, item);
    sources.append(item);
  }

  const evidence = card("What the evidence supports", "M3 12h4l3-8 4 16 3-8h4", "evidence");
  if (!p.receipts.length) evidence.append(element("p", "No dated evidence yet. Add a record before making a claim.", "muted"));
  for (const r of p.receipts) {
    const source = scoped.sources.find(s => s.id === r.source);
    const label = r.confidence === "primary" ? "Primary record" : r.confidence;
    const confidence = element("span", label, r.confidence === "primary" ? "tag verified" : "tag amber");
    if (r.confidence === "primary") confidence.prepend(icon(glyphs.check));
    const tags = group("tags", element("span", r.level, "tag level"), confidence);
    const ladder = group("ladder");
    ladder.setAttribute("aria-hidden", "true");
    for (const level of Object.keys(levels)) {
      const strip = element("span", undefined, level === r.level ? "active" : "");
      strip.title = level;
      ladder.append(strip);
    }
    const item = group("entry", tags, element("p", r.claim, "receipt"), ladder,
      element("small", levels[r.level]), group("meta", icon(glyphs.file), element("span", source.name + " · " + r.reference)),
      group("meta dates", icon(glyphs.calendar), element("span", "Occurred " + r.occurred), element("span", "Checked " + r.checked)));
    evidence.append(item);
  }
  evidence.append(button("Compare all seven levels →", () => compareEvidence(p), "text compare"));
  const limits = card("Claim limits", "M12 2 3 6v5c0 5 5 9 9 11 4-2 9-6 9-11V6ZM8 12h8", "warm");
  limits.append(bullets(p.limits));
  const left = group("stack", sources);
  const right = group("stack", evidence, limits);
  if (p.questions.length) {
    const questions = card("Open questions", "M3 4h18v13H9l-6 4ZM9 9a3 3 0 1 1 5 2l-2 1m0 2h.01", "questions");
    questions.append(bullets(p.questions));
    left.append(questions);
  }
  if (p.decisions?.length) {
    const decisions = card("Owner decisions", "M4 12l5 5L20 6", "questions");
    decisions.append(bullets(p.decisions.map(d => d.question + " · " + d.answer + (d.decided ? " · " + d.decided : ""))));
    left.append(decisions);
  }
  if (p.workspace || scoped.related.length) {
    const context = card("Connections", "M9 15l6-6M7 10l-2 2a5 5 0 0 0 7 7l2-2M10 7l2-2a5 5 0 1 1 7 7l-2 2", "connections");
    if (p.workspace) context.append(element("p", p.workspace, "muted"));
    for (const other of scoped.related) context.append(button(other.name + " →", () => choose(other.id), "text"));
    left.append(context);
  }
  if (data.rules.length) {
    const rules = card("Shared rules", glyphs.rules, "rules");
    rules.append(bullets(data.rules));
    right.append(rules);
  }
  const map = connectionMap(scoped, (kind, id) => revealSection(kind === "evidence" ? evidence.querySelectorAll(".entry")[id ?? 0] : facts.get(id)), choose);
  const intro = group("intro", group("project-id", icon(glyphs.diamond), element("span", p.id)),
    element("h1", p.name), element("p", p.summary), aliases, tools);
  main.replaceChildren(group("hero", intro, map), group("columns", left, right));
}

function renderList() {
  const q = filter.value;
  const matches = search(data, q);
  const nav = byId("projects");
  byId("count").textContent = matches.length;
  nav.replaceChildren();
  if (!data.projects.length) {
    main.replaceChildren(group("empty", element("h1", "Start with one project"),
      element("p", "Give it a name, a source to check and a limit on what an assistant can say."),
      button("Create a project", () => projectEditor(data, null, panel, commit), "primary")));
    return;
  }
  let active;
  if (!normalize(q)) active = data.projects.find(p => p.id === selected);
  else {
    try { active = resolve(data, q); } catch { /* Require a choice for partial or ambiguous matches. */ }
  }
  for (const p of matches) {
    const item = button("", () => choose(p.id));
    item.append(group("project-mark", icon(glyphs.diamond)),
      group("project-label", element("span", p.name), element("small", p.id)), icon(glyphs.arrow));
    if (p === active) item.setAttribute("aria-current", "page");
    nav.append(item);
  }
  if (active) return projectPage(active);
  const empty = group("empty", element("h2", matches.length ? "Choose a project" : "No matching projects"),
    element("p", matches.length > 1 ? "Several names match. Pick the project you mean before using its evidence." :
      matches.length ? "This is a partial match. Confirm the project ID." : "Try an old name, part of a name or an ID."));
  for (const p of matches) empty.append(group("row", button(p.name + " · " + p.id, () => choose(p.id), "text")));
  empty.append(button("Clear search", () => { filter.value = ""; renderList(); filter.focus(); }));
  main.replaceChildren(empty);
}

function refresh() {
  const demo = data.example;
  byId("mode").textContent = demo ? "Fictional example" : "My project map";
  byId("mode").classList.toggle("demo", demo);
  byId("save").hidden = byId("add").hidden = demo;
  byId("start").classList.toggle("primary", demo);
  byId("sources").lastElementChild.textContent = data.sources.length;
  const issues = review(data);
  byId("review").lastElementChild.textContent = issues.length;
  byId("rules").lastElementChild.textContent = data.rules.length;
  const tip = byId("tip");
  tip.replaceChildren();
  if (demo) {
    const conflict = issues.find(item => item.kind === "ambiguity");
    const first = data.projects.find(p => p.id === conflict?.projects[0]);
    const name = first && trace(data, first).sharedNames[0];
    if (name) tip.append(element("strong", "Try a shared name"), "Several projects go by " + name + ". See how the kit handles it.",
      button("Search " + name + " →", () => { filter.value = name; renderList(); filter.focus(); }, "text"));
    else tip.append(element("strong", "Practice map"), "Inspect the sources, then choose Build from history to start your own review.");
  } else tip.append(element("strong", "Keep your map private"), "Save the JSON outside your public repository. Open it here to keep working.");
  tip.querySelector("strong").prepend(icon(demo ? glyphs.idea : glyphs.save));
  renderList();
}

byId("add").onclick = () => projectEditor(data, null, panel, commit);
byId("sources").onclick = library;
byId("rules").onclick = sharedRules;
byId("review").onclick = reviewQueue;
byId("guide").onclick = guide;
filter.oninput = renderList;
byId("save").onclick = () => {
  download("registry.json", JSON.stringify(data, null, 2) + "\n", "application/json");
  dirty = false;
  notify("Check your downloads for the latest registry.json. Keep that file private.");
};
byId("open").onclick = () => byId("upload").click();
byId("upload").onchange = async event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    const candidate = parseRegistry(await file.text());
    if (dirty && !confirm("Replace this tab's unsaved map with the selected file?")) return;
    data = candidate;
    selected = data.projects[0]?.id;
    dirty = false;
    filter.value = "";
    notify("Opened " + file.name + ". Changes stay in this tab until you save JSON.");
    refresh();
  } catch (error) {
    notify("Could not open the map. " + error.message, true);
  }
};
refresh();
setupHistory();

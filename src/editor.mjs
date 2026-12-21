// Widget helpers never interpret registry strings as HTML.
function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function group(className, ...children) {
  const node = element("div", undefined, className);
  node.append(...children);
  return node;
}

function button(label, action, className) {
  const node = element("button", label, className);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}

function field(label, value = "", hint = "", type = "text", required = false) {
  const multiline = type === "lines";
  const input = element(multiline ? "textarea" : "input");
  if (!multiline) input.type = type;
  input.placeholder = hint;
  input.required = required;
  input.value = multiline ? value.join("\n") : value;
  const node = element("label", label + (required ? " *" : ""));
  node.append(input);
  return { node, input, read: () => multiline ? input.value.split("\n").map(s => s.trim()).filter(Boolean) : input.value.trim() };
}

function choice(label, entries, value) {
  const node = element("label", label);
  const input = element("select");
  for (const [key, text] of entries) input.add(new Option(text, key));
  if (value !== undefined) input.value = value;
  node.append(input);
  return { node, input, read: () => input.value };
}

export function nextId(type, label, records) {
  const slug = label.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").slice(0, 60).replace(/^-|-$/g, "") || "item";
  const root = type + ":" + slug;
  let id = root;
  let n = 2;
  while (records.some(item => item.id === id)) id = root + "-" + n++;
  return id;
}

function projectEditor(data, project, panel, commit) {
  const p = project ?? {};
  const name = field("Project name", p.name, "Garden club", "text", true);
  const summary = field("What is it?", p.summary, "One sentence about the work", "text", true);
  const aliases = field("Other names, one per line", p.aliases ?? [], "Old name or nickname", "lines");
  const keep = element("input");
  keep.type = "checkbox";
  keep.checked = true;
  const rename = element("label", "Keep the old name as an alias");
  rename.className = "keep";
  rename.prepend(keep);
  rename.hidden = true;
  name.input.oninput = () => { rename.hidden = !project || normalize(name.read()) === normalize(p.name); };
  const limits = field("What should an assistant avoid claiming?", p.limits ?? [], "One limit per line", "lines", true);
  const questions = field("Open questions, one per line", p.questions ?? [], "What still needs checking?", "lines");
  const workspace = field("Workspace", p.workspace, "Where the work lives");
  const ids = field("External IDs, one per line", p.externalIds ?? [], "Old system IDs", "lines");
  const related = field("Related project IDs, one per line", p.related ?? [], "project:short-name", "lines");
  const advanced = element("details");
  advanced.append(element("summary", "Workspace, external IDs and related projects"), workspace.node, ids.node, related.node);
  const topics = [];
  const receipts = [];
  const decisions = [];
  const topicFields = element("div");
  const receiptFields = element("div");
  const decisionFields = element("div");
  const originals = data.sources.filter(s => !s.mirrorOf);
  let counter = 0;

  function syncTopics() {
    for (const t of topics) t.remove.hidden = topics.length === 1;
    for (const r of receipts) {
      const previous = r.source.read();
      r.source.input.replaceChildren();
      for (const t of topics) {
        r.source.input.add(new Option(t.topic.read() || "Topic " + t.key, t.key));
      }
      if (previous) r.source.input.value = previous;
      if (!r.source.read()) {
        r.source.input.add(new Option("Choose a topic", "", true, true), 0);
        r.source.input.value = "";
      }
    }
  }

  function addTopic(t = {}) {
    const box = element("fieldset");
    const topic = field("What question does it answer?", t.topic, "Availability", "text", true);
    const source = choice("Source", [["", "Create a new source"], ...originals.map(s => [s.id, s.name + " / " + s.id])], t.source);
    const title = field("Source name", "", "Reservation book", "text", true);
    const location = field("Where to check", "", "Workbook / Reservations tab", "text", true);
    const details = group("pair", title.node, location.node);
    const verified = field("Last verified as the original (optional)", t.lastVerified, "", "date");
    verified.input.max = localDate();
    const row = { topic, source, title, location, verified, key: String(++counter) };
    topics.push(row);
    const refresh = () => {
      details.hidden = Boolean(source.read());
      title.input.disabled = location.input.disabled = details.hidden;
    };
    source.input.addEventListener("change", () => {
      // The date belonged to the previous source.
      verified.input.value = source.read() && source.read() === t.source && topic.read() === t.topic ? t.lastVerified ?? "" : "";
      refresh();
    });
    topic.input.addEventListener("input", () => {
      if (t.topic) verified.input.value = source.read() === t.source && topic.read() === t.topic ? t.lastVerified ?? "" : "";
      syncTopics();
    });
    box.append(topic.node, source.node, details, verified.node);
    row.remove = button("Remove topic", () => {
      topics.splice(topics.indexOf(row), 1);
      box.remove();
      syncTopics();
    }, "text remove");
    box.append(row.remove);
    refresh();
    topicFields.append(box);
    syncTopics();
    return topic.input;
  }

  function addReceipt(r = {}) {
    const box = element("fieldset");
    const claim = field("What happened?", r.claim, "State only what you observed", "text", true);
    const source = choice("Cite the source for this topic", [], undefined);
    const reference = field("Evidence reference", r.reference, "Row, run ID or dated note", "text", true);
    const level = choice("Evidence level", Object.keys(levels).map(k => [k, k]), r.level);
    const explanation = element("p", levels[level.read()], "help");
    level.input.onchange = () => { explanation.textContent = levels[level.read()]; };
    const confidence = choice("Confidence", [["provisional", "Provisional"], ["primary", "Primary record"],
      ["superseded", "Superseded"]], r.confidence);
    const occurred = field("Happened on", r.occurred, "", "date", true);
    const checked = field("Checked on", r.checked, "", "date", true);
    const row = { claim, source, reference, level, confidence, occurred, checked };
    receipts.push(row);
    syncTopics();
    const match = topics.find(t => t.source.read() === r.source);
    if (match) {
      source.input.value = match.key;
      source.input.dataset.original = r.source;
    }
    box.append(claim.node, source.node, reference.node, level.node, explanation, confidence.node,
      group("pair", occurred.node, checked.node), button("Remove evidence", () => {
        receipts.splice(receipts.indexOf(row), 1);
        box.remove();
      }, "text remove"));
    receiptFields.append(box);
    return claim.input;
  }

  function addDecision(d = {}) {
    const box = element("fieldset");
    const question = field("Decision question", d.question, "Who confirmed it?", "text", true);
    const answer = field("Decision answer", d.answer, "What was decided?", "text", true);
    const decided = field("Decided on (optional)", d.decided, "", "date");
    decided.input.max = localDate();
    const row = { question, answer, decided };
    decisions.push(row);
    box.append(question.node, answer.node, decided.node, button("Remove decision", () => {
      decisions.splice(decisions.indexOf(row), 1);
      box.remove();
    }, "text remove"));
    decisionFields.append(box);
    return question.input;
  }

  (p.topics ?? [{}]).forEach(addTopic);
  (p.receipts ?? []).forEach(addReceipt);
  (p.decisions ?? []).forEach(addDecision);
  const content = [
    element("p", "Fields marked * are required. Leave out secrets and personal details. Save a JSON file after applying changes.", "help"),
    name.node, rename, summary.node, aliases.node,
    element("h3", "Where to check"), topicFields, button("+ Another topic", () => addTopic().focus(), "text"),
    limits.node, questions.node, element("h3", "Owner decisions"),
    element("p", "Optional. Decisions stay beside the summary and never count as primary evidence.", "help"),
    decisionFields, button("+ Add decision", () => addDecision().focus(), "text"),
    element("h3", "Dated evidence"),
    element("p", "Optional. Leave this empty until you can point to a specific record.", "help"),
    receiptFields, button("+ Add evidence", () => addReceipt().focus(), "text"), advanced
  ];
  panel(project ? "Edit project" : "Create a project", content, project ? "Apply changes" : "Create project", () => {
    const next = structuredClone(data);
    const id = p.id ?? nextId("project", name.read(), next.projects);
    const bindings = new Map();
    const updates = topics.map(t => {
      let source = t.source.read();
      if (!source) {
        const existing = next.sources.find(s => !s.mirrorOf &&
          normalize(s.name) === normalize(t.title.read()) && normalize(s.location) === normalize(t.location.read()));
        source = existing?.id ?? nextId("source", t.title.read(), next.sources);
        if (!existing) next.sources.push({ id: source, name: t.title.read(), location: t.location.read() });
      }
      bindings.set(t.key, source);
      return { topic: t.topic.read(), source, ...(t.verified.read() ? { lastVerified: t.verified.read() } : {}) };
    });
    const savedDecisions = decisions.map(d => ({
      question: d.question.read(), answer: d.answer.read(),
      ...(d.decided.read() ? { decided: d.decided.read() } : {})
    }));
    const record = {
      id, name: name.read(), aliases: aliases.read().filter(a => normalize(a) !== normalize(name.read())), externalIds: ids.read(), summary: summary.read(),
      ...(workspace.read() ? { workspace: workspace.read() } : {}), topics: updates,
      receipts: receipts.map(r => {
        const item = Object.fromEntries(Object.entries(r).map(([k, f]) => [k, f.read()]));
        item.source = bindings.get(item.source);
        if (!item.source) throw new Error("Choose a topic for each evidence record.");
        const prior = r.source.input.dataset.original;
        if (prior && prior !== item.source && !confirm("Move this evidence from " + prior + " to " + item.source + "? Verify the reference first. " + item.claim)) {
          throw new Error("Evidence source unchanged. Review the topic and reference before saving.");
        }
        return item;
      }),
      limits: limits.read(), questions: questions.read(), related: related.read(),
      ...(savedDecisions.length ? { decisions: savedDecisions } : {})
    };
    if (project && keep.checked && !rename.hidden && !record.aliases.some(a => normalize(a) === normalize(p.name))) {
      record.aliases.push(p.name);
    }
    if (project) next.projects[next.projects.findIndex(x => x.id === id)] = record;
    else next.projects.push(record);
    commit(next, id);
  });
}

function sourceEditor(data, current, original, panel, commit) {
  const name = field("Name", current?.name, "Weekly summary", "text", true);
  const location = field("Location", current?.location, "Folder or notebook section", "text", true);
  const content = [element("p", original ? "This copy points to " + original.name + ". Only the original can support a claim." :
    "This updates every project that uses the source. Changing its location clears the last verification date for each affected topic.", "help"),
    name.node, location.node];
  panel(current ? "Edit source" : "Add a copy", content, "Apply changes", () => {
    const next = structuredClone(data);
    const id = current?.id ?? nextId("source", name.read(), next.sources);
    const record = { id, name: name.read(), location: location.read() };
    if (original) record.mirrorOf = original.id;
    if (current) next.sources[next.sources.findIndex(s => s.id === id)] = record;
    else next.sources.push(record);
    if (current && record.location !== current.location) {
      for (const project of next.projects) {
        for (const topic of project.topics) if (topic.source === id) delete topic.lastVerified;
      }
    }
    commit(next);
  });
}

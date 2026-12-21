// Shared by the command line and the single-file browser app.
export const levels = {
  idea: "A concept was recorded.",
  draft: "An artifact exists for review.",
  local: "A test ran in a controlled environment.",
  deployed: "An artifact reached a target environment.",
  live: "Someone verified the running experience.",
  adopted: "Intended users used it.",
  impact: "An outcome was measured against a baseline."
};

// Raise this with a schema change and add a step to upgrades that rewrites the
// previous version, so older saved files keep opening.
export const version = 1;
const upgrades = {};

export function blank() {
  return { version, example: false, rules: [], projects: [], sources: [] };
}

export function parseRegistry(text) {
  return validate(parseDocument(text));
}

export function parseDocument(text) {
  const input = text.replace(/^\uFEFF/, "");
  const data = JSON.parse(input);
  // JSON.parse keeps the last duplicate field. Walk string tokens and object
  // boundaries after syntax validation to catch hidden overrides in hand edits.
  const stack = [];
  for (const [token] of input.matchAll(/"(?:[^"\\]|\\.)*"(?:\s*:)?|[{}]/g)) {
    if (token === "{") stack.push(new Set());
    else if (token === "}") stack.pop();
    else if (token.endsWith(":")) {
      const key = JSON.parse(token.slice(0, -1));
      const seen = stack.at(-1);
      if (seen.has(key)) throw new Error("Repeated JSON field " + key + ". Keep one value per field.");
      seen.add(key);
    }
  }
  return data;
}

export const normalize = value => value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
const names = p => [p.id, p.name, ...p.aliases, ...p.externalIds];

function requireThat(ok, message) {
  if (!ok) throw new Error(message);
}

export function fields(value, path, required, optional = []) {
  requireThat(value && typeof value === "object" && !Array.isArray(value), path + " must be an object.");
  for (const key of required) {
    requireThat(Object.hasOwn(value, key), path + " is missing " + key + ".");
  }
  for (const key of Object.keys(value)) {
    requireThat(required.includes(key) || optional.includes(key), path + " has unknown field " + key + ".");
  }
}

export function line(s, path) {
  requireThat(typeof s === "string" && s.trim() && s === s.trim() &&
    !/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(s),
    path + " must be one nonempty line without surrounding spaces or control characters.");
}

export function array(items, path, min = 0) {
  requireThat(Array.isArray(items) && items.length >= min,
    path + (min ? " needs at least one entry." : " must be an array."));
}

function unique(set, key, path) {
  const token = normalize(key);
  requireThat(!set.has(token), path + " duplicates " + key + ".");
  set.add(token);
}

export function lines(items, path, min = 0) {
  array(items, path, min);
  const seen = new Set();
  items.forEach((s, i) => {
    line(s, path + "[" + i + "]");
    unique(seen, s, path);
  });
}

export function date(s, path) {
  line(s, path);
  requireThat(/^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s, path + " needs a valid YYYY-MM-DD date.");
}

export function localDate(now = new Date()) {
  const pad = n => String(n).padStart(2, "0");
  return now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate());
}

function index(records, type) {
  array(records, type + "s");
  const map = new Map();
  for (const [i, record] of records.entries()) {
    const id = record?.id;
    requireThat(typeof id === "string" && id.length <= 100 && new RegExp("^" + type + ":[a-z0-9]+(-[a-z0-9]+)*$").test(id),
      type + "s[" + i + "].id must look like " + type + ":short-name and fit in 100 characters.");
    requireThat(!map.has(id), "Duplicate ID " + id + ".");
    map.set(id, record);
    line(record.name, id + ".name");
  }
  return map;
}

export function validate(data) {
  fields(data, "Registry", ["version", "example", "rules", "projects", "sources"]);
  requireThat(!(Number.isInteger(data.version) && data.version > version),
    "This file is version " + data.version + " and this kit reads up to version " + version + ". Update the kit.");
  while (Object.hasOwn(upgrades, data.version)) data = upgrades[data.version](data);
  requireThat(data.version === version && typeof data.example === "boolean",
    "Expected version " + version + " and a true or false example flag.");
  lines(data.rules, "rules");
  const sources = index(data.sources, "source");
  const projects = index(data.projects, "project");
  const external = new Set();
  function authority(id, path) {
    requireThat(sources.has(id), path + " must point to an existing source ID.");
    requireThat(!Object.hasOwn(sources.get(id), "mirrorOf"), path + " points to a mirror. Use the original source.");
  }
  for (const [id, s] of sources) {
    fields(s, id, ["id", "name", "location"], ["mirrorOf"]);
    line(s.location, id + ".location");
    if (Object.hasOwn(s, "mirrorOf")) authority(s.mirrorOf, id + ".mirrorOf");
  }
  for (const [id, p] of projects) {
    fields(p, id, ["id", "name", "aliases", "externalIds", "summary", "topics", "receipts",
      "limits", "questions", "related"], ["workspace", "decisions"]);
    line(p.summary, id + ".summary");
    if (Object.hasOwn(p, "decisions")) {
      array(p.decisions, id + ".decisions");
      for (const [i, d] of p.decisions.entries()) {
        const path = id + ".decisions[" + i + "]";
        fields(d, path, ["question", "answer"], ["decided"]);
        line(d.question, path + ".question");
        line(d.answer, path + ".answer");
        if (Object.hasOwn(d, "decided")) date(d.decided, path + ".decided");
      }
    }
    if (Object.hasOwn(p, "workspace")) line(p.workspace, id + ".workspace");
    for (const key of ["aliases", "externalIds", "questions", "related", "limits"]) {
      lines(p[key], id + "." + key, key === "limits" ? 1 : 0);
    }
    lines(names(p), id + " lookup names");
    for (const name of names(p).slice(1)) {
      requireThat(!/^(project|source):/.test(normalize(name)), id + " uses a reserved ID as a label.");
    }
    for (const key of p.externalIds) unique(external, key, id + ".externalIds");
    for (const other of p.related) {
      requireThat(other !== id && projects.has(other), id + ".related needs a different, existing project ID.");
    }
    array(p.topics, id + ".topics", 1);
    const topics = new Set();
    const allowed = new Set();
    for (const [i, t] of p.topics.entries()) {
      const path = id + ".topics[" + i + "]";
      fields(t, path, ["topic", "source"], ["lastVerified"]);
      if (Object.hasOwn(t, "lastVerified")) date(t.lastVerified, path + ".lastVerified");
      line(t.topic, path + ".topic");
      unique(topics, t.topic, id + ".topics");
      authority(t.source, path + ".source");
      allowed.add(t.source);
    }
    array(p.receipts, id + ".receipts");
    for (const [i, r] of p.receipts.entries()) {
      const path = id + ".receipts[" + i + "]";
      fields(r, path, ["level", "confidence", "claim", "source", "reference", "occurred", "checked"]);
      line(r.level, path + ".level");
      requireThat(Object.hasOwn(levels, r.level), path + ".level must be one of " + Object.keys(levels).join(", ") + ".");
      requireThat(["primary", "provisional", "superseded"].includes(r.confidence), path + " has an unknown confidence.");
      line(r.claim, path + ".claim");
      line(r.reference, path + ".reference");
      requireThat(allowed.has(r.source), path + ".source must be one of this project's topic sources.");
      date(r.occurred, path + ".occurred");
      date(r.checked, path + ".checked");
      requireThat(r.checked >= r.occurred, path + " was checked before it happened.");
    }
  }
  return data;
}

export function search(data, query = "") {
  const q = normalize(query);
  return data.projects.filter(p => names(p).some(s => normalize(s).includes(q)));
}

export function resolve(data, query) {
  const q = normalize(query);
  requireThat(q, "Enter a project name, alias, external ID or project ID.");
  const exact = data.projects.filter(p => names(p).some(s => normalize(s) === q));
  if (exact.length === 1) return exact[0];
  const candidates = exact.length ? exact : search(data, q);
  const ids = candidates.map(p => p.id).join(", ");
  throw new Error((exact.length ? "Ambiguous name." : "No exact match.") +
    (ids ? " Choose an ID: " + ids : " Try list to see project IDs."));
}

export function review(data, today = localDate(), days = 90) {
  date(today, "Review date");
  requireThat(Number.isSafeInteger(days) && days >= 0, "Review interval must be a nonnegative integer.");
  const issues = [];
  const labels = new Map();
  const used = new Set();
  for (const p of data.projects) {
    for (const name of names(p)) {
      const key = normalize(name);
      if (!labels.has(key)) labels.set(key, []);
      labels.get(key).push(p.id);
    }
    p.topics.forEach(t => used.add(t.source));
    const add = (kind, detail) => issues.push({ kind, projects: [p.id], detail });
    if (!p.receipts.some(r => r.confidence === "primary" && r.checked <= today)) {
      add("evidence", "No primary receipt as of " + today + ".");
    }
    for (const q of p.questions) add("question", q);
    for (const t of p.topics) {
      if (!t.lastVerified) continue;
      if (t.lastVerified > today) add("future", "Check the date on “" + t.topic + "”.");
      else if (Date.parse(today) - Date.parse(t.lastVerified) > days * 86400000) {
        add("age", "The source for “" + t.topic + "” was last verified " + t.lastVerified + ". Confirm it is still the original.");
      }
    }
    for (const r of p.receipts) {
      if (r.confidence === "superseded") continue;
      if (r.checked > today) add("future", "Check the date on " + r.reference + ".");
      else if (r.confidence === "provisional") add("provisional", r.claim);
      else if (Date.parse(today) - Date.parse(r.checked) > days * 86400000) {
        add("age", r.reference + " was last checked " + r.checked + ". Recheck before claiming current status.");
      }
    }
  }
  for (const [label, projects] of labels) {
    if (projects.length > 1) issues.push({ kind: "ambiguity", projects, detail: "Use a project ID for “" + label + "”." });
  }
  for (const s of data.sources) {
    if (!used.has(s.mirrorOf ?? s.id)) issues.push({ kind: "unused", projects: [], detail: s.id + " has no project." });
  }
  return issues;
}

// A scoped trace never pulls in the body of a neighboring project.
export function trace(data, project) {
  const ids = new Set(project.topics.map(t => t.source));
  const sources = data.sources.filter(s => ids.has(s.mirrorOf ?? s.id));
  const related = data.projects.filter(p => project.related.includes(p.id) || p.related.includes(project.id))
    .map(({ id, name }) => ({ id, name }));
  const sharedNames = names(project).slice(1).filter(name => data.projects.some(other =>
    project.id !== other.id && names(other).some(label => normalize(label) === normalize(name))));
  return { example: data.example, rules: data.rules, project, sources, related, sharedNames };
}

// A deployment cannot stand in for use, nor can use establish a particular deployment.
export function evidence(project, level, asOf = localDate()) {
  date(asOf, "Evidence date");
  requireThat(Object.hasOwn(levels, level), "Choose --level from " + Object.keys(levels).join(", ") + ".");
  const receipts = project.receipts.filter(r =>
    r.level === level && r.confidence === "primary" && r.checked <= asOf);
  return { project: project.id, level, asOf, receipts };
}

// Compare identities and meaningful record values, ignoring array and object-key order.
// A changed receipt is a removal plus an addition, never an inferred promotion.
export function compare(before, after) {
  const changes = [];
  function record(id, field, from, to) {
    if (from !== to) changes.push({ id, field, before: from ?? null, after: to ?? null });
  }
  function list(id, field, prev, next) {
    const remaining = next.slice();
    for (const value of prev) {
      const i = remaining.indexOf(value);
      if (i < 0) record(id, field, value, null);
      else remaining.splice(i, 1);
    }
    for (const value of remaining) record(id, field, null, value);
  }
  function keyed(id, field, prev, next) {
    for (const key of new Set([...prev.keys(), ...next.keys()])) {
      record(id, field + " / " + key, prev.get(key), next.get(key));
    }
  }
  const receipt = r => JSON.stringify([r.level, r.confidence, r.claim, r.source, r.reference, r.occurred, r.checked]);
  const decision = d => JSON.stringify([d.question, d.answer, d.decided]);
  const topics = p => new Map(p.topics.map(t => [t.topic, t.source]));
  const verified = p => new Map(p.topics.flatMap(t => t.lastVerified ? [[t.topic, t.lastVerified]] : []));
  const entities = data => new Map([...data.projects, ...data.sources].map(item => [item.id, item]));
  const prev = entities(before);
  const next = entities(after);
  record("registry", "example", before.example, after.example);
  list("registry", "rules", before.rules, after.rules);
  for (const id of new Set([...prev.keys(), ...next.keys()])) {
    const a = prev.get(id);
    const b = next.get(id);
    if (!a || !b) {
      record(id, "record", a?.name, b?.name);
      continue;
    }
    record(id, "name", a.name, b.name);
    if (id.startsWith("source:")) {
      record(id, "location", a.location, b.location);
      record(id, "mirrorOf", a.mirrorOf, b.mirrorOf);
    } else {
      for (const field of ["summary", "workspace"]) record(id, field, a[field], b[field]);
      for (const field of ["aliases", "externalIds", "limits", "questions", "related"]) {
        list(id, field, a[field], b[field]);
      }
      list(id, "decisions", (a.decisions ?? []).map(decision), (b.decisions ?? []).map(decision));
      keyed(id, "topic", topics(a), topics(b));
      keyed(id, "last verified", verified(a), verified(b));
      list(id, "receipts", a.receipts.map(receipt), b.receipts.map(receipt));
    }
  }
  return changes;
}

export function describeChange(change) {
  const display = value => value === null ? "(absent)" :
    change.field === "receipts" ? JSON.parse(value).join(" · ") :
    change.field === "decisions" ? JSON.parse(value).filter(Boolean).join(" · ") : String(value);
  return change.id + " / " + change.field + " / " + display(change.before) + " → " + display(change.after);
}

export function graph(data) {
  const edges = [];
  const nodes = [...data.sources];
  for (const s of data.sources) {
    if (s.mirrorOf) edges.push({ from: s.id, relation: "mirror_of", to: s.mirrorOf });
  }
  for (const p of data.projects) {
    const { topics, receipts, related, ...info } = p;
    nodes.push(info);
    for (const t of topics) edges.push({ from: t.source, relation: "authority_for", to: p.id, topic: t.topic,
      ...(t.lastVerified ? { lastVerified: t.lastVerified } : {}) });
    for (const [i, receipt] of receipts.entries()) {
      const { source, ...details } = receipt;
      const id = "receipt:" + p.id.slice(8) + ":" + (i + 1);
      nodes.push({ id, ...details });
      edges.push({ from: id, relation: "about", to: p.id }, { from: id, relation: "cites", to: source });
    }
    for (const other of related) {
      if (p.id < other || !data.projects.find(a => a.id === other).related.includes(p.id)) {
        edges.push({ from: p.id, relation: "related_to", to: other });
      }
    }
  }
  return { version: data.version, example: data.example, rules: data.rules, nodes, edges };
}

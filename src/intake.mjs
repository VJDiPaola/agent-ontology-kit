// Both runtimes use this module. The browser build inlines the local imports.
import { array, blank, date, fields, levels, line, lines, localDate, normalize, parseDocument, validate } from "./registry.mjs";
import { nextId } from "./editor.mjs";

export const draftFormat = "ontology-draft-v1";
export const reviewFormat = "ontology-review-v1";

function insist(ok, message) {
  if (!ok) throw new Error(message);
}

// Keep path case, query strings and fragments. Only GitHub repository URLs
// have known equivalents for the SSH syntax, www host and .git suffix.
function webLocation(location, gitSuffix) {
  const text = location.trim();
  const repo = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+)\/?$/i.exec(text);
  if (repo) return "github.com/" + repo[1].replace(gitSuffix, "");
  const web = /^(https?:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?::\d+)?)(\/[^\s?#]*)?([?#][^\s]*)?$/i.exec(text);
  if (!web || (!web[1] && !web[3])) return text.replace(/([^/])\/$/, "$1");
  return web[2].toLowerCase() + (web[3] ?? "").replace(/\/$/, "") + (web[4] ?? "");
}

export function place(location) {
  return webLocation(location, /\.git$/i);
}

// Choices refer to positions. Collapsing two old options could move a source
// verification or a primary evidence decision onto a different record.
const matchingRules = new Map([
  [undefined, value => value],
  ["web-v1", value => webLocation(value, /\.git$/)],
  ["web-v2", place]
]);

export function locationKey(session) {
  const key = matchingRules.get(session.sourceMatching);
  insist(key, "Unknown source matching rule.");
  return key;
}

function label(value, path) {
  line(value, path);
  insist(!/^(project|source):/.test(normalize(value)), path + " uses a reserved prefix. Use a name or an external key.");
}

export function validateDraft(draft) {
  fields(draft, "Draft", ["format", "assistant", "example", "reviewed", "gaps", "projects"], ["rules"]);
  insist(draft.format === draftFormat && typeof draft.example === "boolean",
    "Expected an ontology-draft-v1 file with an example flag.");
  line(draft.assistant, "assistant");
  lines(draft.reviewed, "reviewed");
  lines(draft.gaps, "gaps");
  insist(draft.reviewed.length || draft.gaps.length, "Describe the available history or its gaps.");
  if (draft.rules !== undefined) lines(draft.rules, "rules");
  array(draft.projects, "projects");
  insist(!draft.projects.length || draft.reviewed.length, "Projects need a description of the reviewed history.");
  const titles = new Set();
  for (const [i, p] of draft.projects.entries()) {
    const path = "projects[" + i + "]";
    fields(p, path, ["name", "summary", "reference"],
      ["aliases", "externalIds", "workspace", "sources", "limits", "questions", "related"]);
    label(p.name, path + ".name");
    insist(!titles.has(normalize(p.name)), path + " repeats a project name. Qualify distinct names within this draft.");
    titles.add(normalize(p.name));
    for (const k of ["summary", "reference", "workspace"]) {
      if (k in p) line(p[k], path + "." + k);
    }
    for (const k of ["aliases", "externalIds", "limits", "questions", "related"]) {
      if (k in p) lines(p[k], path + "." + k);
    }
    for (const alias of [...(p.aliases ?? []), ...(p.externalIds ?? [])]) label(alias, path + " lookup label");
    if ("sources" in p) array(p.sources, path + ".sources");
    for (const [j, s] of (p.sources ?? []).entries()) {
      const source = path + ".sources[" + j + "]";
      fields(s, source, ["topic", "name", "location"], ["reference", "copies", "evidence"]);
      for (const k of ["topic", "name", "location"]) line(s[k], source + "." + k);
      if ("reference" in s) line(s.reference, source + ".reference");
      if ("copies" in s) array(s.copies, source + ".copies");
      for (const copy of s.copies ?? []) {
        fields(copy, source + ".copies", ["name", "location"]);
        line(copy.name, source + ".copy.name");
        line(copy.location, source + ".copy.location");
        insist(copy.location !== s.location, source + " cannot be its own copy.");
      }
      if ("evidence" in s) array(s.evidence, source + ".evidence");
      for (const [n, e] of (s.evidence ?? []).entries()) {
        const path = source + ".evidence[" + n + "]";
        fields(e, path, ["claim", "reference", "level", "occurred", "checked"]);
        for (const k of ["claim", "reference", "level"]) line(e[k], path + "." + k);
        insist(Object.hasOwn(levels, e.level), path + " has an unknown evidence level.");
        date(e.occurred, path + ".occurred");
        date(e.checked, path + ".checked");
        insist(e.checked >= e.occurred, path + " was checked before the event.");
      }
    }
  }
  for (const p of draft.projects) {
    for (const other of p.related ?? []) {
      insist(normalize(other) !== normalize(p.name) && titles.has(normalize(other)),
        p.name + " needs another project name from the same draft in related.");
    }
  }
  return draft;
}

export function parseDraft(text) {
  return validateDraft(parseDocument(text));
}

function validateBatch(drafts) {
  array(drafts, "Drafts", 1);
  const labels = new Set();
  for (const draft of drafts) {
    validateDraft(draft);
    insist(draft.example === drafts[0].example, "Keep fictional practice drafts separate from personal drafts.");
    const name = normalize(draft.assistant);
    insist(!labels.has(name), "Duplicate assistant label “" + draft.assistant + "”. Give each batch a distinct label.");
    labels.add(name);
  }
}

export function candidates(drafts) {
  return drafts.flatMap(d => d.projects.map(p => ({ ...p, assistant: d.assistant })));
}

// Suggest matches on an external key or a name. Never use a shared nickname
// alone, never infer a relationship from substring similarity, never auto-approve.
export function startReview(drafts, priorAssignments = []) {
  validateBatch(drafts);
  const rows = candidates(drafts);
  const parent = rows.map((_, i) => i);
  const first = new Map();
  function root(i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  function connect(i, j) {
    const a = root(i), b = root(j);
    parent[Math.max(a, b)] = Math.min(a, b);
  }
  for (const [i, p] of rows.entries()) {
    if (priorAssignments[i] === -1) continue;
    for (const key of ["name/" + normalize(p.name), ...(p.externalIds ?? []).map(id => "key/" + normalize(id))]) {
      if (first.has(key)) connect(first.get(key), i);
      else first.set(key, i);
    }
  }
  return { format: reviewFormat, sourceMatching: "web-v2", drafts, assignment: rows.map((_, i) => root(i)), choices: {} };
}

export function validateReview(session) {
  fields(session, "Review", ["format", "drafts", "assignment", "choices"], ["sourceMatching", "replacements"]);
  locationKey(session);
  insist(session.format === reviewFormat, "Expected an ontology-review-v1 file.");
  validateBatch(session.drafts);
  const count = candidates(session.drafts).length;
  array(session.assignment, "assignment");
  insist(session.assignment.length === count && session.assignment.every(n => Number.isInteger(n) && n >= -1 && n < count),
    "Review assignments do not match the project list.");
  if (Object.hasOwn(session, "replacements")) {
    array(session.replacements, "Replacements");
    const labels = session.drafts.map(d => d.assistant);
    const from = new Set(), to = new Set();
    for (const link of session.replacements) {
      fields(link, "Replacement", ["from", "to"]);
      const i = labels.indexOf(link.from), j = labels.indexOf(link.to);
      insist(i >= 0 && j > i && !from.has(link.from) && !to.has(link.to), "Invalid batch replacement.");
      from.add(link.from);
      to.add(link.to);
    }
    candidates(session.drafts).forEach((r, i) => {
      insist(!from.has(r.assistant) || session.assignment[i] === -1, "A replaced proposal must stay out of the review.");
    });
  }
  insist(session.choices && typeof session.choices === "object" && !Array.isArray(session.choices) &&
    Object.entries(session.choices).every(([k, v]) => /^(g[0-9-]+|rule)\/[a-z0-9/-]+$/i.test(k) && typeof v === "string"),
    "Unexpected review answers.");
  return session;
}

// Appending a batch preserves previous grouping decisions. A new report
// that changes membership gets a fresh set of group-specific questions.
export function extendReview(session, incoming) {
  const next = startReview([...(session?.drafts ?? []), ...incoming], session?.assignment);
  if (!session) return next;
  if (session.sourceMatching === undefined) delete next.sourceMatching;
  else next.sourceMatching = session.sourceMatching;
  if (session.replacements) next.replacements = [...session.replacements];
  const previous = session.assignment.length;
  next.assignment.splice(0, previous, ...session.assignment);
  for (let i = previous; i < next.assignment.length; i++) {
    const match = next.assignment[i];
    if (match < previous) next.assignment[i] = session.assignment[match];
  }
  next.choices = { ...session.choices };
  // Preserve explicit owner edits and answers by question text when a group
  // expands. Source indexes, topic positions and identity need a fresh review.
  const prior = new Map(analyzeReview(session).plans.map(p => [p.key, p]));
  for (const group of reviewGroups(next)) {
    const existing = group.rows.filter(r => r.index < previous).map(r => r.index).sort((a, b) => a - b);
    if (!existing.length || existing.length === group.rows.length) continue;
    const old = prior.get("g" + existing.join("-"));
    if (!old) continue;
    carry(old, group, next.choices);
  }
  return next;
}

function carry(old, group, choices) {
  for (const field of ["name", "summary", "new/topic", "new/source", "new/location", "new/questions"]) {
    const value = choices[old.key + "/" + field];
    if (value !== undefined) choices[group.key + "/" + field] = value;
  }
  restoreAnswers(group, choices, old.questions);
}

// Only an explicit replacement can inherit a retired proposal's identity.
// Conflicting external IDs outweigh a shared name. A split or join is ambiguous.
export function replacementOrigins(session) {
  const origins = new Map();
  if (!session.replacements?.length) return origins;
  const batches = new Map(session.drafts.map(d => [d.assistant, []]));
  candidates(session.drafts).forEach((row, index) => batches.get(row.assistant).push({
    index, name: normalize(row.name), ids: new Set((row.externalIds ?? []).map(normalize))
  }));
  for (const { from, to } of session.replacements) {
    const links = batches.get(to).map(now => ({
      now, old: batches.get(from).filter(was => was.ids.size && now.ids.size
        ? [...now.ids].some(id => was.ids.has(id)) : was.name === now.name)
    }));
    const counts = new Map();
    for (const { old } of links) for (const r of old) counts.set(r.index, (counts.get(r.index) ?? 0) + 1);
    for (const { now, old } of links) {
      if (old.length === 1 && counts.get(old[0].index) === 1) origins.set(now.index, old[0].index);
    }
  }
  return origins;
}

function activeRules(session) {
  const retired = new Set(session.replacements?.map(link => link.from));
  return distinct(session.drafts.flatMap(d => retired.has(d.assistant) ? [] : d.rules ?? []));
}

export function replaceBatch(session, draft, label) {
  insist(session, "There is no batch to replace yet.");
  const retired = session.drafts.find(d => normalize(d.assistant) === normalize(label));
  insist(retired, "No batch is labeled “" + label + "”. Check batches in guide status.");
  insist(!session.replacements?.some(link => link.from === retired.assistant), "That batch was already replaced. Name its current replacement.");
  const previous = session.assignment.length;
  const assignment = candidates(session.drafts).map((row, i) =>
    row.assistant === retired.assistant ? -1 : session.assignment[i]);
  const next = extendReview({ ...session, assignment }, [draft]);
  next.replacements = [...(session.replacements ?? []), { from: retired.assistant, to: draft.assistant }];
  const origins = replacementOrigins(next);
  const prior = new Map();
  for (const p of analyzeReview(session).plans) for (const row of p.rows) prior.set(row.index, p);
  const previousRow = i => i < previous ? i : origins.get(i);
  const groups = reviewGroups(next);
  const usage = new Map();
  for (const group of groups) {
    const old = new Set(group.rows.map(r => prior.get(previousRow(r.index))).filter(Boolean));
    for (const p of old) usage.set(p, (usage.get(p) ?? 0) + 1);
  }
  for (const group of groups) {
    const old = prior.get(previousRow(group.rows[0].index));
    if (!old || old.key === group.key || usage.get(old) !== 1 ||
        !group.rows.every(r => prior.get(previousRow(r.index)) === old)) continue;
    carry(old, group, next.choices);
    if (session.choices[old.key + "/identity"] === "yes" && group.rows.every(r =>
      old.rows.some(was => was.index === previousRow(r.index) && normalize(was.name) === normalize(r.name)))) {
      next.choices[group.key + "/identity"] = "yes";
    }
  }
  // Rule answers are positional too. Never apply a withdrawn rule's approval to a new rule.
  const decisions = new Map(activeRules(session).map((rule, i) => [normalize(rule), session.choices["rule/" + i]]));
  for (const key of Object.keys(next.choices)) if (key.startsWith("rule/")) delete next.choices[key];
  activeRules(next).forEach((rule, i) => {
    const answer = decisions.get(normalize(rule));
    if (answer) next.choices["rule/" + i] = answer;
  });
  return validateReview(next);
}

export function moveProposal(session, row, destination) {
  const ids = session.assignment;
  insist(Number.isInteger(row) && row >= 0 && row < ids.length, "Unknown proposal.");
  if (session.replacements?.length) {
    const owner = candidates(session.drafts)[row].assistant;
    insist(!session.replacements.some(r => r.from === owner), "Submit a correction instead of restoring a replaced batch.");
  }
  if (destination === "omit") ids[row] = -1;
  else if (destination === "separate") {
    const used = new Set(ids.filter((v, i) => i !== row));
    let free = 0;
    while (used.has(free)) free++;
    ids[row] = free;
  } else {
    insist(Number.isInteger(destination) && ids[destination] >= 0, "Choose an included proposal.");
    ids[row] = ids[destination];
  }
}

export function reviewGroups(session) {
  const groups = new Map();
  const records = candidates(session.drafts);
  session.assignment.forEach((n, i) => {
    if (n < 0) return;
    if (!groups.has(n)) groups.set(n, []);
    groups.get(n).push({ ...records[i], index: i });
  });
  return [...groups.values()].map(rows => {
    const key = "g" + rows.map(r => r.index).join("-");
    // Consistent display defaults. A proposed name still needs owner review.
    const counts = new Map(), oldNames = new Set();
    for (const row of rows) {
      const name = normalize(row.name);
      counts.set(name, (counts.get(name) ?? 0) + 1);
      for (const alias of row.aliases ?? []) oldNames.add(normalize(alias));
    }
    const rank = row => Number(!oldNames.has(normalize(row.name))) * (rows.length + 1) + counts.get(normalize(row.name));
    const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
    rows.sort((a, b) => rank(b) - rank(a) || order(a.name, b.name) || order(a.assistant, b.assistant));
    return { key, rows, sourceMatching: session.sourceMatching };
  });
}

const distinct = items => {
  const seen = new Set();
  return items.filter(s => {
    const key = normalize(s);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

function sourceOptions(rows, relabel, keyOf) {
  const topics = new Map();
  for (const row of rows) {
    for (const s of row.sources ?? []) {
      const topic = relabel.get(normalize(s.topic));
      const key = normalize(topic);
      if (!topics.has(key)) topics.set(key, { topic, options: [] });
      const options = topics.get(key).options;
      let option = options.find(o => keyOf(o.location) === keyOf(s.location));
      if (!option) {
        option = { name: s.name, location: s.location, origins: [], copies: [], evidence: [] };
        options.push(option);
      }
      option.origins.push({ assistant: row.assistant, name: s.name, topic: s.topic,
        projectReference: row.reference, sourceReference: s.reference });
      for (const copy of s.copies ?? []) {
        // The same address typed another way is the source itself, not a copy.
        if (keyOf(copy.location) === keyOf(option.location)) continue;
        if (!option.copies.some(c => keyOf(c.location) === keyOf(copy.location))) option.copies.push(copy);
      }
      for (const e of s.evidence ?? []) {
        let match = option.evidence.find(r => ["level", "claim", "reference", "occurred", "checked"]
          .every(k => r[k] === e[k]));
        if (!match) {
          match = { ...e, origins: [] };
          option.evidence.push(match);
        }
        match.origins.push(row.assistant);
      }
    }
  }
  return [...topics.values()];
}

function isDate(day) {
  try { date(day, "Date"); return true; } catch { return false; }
}

function isLine(s) {
  try { line(s, "Text"); return true; } catch { return false; }
}

function verifiedDay(day, earliest = "", today = localDate()) {
  return isDate(day) && day >= earliest && day <= today;
}

const defaultLimit = "Check the original source before claiming current status or results.";
const fromLines = value => distinct(value.split(/\r?\n/).map(s => s.trim()).filter(Boolean));

// An edited question list can change positions. Only carry decisions for the
// same question, including the owner's choice to keep a reply out of the brief.
function restoreAnswers(group, choices, prior) {
  const answers = new Map(prior.map(q => [normalize(q.text), q]));
  const priorText = new Map(prior.map(q => [q.field, normalize(q.text)]));
  const prefix = group.key + "/answer/";
  for (const key of Object.keys(choices)) if (key.startsWith(prefix)) delete choices[key];
  const current = projectPlan(group, choices).questions;
  const fields = new Map(current.map(q => [normalize(q.text), q.field]));
  for (const q of current) {
    const old = answers.get(normalize(q.text));
    if (!old) continue;
    if (old.answer) choices[q.field] = old.answer;
    if (old.answer && old.decided) choices[q.field + "/on"] = old.decided;
    if (!old.includeInSummary) choices[q.field + "/summary"] = "no";
    // Both wordings must survive. If the chosen wording disappears, reopen the other.
    const target = fields.get(priorText.get(old.combinedWith));
    if (target) choices[q.field + "/combine"] = target;
  }
}

export function setExtraQuestions(group, choices, value) {
  const prior = projectPlan(group, choices).questions;
  choices[group.key + "/new/questions"] = value;
  restoreAnswers(group, choices, prior);
}

// Combining questions changes only the review. Keep each original wording and
// its position so a reviewer can undo the decision without rewriting a draft.
function planQuestions(key, texts, choices) {
  const questions = distinct(texts).map((text, i) => {
    const field = key + "/answer/" + i;
    const answer = (choices[field] ?? "").trim();
    const combinedWith = choices[field + "/combine"] || "";
    return { text, field, answer, combinedWith, decided: choices[field + "/on"] ?? "",
      status: combinedWith ? "combined" : answer ? "answered" : "open",
      includeInSummary: choices[field + "/summary"] !== "no" };
  });
  const byField = new Map(questions.map(q => [q.field, q]));
  for (const q of questions) {
    if (!q.combinedWith) continue;
    const keep = byField.get(q.combinedWith);
    insist(keep && keep !== q, "Choose a different question from this project.");
    insist(!keep.combinedWith, "Combine questions directly with the wording you want to keep.");
    insist(!q.answer, "Keep the answered question. Only an unanswered duplicate can be combined.");
  }
  return questions;
}

// A shared word is a reason to ask, never a reason to join. Keep the small
// English heuristic transparent. Reviewers can also align unrelated wording.
function topicQuestions(topics, read) {
  const common = new Set(["status", "project", "current", "source", "record", "data", "note", "list", "report", "open", "date", "history", "test"]);
  const terms = text => new Set((normalize(text).match(/[\p{L}\p{N}]+/gu) ?? [])
    .map(word => word.length > 4 && !/(?:ss|us|is)$/.test(word) ? word.replace(/s$/, "") : word)
    .filter(word => word.length >= 4 && !common.has(word)));
  const info = topics.map(t => ({ words: terms(t.topic), authors: new Set(t.options.flatMap(o => o.origins.map(a => a.assistant))) }));
  const pairs = [];
  for (let i = 0; i < topics.length; i++) {
    for (let j = i + 1; j < topics.length; j++) {
      const a = info[i], b = info[j];
      if (a.authors.size === 1 && b.authors.size === 1 && a.authors.has([...b.authors][0])) continue;
      if (![...a.words].some(w => b.words.has(w))) continue;
      const field = "separate/" + i + "/" + j;
      pairs.push({ i, j, field, separate: read(field) === "yes" });
    }
  }
  return pairs;
}

// Only explicit answers override the proposed values. The answer key includes
// group membership so a split or join cannot reuse decisions for another set.
export function projectPlan(group, choices) {
  const { rows, key } = group;
  const read = (field, fallback = "") => choices[key + "/" + field] ?? fallback;
  const joined = name => distinct(rows.flatMap(r => r[name] ?? []));
  const title = read("name", rows[0].name).trim();
  const lookupNames = distinct([...joined("aliases"), ...joined("name")]);
  const aliases = fromLines(read("aliases", lookupNames.join("\n"))).filter(n => normalize(n) !== normalize(title));
  const externalIds = fromLines(read("ids", joined("externalIds").join("\n")));
  const limits = fromLines(read("limits", joined("limits").join("\n") || defaultLimit));
  const summary = read("summary", (rows.find(r => r.name === title) ?? rows[0]).summary).trim();
  const workspaces = [...new Set(rows.map(r => r.workspace).filter(Boolean))];
  const workspace = read("workspace", workspaces[0]).trim();
  const additionalQuestions = fromLines(read("new/questions"));
  const questions = planQuestions(key, [...joined("questions"), ...additionalQuestions], choices);
  const issues = [];
  if (rows.length > 1 && read("identity") !== "yes") issues.push("Confirm the identity or split the group.");
  if (workspaces.length > 1 && !Object.hasOwn(choices, key + "/workspace")) {
    issues.push("Choose which workspace to use or leave it out.");
  }
  if (!title || !summary || !limits.length) issues.push("Supply the project name, summary and at least one limit.");
  const labels = distinct(rows.flatMap(r => (r.sources ?? []).map(s => s.topic)));
  const relabel = new Map(labels.map((name, i) => [normalize(name), read("label/" + i).trim() || name]));
  const keyOf = locationKey(group);
  const topics = sourceOptions(rows, relabel, keyOf);
  const pairs = topicQuestions(topics, read);
  for (const pair of pairs) {
    if (!pair.separate) issues.push("Check whether “" + topics[pair.i].topic + "” and “" + topics[pair.j].topic + "” ask the same question.");
  }
  const additions = ["topic", "source", "location"].map(k => read("new/" + k).trim());
  if (additions.some(Boolean) && !additions.every(Boolean)) issues.push("Finish the additional source.");
  if (additions.every(Boolean)) topics.push({
    topic: additions[0], custom: true,
    options: [{ name: additions[1], location: additions[2], origins: [], copies: [], evidence: [] }]
  });
  for (const [i, t] of topics.entries()) {
    t.field = "topic/" + i;
    t.pick = t.custom ? "0" : read(t.field, t.options.length === 1 ? "0" : "");
    if (!t.pick) issues.push("Choose an original for “" + t.topic + "”.");
    else if (t.pick !== "skip") {
      insist(/^\d+$/.test(t.pick) && t.options[Number(t.pick)], "Unexpected source selection.");
      t.selected = t.options[Number(t.pick)];
    }
    for (const [j, o] of t.options.entries()) {
      // Verifying who controls a topic is independent of checking a claim.
      o.lastVerified = t.custom ? "" : read(t.field + "/" + j + "/verified").trim();
      if (t.selected === o && o.lastVerified && !verifiedDay(o.lastVerified)) {
        issues.push("Give a valid source verification date through today for “" + t.topic + "” or leave it blank.");
      }
      for (const [n, e] of o.evidence.entries()) {
        e.field = t.field + "/" + j + "/evidence/" + n;
        e.conflict = o.evidence.some(other => other !== e && normalize(other.reference) === normalize(e.reference) &&
          (other.claim !== e.claim || other.level !== e.level || other.occurred !== e.occurred));
        e.pick = read(e.field, e.conflict ? "" : "provisional");
        insist(["", "provisional", "primary", "skip"].includes(e.pick), "Keep an observation as provisional or primary, or leave it out.");
        // A draft never supplies primary evidence. Only a dated reread of the original does.
        e.verified = read(e.field + "/checked").trim();
        if (e.pick === "primary" && t.selected === o && !verifiedDay(e.verified, e.checked)) {
          issues.push("Give the date the original was reread for “" + e.reference + "”, from " + e.checked + " through today.");
        }
        if (t.selected === o && !e.pick) issues.push("Review competing observations for “" + e.reference + "”.");
      }
      o.includeCopies = read(t.field + "/" + j + "/copies", "yes") === "yes";
      // A competing source can become a copy only by explicit choice for
      // this original. Its own evidence and secondary copies never transfer.
      const original = read(t.field + "/" + j + "/copy-of");
      o.copyOf = t.selected && o !== t.selected && original === t.pick ? original : null;
    }
    t.copies = t.selected?.includeCopies ? [...t.selected.copies] : [];
    for (const option of t.options) {
      if (option.copyOf && !t.copies.some(c => keyOf(c.location) === keyOf(option.location))) {
        t.copies.push({ name: option.name, location: option.location });
      }
    }
  }
  const chosen = topics.filter(t => t.selected);
  if (!chosen.length && !topics.some(t => !t.pick)) issues.push("Add an original source or leave this project out.");
  if (distinct(chosen.map(t => t.topic)).length !== chosen.length) issues.push("Use one original per topic. Skip the old topic to replace it.");
  const overlaps = externalIds.filter(id => [title, ...aliases].some(n => normalize(n) === normalize(id)));
  if (overlaps.length) issues.push("Remove duplicate lookup labels: " + overlaps.join(", "));
  const reserved = distinct([title, ...aliases, ...externalIds]).filter(n => /^(project|source):/.test(normalize(n)));
  if (reserved.length) issues.push("Remove reserved project: or source: prefixes from labels: " + reserved.join(", "));
  if ([title, summary, workspace, ...aliases, ...externalIds, ...limits, ...additionalQuestions, ...additions,
      ...questions.map(q => q.answer)].filter(Boolean).some(s => !isLine(s))) {
    issues.push("Remove control characters from project text fields.");
  }
  return { key, rows, sourceMatching: group.sourceMatching, title, aliases, externalIds, limits, summary, workspace, workspaces, questions, additionalQuestions, topics, issues, additions, labels, pairs };
}

export function alignTopics(session, plan, names) {
  insist(names.length === plan.labels.length, "Topic labels changed. Reopen the project.");
  const prefix = plan.key + "/";
  // Topic positions can change. Never transfer old selections to new options.
  for (const key of Object.keys(session.choices)) {
    if (key.startsWith(prefix + "topic/") || key.startsWith(prefix + "separate/")) delete session.choices[key];
  }
  names.forEach((name, i) => { session.choices[prefix + "label/" + i] = name.trim() || plan.labels[i]; });
}

export function analyzeReview(session) {
  const keyOf = locationKey(session);
  const plans = reviewGroups(session).map(group => projectPlan(group, session.choices));
  const ids = new Map(), originals = new Set(), labels = new Map();
  for (const p of plans) {
    for (const id of p.externalIds) {
      const key = normalize(id);
      if (ids.has(key)) {
        const message = "External ID “" + id + "” belongs to two groups. Merge them or correct the ID.";
        ids.get(key).issues.push(message);
        p.issues.push(message);
      }
      ids.set(key, p);
    }
    for (const name of [p.title, ...p.aliases, ...p.externalIds]) {
      const key = normalize(name);
      if (!labels.has(key)) labels.set(key, new Set());
      labels.get(key).add(p);
    }
    for (const t of p.topics) if (t.selected) originals.add(keyOf(t.selected.location));
  }
  // A project name that another group lists as an old name is a reason to ask.
  // Two groups that only share a nickname stay separate without a question.
  const former = new Map(), pairs = new Set();
  plans.forEach((p, i) => {
    p.duplicates = [];
    for (const alias of p.aliases) {
      const key = normalize(alias);
      if (!former.has(key)) former.set(key, []);
      former.get(key).push(i);
    }
  });
  plans.forEach((plan, i) => {
    for (const hit of distinct([plan.title, ...plan.rows.map(r => r.name)])) {
      for (const j of former.get(normalize(hit)) ?? []) {
        if (i === j) continue;
        const a = plans[Math.min(i, j)], b = plans[Math.max(i, j)];
        const field = a.key + "/distinct/" + b.key;
        if (pairs.has(field)) continue;
        pairs.add(field);
        const separate = session.choices[field] === "yes";
        a.duplicates.push({ other: b.key, title: b.title, label: hit, field, separate });
        b.duplicates.push({ other: a.key, title: a.title, label: hit, field, separate });
        if (separate) continue;
        const issue = "“" + hit + "” connects “" + a.title + "” and “" + b.title + "”. Join them or confirm they are different projects.";
        a.issues.push(issue);
        b.issues.push(issue);
      }
    }
  });
  for (const p of plans) {
    for (const t of p.topics) {
      if (t.copies.some(c => originals.has(keyOf(c.location)))) {
        p.issues.push("A copy for “" + t.topic + "” also appears as an original. Omit the copies or correct the source.");
      }
    }
    p.issues = distinct(p.issues);
    p.shared = distinct([p.title, ...p.aliases, ...p.externalIds]).filter(n => labels.get(normalize(n)).size > 1);
  }
  const rules = activeRules(session);
  return { plans, rules, blocked: plans.filter(p => p.issues.length).length,
    excluded: session.assignment.filter(n => n < 0).length };
}

export function approveReview(session, approval, identities) {
  insist(approval === true, "The owner must approve this review.");
  return previewReview(session, identities);
}

export function previewReview(session, identities) {
  validateReview(session);
  const keyOf = locationKey(session);
  const { plans, rules, blocked } = analyzeReview(session);
  insist(plans.length, "Include at least one project.");
  insist(!blocked, "Resolve or set aside the remaining conflicts.");
  const map = blank();
  map.example = session.drafts[0].example;
  map.rules = rules.filter((_, i) => session.choices["rule/" + i] === "yes");
  const links = new Map();
  const reserved = (identities?.reserved ?? []).map(id => ({ id }));
  function sourceId(s, mirrorOf) {
    const existing = map.sources.find(item => keyOf(item.location) === keyOf(s.location) && item.mirrorOf === mirrorOf);
    if (existing) return existing.id;
    const id = identities?.sources.get(JSON.stringify([keyOf(s.location), mirrorOf])) ??
      nextId("source", s.name, [...reserved, ...map.sources]);
    map.sources.push({ id, name: s.name, location: s.location, ...(mirrorOf ? { mirrorOf } : {}) });
    return id;
  }
  const rowKey = (assistant, name) => JSON.stringify([assistant, normalize(name)]);
  for (const plan of plans) {
    const id = identities?.projects.get(plan.key) ?? nextId("project", plan.title, [...reserved, ...map.projects]);
    for (const row of plan.rows) links.set(rowKey(row.assistant, row.name), id);
    // Answers stay beside the summary, not inside it, so the summary remains one line of description.
    const decisions = plan.questions.filter(q => q.answer && q.includeInSummary).map(q => ({
      question: q.text, answer: q.answer, ...(isDate(q.decided) ? { decided: q.decided } : {})
    }));
    const p = {
      id, name: plan.title, aliases: plan.aliases, externalIds: plan.externalIds,
      summary: plan.summary, ...(decisions.length ? { decisions } : {}),
      ...(plan.workspace ? { workspace: plan.workspace } : {}),
      topics: [], receipts: [], limits: plan.limits,
      questions: plan.questions.filter(q => q.status === "open").map(q => q.text), related: []
    };
    for (const t of plan.topics) {
      if (!t.selected) continue;
      const source = sourceId(t.selected);
      const { lastVerified } = t.selected;
      p.topics.push({ topic: t.topic, source, ...(lastVerified ? { lastVerified } : {}) });
      for (const c of t.copies) sourceId(c, source);
      for (const e of t.selected.evidence) {
        if (e.pick !== "provisional" && e.pick !== "primary") continue;
        const { level, claim, reference, occurred } = e;
        const checked = e.pick === "primary" ? e.verified : e.checked;
        const receipt = { level, confidence: e.pick, claim, reference, occurred, checked, source };
        if (!p.receipts.some(r => JSON.stringify(r) === JSON.stringify(receipt))) p.receipts.push(receipt);
      }
    }
    map.projects.push(p);
  }
  plans.forEach((plan, i) => {
    const p = map.projects[i];
    for (const row of plan.rows) {
      for (const name of row.related ?? []) {
        const target = links.get(rowKey(row.assistant, name));
        if (target && p.id !== target && !p.related.includes(target)) p.related.push(target);
      }
    }
  });
  return validate(map);
}

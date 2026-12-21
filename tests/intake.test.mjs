import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { alignTopics, analyzeReview, approveReview, candidates, extendReview, moveProposal, parseDraft, place, reviewGroups, startReview,
  validateDraft, validateReview } from "../src/intake.mjs";
import { evidence, parseDocument, parseRegistry, resolve, trace } from "../src/registry.mjs";
import { brief } from "../src/brief.mjs";
import { historyPrompt, render } from "../src/render.mjs";
import { guidePrompt } from "../src/prompt.mjs";
import { applyAnswer, guideReview } from "../src/guide-decisions.mjs";

const examples = () => ["studio", "notebook", "planner"].map(name =>
  parseDraft(readFileSync(new URL("../example/drafts/" + name + ".draft.json", import.meta.url), "utf8")));
const practice = () => startReview(examples());
function chooseDesk(session) {
  const plan = analyzeReview(session).plans[0];
  const t = plan.topics.find(t => t.topic === "Booking status");
  session.choices[plan.key + "/identity"] = "yes";
  session.choices[plan.key + "/" + t.field] = String(t.options.findIndex(o => o.name === "Booking desk"));
}

test("the guided request shares every collection rule with the history request", () => {
  const section = name => readFileSync(new URL("../src/prompt/" + name + ".md", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const [history, guide] = [historyPrompt(), guidePrompt()];
  for (const name of ["find", "extract", "shape"]) {
    assert.ok(section(name).trim().length > 200, name);
    for (const prompt of [history, guide]) assert.ok(prompt.includes(section(name)), name);
  }
  assert.equal(history, readFileSync(new URL("../docs/history-prompt.md", import.meta.url), "utf8").replace(/\r\n/g, "\n"));
  assert.match(history, /## Deliver one file/);
  assert.match(guide, /## Save through the local guide/);
  assert.doesNotMatch(guide, /Deliver one file|check-draft/);
  assert.notEqual(history.split("\n")[0], guide.split("\n")[0]);
});

test("the exact prompt produces a valid draft shape and ships inside the single file", () => {
  const prompt = historyPrompt();
  const sample = parseDraft(prompt.match(/```json\n([\s\S]+?)\n```/)[1]);
  assert.equal(sample.projects[0].name, "Garden Club");
  const page = render(approveReview(startReview([sample]), true));
  assert.ok(page.includes("Copy history prompt"));
  assert.doesNotMatch(page, /^import /m);
  assert.ok(page.includes("ontology-draft-v1"));
});

test("draft parser rejects ambiguous syntax, incomplete references and unsupported upgrades", () => {
  const [draft] = examples();
  const text = JSON.stringify(draft);
  assert.throws(() => parseDraft(text.replace('"format":', '"format":"x","format":')), /Repeated/);
  assert.throws(() => parseRegistry(text), /missing/);
  assert.throws(() => parseDraft(text.replace('"level":"local"', '"level":"live","confidence":"primary"')), /confidence/);
  assert.throws(() => parseDraft(text.replace("2026-04-09", "2026-04-07")), /before/);
  delete draft.projects[0].reference;
  assert.throws(() => validateDraft(draft), /reference/);
});

test("a tool can report an inaccessible archive without inventing projects", () => {
  const [draft] = examples();
  draft.reviewed = [];
  assert.throws(() => validateDraft(draft), /history/);
  draft.projects = [];
  const session = startReview([draft]);
  assert.equal(analyzeReview(session).plans.length, 0);
  assert.throws(() => approveReview(session, true), /at least one/);
  draft.gaps = [];
  assert.throws(() => validateDraft(draft), /history/);
});

test("repeated batch names and accidental mixing of private and example records fail", () => {
  const [a, b] = examples();
  assert.throws(() => startReview([a, a]), /Duplicate assistant/);
  b.example = false;
  assert.throws(() => startReview([a, b]), /separate/);
});

test("three assistants yield two proposed identities, one authority conflict and a shared alias", () => {
  const session = practice();
  const { plans, blocked } = analyzeReview(session);
  assert.equal(candidates(session.drafts).length, 4);
  assert.deepEqual(plans.map(p => p.rows.length), [3, 1]);
  assert.deepEqual(plans[1].shared, ["Lantern"]);
  assert.equal(blocked, 1);
  assert.equal(plans[0].topics.find(t => t.topic === "Booking status").options.length, 2);
  assert.ok(plans[0].issues.some(s => s.includes("identity")));
  assert.ok(plans[0].issues.some(s => s.includes("Booking status")));
  assert.throws(() => approveReview(session, true), /conflict/);
  assert.throws(() => approveReview(session), /approve/);
});

test("input order cannot put the former name ahead of the current one", () => {
  for (const drafts of [examples(), examples().reverse(), examples().sort((a, b) => a.assistant.localeCompare(b.assistant))]) {
    const session = startReview(drafts);
    const plan = analyzeReview(session).plans.find(p => p.rows.length === 3);
    assert.equal(plan.title, "Nightjar Walks");
    assert.ok(plan.aliases.includes("Owl Club"));
    session.choices[plan.key + "/name"] = "Nature club";
    assert.ok(analyzeReview(session).plans.some(p => p.aliases.includes("Nightjar Walks")));
  }
});

test("human choices carry forward corrections, limits and aliases without promoting observations", () => {
  const session = practice();
  const original = JSON.stringify(session.drafts);
  chooseDesk(session);
  const { key } = analyzeReview(session).plans[0];
  session.choices[key + "/answer/0"] = "The desk is closed pending review.";
  session.choices["rule/0"] = "yes";
  const recovered = validateReview(parseDocument(JSON.stringify(session)));
  const map = approveReview(recovered, true);
  assert.equal(map.example, true);
  assert.equal(map.projects.length, 2);
  assert.equal(map.rules.length, 1);
  const walk = resolve(map, "Owl Club");
  assert.equal(resolve(map, "field/17"), walk);
  assert.throws(() => resolve(map, "Lantern"), /Ambiguous/);
  assert.doesNotMatch(walk.summary, /desk is closed/);
  assert.equal(walk.decisions.length, 1);
  assert.equal(walk.decisions[0].answer, "The desk is closed pending review.");
  assert.equal(walk.decisions[0].decided, undefined);
  assert.equal(walk.questions.length, 0);
  assert.equal(map.projects[1].questions.length, 1);
  assert.deepEqual(walk.related, [map.projects[1].id]);
  assert.equal(walk.receipts[0].confidence, "provisional");
  assert.equal(evidence(walk, "local", "2026-04-10").receipts.length, 0);
  const desk = map.sources.find(s => s.name === "Booking desk");
  assert.equal(map.sources.find(s => s.name === "Friday newsletter").mirrorOf, desk.id);
  assert.match(brief(trace(map, walk)), /Provisional/);
  assert.doesNotMatch(JSON.stringify(map), /Notebook assistant|Form review, April 9/);
  assert.equal(JSON.stringify(session.drafts), original);
});

test("choosing a different source never reassigns the losing observation", () => {
  const drafts = examples();
  drafts[1].projects[0].sources[0].evidence = [{
    reference: "Draft bulletin", claim: "An old note.", level: "draft", occurred: "2026-04-01", checked: "2026-04-02"
  }];
  const session = startReview(drafts);
  chooseDesk(session);
  const map = approveReview(session, true);
  assert.doesNotMatch(JSON.stringify(map), /An old note/);
  assert.match(JSON.stringify(session), /An old note/);
  assert.deepEqual(map.rules, []);
});

test("missing sources can be supplied during review, or the project can be excluded", () => {
  const session = startReview([examples()[1]]);
  const p = session.drafts[0].projects[0];
  delete p.sources;
  assert.equal(analyzeReview(session).blocked, 1);
  Object.assign(session.choices, { "g0/new/topic": "Status", "g0/new/source": "Ledger", "g0/new/location": "Planning / today" });
  assert.equal(approveReview(session, true).sources[0].name, "Ledger");
  moveProposal(session, 0, "omit");
  assert.equal(analyzeReview(session).excluded, 1);
  assert.throws(() => approveReview(session, true), /Include/);
});

test("a split prevents stale answers from being applied to a new group", () => {
  const session = practice();
  chooseDesk(session);
  moveProposal(session, 1, "separate");
  assert.equal(reviewGroups(session).length, 3);
  assert.ok(analyzeReview(session).plans[0].issues.some(t => t.includes("identity")));
  moveProposal(session, 2, "separate");
  assert.ok(analyzeReview(session).plans[0].issues.some(t => t.includes("External ID")));
  moveProposal(session, 2, 0);
  moveProposal(session, 1, 0);
  assert.equal(approveReview(session, true).projects.length, 2);
});

test("a name equal to another project's nickname never joins the projects", () => {
  const [a,, b] = examples();
  b.projects[1].name = "Lantern";
  b.projects[0].related = ["Lantern"];
  const session = startReview([a, b]);
  const plans = analyzeReview(session).plans;
  assert.equal(plans.length, 2);
  assert.deepEqual(plans[0].shared, ["Lantern"]);
  assert.equal(plans[1].rows[0].name, "Lantern");
});

test("different topic wording can be compared without joining unrelated status topics", () => {
  const [a, b] = examples();
  a.projects[0].sources[0].topic = "Repair status";
  a.projects[0].sources.push({ topic: "Release status", name: "Deployment log", location: "Operations / Deployments" });
  b.projects[0].sources[0].topic = "Open repairs";
  const session = startReview([a, b]);
  const plan = analyzeReview(session).plans[0];
  assert.equal(plan.pairs.length, 1);
  assert.match(plan.issues.join(" "), /[Oo]pen repairs/);
  session.choices[plan.key + "/identity"] = "yes";
  session.choices[plan.key + "/" + plan.pairs[0].field] = "yes";
  assert.equal(approveReview(session, true).projects[0].topics.length, 3);
  session.choices[plan.key + "/topic/0"] = "0";
  alignTopics(session, plan, plan.labels.map(name => name === "Open repairs" ? "Repair status" : name));
  const updated = analyzeReview(session).plans[0];
  assert.equal(updated.pairs.length, 0);
  assert.equal(updated.topics.length, 2);
  assert.ok(updated.issues.some(s => s.includes("Choose an original")));
  assert.throws(() => approveReview(session, true), /conflict/);
});

test("a correct source cannot also be imported as a copy without resolution", () => {
  const [draft] = examples();
  draft.projects[0].sources.push({ topic: "Release status", name: "Deployment log", location: "Operations / Deployments" });
  draft.projects[0].sources[0].copies = [{ name: "Supposed copy", location: "Operations / Deployments" }];
  const session = startReview([draft]);
  assert.ok(analyzeReview(session).plans[0].issues.some(m => m.includes("also appears as an original")));
  session.choices["g0/topic/0/0/copies"] = "no";
  assert.equal(approveReview(session, true).sources.length, 2);
});

test("reviewing a competing source as a copy never overrides its role as an original elsewhere", () => {
  const [, draft] = examples();
  const [news] = draft.projects[0].sources;
  draft.projects[0].sources.push({ name: "Calendar", location: "Organizer / Calendar", topic: news.topic },
    { ...news, topic: "Newsletter wording" });
  const session = startReview([draft]);
  session.choices["g0/topic/0"] = "1";
  assert.equal(approveReview(session, true).sources.filter(s => s.mirrorOf).length, 0);
  session.choices["g0/topic/0/0/copy-of"] = "1";
  assert.match(analyzeReview(session).plans[0].issues[0], /also appears as an original/);
  assert.throws(() => approveReview(session, true), /conflict/);
  session.choices["g0/topic/1"] = "skip";
  const map = approveReview(session, true);
  assert.equal(map.sources.find(s => s.location === news.location).mirrorOf,
    map.sources.find(s => s.name === "Calendar").id);
  alignTopics(session, analyzeReview(session).plans[0], [news.topic, news.topic]);
  assert.equal(Object.keys(session.choices).some(key => key.endsWith("/copy-of")), false);
});

test("workspace disagreements require a decision and can be omitted explicitly", () => {
  const [a, b] = examples();
  b.projects[0].workspace = "Second copy";
  const session = startReview([a, b]);
  const key = analyzeReview(session).plans[0].key;
  session.choices[key + "/identity"] = "yes";
  assert.ok(analyzeReview(session).plans[0].issues.some(issue => issue.includes("workspace")));
  assert.throws(() => approveReview(session, true), /conflict/);
  session.choices[key + "/workspace"] = "";
  assert.equal(approveReview(session, true).projects[0].workspace, undefined);
  session.choices[key + "/workspace"] = "Second copy";
  assert.equal(approveReview(session, true).projects[0].workspace, "Second copy");
});

test("same external key suggests a match even when names differ, weak similarities do not", () => {
  const [a,, b] = examples();
  b.projects[0].name = "Birding program";
  assert.equal(reviewGroups(startReview([a, b])).length, 2);
  b.projects[0].externalIds = [];
  b.projects[0].name = "Nightjar";
  assert.equal(reviewGroups(startReview([a, b])).length, 3);
});

test("two incompatible claims about the same reference demand a human choice", () => {
  const [draft] = examples();
  const records = draft.projects[0].sources[0].evidence;
  records.push({ ...records[0], level: "live", claim: "Contradictory launch report." });
  const session = startReview([draft]);
  const plan = analyzeReview(session).plans[0];
  assert.ok(plan.issues.some(s => s.includes("competing observations")));
  const [a, b] = plan.topics[0].selected.evidence;
  session.choices[plan.key + "/" + a.field] = "provisional";
  session.choices[plan.key + "/" + b.field] = "skip";
  const map = approveReview(session, true);
  assert.equal(map.projects[0].receipts.length, 1);
  assert.doesNotMatch(JSON.stringify(map), /Contradictory/);
  session.choices[plan.key + "/" + a.field] = "confirmed";
  assert.throws(() => approveReview(session, true), /provisional or primary/);
});

test("an observation becomes primary only with a dated reread of the original", () => {
  const [draft] = examples();
  const session = startReview([draft]);
  const plan = analyzeReview(session).plans[0];
  const [e] = plan.topics[0].selected.evidence;
  const key = plan.key + "/" + e.field;
  session.choices[key] = "primary";
  assert.ok(analyzeReview(session).plans[0].issues.some(s => s.includes("reread")));
  assert.throws(() => approveReview(session, true), /conflict/);
  for (const bad of ["yesterday", "2026-02-30", "2000-01-01", "2026-04-08", "2999-12-30"]) {
    session.choices[key + "/checked"] = bad;
    assert.throws(() => approveReview(session, true), /conflict/);
  }
  session.choices[key + "/checked"] = "2026-06-01";
  const receipt = approveReview(session, true).projects[0].receipts.find(r => r.claim === e.claim);
  assert.equal(receipt.confidence, "primary");
  assert.equal(receipt.checked, "2026-06-01");
  assert.equal(evidence({ id: "project:x", receipts: [receipt] }, e.level, "2026-06-02").receipts.length, 1);
});

test("saved reviews cannot bypass input validation or inject markup into the offline file", () => {
  const session = practice();
  session.drafts[0].projects[0].summary = "</script><img src=x onerror=alert(1)>";
  const html = render({ example: false }, validateReview(session));
  assert.doesNotMatch(html, /<img/);
  assert.equal((html.match(/<\/script>/g) || []).length, 2);
  session.assignment.push(101);
  assert.throws(() => validateReview(session), /assignment/);
  assert.throws(() => validateReview({ ...practice(), choices: { arbitrary: "yes" } }), /answers/);
});

test("a project name that another draft lists as an old name blocks until the owner decides", () => {
  const make = (assistant, name, alias) => ({
    format: "ontology-draft-v1", assistant, example: true, reviewed: ["Fictional notes"], gaps: [],
    projects: [{ name, summary: "A fictional walk.", reference: "Note 1", aliases: [alias],
      sources: [{ topic: "Status", name: "Desk", location: "Desk / " + assistant }] }]
  });
  const session = startReview([make("One", "Nightjar Walks", "Owl Club"), make("Two", "Owl Club", "Lantern"),
    make("Three", "Supper", "Lantern")]);
  let review = analyzeReview(session);
  assert.deepEqual(review.plans.map(p => p.duplicates.length), [1, 1, 0]);
  assert.equal(review.blocked, 2);
  assert.throws(() => approveReview(session, true), /conflict/);
  session.choices[review.plans[0].key + "/aliases"] = "";
  assert.equal(analyzeReview(session).blocked, 0);
  delete session.choices[review.plans[0].key + "/aliases"];
  session.choices[review.plans[0].duplicates[0].field] = "yes";
  review = analyzeReview(session);
  assert.equal(review.blocked, 0);
  assert.equal(approveReview(session, true).projects.length, 3);
});

test("one address typed several ways is one source option", () => {
  for (const [a, b] of [["github.com/x/nightjar", "https://GitHub.com/x/nightjar/"],
    ["git@github.com:x/nightjar.git", "https://www.github.com/x/nightjar"], ["Events / Spring", "Events / Spring/"]]) {
    assert.equal(place(a), place(b));
  }
  assert.notEqual(place("github.com/x/Nightjar"), place("github.com/x/nightjar"));
  assert.notEqual(place("Events / Spring"), place("Events / Summer"));
  assert.notEqual(place("Notes.md"), place("notes.md"));
  assert.notEqual(place("https://www.example.com/reports"), place("https://example.com/reports"));
  assert.notEqual(place("https://example.com/x.git"), place("https://example.com/x"));
  assert.notEqual(place("https://example.com/page?q=one/"), place("https://example.com/page?q=one"));
  assert.notEqual(place("example.com:8080/a"), place("example.com/8080/a"));
  assert.equal(place("https://Example.com:8080/a/"), place("example.com:8080/a"));
  const make = (assistant, location, copies) => ({
    format: "ontology-draft-v1", assistant, example: true, reviewed: ["Fictional notes"], gaps: [],
    projects: [{ name: "Nightjar Walks", summary: "A fictional walk.", reference: "Note 1",
      sources: [{ topic: "Status", name: "Repo", location, ...copies && { copies } }] }]
  });
  const session = startReview([make("One", "github.com/x/nightjar"),
    make("Two", "https://github.com/x/nightjar/", [{ name: "Clone", location: "git@github.com:x/nightjar.git" }])]);
  const [plan] = analyzeReview(session).plans;
  assert.equal(plan.topics[0].options.length, 1);
  assert.equal(plan.topics[0].options[0].copies.length, 0);
  assert.equal(plan.topics[0].options[0].origins.length, 2);
});

test("older reviews preserve positional source, copy and observation choices after a new contribution", () => {
  const [draft] = examples();
  const base = draft.projects[0].sources[0];
  draft.projects[0].sources = [
    { ...base, name: "First", location: "github.com/x/nightjar" },
    { ...base, name: "Chosen", location: "https://github.com/x/nightjar/" },
    { ...base, name: "Other", location: "Watch list" }
  ];
  const saved = startReview([draft]);
  delete saved.sourceMatching; // Prior format.
  saved.choices = { "g0/topic/0": "1", "g0/topic/0/1/evidence/0": "skip", "g0/topic/0/2/copy-of": "1" };
  const old = validateReview(JSON.parse(JSON.stringify(saved)));
  const unrelated = { ...draft, assistant: "Another", projects: [] };
  for (const session of [old, extendReview(old, [unrelated])]) {
    const map = approveReview(session, true);
    assert.equal(map.sources[0].name, "Chosen");
    assert.equal(map.sources[1].mirrorOf, map.sources[0].id);
    assert.equal(map.sources[1].name, "Other");
    assert.deepEqual(map.projects[0].receipts, []);
  }
  assert.throws(() => validateReview({ ...old, sourceMatching: "bad" }), /matching rule/);
  assert.equal(analyzeReview(startReview([draft])).plans[0].topics[0].options.length, 2);
});

test("web-v1 keeps mixed-case Git suffixes distinct when reopening or extending a review", () => {
  const [draft] = examples();
  const original = draft.projects[0].sources[0];
  const source = (name, location) => ({
    ...original, name, location, evidence: [{ ...original.evidence[0], claim: name + " observation." }]
  });
  draft.projects[0].sources = [
    source("First", "github.com/x/nightjar"),
    source("Chosen", "https://github.com/x/nightjar.GIT"),
    source("Other", "Field journal")
  ];
  const saved = {
    format: "ontology-review-v1", sourceMatching: "web-v1", drafts: [draft], assignment: [0],
    choices: {
      "g0/topic/0": "1", "g0/topic/0/1/verified": "2026-04-12",
      "g0/topic/0/1/evidence/0": "primary", "g0/topic/0/1/evidence/0/checked": "2026-04-13",
      "g0/topic/0/2/copy-of": "1"
    }
  };
  const reopen = () => validateReview(JSON.parse(JSON.stringify(saved)));
  const unrelated = { ...draft, assistant: "Another", projects: [] };
  for (const session of [reopen(), extendReview(reopen(), [unrelated])]) {
    const map = approveReview(session, true);
    assert.equal(map.sources[0].name, "Chosen");
    assert.equal(map.sources[1].name, "Other");
    assert.equal(map.sources[1].mirrorOf, map.sources[0].id);
    assert.equal(map.projects[0].topics[0].lastVerified, "2026-04-12");
    const [receipt] = map.projects[0].receipts;
    assert.equal(receipt.claim, "Chosen observation.");
    assert.equal(receipt.confidence, "primary");
    assert.equal(receipt.checked, "2026-04-13");
  }
  draft.projects[0].sources.pop();
  delete saved.choices["g0/topic/0/2/copy-of"];
  assert.equal(approveReview(reopen(), true).sources[0].name, "Chosen");
  const fresh = startReview([draft]);
  assert.equal(fresh.sourceMatching, "web-v2");
  for (const session of [fresh, extendReview(fresh, [unrelated])]) {
    const [topic] = analyzeReview(session).plans[0].topics;
    assert.equal(topic.options.length, 1);
    assert.equal(topic.selected.evidence.length, 2);
  }
});

test("question links stay in one project and cannot hide an answer, chain or loop", () => {
  const first = examples()[0];
  first.projects[0].questions = ["First?", "Second?", "Third?"];
  first.projects.push({ name: "Newsletter", summary: "A journal.", reference: "Note", questions: ["Other?"] });
  const original = startReview([first]);
  const [one, two] = guideReview(original).groups;
  const [a, b, c] = one.questions;
  const set = (session, updates) => applyAnswer(session, "v", { revision: "v", set: updates });
  const combine = (from, to) => ({ [from.combineWithField]: to.field });
  assert.throws(() => set(original, combine(a, a)), /different question/);
  assert.throws(() => set(original, combine(a, two.questions[0])), /this project/);
  assert.throws(() => set(original, { ...combine(a, b), ...combine(b, a) }), /directly/);
  assert.throws(() => set(original, { ...combine(a, b), ...combine(b, c) }), /directly/);
  assert.throws(() => set(original, { ...combine(a, b), [a.field]: "An existing answer" }), /answered/);
  assert.deepEqual(original.choices, {});
  const linked = set(original, { ...combine(a, b), ...combine(c, b), [b.field]: "Private answer", [b.summaryField]: "no" });
  assert.throws(() => set(linked, { [a.field]: "Overwrite" }), /answered/);
  assert.throws(() => set(linked, combine(b, a)), /outdated/);
  assert.deepEqual(guideReview(linked).groups[0].questions.map(q => q.status), ["combined", "answered", "combined"]);
  const reopened = set(linked, { [b.field]: "" });
  assert.deepEqual(guideReview(reopened).groups[0].questions.map(q => q.status), ["combined", "open", "combined"]);
  const malformed = structuredClone(reopened);
  malformed.choices[a.combineWithField] = "g0/answer/200";
  assert.throws(() => analyzeReview(malformed), /this project/);
});

test("combined questions follow their text after a reorder, a new draft and removal of the chosen wording", () => {
  const [first, next] = examples();
  first.projects[0].questions = ["When is opening night?"];
  const original = startReview([first]);
  const set = (session, updates) => applyAnswer(session, "v", { revision: "v", set: updates });
  const group = session => guideReview(session).groups[0];
  const extra = group(original).changes.additionalQuestions;
  const extended = set(original, { [extra]: "What time?\nFirst performance date?" });
  const [duplicate, other, keep] = group(extended).questions;
  const joined = set(extended, {
    [duplicate.combineWithField]: keep.field,
    [keep.field]: "Review only", [keep.summaryField]: "no",
    [other.field]: "Evening", [extra]: "First performance date?\nWhat time?"
  });
  const saved = group(joined).questions;
  assert.equal(saved[0].combinedWith, saved[1].field);
  assert.equal(saved[2].answer, "Evening");
  const grown = extendReview(JSON.parse(JSON.stringify(joined)), [next]);
  const find = label => group(grown).questions.find(q => q.text === label);
  const current = find(keep.text);
  assert.equal(find(duplicate.text).combinedWith, current.field);
  assert.equal(current.answer, "Review only");
  assert.equal(current.includeInSummary, false);
  assert.equal(current.decided, saved[1].decided);
  const removed = set(grown, { [group(grown).changes.additionalQuestions]: "What time?" });
  const questions = group(removed).questions;
  assert.equal(questions.find(q => q.text === duplicate.text).status, "open");
  assert.equal(questions.find(q => q.text === other.text).answer, "Evening");
  assert.ok(questions.every(q => !q.combinedWith));
});

test("repeating the same answer keeps the day it was decided", () => {
  let session = practice();
  const field = guideReview(session).groups.flatMap(g => g.questions)[0].field;
  session = applyAnswer(session, 1, { revision: 1, set: { [field]: "The desk is closed." } });
  session.choices[field + "/on"] = "2026-01-05";
  session = applyAnswer(session, 1, { revision: 1, set: { [field]: "The desk is closed." } });
  assert.equal(session.choices[field + "/on"], "2026-01-05");
  session = applyAnswer(session, 1, { revision: 1, set: { [field]: "The desk reopened." } });
  assert.notEqual(session.choices[field + "/on"], "2026-01-05");
  session = applyAnswer(session, 1, { revision: 1, set: { [field]: "" } });
  assert.equal(session.choices[field + "/on"], undefined);
});

test("place strips .GIT case-insensitively and review blocks reserved prefixes or control chars", () => {
  assert.equal(place("https://github.com/x/nightjar.GIT"), "github.com/x/nightjar");
  assert.equal(place("git@github.com:x/nightjar.Git"), "github.com/x/nightjar");
  const [draft] = examples();
  const session = startReview([draft]);
  assert.throws(() => applyAnswer(session, 1, { revision: 1, set: { "g0/name": "project:foo" } }), /reserved/);
  assert.throws(() => applyAnswer(session, 1, { revision: 1, set: { "g0/aliases": "source:bar" } }), /reserved/);
  assert.throws(() => applyAnswer(session, 1, { revision: 1, set: { "g0/ids": "project:baz" } }), /reserved/);
  const reservedSession = startReview([draft]);
  reservedSession.choices["g0/name"] = "project:foo";
  assert.ok(analyzeReview(reservedSession).plans[0].issues.some(s => s.includes("reserved project: or source: prefixes")));
  const ctrlSession = startReview([draft]);
  ctrlSession.choices["g0/summary"] = "Line\twith tab";
  assert.ok(analyzeReview(ctrlSession).plans[0].issues.some(s => s.includes("control characters")));
});

test("colliding external IDs appear in shared names on both projects during review", () => {
  const [a, , b] = examples();
  b.projects[1].aliases = ["FIELD/17"];
  const plans = analyzeReview(startReview([a, b])).plans;
  assert.ok(plans[0].shared.includes("field/17"));
  assert.ok(plans[1].shared.includes("FIELD/17"));
});

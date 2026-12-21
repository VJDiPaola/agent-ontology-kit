import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { blank, compare, describeChange, evidence, graph, levels, localDate, parseRegistry, resolve, review, search, trace, validate } from "../src/registry.mjs";
import { nextId } from "../src/editor.mjs";
import { brief } from "../src/brief.mjs";
import { render } from "../src/render.mjs";
import { registrySchema } from "../src/schema.mjs";

const fixture = () => JSON.parse(readFileSync(new URL("../example/registry.json", import.meta.url)));
const sample = validate(fixture());
const [walk, supper] = sample.projects;

test("an escaped duplicate key cannot silently replace a reviewed claim", () => {
  const input = JSON.stringify(sample).replace('"claim":', '"cl\\u0061im": "injected", "claim":');
  assert.throws(() => parseRegistry(input), /Repeated JSON field claim/);
  const data = fixture();
  data.projects[0].summary = 'A note about "fields": { "keys": 1 }';
  assert.deepEqual(parseRegistry("\uFEFF" + JSON.stringify(data)), data);
});

test("a fresh map is empty, valid and independent", () => {
  const map = validate(blank());
  assert.equal(map.example, false);
  map.projects.push(walk);
  assert.deepEqual(blank().projects, []);
});

test("map comparison ignores reordering but flags lost history and reassigned sources", () => {
  const data = fixture();
  data.projects.reverse();
  data.sources.reverse();
  data.projects[0].receipts.reverse();
  assert.deepEqual(compare(sample, validate(data)), []);
  data.projects[0].decisions = [];
  assert.deepEqual(compare(sample, validate(data)), []);
  data.projects[0].decisions.push({ question: "Ready?", answer: "Check next week.", decided: "2026-04-10" });
  const decisionChanges = compare(sample, validate(data));
  assert.equal(decisionChanges[0].field, "decisions");
  assert.equal(describeChange(decisionChanges[0]), "project:supper / decisions / (absent) → Ready? · Check next week. · 2026-04-10");
  data.projects[0].decisions[0] = { question: "Confirmed?", answer: "Not yet." };
  assert.equal(describeChange(compare(sample, validate(data))[0]), "project:supper / decisions / (absent) → Confirmed? · Not yet.");
  assert.equal(localDate(new Date(2026, 3, 5, 23, 59)), "2026-04-05");
  delete data.projects[0].decisions;
  const p = data.projects[1];
  p.aliases.shift();
  p.receipts = [];
  p.topics[0].source = "source:test-log";
  data.sources[0].location = "New office";
  const changes = compare(sample, validate(data));
  assert.equal(changes.length, 4);
  const text = changes.map(describeChange).join("\n");
  assert.match(text, /Owl Club → .absent/);
  assert.match(text, /Run 17/);
  assert.match(text, /Booking status .*source:desk → source:test-log/);
  assert.match(text, /New office/);
  assert.equal(walk.receipts.length, 1);
});

test("record additions, removals and switches between sample and personal are explicit", () => {
  const changes = compare(sample, blank());
  assert.equal(changes.filter(c => c.field === "record" && c.after === null).length, 7);
  assert.equal(changes.find(c => c.field === "example").after, false);
  assert.equal(compare(blank(), sample).filter(c => c.field === "record" && c.before === null).length, 7);
});

test("canonical ID, old name and external ID all resolve to the same object", () => {
  for (const term of ["project:nightjar", "  OWL  Club ", "field/17", "Ｎightjar Walks"]) {
    assert.equal(resolve(sample, term), walk);
  }
});

test("search can suggest a partial name but resolution requires an exact choice", () => {
  assert.deepEqual(search(sample, "night"), [walk]);
  assert.throws(() => resolve(sample, "night"), /No exact match.*project:nightjar/);
  assert.throws(() => resolve(sample, "Lantern"), /Ambiguous.*project:nightjar.*project:supper/);
  assert.throws(() => resolve(sample, "   "), /Enter/);
  assert.throws(() => resolve(sample, "missing"), /No exact match/);
});

test("NFKC collisions and external IDs reused as labels stay ambiguous", () => {
  const data = fixture();
  data.projects[0].aliases.push("ＥVENTS/32");
  assert.throws(() => resolve(validate(data), "events/32"), /Ambiguous/);
});

test("editor makes stable, portable IDs and handles non-Latin text and collisions", () => {
  assert.equal(nextId("project", "  Café Club!! ", []), "project:cafe-club");
  assert.equal(nextId("source", "会議", [{ id: "source:item" }]), "source:item-2");
  assert.equal(nextId("project", "../Nightjar", sample.projects), "project:nightjar-2");
});

const failures = [
  ["unsupported format", d => d.version++, /version 1/],
  ["newer format", d => d.version = 7, /version 7 .* Update the kit/],
  ["bad verification date", d => d.projects[0].topics[0].lastVerified = "2026-02-30", /lastVerified needs a valid/],
  ["unknown field", d => d.projects[0].secrets = [], /unknown field/],
  ["misspelled rule field", d => delete d.rules, /missing rules/],
  ["bad ID", d => d.projects[0].id = "project:../bad", /short-name/],
  ["decisions that are not a list", d => d.projects[0].decisions = {}, /must be an array/],
  ["decision without an answer", d => d.projects[0].decisions = [{ question: "When?" }], /answer/],
  ["decision with an impossible date", d => d.projects[0].decisions = [{ question: "When?", answer: "May", decided: "2026-02-30" }], /decided/],
  ["duplicate ID", d => d.projects.push(d.projects[0]), /Duplicate ID/],
  ["reserved alias", d => d.projects[0].aliases.push("Project:supper"), /reserved/],
  ["repeated alias", d => d.projects[0].aliases.push("owl club"), /duplicates/],
  ["external ID reuse", d => d.projects[1].externalIds.push("FIELD/17"), /duplicates/],
  ["empty topic list", d => d.projects[0].topics = [], /at least one/],
  ["two authorities for one topic", d => d.projects[0].topics[0].topic = "FORM TESTS", /duplicates/],
  ["missing authority", d => d.projects[0].topics[0].source = "source:none", /existing source/],
  ["mirror as authority", d => d.projects[0].topics[0].source = "source:roundup", /mirror/],
  ["mirror cycle", d => d.sources[0].mirrorOf = "source:roundup", /mirror/],
  ["orphaned mirror", d => d.sources[1].mirrorOf = "source:none", /existing source/],
  ["foreign evidence", d => d.projects[0].receipts[0].source = "source:door", /topic sources/],
  ["invalid level", d => d.projects[0].receipts[0].level = "constructor", /level/],
  ["invalid confidence", d => d.projects[0].receipts[0].confidence = "probably", /confidence/],
  ["invalid date", d => d.projects[0].receipts[0].checked = "2026-02-29", /valid YYYY/],
  ["backward dates", d => d.projects[0].receipts[0].checked = "2026-04-07", /before/],
  ["blank reference", d => d.projects[0].receipts[0].reference = " ", /reference/],
  ["injected heading", d => d.projects[0].summary = "Other\n# Heading", /one nonempty line/],
  ["missing claim limit", d => d.projects[0].limits = [], /at least one/],
  ["dangling relation", d => d.projects[0].related = ["project:other"], /existing project/],
  ["self relation", d => d.projects[0].related = [walk.id], /different/]
];
for (const [name, mutate, message] of failures) {
  test("rejects " + name, () => {
    const data = fixture();
    mutate(data);
    assert.throws(() => validate(data), message);
  });
}

test("review separates identity collisions, dates, uncertainty and open questions", () => {
  const onDay = review(sample, "2026-04-13");
  assert.deepEqual(onDay.map(i => i.kind).sort(), ["ambiguity", "provisional", "question", "question"]);
  assert.deepEqual(onDay.find(i => i.kind === "ambiguity").projects, [walk.id, supper.id]);
  assert.equal(review(sample, "2026-04-13", 4).filter(i => i.kind === "age").length, 0);
  assert.equal(review(sample, "2026-04-13", 3).filter(i => i.kind === "age").length, 1);
  assert.equal(review(sample, "2026-04-01").filter(i => i.kind === "future").length, 3);
  assert.throws(() => review(sample, "2026-04-31"), /valid/);
  assert.throws(() => review(sample, "2026-04-01", -1), /nonnegative/);
});

test("unverified project and orphan sources remain visible", () => {
  const data = fixture();
  data.projects[0].receipts = [];
  data.sources.push({ id: "source:old", name: "Unused", location: "Shelf" });
  const issues = review(validate(data), "2026-04-13");
  assert.ok(issues.some(i => i.kind === "unused"));
  assert.ok(issues.some(i => i.kind === "evidence"));
  assert.match(brief(trace(data, data.projects[0])), /No primary evidence/);
});

test("proof level, check date and confidence are independent", () => {
  assert.equal(Object.keys(levels).length, 7);
  for (const level of Object.keys(levels)) {
    const hits = evidence(walk, level, "2026-04-09").receipts;
    assert.equal(hits.length, level === "local" ? 1 : 0);
  }
  assert.deepEqual(evidence(walk, "local", "2026-04-08").receipts, []);
  assert.deepEqual(evidence(supper, "draft", "2026-04-14").receipts, []);
  const old = structuredClone(walk);
  old.receipts[0].confidence = "superseded";
  assert.deepEqual(evidence(old, "local", "2026-04-14").receipts, []);
  assert.match(brief(trace(sample, old)), /Superseded, historical only/);
  assert.throws(() => evidence(walk, "done"), /Choose/);
});

test("brief includes scope, ambiguous label warning, copies, limitations and dates", () => {
  const scoped = trace(sample, walk);
  assert.deepEqual(scoped.sharedNames, ["Lantern"]);
  assert.equal(scoped.sources.length, 3);
  assert.deepEqual(scoped.related, [{ id: supper.id, name: supper.name }]);
  const text = brief(scoped);
  for (const term of ["Fictional", "Ambiguous names", "Copy only", "Do not say", "2026-04-08", "2026-04-09", "Ask the organizer"]) {
    assert.ok(text.includes(term));
  }
  for (const term of ["Supper", "Door count", "source:door", "events/32"]) assert.ok(!text.includes(term));
});

test("graph edges are typed, traverse existing IDs and preserve temporal evidence", () => {
  const data = fixture();
  data.projects[1].related.push(walk.id);
  const { nodes, edges } = graph(validate(data));
  const ids = new Set(nodes.map(n => n.id));
  assert.equal(nodes.length, ids.size);
  assert.equal(nodes.length, 10);
  assert.equal(edges.length, 12);
  assert.ok(edges.every(e => ids.has(e.from) && ids.has(e.to)));
  assert.equal(edges.filter(e => e.relation === "related_to").length, 1);
  assert.equal(nodes.find(n => n.id === "receipt:nightjar:1").checked, "2026-04-09");
  assert.ok(edges.some(e => e.from === "source:desk" && e.to === walk.id && e.topic === "Booking status" && !("lastVerified" in e)));
  data.projects[0].topics[0].lastVerified = "2026-04-10";
  const datedEdge = graph(validate(data)).edges.find(e => e.from === "source:desk" && e.to === walk.id);
  assert.equal(datedEdge.lastVerified, "2026-04-10");
});

test("hostile HTML and replacement strings round-trip as data, never as markup", () => {
  const data = fixture();
  data.projects[0].name = '</script><img src=x onerror="alert(1)"> $& <!-- JS -->';
  const html = render(validate(data));
  assert.equal((html.match(/<\/script>/g) || []).length, 2);
  assert.ok(!html.includes("<img"));
  assert.ok(!html.includes("innerHTML"));
  assert.deepEqual(JSON.parse(html.match(/type="application\/json">(.+?)<\/script>/s)[1]), data);
  assert.match(brief(trace(data, data.projects[0])), /\\<img/);
  assert.match(html, /default-src 'none'/);
});

test("a topic's last verification shows in the brief and ages into the review queue", () => {
  const data = fixture();
  data.projects[0].topics[0].lastVerified = "2026-01-05";
  validate(data);
  const kinds = today => review(data, today).filter(i => /Booking status/.test(i.detail)).map(i => i.kind);
  assert.deepEqual(kinds("2026-04-01"), []);
  assert.deepEqual(kinds("2026-04-13"), ["age"]);
  assert.deepEqual(kinds("2026-01-01"), ["future"]);
  assert.match(brief(trace(data, data.projects[0])), /Booking status → .* \/ last verified 2026-01-05/);
});

// Just the keywords the published schema uses.
function conforms(schema, value, path = "registry", root = schema) {
  if (schema.$ref) return conforms(root.$defs[schema.$ref.slice(8)], value, path, root);
  const fail = why => { throw new Error(path + " " + why); };
  if ("const" in schema && value !== schema.const) fail("const");
  if (schema.enum && !schema.enum.includes(value)) fail("enum");
  if (schema.type && schema.type !== (Array.isArray(value) ? "array" : typeof value)) fail("type");
  if (schema.pattern && !new RegExp(schema.pattern).test(value)) fail("pattern");
  if (schema.minLength && value.length < schema.minLength) fail("minLength");
  if (schema.maxLength && value.length > schema.maxLength) fail("maxLength");
  if (schema.minItems && value.length < schema.minItems) fail("minItems");
  if (schema.uniqueItems && new Set(value).size !== value.length) fail("uniqueItems");
  if (schema.items) value.forEach((v, i) => conforms(schema.items, v, path + "[" + i + "]", root));
  if (schema.properties) {
    for (const key of schema.required) if (!Object.hasOwn(value, key)) fail("missing " + key);
    for (const [key, v] of Object.entries(value)) {
      if (!Object.hasOwn(schema.properties, key)) fail("unknown " + key);
      conforms(schema.properties[key], v, path + "." + key, root);
    }
  }
}

test("the published schema accepts what the validator accepts and rejects the same shapes", () => {
  const schema = registrySchema();
  assert.deepEqual(JSON.parse(readFileSync(new URL("../docs/registry.schema.json", import.meta.url), "utf8")), schema);
  assert.match(schema.$id, /^https:\/\/raw\.githubusercontent\.com\/VJDiPaola\/agent-ontology-kit\/main\/docs\/registry\.schema\.json$/);
  assert.deepEqual(Object.keys(schema.$defs).sort(), ["date", "line", "projectId", "sourceId"]);
  const full = fixture();
  full.projects[0].workspace = "A fictional folder";
  full.projects[0].decisions = [{ question: "Who books?", answer: "The desk.", decided: "2026-04-07" },
    { question: "When?", answer: "Weekdays." }];
  full.projects[0].topics[0].lastVerified = "2026-01-05";
  for (const data of [fixture(), blank(), validate(full)]) conforms(schema, data);
  full.projects[0].decisions[0].answer = "First\tsecond";
  assert.throws(() => conforms(schema, full), /pattern/);
  delete full.projects[0].decisions[0].answer;
  assert.throws(() => conforms(schema, full), /missing answer/);
  for (const [name, change] of failures.filter(([name]) => /^(unsupported format|newer format|unknown field|misspelled rule field|bad ID|bad verification date|empty topic list|invalid level|invalid confidence|blank reference|injected heading|missing claim limit)$/.test(name))) {
    const data = fixture();
    change(data);
    if (name === "bad verification date") data.projects[0].topics[0].lastVerified = "soon";
    assert.throws(() => conforms(schema, data), undefined, name);
  }
});

test("map comparison reports a changed verification date", () => {
  const next = fixture();
  next.projects[0].topics[0].lastVerified = "2026-01-05";
  assert.deepEqual(compare(sample, next).map(describeChange),
    ["project:nightjar / last verified / Booking status / (absent) → 2026-01-05"]);
});

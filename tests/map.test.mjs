import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { trace, validate } from "../src/registry.mjs";
import { layoutMap } from "../src/map.mjs";

function fixture() {
  return JSON.parse(readFileSync(new URL("../example/registry.json", import.meta.url)));
}

test("the preview connects copies to originals and evidence to the cited source", () => {
  const data = fixture();
  const { nodes, edges } = layoutMap(trace(validate(data), data.projects[0]));
  assert.equal(nodes.length, 6);
  assert.deepEqual(edges.map(([a, b]) => [a.id ?? a.kind, b.id]), [
    ["source:desk", "project:nightjar"],
    ["source:test-log", "project:nightjar"],
    ["source:roundup", "source:desk"],
    ["evidence", "project:nightjar"],
    ["evidence", "source:test-log"],
    ["project:nightjar", "project:supper"]
  ]);
});

test("a single topic without receipts or related projects draws only one real link", () => {
  const data = fixture();
  const p = data.projects[0];
  p.topics.shift();
  p.receipts = [];
  p.related = [];
  const { nodes, edges } = layoutMap(trace(validate(data), p));
  assert.deepEqual(nodes.map(n => n.id), [p.id, "source:test-log"]);
  assert.equal(edges.length, 1);
});

test("a busy map stays scoped to two original sources, including the one cited", () => {
  const data = fixture();
  const p = data.projects[0];
  p.topics.push({ topic: "Attendance", source: "source:door" });
  p.receipts = [data.projects[1].receipts[0]];
  p.receipts[0].confidence = "provisional";
  const { nodes, edges } = layoutMap(trace(validate(data), p));
  assert.equal(nodes.filter(n => n.kind === "source").length, 2);
  assert.ok(edges.some(([a, b]) => a.label === "Provisional" && b.id === "source:door"));
  assert.ok(!nodes.some(n => n.id === "source:test-log"));
  assert.equal(p.topics.length, 3);
});

test("a single source with evidence stays connected even with more than one topic", () => {
  const data = fixture();
  const p = data.projects[0];
  p.topics[0].source = "source:test-log";
  const { nodes, edges } = layoutMap(trace(validate(data), p));
  assert.equal(nodes.filter(n => n.kind === "source").length, 1);
  assert.equal(edges.filter(([n]) => n.kind === "evidence").length, 2);
  assert.ok(edges.every(([a, b]) => nodes.includes(a) && nodes.includes(b)));
});

test("the preview prefers primary then provisional receipts over superseded ones", () => {
  const data = fixture();
  const p = data.projects[1];
  const old = { ...p.receipts[0], confidence: "superseded", claim: "Old count." };
  const provisional = { ...p.receipts[1], confidence: "provisional" };
  const primary = { ...p.receipts[0], confidence: "primary" };
  p.receipts = [old, provisional, primary];
  let layout = layoutMap(trace(validate(data), p));
  let ev = layout.nodes.find(n => n.kind === "evidence");
  assert.equal(ev.label, "Adoption");
  assert.equal(ev.id, undefined);
  assert.equal(ev.receiptIndex, 2);
  p.receipts = [old, provisional];
  layout = layoutMap(trace(validate(data), p));
  ev = layout.nodes.find(n => n.kind === "evidence");
  assert.equal(ev.label, "Provisional");
  assert.equal(ev.receiptIndex, 1);
  p.receipts = [old];
  layout = layoutMap(trace(validate(data), p));
  ev = layout.nodes.find(n => n.kind === "evidence");
  assert.equal(ev.label, "Superseded");
  assert.equal(ev.receiptIndex, 0);
});

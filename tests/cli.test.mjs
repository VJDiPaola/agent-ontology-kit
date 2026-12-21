import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../kit.mjs", import.meta.url));
const sample = fileURLToPath(new URL("../example/registry.json", import.meta.url));
function run(...args) {
  return spawnSync(process.execPath, [cli, ...args], { cwd: tmpdir(), encoding: "utf8" });
}
function ok(...args) {
  const result = run(...args);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}
function fail(...args) {
  const result = run(...args);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.doesNotMatch(result.stderr, /at file:/);
  return result.stderr;
}
function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), "ontology example "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("commands work from outside the checkout", () => {
  assert.match(ok("--help"), /Agent Ontology Kit/);
  assert.deepEqual(JSON.parse(ok("check", "--json")), { projects: 2, sources: 5, example: true });
  assert.equal(JSON.parse(ok("list", "owl", "--json"))[0].id, "project:nightjar");
  assert.equal(JSON.parse(ok("trace", "field/17", "--json")).project.id, "project:nightjar");
  assert.equal(JSON.parse(ok("review", "--as-of", "2026-04-13", "--json")).length, 4);
  assert.equal(JSON.parse(ok("graph")).nodes.length, 10);
  assert.match(ok("verify"), /match/);
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(fileURLToPath(new URL("../" + pkg.bin["agent-ontology-kit"], import.meta.url)), cli);
  assert.match(readFileSync(cli, "utf8"), /^#!\/usr\/bin\/env node\n/);
  assert.match(fail("mcp", "--home", "a", "--file", "b"), /--home/);
  assert.match(ok("mcp", "--help"), /Read-only Model Context Protocol server/);
  assert.match(ok("mcp", "-h"), /--file <registry\.json>/);
  assert.match(ok("check-draft", fileURLToPath(new URL("../example/drafts/studio.draft.json", import.meta.url))), /1 proposal\./);
  const single = JSON.parse(readFileSync(sample, "utf8"));
  single.projects = [single.projects[0]];
  single.projects[0].topics = [single.projects[0].topics[0]];
  single.projects[0].receipts = [];
  single.projects[0].related = [];
  single.sources = [single.sources[0]];
  const singleFile = join(mkdtempSync(join(tmpdir(), "ontology single ")), "one.json");
  try {
    writeFileSync(singleFile, JSON.stringify(single));
    assert.match(ok("check", "--file", singleFile), /1 project, 1 source\./);
  } finally {
    rmSync(join(singleFile, ".."), { recursive: true, force: true });
  }
});

test("the history workflow creates an independent review page, never an approved registry", t => {
  const dir = folder(t);
  const drafts = fileURLToPath(new URL("../example/drafts", import.meta.url));
  const out = join(dir, "private review");
  assert.match(ok("prompt"), /ontology-draft-v1/);
  assert.equal(JSON.parse(ok("check-draft", join(drafts, "planner.draft.json"), "--json")).proposals, 2);
  assert.deepEqual(JSON.parse(ok("combine", drafts, "--json")), {
    example: true, drafts: 3, proposals: 4, groups: 2, unresolvedGroups: 1, gaps: 3, questions: 2
  });
  assert.match(ok("combine", drafts, "--out", out), /No registry/);
  assert.deepEqual(readdirSync(out), ["review.html"]);
  const html = readFileSync(join(out, "review.html"), "utf8");
  assert.match(html, /ontology-review-v1/);
  assert.ok(!html.includes("file:///"));
  const registry = JSON.parse(html.match(/type="application\/json">(.+?)<\/script>/s)[1]);
  assert.deepEqual(registry.projects, []);
  assert.match(fail("combine", drafts, "--out", out), /already exists/);
  assert.match(fail("combine", out, "--json"), /No .*draft/);
  assert.match(fail("combine", drafts, "--out", out, "--json"), /Choose/);
  assert.match(fail("check-draft", sample), /missing/);
  assert.match(fail("combine", sample, "--out", join(dir, "invalid")), /missing/);
  assert.deepEqual(readdirSync(dir), ["private review"]);
});

test("diff needs two explicit inputs and leaves them untouched", t => {
  const file = join(folder(t), "next.json");
  const data = JSON.parse(readFileSync(sample));
  data.projects[0].limits[0] = "Recheck the desk.";
  writeFileSync(file, JSON.stringify(data));
  assert.match(fail("diff", "--file", file), /requires/);
  const result = JSON.parse(ok("diff", "--against", sample, "--file", file, "--json"));
  assert.equal(result.length, 2);
  assert.equal(result[1].after, "Recheck the desk.");
  assert.equal(readFileSync(file, "utf8"), JSON.stringify(data));
});

test("ambiguous, partial and invalid requests fail without producing a brief", () => {
  assert.match(fail("brief", "Lantern"), /Ambiguous/);
  assert.match(fail("trace", "night"), /No exact/);
  assert.match(fail("brief"), /arguments/);
  assert.match(fail("review", "--days", "NaN"), /integer/);
  assert.match(fail("check", "--out", "dir"), /Invalid/);
  assert.match(fail("demo", "--file", sample), /Invalid/);
  assert.match(fail("build"), /requires/);
  assert.match(fail("evidence", "Owl Club"), /level/);
});

test("primary evidence is scoped and does not roll up across levels", () => {
  const query = level => JSON.parse(ok("evidence", "Owl Club", "--level", level, "--as-of", "2026-05-01", "--json"));
  assert.equal(query("local").receipts.length, 1);
  assert.equal(query("live").receipts.length, 0);
  assert.ok(query("live").limits.length > 0);
});

test("build accepts BOM and spaces, produces scoped outputs and refuses overwrite", t => {
  const dir = folder(t);
  const file = join(dir, "my map.json");
  const out = join(dir, "my build");
  const data = JSON.parse(readFileSync(sample));
  data.example = false;
  data.projects[1].summary = "NEIGHBOR_CONTEXT";
  writeFileSync(file, "\uFEFF" + JSON.stringify(data));
  ok("build", "--file", file, "--out", out);
  assert.deepEqual(readdirSync(out).sort(), ["brief-nightjar.md", "brief-supper.md", "graph.json", "open-me.html"]);
  const text = readFileSync(join(out, "brief-nightjar.md"), "utf8");
  assert.doesNotMatch(text, /NEIGHBOR_CONTEXT|Fictional example/);
  assert.equal(text, ok("brief", "Owl Club", "--file", file));
  assert.match(readFileSync(join(out, "open-me.html"), "utf8"), /NEIGHBOR_CONTEXT/);
  assert.deepEqual(JSON.parse(readFileSync(join(out, "graph.json"))), JSON.parse(ok("graph", "--file", file)));
  assert.match(fail("build", "--file", file, "--out", out), /already exists/);
  assert.match(fail("init", out), /already exists/);
});

test("invalid input cannot replace or create a build", t => {
  const dir = folder(t);
  const bad = join(dir, "bad.json");
  writeFileSync(bad, "{}");
  assert.match(fail("build", "--file", bad, "--out", join(dir, "out")), /missing/);
  assert.deepEqual(readdirSync(dir), ["bad.json"]);
});

test("init is a clean slate and never ships fictional records into the new data", t => {
  const out = join(folder(t), "mine");
  ok("init", out);
  const page = readFileSync(join(out, "open-me.html"), "utf8");
  const registry = JSON.parse(page.match(/type="application\/json">(.+?)<\/script>/s)[1]);
  assert.equal(registry.example, false);
  assert.deepEqual(registry.projects, []);
  assert.deepEqual(registry.sources, []);
});

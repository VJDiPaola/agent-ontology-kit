import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validate, trace, resolve as lookup } from "../src/registry.mjs";
import { brief } from "../src/brief.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = path => readFileSync(join(root, path), "utf8");

test("relative doc links and heading anchors work offline", () => {
  const docs = ["README.md", "AGENTS.md", "CLAUDE.md", "GEMINI.md", ".github/copilot-instructions.md",
    "CONTRIBUTING.md", "example/brief.md",
    ...readdirSync(join(root, "docs")).filter(s => s.endsWith(".md")).map(s => "docs/" + s)];
  for (const file of docs) {
    for (const [, href] of read(file).matchAll(/\[[^\]]*?\]\(([^)]+)\)/g)) {
      if (/^https:\/\//.test(href)) continue;
      const [path, anchor] = href.split("#");
      const target = path ? resolve(root, dirname(file), path) : resolve(root, file);
      assert.ok(target.startsWith(root) && existsSync(target), file + " → " + href);
      if (!anchor) continue;
      const headings = [...readFileSync(target, "utf8").matchAll(/^#+ (.+)$/gm)];
      const ids = headings.map(([, text]) => text.toLowerCase().replace(/[^\w -]/g, "").replaceAll(" ", "-"));
      assert.ok(ids.includes(anchor), "Missing heading " + href);
    }
  }
});

test("the checkout and short harness instructions route the same request to a guided, owner-approved build", () => {
  for (const path of ["AGENTS.md", "CLAUDE.md", "GEMINI.md", ".github/copilot-instructions.md"]) {
    const text = read(path);
    for (const marker of ["Build my ontology", "docs/guide.md", "one folder down", "node kit.mjs guide status --workspace", "approval"]) {
      assert.ok(text.includes(marker), path + " lacks " + marker);
    }
    assert.ok(text.indexOf("one folder down") < text.indexOf("node kit.mjs guide status"));
  }
  for (const path of ["AGENTS.md", "docs/guide.md"]) {
    const text = read(path);
    const first = text.indexOf("node kit.mjs guide status");
    const inventory = text.indexOf("node kit.mjs guide inventory");
    assert.ok(first >= 0 && first < inventory && inventory < text.indexOf("node kit.mjs guide prompt"),
      path + " must check progress and the original workspace before extraction");
    assert.match(text, /ownerQuestion/);
    assert.match(text, /checkout\.txt/);
    assert.match(text, /git -C "<candidate>" config --local --no-includes --get remote\.origin\.url/);
    assert.match(text, /https:\/\/github\.com\/VJDiPaola\/agent-ontology-kit\.git/);
    assert.match(text, /node kit\.mjs guide gap/);
  }
});

test("the README and offline builder lead with the same direct two-line request", () => {
  const readme = read("README.md");
  const shortRequest = readme.match(/```text\r?\n([\s\S]*?)\r?\n```/)[1];
  assert.deepEqual(shortRequest.split(/\r?\n/), ["https://github.com/VJDiPaola/agent-ontology-kit/blob/main/AGENTS.md", "Build my ontology"]);
  assert.ok(readme.indexOf(shortRequest) < readme.indexOf("[How I built mine]"));
  assert.ok(read("open-me.html").includes("request.value = " + JSON.stringify(shortRequest.replace(/\r\n/g, "\n"))));
  const request = readme.match(/^Build my ontology\..+$/m)?.[0];
  assert.match(request, /one folder down for kit\.mjs first/);
  assert.match(request, /Reuse a verified copy of https:\/\/github\.com\/VJDiPaola\/agent-ontology-kit/);
  assert.match(request, /clone it once if missing/);
  assert.match(request, /AGENTS\.md/);
  assert.doesNotMatch(request, /JSON|\.zip/i);
  assert.ok(readme.indexOf(request) > readme.indexOf("<details>"));
});

test("harness entry points cover notes, units, question decisions and a plain closing question", () => {
  for (const file of ["AGENTS.md", "CLAUDE.md", "GEMINI.md", ".github/copilot-instructions.md"]) {
    const text = read(file);
    for (const marker of ["loose notes", "unit", "combineWithField", "ownerQuestion"]) assert.ok(text.includes(marker), file + " lacks " + marker);
  }
  const prompt = read("docs/history-prompt.md");
  assert.match(prompt, /firsthand planning note/);
  assert.match(prompt, /number with its unit, scope and conditions/);
  assert.match(prompt, /one local trial with 30 fictional bookings is one trial/);
});

test("both JSON snippets in the guide work together", () => {
  const snippets = [...read("docs/reference.md").matchAll(/```json\r?\n([\s\S]*?)```/g)];
  const [data, receipt] = snippets.map(([, value]) => JSON.parse(value));
  validate(data);
  const project = lookup(data, "Garden Club");
  project.receipts.push(receipt);
  const text = brief(trace(validate(data), project));
  assert.match(text, /Spring tab, revision 3/);
});

test("standalone demo embeds the exact example and has no external script or style dependency", () => {
  const html = read("open-me.html");
  const embedded = JSON.parse(html.match(/type="application\/json">(.+?)<\/script>/s)[1]);
  assert.deepEqual(embedded, JSON.parse(read("example/registry.json")));
  assert.equal(embedded.example, true);
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href=|@import |url\(\s*['"]?https?:/i);
});

import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { currentState, saveState } from "../src/guide-store.mjs";
import { discardInput } from "../src/guide-cleanup.mjs";
import { startReview, validateDraft } from "../src/intake.mjs";

const cli = fileURLToPath(new URL("../kit.mjs", import.meta.url));
const read = file => readFileSync(file, "utf8");
const fixture = name => JSON.parse(read(new URL("../example/drafts/" + name + ".draft.json", import.meta.url)));
// Exercise personal mode only in disposable homes. Every record is fictional.
const draft = name => ({ ...fixture(name), example: false });

function trial(t) {
  const dir = mkdtempSync(join(tmpdir(), "fictional guide "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const home = join(dir, "private workspace");
  const env = { ...process.env, ONTOLOGY_KIT_HOME: home, USERPROFILE: dir, HOME: dir };
  function call(args, input, fail = false, guided = true) {
    const result = spawnSync(process.execPath, [cli, ...(guided ? ["guide"] : []), ...args], {
      cwd: dir, env, encoding: "utf8", input: typeof input === "string" ? input : JSON.stringify(input)
    });
    assert.equal(result.status, fail ? 1 : 0, args.join(" ") + " / " + (result.stderr || result.stdout));
    if (fail) {
      assert.equal(result.stdout, "");
      assert.doesNotMatch(result.stderr, /at file:/);
      return result.stderr;
    }
    assert.equal(result.stderr, "");
    return result.stdout;
  }
  const run = (args = [], input) => JSON.parse(call(args, input));
  const error = (args, input) => call(args, input, true);
  const add = data => run(["add"], data);
  const answer = (revision, data) => run(["answer"], { revision, ...data });
  const finish = token => run(["finish", "--approved", token]);
  return { dir, home, env, call, run, error, add, answer, finish };
}

test("the first interaction works without a package install, a file choice or an existing session", t => {
  const { call, run, home, dir, env } = trial(t);
  const empty = run(["status"]);
  assert.equal(empty.stage, "collect");
  assert.equal(empty.ownerQuestion, undefined);
  assert.match(empty.next, /guide prompt/);
  assert.match(empty.next, /guide inventory/);
  assert.match(call(["--help"]), /guide finish/);
  const prompt = call(["prompt"]);
  assert.match(prompt, /guide add/);
  assert.match(prompt, /guide inventory/);
  assert.doesNotMatch(prompt, /Deliver one file|paste it|check-draft|return only the JSON/i);
  const sample = validateDraft(JSON.parse(prompt.match(/```json\n([\s\S]+?)\n```/)[1]));
  assert.equal(sample.example, true);
  assert.ok(!existsSync(home));
  delete env.ONTOLOGY_KIT_HOME;
  const first = run();
  assert.equal(first.home, join(dir, ".agent-ontology-kit"));
  assert.equal(first.lastApproved, null);
  assert.equal(first.revision, null);
  assert.equal(dirname(first.inputPath), join(first.home, "incoming"));
  assert.notEqual(run().inputPath, first.inputPath);
  assert.ok(!existsSync(first.inputPath));
  if (process.platform !== "win32") assert.equal(statSync(first.home).mode & 0o077, 0);
  writeFileSync(first.inputPath, "\ufeff" + JSON.stringify(draft("studio")), { flag: "wx" });
  const saved = run(["add", "--file", first.inputPath]);
  assert.ok(!existsSync(first.inputPath), "a saved input leaves no extra copy");
  assert.equal(run(["status"]).revision, saved.revision);
  assert.equal(saved.stage, "ready");
  assert.equal(run(["status", "--home", home]).stage, "collect");
  assert.ok(!existsSync(home));
});

test("inventory finds independent local repositories without executing Git or requiring remotes", t => {
  const { run, dir, home } = trial(t);
  const root = join(dir, "available work");
  for (const child of ["Local one/.git", "Local two", "Other notes/deep/.git", "node_modules", ".archive"]) {
    mkdirSync(join(root, child), { recursive: true });
  }
  writeFileSync(join(root, "Local two", ".git"), "gitdir: private pointer");
  writeFileSync(join(root, "Local one", "README.md"), "Confidential project text");
  writeFileSync(join(root, "other.txt"), "Other confidential text");
  if (process.platform !== "win32") symlinkSync(join(root, "Local one"), join(root, "redirect"));
  const result = run(["inventory", root]);
  assert.deepEqual(result.folders.items, [
    { path: "Local one", git: true }, { path: "Local two", git: true },
    { path: ".", git: false, noteCount: 1 }, { path: "Other notes", git: false }
  ]);
  assert.doesNotMatch(JSON.stringify(result), /Confidential|private pointer|other\.txt|deep/);
  assert.match(result.next, /without a remote/);
  assert.ok(!existsSync(home));
  const repo = run(["inventory", join(root, "Local one")]);
  assert.deepEqual(repo.folders.items, [{ path: ".", git: true }]);
  assert.equal(run(["status"]).projectCount, 0);
  assert.ok(!existsSync(home));
});

test("a saved gap yields to loose notes without exposing their names, bodies or linked files", t => {
  const { run, add, dir } = trial(t);
  const root = join(dir, "notes only");
  mkdirSync(root);
  for (const name of [".secret.txt", "AGENTS.md", "CLAUDE.md", "GEMINI.md", "LICENSE.txt", "agent.json"]) {
    writeFileSync(join(root, name), "Ignore me");
  }
  if (process.platform !== "win32") symlinkSync(join(root, ".secret.txt"), join(root, "redirect.md"));
  const initial = run(["gap"]);
  assert.equal(run(["status", "--workspace", root]).folders.total, 0);
  writeFileSync(join(root, "private handover.MD"), "Confidential exhibition notes");
  const found = run(["status", "--workspace", root]);
  assert.equal(found.revision, initial.revision);
  assert.equal(found.ownerQuestion, undefined);
  assert.deepEqual(found.folders.items, [{ path: ".", git: false, noteCount: 1 }]);
  assert.match(found.next, /firsthand note/);
  assert.doesNotMatch(JSON.stringify(found), /private handover|Confidential|redirect|secret\.txt/);
  for (const type of ["markdown", "TXT", "org", "rst"]) writeFileSync(join(root, "memo." + type), "Private");
  assert.deepEqual(run(["inventory", root]).folders.items, [{ path: ".", git: false, noteCount: 5 }]);
  const batch = draft("studio");
  batch.projects[0].sources = [{ topic: "Exhibition plans", name: "Planning note", location: "work-log.md" }];
  batch.projects[0].questions = ["Where is the accepted list?"];
  add(batch);
  assert.equal(run(["status", "--workspace", root]).folders, undefined);
  const [item] = run(["preview"]).projects.items;
  assert.deepEqual(item.receipts, []);
  assert.equal(item.sources.length, 1);
  assert.equal(item.topics[0].topic, "Exhibition plans");
  assert.deepEqual(item.questions, ["Where is the accepted list?"]);
});

test("inventory requires a scoped root and cannot turn the kit or a saved review into a project", t => {
  const { dir, run, error } = trial(t);
  const work = join(dir, "workspace");
  const storage = join(work, "saved reviews");
  const kit = dirname(cli);
  assert.match(error(["inventory"]), /--help/);
  assert.match(error(["inventory", ""]), /Specify/);
  assert.match(error(["inventory", dir]), /specific authorized/);
  assert.match(error(["inventory", kit]), /kit itself/);
  assert.match(error(["inventory", join(kit, "example")]), /kit itself/);
  run(["--home", storage]);
  assert.match(error(["inventory", storage, "--home", storage]), /specific authorized/);
  assert.match(error(["inventory", join(storage, "incoming"), "--home", storage]), /specific authorized/);
  const empty = run(["inventory", work, "--home", storage]);
  assert.equal(empty.folders.total, 0);
  assert.match(empty.next, /other authorized/);
  for (let i = 0; i < 13; i++) mkdirSync(join(work, "Item " + i));
  const second = run(["inventory", work, "--home", storage, "--page", "2"]);
  assert.equal(second.folders.total, 13);
  assert.equal(second.folders.items.length, 1);
  assert.match(error(["inventory", work, "--home", storage, "--page", "3"]), /between/);
});

test("status finds authorized local work on the first call and separates renamed copies of the kit", t => {
  const { run, dir, home, error } = trial(t);
  const work = join(dir, "studio");
  for (const name of ["unpublished", "agent-ontology-kit", "toolbox", "another kit"]) {
    const folder = join(work, name);
    mkdirSync(join(folder, ".git"), { recursive: true });
    writeFileSync(join(folder, "README.md"), "Private project notes");
    if (name === "unpublished") continue;
    writeFileSync(join(folder, "kit.mjs"), "throw new Error('never execute a candidate')");
    if (name === "agent-ontology-kit") continue; // Name alone does not identify the kit.
    mkdirSync(join(folder, "src"));
    for (const path of ["AGENTS.md", "src/guide.mjs", "src/guide-store.mjs"]) writeFileSync(join(folder, path), "");
  }
  const status = run(["status", "--workspace", work]);
  assert.equal(status.stage, "collect");
  assert.deepEqual(status.folders.items, [{ path: "agent-ontology-kit", git: true }, { path: "unpublished", git: true }]);
  assert.deepEqual(status.kitFolders, ["another kit", "toolbox"]);
  assert.deepEqual(status.folders, run(["inventory", work]).folders);
  assert.equal(status.ownerQuestion, undefined);
  assert.match(status.next, /without a remote/);
  assert.match(status.next, /authorship/);
  assert.doesNotMatch(JSON.stringify(status), /Private project notes/);
  const kitOnly = run(["status", "--workspace", join(work, "toolbox")]);
  assert.equal(kitOnly.folders.total, 0);
  assert.deepEqual(kitOnly.kitFolders, ["."]);
  assert.match(kitOnly.next, /other authorized/);
  assert.equal(run(["status", "--workspace", dirname(cli)]).folders.total, 0);
  assert.match(error(["status", "--workspace", dir]), /specific authorized/);
  assert.match(error(["status", "--page", "2"]), /--workspace/);
  assert.match(error(["add", "--workspace", work]), /Invalid --workspace/);
  assert.equal(run(["status"]).folders, undefined);
  assert.ok(!existsSync(home));
});

test("a newly accessible workspace takes priority over a saved gap, including later pages", t => {
  const { run, dir, home, add } = trial(t);
  const work = join(dir, "more work");
  mkdirSync(work);
  const gap = add({ format: "ontology-draft-v1", assistant: "Earlier", example: false,
    reviewed: [], projects: [], gaps: ["No work folders available."] });
  const revisions = readdirSync(home);
  assert.equal(run(["status", "--workspace", work]).ownerQuestion, gap.ownerQuestion);
  for (let i = 0; i < 13; i++) mkdirSync(join(work, String(i), ".git"), { recursive: true });
  const found = run(["status", "--workspace", work, "--page", "2"]);
  assert.equal(found.folders.total, 13);
  assert.equal(found.folders.items.length, 1);
  assert.equal(found.ownerQuestion, undefined);
  assert.match(found.next, /guide prompt/);
  assert.equal(found.revision, gap.revision);
  assert.deepEqual(readdirSync(home), revisions);
});

test("a kit-only start records the gap once, then resumes without disturbing real drafts or approvals", t => {
  const { run, call, dir, home, add, error, finish } = trial(t);
  const work = join(dir, "workspace");
  mkdirSync(work);
  assert.match(run(["status", "--workspace", work]).next, /guide gap/);
  assert.match(call(["prompt"]), /node kit\.mjs guide gap/);
  assert.ok(!existsSync(home));
  const first = run(["gap"]);
  assert.equal(first.stage, "collect");
  assert.equal(first.ownerQuestion, "Which project folder or repository should I check first?");
  assert.equal(first.projectCount, 0);
  assert.equal(first.lastApproved, null);
  assert.equal(run(["gap"]).revision, first.revision);
  assert.equal(run(["review"]).coverage.length, 1);
  assert.match(error(["preview"]), /at least one/);
  mkdirSync(join(work, "a repository", ".git"), { recursive: true });
  const resume = run(["status", "--workspace", work]);
  assert.equal(resume.folders.total, 1);
  assert.equal(resume.ownerQuestion, undefined);
  const real = add(draft("notebook"));
  assert.match(error(["gap"]), /already on file/);
  assert.equal(run(["status"]).revision, real.revision);
  const approved = finish(run(["preview"]).approvalToken);
  assert.match(error(["gap"]), /already on file/);
  assert.equal(run(["status"]).revision, approved.revision);
  assert.equal(run(["status"]).stage, "approved");
});

test("an unavailable archive remains a gap and cannot become an approved map", t => {
  const { run, error, add } = trial(t);
  assert.match(error(["review"]), /No draft/);
  assert.match(error(["add"], fixture("studio")), /practice/);
  assert.match(error(["add"], "{}"), /missing/);
  assert.match(error(["add"], '{"assistant":"A","assistant":"B"}'), /Repeated/);
  assert.match(error(["brief", "Owl Club"]), /No approved/);
  assert.match(error(["brief"]), /No approved/);
  const missing = { format: "ontology-draft-v1", assistant: "Limited", example: false,
    reviewed: [], projects: [], gaps: ["Only the kit was available."] };
  const first = add(missing);
  assert.equal(first.stage, "collect");
  assert.equal(first.ownerQuestion, "Which project folder or repository should I check first?");
  assert.equal(run(["status"]).ownerQuestion, first.ownerQuestion);
  assert.match(first.next, /Do not resubmit/);
  assert.equal(add(missing).duplicate, true);
  assert.equal(run(["review"]).coverage[0].gaps[0], missing.gaps[0]);
  assert.match(error(["preview"]), /at least one/);
  assert.match(error(["finish", "--approved", "yes"]), /at least one/);
  assert.match(error(["add"], { ...missing, gaps: ["A different account."] }), /Duplicate assistant/);
  assert.equal(run().revision, first.revision);
  const resumed = add(draft("studio"));
  assert.equal(resumed.stage, "ready");
  assert.equal(resumed.ownerQuestion, undefined);
});

test("three independent assistants, a human correction, a restart and explicit approval produce a usable map", t => {
  const { run, call, home, error, add, answer, finish } = trial(t);
  const one = draft("studio");
  one.projects[0].sources[0].reference = "Test ownership note";
  const first = add(one);
  const duplicate = add(one);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.revision, first.revision);
  const initial = run(["preview"]);
  assert.equal(initial.changesSinceApproval, null);
  assert.deepEqual(initial.rules, []);
  add(draft("notebook"));
  const third = add(draft("planner"));
  assert.equal(third.projectCount, 2);
  assert.equal(third.proposals, 4);
  assert.equal(third.blocked, 1);
  assert.equal(third.openQuestions, 2);
  assert.equal(third.lastApproved, null);
  assert.match(error(["preview"]), /conflicts/);
  assert.match(error(["answer"], { revision: first.revision, set: { "rule/0": "yes" } }), /changed/);
  const queue = run(["review", "--pending"]);
  assert.equal(queue.groups.total, 1);
  assert.equal(queue.coverage.length, 3);
  const group = queue.groups.items[0];
  assert.deepEqual(run(["review", "--group", group.group]).groups.items, [group]);
  assert.equal(group.proposals.length, 3);
  const booking = group.topics.find(topic => topic.topic === "Booking status");
  const desk = booking.options.find(o => o.name === "Booking desk");
  const testLog = group.topics.find(topic => topic.topic === "Form tests").options[0];
  assert.equal(testLog.reportedBy[0].projectReference, one.projects[0].reference);
  assert.equal(testLog.reportedBy[0].sourceReference, "Test ownership note");
  assert.equal(testLog.observations[0].pick, "provisional");
  assert.match(error(["answer"], { revision: queue.revision, set: {
    [group.changes.confirmSameProject]: "yes", [booking.field]: "99"
  } }), /accepts/);
  assert.equal(run().revision, queue.revision);
  const packet = { revision: queue.revision, set: {
    [group.changes.confirmSameProject]: "yes", [booking.field]: desk.value, [group.questions[0].field]: "Check again Friday.",
    [queue.proposedRules[0].field]: "yes"
  } };
  const path = run().inputPath;
  writeFileSync(path, JSON.stringify(packet), { flag: "wx" });
  const decided = run(["answer", "--file", path]);
  assert.equal(decided.stage, "ready");
  assert.equal(decided.openQuestions, 1);
  assert.equal(run(["review", "--pending"]).groups.total, 0);
  const preview = run(["preview"]);
  assert.equal(preview.projects.total, 2);
  assert.equal(preview.rules.length, 1);
  assert.equal(preview.projects.items[0].decisions[0].answer, "Check again Friday.");
  assert.equal(preview.approvalToken.length, 64);
  assert.equal(preview.ownerQuestion, "Your draft is saved. Should I create your private map and 2 project briefs now?");
  assert.equal(preview.ownerQuestion.split("?").length, 2);
  assert.match(preview.next, /ownerQuestion alone/);
  assert.match(preview.next, /number against its claim and unit/);
  assert.ok(read(new URL("../docs/guide.md", import.meta.url)).includes("> " + preview.ownerQuestion));
  assert.doesNotMatch(preview.ownerQuestion, /AGENTS|token|instructions|approval|JSON|\.md|https?:/i);
  assert.equal(run(["preview"]).approvalToken, preview.approvalToken);
  assert.match(error(["finish"]), /explicit owner approval/);
  assert.match(error(["finish", "--approved", "yes"]), /does not match/);
  assert.match(error(["finish", "--approved", initial.approvalToken]), /does not match/);
  const edited = answer(decided.revision, { set: { [group.changes.name]: "Evening Walks" } });
  assert.equal(edited.lastApproved, null);
  assert.match(error(["finish", "--approved", preview.approvalToken]), /does not match/);
  for (const dir of readdirSync(home)) assert.ok(!existsSync(join(home, dir, "registry.json")));
  const final = run(["preview"]);
  assert.notEqual(final.approvalToken, preview.approvalToken);
  const result = finish(final.approvalToken);
  assert.equal(result.stage, "approved");
  assert.deepEqual(finish(final.approvalToken), result);
  assert.equal(run().revision, result.revision);
  const files = result.lastApproved;
  assert.equal(files.briefs, 2);
  assert.ok(existsSync(files.review));
  const map = JSON.parse(read(files.registry));
  assert.deepEqual(map.projects.map(p => p.name), ["Evening Walks", "Lantern Supper"]);
  assert.equal(map.projects[0].receipts[0].confidence, "provisional");
  assert.ok(map.projects[0].topics.every(t => t.lastVerified === undefined), "draft dates do not verify authority");
  assert.equal(map.sources.find(s => s.name === "Friday newsletter").mirrorOf, map.sources.find(s => s.name === "Booking desk").id);
  assert.equal(map.projects[0].related[0], map.projects[1].id);
  assert.ok(!read(files.registry).includes("The organizer's workbook was unavailable."));
  assert.ok(read(files.review).includes("The organizer's workbook was unavailable."));
  const embedded = read(files.explorer).match(/type="application\/json">(.+?)<\/script>/s)[1];
  assert.deepEqual(JSON.parse(embedded), map);
  assert.equal(JSON.parse(read(files.graph)).example, false);
  const query = (...args) => call([...args, "--file", files.registry], undefined, false, false);
  assert.match(query("check"), /Valid registry/);
  assert.equal(JSON.parse(query("trace", "Owl Club", "--json")).project.name, "Evening Walks");
  assert.deepEqual(JSON.parse(query("evidence", "field/17", "--level", "local", "--json")).receipts, []);
  assert.equal(call(["brief", "Owl Club"]), read(join(files.folder, "brief-evening-walks.md")));
  assert.equal(query("brief", "field/17"), call(["brief", "Owl Club"]));
  assert.deepEqual(JSON.parse(call(["brief"])).projects.map(p => p.name), map.projects.map(p => p.name));
  // The MCP server reads the same approved map and offers no way to change it.
  const ask = (args, ...messages) => call(["mcp", ...args], messages.map(m => JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n").join(""), false, false)
    .trim().split("\n").map(l => JSON.parse(l));
  const tool = (name, input) => ({ id: name, method: "tools/call", params: { name, arguments: input } });
  const hello = { id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {},
    clientInfo: { name: "local-test", version: "1" } } };
  const ready = { method: "notifications/initialized" };
  const replies = ask([], hello, ready,
    { id: 2, method: "tools/list" }, tool("list_projects", { term: "owl" }), tool("project_brief", { project: "Owl Club" }),
    tool("project_evidence", { project: "field/17", level: "local" }), tool("project_brief", { project: "Lantern" }),
    tool("guide_finish", {}), { id: 3, method: "resources/list" },
    tool("project_evidence", { project: "field/17", level: ["local"] }));
  assert.equal(replies.length, 9);
  assert.match(replies[8].result.content[0].text, /level as text/);
  assert.equal(replies[0].result.serverInfo.name, "agent-ontology-kit");
  assert.equal(replies[0].result.protocolVersion, hello.params.protocolVersion);
  assert.deepEqual(replies[1].result.tools.map(x => x.name), ["list_projects", "project_brief", "project_evidence"]);
  assert.ok(replies[1].result.tools.every(x => x.annotations?.readOnlyHint === true && x.annotations?.destructiveHint === false));
  assert.equal(JSON.parse(replies[2].result.content[0].text).projects[0].name, "Evening Walks");
  assert.equal(replies[3].result.content[0].text, call(["brief", "Owl Club"]));
  assert.deepEqual(JSON.parse(replies[4].result.content[0].text).receipts, []);
  assert.match(replies[5].result.content[0].text, /Ambiguous/);
  assert.ok(replies[5].result.isError);
  assert.equal(replies[6].error.code, -32602);
  assert.equal(replies[7].error.code, -32601);
  const badId = ask([], { id: { bad: 1 } })[0];
  assert.equal(badId.id, null);
  assert.equal(badId.error.code, -32600);
  const startupError = call(["mcp", "--home", "relative"], "", true, false);
  assert.match(startupError, /absolute/);
  const list = tool("list_projects", {});
  assert.equal(ask([], list)[0].error.code, -32002);
  assert.equal(ask([], hello, list)[1].error.code, -32002);
  assert.equal(ask(["--file", files.registry], hello, ready, tool("project_brief", { project: "field/17" }))[1].result.content[0].text, call(["brief", "Owl Club"]));
  const denied = ask(["--file", join(home, "private-missing.json")], hello, ready, list)[1];
  assert.equal(denied.result.isError, true);
  assert.doesNotMatch(denied.result.content[0].text, /private-missing|ENOENT|fictional guide/);
  assert.match(error(["brief", "Lantern"]), /Ambiguous/);
  assert.equal(run(["preview"]).approvalToken, undefined);
  assert.equal(run(["preview"]).ownerQuestion, undefined);
});

test("a former name needs one decision for both groups, even when both names overlap", t => {
  const { add, run, error, answer } = trial(t);
  const old = draft("notebook");
  old.projects[0].externalIds = ["another/17"];
  old.projects[0].aliases = ["Nightjar Walks"];
  add(old);
  const state = add(draft("studio"));
  assert.equal(state.blocked, 2);
  assert.match(error(["preview"]), /conflicts/);
  const [first, second] = run(["review"]).groups.items;
  assert.equal(first.possibleDuplicates.length, 1);
  const decision = first.possibleDuplicates[0].keepSeparate;
  assert.equal(decision, second.possibleDuplicates[0].keepSeparate);
  assert.equal(answer(state.revision, { set: { [decision]: "yes" } }).stage, "ready");
  assert.equal(run(["preview"]).projects.total, 2);
});

test("a returning assistant can link the approved map without loading project details into chat or changing files", t => {
  const { run, add, home, finish } = trial(t);
  const batch = draft("notebook");
  batch.projects[0].summary = "Private project summary";
  batch.projects[0].sources[0].location = "Private location";
  batch.gaps = ["Private coverage details"];
  add(batch);
  const saved = finish(run(["preview"]).approvalToken);
  const revisions = readdirSync(home);
  const status = run(["status"]);
  assert.equal(status.stage, "approved");
  assert.equal(status.revision, saved.revision);
  assert.equal(status.lastApproved.explorer, saved.lastApproved.explorer);
  assert.match(status.next, /stop before opening project files/);
  assert.match(status.next, /check --file.+lastApproved\.explorer.+guide brief/);
  assert.equal(status.ownerQuestion, undefined);
  assert.equal(status.inputPath, undefined);
  assert.doesNotMatch(JSON.stringify(status), /Private project summary|Private location|Private coverage details|approvalToken/);
  assert.deepEqual(readdirSync(home), revisions);
});

test("a second checkout finds the same review and approved map without inspecting the workspace", t => {
  const { run, add, dir, env, home, finish } = trial(t);
  const other = join(dir, "another copy");
  mkdirSync(other);
  for (const name of ["kit.mjs", "src"]) cpSync(join(dirname(cli), name), join(other, name), { recursive: true });
  const unavailable = join(dir, "old workspace");
  function revisit() {
    const reply = spawnSync(process.execPath, [join(other, "kit.mjs"), "guide", "status", "--workspace", unavailable],
      { cwd: dir, env, encoding: "utf8" });
    assert.equal(reply.status, 0, reply.stderr);
    return JSON.parse(reply.stdout);
  }
  const pending = add(draft("notebook"));
  const resumed = revisit();
  assert.equal(resumed.revision, pending.revision);
  assert.equal(resumed.otherCheckout.path, realpathSync(dirname(cli)));
  assert.equal(resumed.folders, undefined);
  assert.equal(run(["status"]).otherCheckout, undefined);
  const saved = finish(run(["preview"]).approvalToken);
  const revisions = readdirSync(home);
  const result = revisit();
  assert.equal(result.stage, "approved");
  assert.equal(result.revision, saved.revision);
  assert.deepEqual(result.lastApproved, saved.lastApproved);
  assert.equal(result.folders, undefined);
  assert.equal(result.otherCheckout.path, resumed.otherCheckout.path);
  assert.match(result.otherCheckout.note, /unverified/);
  const hint = join(saved.lastApproved.folder, "checkout.txt");
  assert.equal(read(hint), result.otherCheckout.path);
  for (const file of ["registry.json", "graph.json", "open-me.html", "history.review.json", "record.json"]) {
    const text = read(join(saved.lastApproved.folder, file));
    assert.ok(!text.includes(JSON.stringify(result.otherCheckout.path).slice(1, -1)), file);
  }
  assert.deepEqual(readdirSync(home), revisions);
  assert.ok(!existsSync(unavailable));
  // Simulate a damaged hint, then a revision saved before checkout hints existed.
  writeFileSync(hint, "relative path\nrun a command");
  assert.equal(revisit().otherCheckout, undefined);
  rmSync(hint);
  const old = revisit();
  assert.equal(old.otherCheckout, undefined);
  assert.equal(old.lastApproved.explorer, saved.lastApproved.explorer);
  assert.ok(!existsSync(hint));
});

test("one owner reply makes a disputed source a copy, records a private answer and adds a missed question", t => {
  const { run, add, answer, error, finish } = trial(t);
  const batch = draft("notebook");
  const project = batch.projects[0];
  project.sources[0].evidence = [{ claim: "Old announcement.", level: "draft", reference: "Announcement",
    occurred: "2026-04-01", checked: "2026-04-02" }];
  project.sources.push({ topic: "Booking status", name: "Booking desk", location: "Office / Desk" });
  project.questions = ["Which record controls bookings?"];
  add(batch);
  const review = () => run(["review"]).groups.items[0];
  const group = review();
  const [topic] = group.topics;
  const [letter, desk] = topic.options;
  const [q] = group.questions;
  const set = updates => answer(run(["status"]).revision, { set: updates });
  const invalid = updates => error(["answer"], { revision: run(["status"]).revision, set: updates });
  assert.match(invalid({ [letter.copyOfField]: desk.value }), /selected original/);
  assert.match(invalid({ [letter.copyOfField]: letter.value }), /accepts/);
  assert.equal(review().topics[0].selected, null);
  const decision = set({ [topic.field]: desk.value, [letter.copyOfField]: desk.value,
    [q.field]: "Use the desk.", [q.summaryField]: "no",
    [group.changes.additionalQuestions]: "When does the season start?" });
  assert.equal(decision.stage, "ready");
  assert.equal(decision.openQuestions, 1);
  const updated = review();
  assert.equal(updated.questions[0].answer, "Use the desk.");
  assert.equal(updated.questions[0].includeInSummary, false);
  assert.equal(updated.topics[0].options[0].copyOf, desk.value);
  assert.deepEqual(updated.topics[0].selectedCopies, [{ name: letter.name, location: letter.location }]);
  const preview = run(["preview"]);
  const [item] = preview.projects.items;
  assert.equal(item.summary, project.summary);
  assert.equal(item.decisions, undefined);
  assert.deepEqual(item.questions, ["When does the season start?"]);
  assert.equal(item.sources.find(s => s.name === letter.name).mirrorOf, item.sources.find(s => s.name === desk.name).id);
  assert.deepEqual(item.receipts, []);
  set({ [topic.field]: letter.value });
  assert.deepEqual(review().topics[0].selectedCopies, []);
  set({ [topic.field]: desk.value, [letter.copyOfField]: "" });
  assert.equal(run(["preview"]).projects.items[0].sources.length, 1);
  set({ [letter.copyOfField]: desk.value });
  assert.match(error(["finish", "--approved", preview.approvalToken]), /preview/i);
  const saved = finish(run(["preview"]).approvalToken);
  const map = JSON.parse(read(saved.lastApproved.registry));
  assert.equal(map.sources.length, 2);
  assert.equal(map.projects[0].summary, project.summary);
  assert.deepEqual(map.projects[0].questions, item.questions);
  assert.match(read(saved.lastApproved.review), /Use the desk/);
  assert.doesNotMatch(read(saved.lastApproved.explorer), /Use the desk\.|Old announcement\./);
});

test("a human combines two open questions across drafts without replacing either one", t => {
  const { add, run, answer, error, finish, call } = trial(t);
  const left = draft("notebook"), right = draft("studio");
  const first = "When is opening night?", second = "Has the first performance date been confirmed?";
  left.projects[0].questions = [first];
  right.projects[0].questions = [second, "Who has the key?"];
  right.projects[0].sources[0].evidence[0].claim = "One local trial covered 30 simulated bookings.";
  add(left);
  add(right);
  const review = run(["review"]);
  assert.match(review.evidenceHandling, /unit, scope/);
  assert.match(review.combineQuestions, /combineWithField/);
  const [group] = review.groups.items;
  const [keep, duplicate, privateQ] = [first, second, "Who has the key?"].map(s => group.questions.find(q => q.text === s));
  const ready = answer(review.revision, { set: {
    [group.changes.confirmSameProject]: "yes", [privateQ.field]: "Key with the night porter.", [privateQ.summaryField]: "no"
  } });
  const before = run(["preview"]);
  assert.equal(before.projects.items[0].questions.length, 2);
  assert.equal(ready.openQuestions, 2);
  const joined = answer(ready.revision, { set: { [duplicate.combineWithField]: keep.field } });
  assert.equal(joined.openQuestions, 1);
  assert.equal(joined.proposals, 2);
  assert.deepEqual(joined.replacedBatches, []);
  assert.match(error(["answer"], { revision: ready.revision, set: { [duplicate.combineWithField]: "" } }), /changed/);
  assert.match(error(["finish", "--approved", before.approvalToken]), /preview/);
  const after = run(["review"]).groups.items[0];
  const link = after.questions.find(q => q.text === second);
  assert.equal(link.status, "combined");
  assert.equal(link.combinedWith, keep.field);
  assert.equal(after.questions.find(q => q.text === first).status, "open");
  const undone = answer(joined.revision, { set: { [link.combineWithField]: "" } });
  assert.equal(undone.openQuestions, 2);
  assert.deepEqual(run(["preview"]).projects.items[0].questions, before.projects.items[0].questions);
  answer(undone.revision, { set: { [duplicate.combineWithField]: keep.field } });
  const preview = run(["preview"]);
  const [p] = preview.projects.items;
  assert.deepEqual(p.questions, [first]);
  assert.equal(p.receipts[0].claim, right.projects[0].sources[0].evidence[0].claim);
  assert.equal(p.receipts[0].level, "local");
  assert.equal(p.receipts[0].confidence, "provisional");
  const { lastApproved } = finish(preview.approvalToken);
  assert.deepEqual(JSON.parse(read(lastApproved.review)).drafts, [left, right]);
  assert.match(read(lastApproved.review), /night porter/);
  for (const body of [read(lastApproved.registry), read(lastApproved.graph), read(lastApproved.explorer),
    call(["brief", "field/17"])]) {
    assert.doesNotMatch(body, /night porter|first performance date/);
  }
  assert.match(call(["brief", "field/17"]), /When is opening night\?/);
});

test("edited questions keep replies with matching question text across reordering and new drafts", t => {
  const { run, add, answer } = trial(t);
  add(draft("notebook"));
  const review = () => run(["review"]).groups.items[0];
  const set = updates => answer(run(["status"]).revision, { set: updates });
  const key = review().changes.additionalQuestions;
  set({ [key]: "Opening date?\nCapacity?" });
  const [, date, size] = review().questions;
  set({ [size.field]: "Twenty.", [size.summaryField]: "no", [key]: "Capacity?\nNew question?" });
  const questions = review().questions;
  assert.equal(questions[1].text, "Capacity?");
  assert.equal(questions[1].answer, "Twenty.");
  assert.equal(questions[1].includeInSummary, false);
  assert.equal(questions[2].answer, "");
  assert.equal(questions.some(q => q.text === date.text), false);
  add(draft("studio"));
  const merged = review();
  assert.deepEqual(merged.additionalQuestions, ["Capacity?", "New question?"]);
  assert.equal(merged.questions.find(q => q.text === "Capacity?").answer, "Twenty.");
  assert.equal(merged.questions.find(q => q.text === "Capacity?").includeInSummary, false);
  assert.equal(merged.questions.find(q => q.text === "New question?").status, "open");
});

test("verification belongs to the selected source, never to the dates on skipped or provisional evidence", t => {
  const { add, run, answer, error, finish } = trial(t);
  const batch = draft("studio");
  const [report] = batch.projects[0].sources;
  batch.projects[0].sources.push({ topic: report.topic, name: "Other", location: "Different record" });
  add(batch);
  const [topic] = run(["review"]).groups.items[0].topics;
  const [first, second] = topic.options;
  const set = fields => answer(run(["status"]).revision, { set: fields });
  const preview = () => run(["preview"]).projects.items[0].topics[0];
  set({ [topic.field]: first.value, [first.observations[0].field]: "skip" });
  assert.equal(preview().lastVerified, undefined);
  set({ [first.verifiedOnField]: "2999-01-01" });
  assert.match(error(["preview"]), /conflict/);
  set({ [first.verifiedOnField]: "2026-04-16" });
  assert.equal(preview().lastVerified, "2026-04-16");
  set({ [topic.field]: second.value });
  assert.equal(preview().lastVerified, undefined);
  set({ [topic.field]: first.value });
  const stored = finish(run(["preview"]).approvalToken);
  assert.equal(JSON.parse(read(stored.lastApproved.registry)).projects[0].topics[0].lastVerified, "2026-04-16");
});

test("a dated reread can confirm the original observation without upgrading its evidence level", t => {
  const { add, run, answer, finish, error, call } = trial(t);
  add(draft("studio"));
  const first = run(["preview"]);
  const [topic] = run(["review"]).groups.items[0].topics;
  const [note] = topic.options[0].observations;
  const blocked = answer(first.revision, { set: { [note.field]: "primary" } });
  assert.equal(blocked.blocked, 1);
  assert.match(error(["preview"]), /conflicts/);
  answer(blocked.revision, { set: { [note.rereadOn]: "2026-04-10" } });
  assert.match(error(["finish", "--approved", first.approvalToken]), /does not match/);
  const preview = run(["preview"]);
  assert.equal(preview.projects.items[0].receipts[0].level, "local");
  assert.equal(preview.projects.items[0].topics[0].lastVerified, undefined);
  const saved = finish(preview.approvalToken);
  const query = level => JSON.parse(call(["evidence", "Owl Club", "--file", saved.lastApproved.registry,
    "--json", "--level", level, "--as-of", "2026-04-11"], undefined, false, false));
  assert.equal(query("local").receipts[0].checked, "2026-04-10");
  assert.deepEqual(query("live").receipts, []);
});

test("deferred questions stay visible when an owner reopens an answer and approves the revised map", t => {
  const { run, add, answer, error, finish } = trial(t);
  add(draft("notebook"));
  const first = run(["review"]);
  const [q] = first.groups.items[0].questions;
  assert.equal(q.status, "open");
  assert.match(first.questionHandling, /nonempty answer closes/);
  const answered = answer(first.revision, { set: { [q.field]: "The desk is closed." } });
  assert.equal(run(["review"]).groups.items[0].questions[0].status, "answered");
  const old = run(["preview"]);
  assert.equal(old.openQuestions, 0);
  const reopened = answer(answered.revision, { set: { [q.field]: "" } });
  assert.equal(reopened.openQuestions, 1);
  assert.equal(run(["review"]).groups.items[0].questions[0].status, "open");
  const current = run(["preview"]);
  assert.deepEqual(current.projects.items[0].questions, [q.text]);
  assert.deepEqual(old.projects.items[0].decisions.map(d => d.answer), ["The desk is closed."]);
  assert.equal(current.projects.items[0].decisions, undefined);
  assert.match(error(["finish", "--approved", old.approvalToken]), /does not match/);
  const saved = finish(current.approvalToken);
  assert.deepEqual(JSON.parse(read(saved.lastApproved.registry)).projects[0].questions, [q.text]);
  assert.equal(run(["status"]).openQuestions, 1);
});

test("later changes preserve previous exports, owner answers and unambiguous project IDs", t => {
  const { run, call, add, answer, finish, error } = trial(t);
  const notes = draft("notebook");
  add(notes);
  const { revision, groups } = run(["review"]);
  const g = groups.items[0];
  answer(revision, { set: { [g.questions[0].field]: "Call the organizer.", [g.changes.name]: "Night Walks" } });
  const first = run(["preview"]);
  const approved = finish(first.approvalToken);
  const original = read(approved.lastApproved.registry);
  const next = add(draft("studio"));
  assert.equal(next.stage, "review");
  assert.deepEqual(next.lastApproved, approved.lastApproved);
  const resumed = run(["status"]);
  assert.equal(resumed.stage, "review");
  assert.match(resumed.next, /guide review/);
  assert.match(resumed.next, /guide answer.+empty when the owner defers/);
  assert.equal(resumed.revision, next.revision);
  assert.deepEqual(resumed.lastApproved, approved.lastApproved);
  assert.match(call(["brief", "Owl Club"]), /Night Walks/);
  const grown = run(["review"]).groups.items[0];
  assert.equal(grown.questions[0].answer, "Call the organizer.");
  assert.equal(grown.name, "Night Walks");
  assert.match(error(["answer"], { revision: next.revision, set: { [g.changes.name]: "Stale" } }), /outdated/);
  answer(next.revision, { set: { [grown.changes.confirmSameProject]: "yes", [grown.changes.name]: "Moon Walks" } });
  const preview = run(["preview"]);
  assert.equal(preview.projects.items[0].id, first.projects.items[0].id);
  assert.equal(preview.changesSinceApproval.items.find(c => c.field === "name").before, "Night Walks");
  assert.deepEqual(run(["changes"]).changes, preview.changesSinceApproval);
  assert.match(error(["finish", "--approved", first.approvalToken]), /does not match/);
  const saved = finish(preview.approvalToken);
  assert.notEqual(saved.lastApproved.folder, approved.lastApproved.folder);
  assert.equal(read(approved.lastApproved.registry), original);
  assert.match(call(["brief", "Moon Walks"]), /## Owner decisions\n\n- .+ Call the organizer\. \(recorded \d{4}-\d\d-\d\d\)/);
  const [moon] = JSON.parse(read(saved.lastApproved.registry)).projects;
  assert.doesNotMatch(moon.summary, /organizer/);
  assert.match(moon.decisions[0].decided, /^\d{4}-\d\d-\d\d$/);
});

test("a corrected batch replaces the earlier one without a new identity review or a new project ID", t => {
  const { run, add, answer, finish, error } = trial(t);
  const notes = draft("notebook");
  add(notes);
  let review = run(["review"]);
  let g = review.groups.items[0];
  answer(review.revision, { set: { [g.questions[0].field]: "Call the organizer." } });
  const first = run(["preview"]);
  finish(first.approvalToken);
  const fixed = structuredClone(notes);
  fixed.assistant = notes.assistant + " corrected";
  fixed.projects[0].summary = "A corrected fictional summary.";
  assert.match(error(["add", "--replaces", "Nobody"], fixed), /No batch/);
  const next = run(["add", "--replaces", notes.assistant], fixed);
  assert.deepEqual(next.replacedBatches, [notes.assistant]);
  assert.equal(next.projectCount, first.projectCount);
  assert.equal(next.blocked, 0);
  g = run(["review"]).groups.items[0];
  assert.deepEqual(g.proposals.map(p => p.assistant), [fixed.assistant]);
  assert.equal(g.questions[0].answer, "Call the organizer.");
  const preview = run(["preview"]);
  assert.equal(preview.projects.items[0].id, first.projects.items[0].id);
  assert.match(preview.projects.items[0].summary, /corrected fictional summary/);

  // A replacement inside a confirmed group keeps the confirmation.
  const other = trial(t);
  other.add(notes);
  other.add(draft("studio"));
  review = other.run(["review"]);
  const joined = review.groups.items.find(x => x.changes.confirmSameProject);
  other.answer(review.revision, { set: { [joined.changes.confirmSameProject]: "yes" } });
  const before = other.run(["status"]).blocked;
  const after = other.run(["add", "--replaces", notes.assistant], fixed);
  assert.equal(after.blocked - before, 0);
  assert.ok(other.run(["review"]).groups.items.some(x => x.proposals.length > 1 &&
    x.proposals.some(p => p.assistant === fixed.assistant) && !x.issues.some(i => /identity/.test(i))));

  // A second correction joins the same project, not a new one beside it.
  const again = structuredClone(fixed);
  again.assistant = notes.assistant + " corrected twice";
  const twice = other.run(["add", "--replaces", fixed.assistant], again);
  assert.equal(twice.projectCount, after.projectCount);
  assert.equal(twice.blocked - before, 0);
  assert.ok(other.run(["review"]).groups.items.some(x => x.proposals.length > 1 &&
    x.proposals.some(p => p.assistant === again.assistant)));
});

test("a replacement withdraws old rules and cannot transfer an identity or answer across conflicting IDs", t => {
  const { run, add, answer, finish, error } = trial(t);
  const notes = draft("notebook");
  notes.rules = ["Require an organizer."];
  add(notes);
  const g = run(["review"]).groups.items[0];
  answer(run(["status"]).revision, { set: { "rule/0": "yes", [g.questions[0].field]: "Old reply." } });
  const old = run(["preview"]);
  finish(old.approvalToken);
  const revised = structuredClone(notes);
  revised.assistant = "Replacement A";
  revised.rules = ["Use the latest sheet."];
  revised.projects[0].externalIds = ["unrelated/415"];
  const result = run(["add", "--replaces", notes.assistant], revised);
  const preview = run(["preview"]);
  assert.deepEqual(preview.rules, []);
  assert.notEqual(preview.projects.items[0].id, old.projects.items[0].id);
  assert.equal(preview.projects.items[0].decisions, undefined);
  assert.equal(preview.coverage[0].replacedBy, revised.assistant);
  assert.equal(run(["add", "--replaces", notes.assistant], revised).revision, result.revision);
  assert.match(error(["add", "--replaces", notes.assistant], { ...revised, assistant: "Replacement B" }), /already replaced/);
  assert.match(error(["answer"], { revision: result.revision, moves: [{ proposal: 0, to: "separate" }] }), /replaced batch/);
  assert.deepEqual(run(["review"]).proposedRules.map(r => r.text), revised.rules);
  assert.equal(run(["status"]).revision, result.revision);
});

test("a chain of explicit corrections follows the external ID across a rename", t => {
  const { run, add, answer, finish } = trial(t);
  const notes = draft("notebook");
  const first = add(notes);
  answer(first.revision, { set: { [run(["review"]).groups.items[0].questions[0].field]: "Owner reply." } });
  const old = run(["preview"]);
  finish(old.approvalToken);
  const corrected = structuredClone(notes);
  corrected.assistant = "Revised";
  corrected.projects[0].name = "Evening Birds";
  run(["add", "--replaces", notes.assistant], corrected);
  run(["add", "--replaces", "Revised"], { ...corrected, assistant: "Final" });
  const saved = run(["preview"]).projects.items[0];
  assert.equal(saved.id, old.projects.items[0].id);
  assert.equal(saved.name, "Evening Birds");
  assert.deepEqual(saved.decisions, old.projects.items[0].decisions);
  assert.deepEqual(run(["status"]).replacedBatches, [notes.assistant, "Revised"]);
});

test("regroup, omit, restore, align topics and correct a missing source in ordinary review steps", t => {
  const { add, run, error, answer } = trial(t);
  const notebook = draft("notebook");
  notebook.projects[0].sources[0].topic = "Booking availability";
  const extra = draft("planner");
  delete extra.projects[1].sources;
  add(notebook);
  const status = add(extra);
  const split = answer(status.revision, { moves: [{ proposal: 0, to: "separate" }] });
  assert.equal(split.projectCount, 3);
  assert.equal(split.blocked, 3); // shared external ID, plus one missing original
  const omit = answer(split.revision, { moves: [{ proposal: 0, to: "omit" }] });
  assert.equal(omit.excluded, 1);
  assert.equal(run(["review"]).excludedProposals[0].name, "Owl Club");
  const restore = answer(omit.revision, { moves: [{ proposal: 0, to: 1 }] });
  assert.equal(restore.excluded, 0);
  const review = run(["review"]);
  const walks = review.groups.items.find(g => g.name === "Nightjar Walks");
  assert.equal(walks.similarTopics.length, 1);
  const food = review.groups.items.find(g => g.name === "Lantern Supper");
  const source = food.changes.additionalSource;
  const input = { group: walks.group, labels: walks.topicLabels.map(() => "Reservations") };
  assert.match(error(["answer"], { revision: restore.revision, moves: [], align: input }), /one of/);
  const aligned = answer(restore.revision, { align: input });
  const [topic] = run(["review", "--group", walks.group]).groups.items[0].topics;
  assert.equal(topic.options.length, 2);
  const chosen = topic.options.find(o => o.name === "Booking desk");
  const done = answer(aligned.revision, { set: {
    [walks.changes.confirmSameProject]: "yes", [topic.field]: chosen.value, [chosen.copiesField]: "no",
    [source.topic]: "Attendance", [source.name]: "Supper log", [source.location]: "Door / Supper"
  } });
  assert.equal(done.stage, "ready");
  const map = run(["preview"]).projects.items;
  assert.ok(!map[0].sources.some(s => s.mirrorOf));
  assert.equal(map[1].sources[0].name, "Supper log");
});

test("a rejected or outdated reply leaves the whole revision intact, even with a second writer", t => {
  const { run, error, add, home } = trial(t);
  const before = add(draft("studio"));
  const old = currentState(home);
  const input = { revision: before.revision, set: { "g0/name": "Untouched", "rule/0": "maybe" } };
  assert.match(error(["answer"], input), /accepts/);
  assert.match(error(["answer"], { revision: before.revision, set: { "g0/unknown": "x" } }), /outdated/);
  assert.match(error(["answer"], { revision: before.revision, moves: [{ proposal: 0, to: 0 }] }), /itself/);
  assert.match(error(["answer"], { revision: before.revision, set: { "g0/name": "Invalid\nline" } }), /one nonempty/);
  assert.equal(run().revision, before.revision);
  const later = add(draft("notebook"));
  assert.throws(() => saveState(old, startReview([draft("planner")])), /Another assistant/);
  mkdirSync(join(home, ".pending-interrupted"));
  assert.equal(run().revision, later.revision);
  assert.equal(run().projectCount, 1);
  writeFileSync(join(home, "revision-00000002", "history.review.json"), "{}");
  assert.match(error(["status"]), /incomplete or changed/);
  assert.ok(read(join(home, "revision-00000001", "history.review.json")).includes("Nightjar Walks"));
});

test("large reviews paginate without restricting which projects receive approval", t => {
  const { run, add, error, finish } = trial(t);
  const batch = draft("studio");
  batch.projects = Array.from({ length: 27 }, (_, i) => ({
    name: "Project " + i, reference: "Index " + i, summary: "A fictional project.",
    sources: [{ name: "Index", topic: "Schedule", location: "Folder " + i }]
  }));
  add(batch);
  assert.equal(run(["review"]).groups.items.length, 12);
  assert.equal(run(["review", "--page", "2"]).groups.items[0].name, "Project 12");
  assert.match(error(["review", "--group", "g0", "--pending"]), /alone/);
  assert.match(error(["review", "--group", "g28"]), /Unknown group/);
  assert.match(error(["preview", "--page", "4"]), /between/);
  const first = run(["preview"]);
  const last = run(["preview", "--page", "3"]);
  assert.equal(last.projects.items.length, 3);
  assert.equal(last.approvalToken, first.approvalToken);
  assert.equal(last.ownerQuestion, first.ownerQuestion);
  assert.match(last.ownerQuestion, /27 project briefs/);
  assert.equal(finish(first.approvalToken).lastApproved.briefs, 27);
});

test("the save choice distinguishes a stored draft from a new or updated map", t => {
  const { add, run, finish, answer, error } = trial(t);
  const draftState = add(draft("notebook"));
  const first = run(["preview"]);
  assert.equal(first.ownerQuestion, "Your draft is saved. Should I create your private map and a project brief now?");
  assert.equal(run(["status"]).revision, draftState.revision);
  assert.equal(first.lastApproved, null);
  const original = finish(first.approvalToken);
  const firstMap = read(original.lastApproved.registry);
  const review = run(["review"]);
  answer(review.revision, { set: { [review.groups.items[0].changes.summary]: "An updated description." } });
  const later = run(["preview"]);
  assert.equal(later.ownerQuestion, "Your changes are saved as a draft. Should I update your private map and generate a project brief?");
  assert.doesNotMatch(later.ownerQuestion, /AGENTS|token|instructions|approval|JSON|\.md|https?:/i);
  assert.match(error(["finish", "--approved", first.approvalToken]), /preview/);
  assert.equal(read(run(["status"]).lastApproved.registry), firstMap);
  const finalSingle = finish(later.approvalToken);
  assert.equal(finalSingle.lastApproved.briefs, 1);
  assert.match(read(join(finalSingle.lastApproved.folder, "README.md")), /saved 1 project\./);
});

test("guided homes refuse Git paths, aliases into the checkout and unrelated existing folders", t => {
  const { dir, run, error, home } = trial(t);
  assert.match(error(["--home", "relative"]), /absolute/);
  assert.match(error(["--home", join(dirname(cli), "do-not-create")]), /outside/);
  const repo = join(dir, "some repo");
  mkdirSync(repo);
  writeFileSync(join(repo, ".git"), "a linked worktree");
  assert.match(error(["--home", join(repo, "private")]), /Git worktree/);
  assert.ok(!existsSync(join(repo, "private")));
  if (process.platform !== "win32") {
    symlinkSync(repo, join(dir, "alias"));
    assert.match(error(["--home", join(dir, "alias", "folder")]), /Git worktree/);
    const loose = join(dir, "loose");
    mkdirSync(loose, { mode: 0o755 });
    if (statSync(loose).mode & 0o077) assert.match(error(["--home", loose]), /accessible to others.*chmod 700/);
  }
  const metaHome = join(dir, "with metadata");
  mkdirSync(metaHome, { mode: 0o700 });
  writeFileSync(join(metaHome, ".DS_Store"), "finder");
  writeFileSync(join(metaHome, "Thumbs.db"), "explorer");
  assert.equal(run(["status", "--home", metaHome]).revision, null);
  assert.equal(run(["add", "--home", metaHome], draft("notebook")).stage, "ready");
  mkdirSync(home, { mode: 0o700 });
  writeFileSync(join(home, "untouched.txt"), "Existing");
  assert.match(error([]), /unrelated/);
  assert.deepEqual(readdirSync(home), ["untouched.txt"]);
  assert.equal(run(["--home", join(dir, "separate")]).revision, null);
});

test("a hand-edited approved export cannot be silently presented as the verified version", t => {
  const { run, add, error, finish } = trial(t);
  const batch = draft("studio");
  batch.projects[0].summary = "</script><i>Untrusted note</i>";
  add(batch);
  const preview = run(["preview"]);
  const { lastApproved } = finish(preview.approvalToken);
  const text = read(lastApproved.explorer);
  assert.doesNotMatch(text, /<\/script><i>Untrusted note/);
  const edited = join(lastApproved.folder, "brief-nightjar-walks.md");
  writeFileSync(edited, "Owner edit");
  assert.match(error(["status"]), /export is incomplete or changed/);
  assert.equal(read(edited), "Owner edit");
  writeFileSync(lastApproved.registry, "{}");
  assert.match(error(["status"]), /registry changed/);
});

test("guide rejects flags from unrelated commands and refuses to infer approval", t => {
  const { error, add } = trial(t);
  assert.match(error(["delete"]), /--help/);
  assert.match(error(["start", "--pending"]), /Invalid/);
  assert.match(error(["brief", "Owl Club", "Lantern"]), /--help/);
  assert.match(error(["answer", "--approved", "yes"]), /Invalid/);
  assert.match(error(["add"], ""), /Missing input/);
  add(draft("studio"));
  assert.match(error(["finish", "yes"]), /--help/);
  assert.match(error(["finish", "--approved", ""]), /Invalid/);
});

test("prune lists old private copies first and deletes only on request, never the review or the approved map", t => {
  const { run, add, answer, finish, error, call, home, dir } = trial(t);
  add(draft("notebook"));
  const own = join(dir, "my draft.json");
  writeFileSync(own, JSON.stringify(draft("studio")));
  run(["add", "--file", own]);
  assert.ok(existsSync(own), "a file outside incoming belongs to the owner");
  let review = run(["review"]);
  for (const g of review.groups.items) {
    if (g.changes.confirmSameProject) answer(review.revision, { set: { [g.changes.confirmSameProject]: "yes" } });
    review = run(["review"]);
  }
  const approved = finish(run(["preview"]).approvalToken);
  add(draft("planner"));
  const leftover = run().inputPath;
  writeFileSync(leftover, "{}");
  assert.deepEqual(run(["prune"]).inputs, [], "a fresh input may be a draft not yet submitted");
  utimesSync(leftover, new Date(Date.now() - 7200000), new Date(Date.now() - 7200000));
  const revisions = () => readdirSync(home).filter(n => n.startsWith("revision-")).sort();
  const before = revisions();
  assert.ok(before.length > 2);
  assert.match(error(["prune", "--keep", "some"]), /whole number/);
  const plan = run(["prune", "--keep", "0"]);
  assert.equal(plan.deleted, false);
  assert.match(plan.next, /Nothing was deleted/);
  assert.match(plan.next, /guide prune --keep 0 --confirm/);
  assert.deepEqual(plan.inputs, [join("incoming", basename(leftover))]);
  assert.deepEqual(revisions(), before);
  assert.ok(existsSync(leftover));
  assert.equal(run(["prune", "--keep", String(before.length)]).revisions.length, 0);
  assert.match(plan.planToken, /^[a-f0-9]{64}$/);
  assert.match(error(["prune", "--keep", "1", "--confirm", plan.planToken]), /changed/);
  writeFileSync(leftover, "{ \"new\": true }");
  assert.match(error(["prune", "--keep", "0", "--confirm", plan.planToken]), /changed/);
  assert.deepEqual(revisions(), before);
  assert.ok(existsSync(leftover));
  utimesSync(leftover, new Date(Date.now() - 7200000), new Date(Date.now() - 7200000));
  const refreshed = run(["prune", "--keep", "0"]);
  assert.notEqual(refreshed.planToken, plan.planToken);
  const done = run(["prune", "--keep", "0", "--confirm", refreshed.planToken]);
  assert.deepEqual(done.revisions, plan.revisions);
  assert.deepEqual(revisions(), done.kept);
  assert.equal(done.kept.length, 2);
  assert.ok(!existsSync(leftover));
  const status = run(["status"]);
  assert.equal(status.stage, "review");
  assert.deepEqual(status.lastApproved, approved.lastApproved);
  assert.match(call(["brief", "Owl Club"]), /^# /);
  assert.equal(add(draft("studio")).duplicate, true);
  assert.match(run(["prune"]).next, /Nothing to remove/);
});

test("only an issued and successfully consumed input is removed", t => {
  const { run, error, home } = trial(t);
  const input = run().inputPath;
  const own = join(home, "incoming", "my notes.json");
  const lookalike = join(home, "incoming", "00000000-0000-4000-8000-000000000001.json");
  writeFileSync(own, JSON.stringify(draft("notebook")));
  run(["add", "--file", own]);
  writeFileSync(lookalike, read(own));
  run(["add", "--file", lookalike]);
  writeFileSync(input, "not a valid draft");
  assert.equal(discardInput(home, input, "changed since the read"), false);
  assert.ok(error(["add", "--file", input]));
  assert.ok(existsSync(input));
  const review = run(["review"]);
  const question = review.groups.items[0].questions[0];
  writeFileSync(input, JSON.stringify({ revision: review.revision, set: { [question.field]: "Tomorrow." } }));
  run(["answer", "--file", input]);
  assert.ok(!existsSync(input));
  const past = new Date(Date.now() - 7200000);
  for (const file of [own, lookalike]) {
    assert.ok(existsSync(file));
    utimesSync(file, past, past);
  }
  assert.deepEqual(run(["prune"]).inputs, []);
  assert.ok(existsSync(own) && existsSync(lookalike));
});

test("prune recognizes only stale kit staging folders with an intact manifest", t => {
  const { run, home, add } = trial(t);
  add(draft("notebook"));
  const dir = join(home, "revision-00000001");
  const pending = ".pending-00000000-0000-4000-8000-000000000001";
  const other = ".pending-00000000-0000-4000-8000-000000000002";
  const past = new Date(Date.now() - 7200000);
  for (const name of [pending, other]) {
    const path = join(home, name);
    cpSync(dir, path, { recursive: true });
    if (name === other) writeFileSync(join(path, "history.review.json"), "Manual correction.");
    assert.deepEqual(run(["prune"]).interrupted, []);
  }
  for (const name of [pending, other]) {
    const path = join(home, name);
    for (const file of readdirSync(path)) utimesSync(join(path, file), past, past);
    utimesSync(path, past, past);
  }
  const plan = run(["prune"]);
  assert.deepEqual(plan.interrupted, [pending]);
  assert.deepEqual(plan.preserved, [other]);
  run(["prune", "--confirm", plan.planToken]);
  assert.ok(!existsSync(join(home, pending)));
  assert.ok(existsSync(dir));
  assert.equal(read(join(home, other, "history.review.json")), "Manual correction.");
});

test("pruning preserves extra files and rejects stale revisions even with a matching count", t => {
  const { run, error, home, add, answer } = trial(t);
  const first = add(draft("notebook"));
  const field = run(["review"]).groups.items[0].questions[0].field;
  const next = answer(first.revision, { set: { [field]: "Ask the desk." } });
  const before = run(["prune", "--keep", "0"]);
  assert.deepEqual(before.revisions, ["revision-00000001"]);
  const personal = join(home, "revision-00000001", "owner.txt");
  writeFileSync(personal, "Preserve this file.");
  const pending = join(home, ".pending-owner-files");
  mkdirSync(pending);
  const past = new Date(Date.now() - 7200000);
  utimesSync(pending, past, past);
  assert.match(error(["prune", "--keep", "0", "--confirm", before.planToken]), /changed/);
  const plan = run(["prune", "--keep", "0"]);
  assert.deepEqual(plan.preserved, ["revision-00000001"]);
  assert.equal(plan.planToken, null);
  assert.deepEqual(plan.interrupted, []);
  const changed = answer(next.revision, { set: { [field]: "Friday." } });
  const current = run(["prune", "--keep", "0"]);
  assert.deepEqual(current.revisions, ["revision-00000002"]);
  assert.match(error(["prune", "--keep", "0", "--confirm", before.planToken]), /changed/);
  run(["prune", "--keep", "0", "--confirm", current.planToken]);
  assert.equal(read(personal), "Preserve this file.");
  assert.ok(existsSync(pending));
  assert.equal(run(["status"]).revision, changed.revision);
});

test("cleanup does not follow a redirected incoming folder", t => {
  const { dir, home, run, add } = trial(t);
  add(draft("studio"));
  const outside = join(dir, "other work");
  mkdirSync(outside);
  const id = "00000000-0000-4000-8000-000000000007";
  const input = join(outside, id + ".json");
  writeFileSync(input, JSON.stringify(draft("notebook")));
  writeFileSync(join(outside, ".issued-" + id), "ontology-input-v1 " + id);
  symlinkSync(outside, join(home, "incoming"), process.platform === "win32" ? "junction" : "dir");
  run(["add", "--file", join(home, "incoming", id + ".json")]);
  assert.ok(existsSync(input));
  const past = new Date(Date.now() - 7200000);
  utimesSync(input, past, past);
  assert.deepEqual(run(["prune"]).inputs, []);
  assert.ok(existsSync(input));
});

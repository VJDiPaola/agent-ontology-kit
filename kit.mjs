#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, resolve as absolute } from "node:path";
import { parseArgs } from "node:util";
import { parseRegistry, resolve, search, trace, graph, review, blank, evidence, compare, describeChange } from "./src/registry.mjs";
import { brief } from "./src/brief.mjs";
import { historyPrompt, render } from "./src/render.mjs";
import { analyzeReview, parseDraft, startReview } from "./src/intake.mjs";
import { registrySchema } from "./src/schema.mjs";
import { runGuide } from "./src/guide.mjs";
import { serve } from "./src/mcp.mjs";

const kit = fileURLToPath(new URL(".", import.meta.url));
const sample = join(kit, "example", "registry.json");
const usage = `Agent Ontology Kit

  node kit.mjs guide status [--workspace <folder>]
                                    Check progress first and find work if collecting
  node kit.mjs guide inventory <folder>
                                    List candidates in one authorized workspace
  node kit.mjs guide                Start a contribution in a private folder
  node kit.mjs guide --help         Show private session and review commands
  node kit.mjs prompt               Print the history request for each assistant
  node kit.mjs check-draft <file>   Validate one assistant's findings
  node kit.mjs combine <files...> --out <new-folder>
                                    Open the resulting review.html to decide
  node kit.mjs combine <folder> --json
                                    Preview *.draft.json files without writing

  node kit.mjs list [term]          Search names, aliases and IDs
  node kit.mjs trace <name-or-id>   Follow one project to its sources and receipts
  node kit.mjs brief <name-or-id>   Print a scoped Markdown brief
  node kit.mjs evidence <name-or-id> --level live
                                    Find primary records at exactly this level
  node kit.mjs review               List conflicts, open questions and aging evidence
  node kit.mjs check                Validate a registry
  node kit.mjs diff --against <older.json> --file <current.json>
                                    Compare records without changing either file
  node kit.mjs graph                Export the typed graph as JSON
  node kit.mjs mcp                  Serve the approved map to an MCP client, read only
  node kit.mjs init <new-folder>    Create an empty offline editor
  node kit.mjs build --file <registry.json> --out <new-folder>
                                    Write a viewer, graph and per-project briefs

Use --file <path> to read a saved registry. The default is the fictional example.
Use --json with list, trace, evidence, check, diff or review. Review and evidence accept
--as-of YYYY-MM-DD. Review takes --days N (default 90). Use demo to regenerate the example and
verify to check it for drift.`;

const options = {
  list: ["file", "json"], trace: ["file", "json"], brief: ["file"], graph: ["file"],
  evidence: ["file", "json", "as-of", "level"],
  diff: ["against", "file", "json"],
  review: ["file", "json", "days", "as-of"], check: ["file", "json"],
  init: [], build: ["file", "out"], demo: [], verify: []
};
const json = value => JSON.stringify(value, null, 2) + "\n";
const print = s => process.stdout.write(s);
const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");

function createFolder(path) {
  const dir = absolute(path);
  if (existsSync(dir)) throw new Error("Choose a new folder. This one already exists: " + dir);
  mkdirSync(dir, { mode: 0o700 });
  return dir;
}

function write(dir, name, text) {
  writeFileSync(join(dir, name), text, { flag: "wx", mode: 0o600 });
}

function main() {
  if (process.argv[2] === "guide") return print(runGuide(process.argv.slice(3), kit));
  if (process.argv[2] === "mcp") return serve(process.argv.slice(3), kit);
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" }, json: { type: "boolean" },
      file: { type: "string" }, out: { type: "string" }, against: { type: "string" },
      days: { type: "string" }, "as-of": { type: "string" }, level: { type: "string" }
    }
  });
  const [cmd, query] = positionals;
  if (values.help || (!cmd && !Object.keys(values).length)) return print(usage + "\n");
  if (["prompt", "check-draft", "combine"].includes(cmd)) {
    const paths = positionals.slice(1);
    const allowed = { prompt: [], "check-draft": ["json"], combine: ["json", "out"] }[cmd];
    if (Object.keys(values).some(k => !allowed.includes(k))) throw new Error("Check " + cmd + " options. Try --help.");
    if (cmd === "prompt") {
      if (paths.length) throw new Error("prompt takes no arguments.");
      return print(historyPrompt());
    }
    if (!paths.length || (cmd === "check-draft" && paths.length !== 1)) throw new Error("Specify the draft file path.");
    const files = paths.flatMap(path => cmd === "combine" && statSync(path).isDirectory() ?
      readdirSync(path, { withFileTypes: true }).filter(item => item.isFile() && item.name.endsWith(".draft.json"))
        .map(item => join(path, item.name)).sort() : [path]);
    if (!files.length) throw new Error("No *.draft.json files found in the selected folder.");
    const drafts = files.map(file => {
      try { return parseDraft(readFileSync(file, "utf8")); }
      catch (error) { throw new Error(file + " / " + error.message); }
    });
    const session = startReview(drafts);
    const { plans, blocked } = analyzeReview(session);
    const result = { example: drafts[0].example, drafts: drafts.length, proposals: session.assignment.length,
      groups: plans.length, unresolvedGroups: blocked, gaps: drafts.reduce((n, d) => n + d.gaps.length, 0),
      questions: plans.reduce((n, p) => n + p.questions.length, 0) };
    if (cmd === "check-draft") return print(values.json ? json(result) : "Valid draft. " + plural(result.proposals, "proposal") + ".\n");
    if (values.json && !values.out) return print(json(result));
    if (!values.out || values.json) throw new Error("Choose --out <new-folder> or --json for a preview.");
    const html = render(blank(), session);
    const dir = createFolder(values.out);
    write(dir, "review.html", html);
    return print(plural(result.proposals, "proposal") + " in " + plural(plans.length, "group") + ". Open " + join(dir, "review.html") +
      " to review. Keep this file private. No registry has been approved.\n");
  }
  if (!Object.hasOwn(options, cmd)) throw new Error("Unknown command. Try node kit.mjs --help.");
  for (const key of Object.keys(values)) {
    if (!options[cmd].includes(key) || values[key] === "") throw new Error("Invalid --" + key + " for " + cmd + ".");
  }
  const requiresArg = ["init", "trace", "brief", "evidence"].includes(cmd);
  if ((requiresArg && !query?.trim()) || positionals.length > (requiresArg || cmd === "list" ? 2 : 1)) {
    throw new Error("Check arguments for " + cmd + ". Quote names with spaces. Try --help.");
  }
  if (cmd === "init") {
    const dir = createFolder(query);
    write(dir, "open-me.html", render(blank()));
    return print("Open " + join(dir, "open-me.html") + " and save your map as registry.json.\n");
  }
  if (cmd === "build" && (!values.file || !values.out)) throw new Error("build requires --file and --out.");
  if (cmd === "diff" && (!values.file || !values.against)) throw new Error("diff requires --against and --file.");
  const readMap = path => parseRegistry(readFileSync(path, "utf8"));
  const data = readMap(values.file ?? sample);
  if (cmd === "diff") {
    const changes = compare(readMap(values.against), data);
    return print(values.json ? json(changes) : changes.map(item => describeChange(item) + "\n").join("") || "No record changes.\n");
  }
  if (cmd === "list") {
    const rows = search(data, query).map(({ id, name, aliases, externalIds }) => ({ id, name, aliases, externalIds }));
    return print(values.json ? json(rows) : rows.map(p => p.id + "  " + p.name + "\n").join("") || "No matches.\n");
  }
  if (cmd === "check") {
    const counts = { projects: data.projects.length, sources: data.sources.length, example: data.example };
    return print(values.json ? json(counts) : "Valid " + (data.example ? "example" : "registry") + ". " +
      plural(counts.projects, "project") + ", " + plural(counts.sources, "source") + ".\n");
  }
  if (cmd === "brief" || cmd === "trace") {
    const scoped = trace(data, resolve(data, query));
    if (cmd === "brief") return print(brief(scoped));
    if (values.json) return print(json(scoped));
    const related = scoped.related.map(p => p.name + " (" + p.id + ")");
    return print(brief(scoped) + (related.length ? "\nRelated / " + related.join(", ") + "\n" : ""));
  }
  if (cmd === "evidence") {
    const project = resolve(data, query);
    const result = evidence(project, values.level, values["as-of"]);
    if (values.json) return print(json({ example: data.example, ...result, limits: project.limits, rules: data.rules }));
    const records = result.receipts.map(r => "- " + r.claim + " (" + r.source + " / " + r.reference + ", checked " + r.checked + ")\n");
    return print((data.example ? "Fictional example / " : "") + project.id + " / " + result.level + "\n" +
      (records.join("") || "No primary record at this level as of " + result.asOf + ".\n") +
      [...project.limits, ...data.rules].map(s => "- " + s + "\n").join(""));
  }
  if (cmd === "review") {
    if (values.days !== undefined && !/^\d+$/.test(values.days)) throw new Error("--days needs an integer.");
    const items = review(data, values["as-of"], Number(values.days ?? 90));
    return print(values.json ? json(items) : items.map(item =>
      "[" + item.kind + "] " + item.projects.join(", ") + "  " + item.detail + "\n").join("") || "No review items.\n");
  }
  if (cmd === "graph") return print(json(graph(data)));
  if (cmd === "build") {
    const dir = createFolder(values.out);
    write(dir, "open-me.html", render(data));
    write(dir, "graph.json", json(graph(data)));
    for (const p of data.projects) write(dir, "brief-" + p.id.slice(8) + ".md", brief(trace(data, p)));
    return print("Wrote private outputs to " + dir + ". Review before sharing.\n");
  }
  if (!data.example) throw new Error("Expected a fictional example.");
  const generated = [
    ["open-me.html", render(data)],
    ["docs/history-prompt.md", historyPrompt()],
    ["example/brief.md", brief(trace(data, resolve(data, "project:nightjar")))],
    ["docs/registry.schema.json", json(registrySchema())]
  ];
  for (const [name, text] of generated) {
    const file = join(kit, name);
    if (cmd === "demo") writeFileSync(file, text);
    else if (!existsSync(file) || readFileSync(file, "utf8") !== text) {
      throw new Error(name + " is stale. Run node kit.mjs demo.");
    }
  }
  print(cmd === "demo" ? "Rebuilt the example.\n" : "Example outputs match.\n");
}

try {
  main();
} catch (error) {
  console.error("Error: " + error.message);
  process.exitCode = 1;
}

// Private storage only. Preview and commit the same set of regular files.
// Never follow folder links, recurse into an unknown directory or infer that
// an arbitrary file in incoming belongs to the kit.
import { randomUUID } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { currentState, digest, incomingFolder } from "./guide-store.mjs";
import { parseDocument } from "./registry.mjs";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const info = path => lstatSync(path, { throwIfNoEntry: false });
const ticket = id => ".issued-" + id;
const stamp = id => "ontology-input-v1 " + id;
const stale = modified => Date.now() - modified > 3600000;
const changed = () => { throw new Error("Cleanup candidates changed. Run guide prune again and review the new list."); };

function regularFolder(root, name) {
  const dir = join(root, name);
  return info(dir)?.isDirectory() && dirname(realpathSync(dir)) === realpathSync(root);
}

export function issueInputPath(root) {
  const dir = incomingFolder(root);
  const id = randomUUID();
  writeFileSync(join(dir, ticket(id)), stamp(id), { flag: "wx", mode: 0o600 });
  return join(dir, id + ".json");
}

function issued(root, id) {
  if (!uuid.test(id) || !regularFolder(root, "incoming")) return false;
  const path = join(root, "incoming", ticket(id));
  return info(path)?.isFile() && readFileSync(path, "utf8") === stamp(id);
}

export function discardInput(root, file, expected) {
  if (!file) return false;
  try {
    const id = basename(file, ".json");
    const path = join(root, "incoming", id + ".json");
    if (resolve(file) !== path || !issued(root, id) || !info(path)?.isFile()) return false;
    if (digest(readFileSync(path)) !== expected) return false;
    unlinkSync(path);
    unlinkSync(join(root, "incoming", ticket(id)));
    return true;
  } catch {
    return false; // Cleanup failure must not roll back a successful save.
  }
}

function fingerprint(root, name) {
  const path = join(root, name);
  const stat = info(path);
  if (!stat?.isFile() || stat.nlink !== 1) return null;
  return { name, modified: stat.mtimeMs, hash: digest(readFileSync(path)) };
}

// A recognizable folder name alone is insufficient. Preserve hand edits,
// extra files, incomplete manifests and nested directories for manual review.
function snapshot(root, name, index) {
  if (!regularFolder(root, name)) return;
  const dir = join(root, name);
  const names = readdirSync(dir).sort();
  if (!names.includes("record.json") || !names.includes("history.review.json") ||
      !names.every(n => /^(record\.json|history\.review\.json|checkout\.txt|registry\.json|open-me\.html|graph\.json|README\.md|brief-[a-z0-9-]+\.md)$/.test(n))) return;
  const files = names.map(n => fingerprint(root, join(name, n)));
  if (files.some(f => !f)) return;
  const record = parseDocument(readFileSync(join(dir, "record.json"), "utf8"));
  if (record.format !== "ontology-guide-v1" || !uuid.test(record.revision) || (index && record.index !== index)) return;
  for (const f of files) {
    const n = basename(f.name);
    if (n === "record.json" || n === "checkout.txt") continue;
    const expected = n === "history.review.json" ? record.reviewDigest :
      n === "registry.json" ? record.registryDigest : record.exports?.[n];
    if (expected !== f.hash) return;
  }
  return files;
}

function candidates(state, keep) {
  const { root, index, approvedIndex } = state;
  const entries = info(root) ? readdirSync(root).sort() : [];
  const all = entries.filter(n => /^revision-\d{8}$/.test(n));
  const recent = new Set(keep ? all.slice(-keep) : []);
  const revisions = [], inputs = [], interrupted = [], unused = [], preserved = [], files = [];
  for (const name of entries) {
    const pending = name.startsWith(".pending-") && uuid.test(name.slice(9));
    const n = /^revision-\d{8}$/.test(name) ? Number(name.slice(9)) : 0;
    if (!pending && (!n || n >= index || n === approvedIndex || recent.has(name))) continue;
    try {
      if (pending && !stale(info(join(root, name)).mtimeMs)) continue;
      const list = snapshot(root, name, n);
      if (!list) { preserved.push(name); continue; }
      if (pending && list.some(f => !stale(f.modified))) continue;
      (pending ? interrupted : revisions).push(name);
      files.push(...list);
    } catch { preserved.push(name); }
  }
  if (info(root) && regularFolder(root, "incoming")) {
    for (const name of readdirSync(join(root, "incoming")).sort()) {
      if (!name.startsWith(".issued-")) continue;
      const id = name.slice(8);
      if (!issued(root, id)) continue;
      const path = join("incoming", id + ".json");
      const marker = fingerprint(root, join("incoming", name));
      const stat = info(join(root, path));
      if (!marker || !stale(stat?.mtimeMs ?? marker.modified)) continue;
      if (stat) {
        const input = fingerprint(root, path);
        if (!input) continue;
        inputs.push(path);
        files.push(input);
      } else unused.push(marker.name);
      files.push(marker);
    }
  }
  const removed = new Set(revisions);
  const kept = all.filter(n => !removed.has(n));
  const planToken = files.length ? digest(JSON.stringify([root, state.revision, keep, files])) : null;
  return { files, planToken, revisions, inputs, interrupted, unused, preserved, kept };
}

export function prune(state, keep, confirm) {
  const { files, planToken, ...plan } = candidates(state, keep);
  if (confirm === undefined) return { ...plan, deleted: false, planToken };
  if (!planToken || confirm !== planToken || currentState(state.root).revision !== state.revision) changed();
  for (const f of files) {
    if (!regularFolder(state.root, dirname(f.name)) ||
        JSON.stringify(fingerprint(state.root, f.name)) !== JSON.stringify(f)) changed();
  }
  // Use the reviewed file names, never a recursive removal. An unexpected
  // new file prevents removal of its parent directory and remains untouched.
  for (const f of files) {
    if (!regularFolder(state.root, dirname(f.name))) changed();
    unlinkSync(join(state.root, f.name));
  }
  for (const name of [...plan.revisions, ...plan.interrupted]) rmdirSync(join(state.root, name));
  return { ...plan, deleted: true };
}

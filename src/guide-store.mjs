import { createHash, randomUUID } from "node:crypto";
import {
  existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync
} from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseDocument, parseRegistry } from "./registry.mjs";
import { validateReview } from "./intake.mjs";

export const digest = text => createHash("sha256").update(text).digest("hex");
export const serialized = value => JSON.stringify(value, null, 2) + "\n";
const folderName = index => "revision-" + String(index).padStart(8, "0");
const refuse = message => { throw new Error(message); };

function assertOutside(dir, kit) {
  const offset = relative(kit, dir);
  if (!offset || (!isAbsolute(offset) && offset !== ".." && !offset.startsWith(".." + sep))) {
    refuse("Choose a private home outside the kit checkout.");
  }
  for (let cursor = dir; ; cursor = dirname(cursor)) {
    if (existsSync(join(cursor, ".git"))) refuse("The private home cannot be inside a Git worktree.");
    if (dirname(cursor) === cursor) break;
  }
}

// Check the nearest existing parent before mkdir, including redirected parents.
// Never create a private directory in a checkout through a symbolic link.
export function guideHome(requested, kit, create) {
  const path = requested ?? process.env.ONTOLOGY_KIT_HOME ?? join(homedir(), ".agent-ontology-kit");
  if (!isAbsolute(path) || dirname(resolve(path)) === resolve(path)) refuse("Use an absolute private folder for --home.");
  const root = resolve(path);
  let parent = root;
  while (!existsSync(parent)) {
    if (parent === dirname(parent)) refuse("The selected filesystem is unavailable.");
    parent = dirname(parent);
  }
  const realRoot = resolve(realpathSync(parent), relative(parent, root));
  assertOutside(realRoot, realpathSync(kit));
  if (create) {
    try { mkdirSync(root, { recursive: true, mode: 0o700 }); }
    catch (error) {
      if (["EPERM", "EACCES", "EROFS"].includes(error.code)) {
        refuse("No access to the private home. Use an authorized private --home outside Git or continue the interview in chat.");
      }
      throw error;
    }
  }
  if (!existsSync(root)) return root;
  const info = lstatSync(root);
  if (info.isSymbolicLink() || !info.isDirectory()) refuse("The private home must be a regular directory.");
  assertOutside(realpathSync(root), realpathSync(kit));
  if (process.platform !== "win32" && (info.mode & 0o077)) {
    refuse("This directory is accessible to others. Tighten permissions (chmod 700) or use a new private --home folder.");
  }
  return root;
}

function read(path) {
  if (!lstatSync(path).isFile()) refuse("Expected a regular session file. Check the private workspace.");
  return readFileSync(path, "utf8");
}

function checkedFolder(root, index) {
  const dir = join(root, folderName(index));
  if (!lstatSync(dir).isDirectory()) refuse("Expected a regular revision directory.");
  return dir;
}

function approvedSnapshot(root, index) {
  const dir = checkedFolder(root, index);
  const file = join(dir, "registry.json");
  const registry = read(file);
  const record = parseDocument(read(join(dir, "record.json")));
  const review = join(dir, "history.review.json");
  const saved = read(review);
  if (!record.approval || record.approvedIndex !== index || record.index !== index ||
      digest(registry) !== record.registryDigest || digest(saved) !== record.reviewDigest) {
    refuse("An approved registry changed on disk. Preserve that edit and inspect it before continuing.");
  }
  const map = parseRegistry(registry);
  const session = validateReview(parseDocument(saved));
  if (map.example || session.drafts.some(d => d.example) || !Array.isArray(record.reserved)) {
    refuse("Expected a private approved revision.");
  }
  const explorer = join(dir, "open-me.html");
  const graph = join(dir, "graph.json");
  const names = ["open-me.html", "graph.json", "README.md", ...map.projects.map(p => "brief-" + p.id.slice(8) + ".md")];
  for (const name of names) {
    const path = join(dir, name);
    if (!existsSync(path) || digest(read(path)) !== record.exports?.[name]) {
      refuse("The approved export is incomplete or changed. Inspect " + name + " before continuing.");
    }
  }
  const files = { folder: dir, registry: file, explorer, graph, projectCount: map.projects.length,
    briefs: map.projects.length, review };
  return { files, map, session, reserved: record.reserved };
}

export function currentState(root, kit) {
  const checkout = kit ? realpathSync(kit) : undefined;
  const entries = existsSync(root) ? readdirSync(root) : [];
  const revisions = entries.filter(name => /^revision-\d{8}$/.test(name)).sort();
  if (!revisions.length) {
    const osMetadata = name => /^(?:\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(name);
    if (entries.some(name => !name.startsWith(".pending-") && name !== "incoming" && !osMetadata(name))) {
      refuse("This folder already has unrelated files. Choose an empty, dedicated private home.");
    }
    return { root, checkout, index: 0, revision: null, session: null, approvedIndex: null };
  }
  const index = Number(revisions.at(-1).slice(9));
  const dir = checkedFolder(root, index);
  const record = parseDocument(read(join(dir, "record.json")));
  const saved = read(join(dir, "history.review.json"));
  if (record.format !== "ontology-guide-v1" || record.index !== index || digest(saved) !== record.reviewDigest ||
      (record.approval !== null && !/^[0-9a-f]{64}$/.test(record.approval)) ||
      Boolean(record.approval) !== (record.approvedIndex === index) ||
      typeof record.revision !== "string" || !record.revision ||
      !(record.approvedIndex === null || (Number.isInteger(record.approvedIndex) && record.approvedIndex > 0 && record.approvedIndex <= index))) {
    refuse("The most recent guide revision is incomplete or changed. Earlier revisions are intact.");
  }
  const session = validateReview(parseDocument(saved));
  if (session.drafts.some(d => d.example)) refuse("Fictional drafts cannot join a private guided session.");
  const previous = record.approvedIndex === null ? null : approvedSnapshot(root, record.approvedIndex);
  return { root, checkout, index, revision: record.revision, session, approvedIndex: record.approvedIndex, approval: record.approval, previous };
}

// An optional private hint for the next assistant. It can be stale or belong
// to another device. Never probe, import or run anything at the saved path.
export function checkoutHint({ root, index, checkout }) {
  if (!index) return null;
  const path = join(root, folderName(index), "checkout.txt");
  try {
    const file = lstatSync(path, { throwIfNoEntry: false });
    if (!file?.isFile() || file.size > 4096) return null;
    const prior = read(path);
    if (!isAbsolute(prior) || /[\x00-\x1f\x7f]/.test(prior) || !relative(checkout, prior)) return null;
    return prior;
  } catch {
    return null; // An unreadable hint cannot invalidate a saved review.
  }
}

export function incomingFolder(root) {
  const inbox = join(root, "incoming");
  mkdirSync(inbox, { recursive: true, mode: 0o700 });
  if (!lstatSync(inbox).isDirectory()) refuse("Expected a regular private input folder.");
  return inbox;
}

// Complete a new revision before publishing it. A concurrent writer targeting
// the same revision cannot replace a nonempty directory. Prior files never change.
export function saveState(current, session, exports = null, approval = null) {
  validateReview(session);
  const { root } = current;
  const index = current.index + 1;
  const dir = join(root, folderName(index));
  const temp = join(root, ".pending-" + randomUUID());
  const saved = serialized(session);
  const map = exports ? parseRegistry(exports.get("registry.json")) : null;
  const record = {
    format: "ontology-guide-v1", index, revision: randomUUID(), previous: current.revision,
    reviewDigest: digest(saved), savedAt: new Date().toISOString(),
    approvedIndex: approval ? index : current.approvedIndex, approval,
    registryDigest: exports ? digest(exports.get("registry.json")) : null,
    exports: exports ? Object.fromEntries([...exports].map(([name, value]) => [name, digest(value)])) : null,
    reserved: map ? [...new Set([...(current.previous?.reserved ?? []),
      ...map.projects.map(p => p.id), ...map.sources.map(s => s.id)])] : null
  };
  if (existsSync(dir)) refuse("Another assistant saved work. Refresh the review and retry.");
  mkdirSync(temp, { mode: 0o700 });
  const write = (file, text) => writeFileSync(join(temp, file), text, { flag: "wx", mode: 0o600 });
  write("history.review.json", saved);
  write("record.json", serialized(record));
  if (current.checkout) write("checkout.txt", current.checkout);
  if (exports) for (const [name, text] of exports) write(name, text);
  try { renameSync(temp, dir); }
  catch (error) {
    if (existsSync(dir)) refuse("Another assistant saved work. Refresh the review and retry.");
    throw error;
  }
  const previous = approval ? approvedSnapshot(root, index) : current.previous;
  return { root, checkout: current.checkout, index, session, revision: record.revision, approvedIndex: record.approvedIndex, approval, previous };
}

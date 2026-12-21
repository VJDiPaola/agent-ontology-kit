// Return leads for an authorized workspace. Never open a note or expose its
// filename here. A count tells the assistant to check the root, too.
import { existsSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

function within(parent, child) {
  const path = relative(parent, child);
  return !isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep);
}

function entryAt(path) {
  try {
    return lstatSync(path, { throwIfNoEntry: false });
  } catch (error) {
    if (["EACCES", "EPERM", "ENOTDIR"].includes(error.code)) return null;
    throw error;
  }
}

function gitMarker(dir) {
  const entry = entryAt(join(dir, ".git"));
  return entry === null ? null : Boolean(entry && (entry.isDirectory() || entry.isFile()));
}

// Recognize the kit's layout even in a renamed checkout or an unpacked copy.
// This is a discovery hint only. Never follow a link or execute a candidate.
function looksLikeKit(dir) {
  return entryAt(join(dir, "kit.mjs"))?.isFile() &&
    entryAt(join(dir, "src"))?.isDirectory() &&
    entryAt(join(dir, "src", "guide.mjs"))?.isFile() &&
    entryAt(join(dir, "src", "guide-store.mjs"))?.isFile() &&
    entryAt(join(dir, "AGENTS.md"))?.isFile();
}

export function inventory(folder, kit, home, { allowKitOnly = false } = {}) {
  if (!folder?.trim()) throw new Error("Specify the original workspace you have permission to inspect.");
  const root = realpathSync(folder);
  const checkout = realpathSync(kit);
  const storage = existsSync(home) ? realpathSync(home) : resolve(home);
  const profile = existsSync(homedir()) ? realpathSync(homedir()) : resolve(homedir());
  if (dirname(root) === root || !relative(profile, root) || within(storage, root)) {
    throw new Error("Choose a specific authorized work folder outside the private kit storage.");
  }
  if (within(checkout, root) || looksLikeKit(root)) {
    if (allowKitOnly) return { folders: [], kitFolders: ["."] };
    throw new Error("This is the kit itself. Use the original authorized workspace or report the access gap.");
  }

  const entries = readdirSync(root, { withFileTypes: true });
  const folders = [];
  const kitFolders = [];
  const rootGit = gitMarker(root);
  const rootFiles = entries.filter(e => e.isFile() && !e.name.startsWith("."));
  const noteCount = rootFiles.filter(e => /\.(md|markdown|txt|org|rst)$/i.test(e.name) &&
    !/^(?:agents(?:\.override)?|claude|gemini|copilot-instructions|license|readme|contributing|security|code_of_conduct)\./i.test(e.name)).length;
  if (noteCount || rootGit || rootFiles.some(e => /^(readme(?:\..+)?|package\.json|pyproject\.toml|cargo\.toml|go\.mod)$/i.test(e.name))) {
    folders.push({ path: ".", git: rootGit, ...(noteCount ? { noteCount } : {}) });
  }
  for (const item of entries) {
    if (!item.isDirectory() || item.isSymbolicLink() || item.name.startsWith(".") || item.name === "node_modules") continue;
    const child = join(root, item.name);
    if (within(storage, child)) continue;
    if (within(checkout, child) || looksLikeKit(child)) {
      kitFolders.push(item.name);
      continue;
    }
    folders.push({ path: item.name, git: gitMarker(child) });
  }

  // These are leads. The assistant still checks scope, project identity and
  // the evidence in each authorized folder before proposing a record.
  folders.sort((a, b) => Number(b.git) - Number(a.git) || a.path.localeCompare(b.path, "en"));
  return { folders, kitFolders: kitFolders.sort() };
}

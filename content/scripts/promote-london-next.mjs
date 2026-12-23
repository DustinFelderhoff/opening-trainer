// Promotes the validated London "next" compact build into live app content.
// Writes compact tree/patterns to content/london/{tree,patterns}.json and an
// old-node-id -> new-node-id alias map for removed ids (by longest shared path
// prefix). Never hand-edit the live files; rerun this script after building next.
import { readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_ROOT = path.resolve(HERE, "..");
const LONDON_DIR = path.join(CONTENT_ROOT, "london");
const NEXT_DIR = path.join(LONDON_DIR, "next");
const COMPACT_DIR = path.join(NEXT_DIR, "compact");

async function readJson(file) {
  return JSON.parse(await readFile(file, "utf8"));
}

async function writeJsonAtomic(file, value) {
  const tmp = `${file}.tmp`;
  await writeFile(tmp, `${JSON.stringify(value)}\n`, "utf8");
  await rename(tmp, file);
}

const fullNext = await readJson(path.join(NEXT_DIR, "tree.json"));
const compactTree = await readJson(path.join(COMPACT_DIR, "tree.json"));
const compactPatterns = await readJson(path.join(COMPACT_DIR, "patterns.json"));

let oldTree = null;
try {
  const current = await readJson(path.join(LONDON_DIR, "tree.json"));
  if (current?.format !== "london-next-compact/1") oldTree = current;
} catch {
  oldTree = null;
}

const pathToNewId = new Map();
for (const [id, node] of Object.entries(fullNext.nodes)) {
  const key = Array.isArray(node.path) ? node.path.join(" ") : "";
  if (!pathToNewId.has(key)) pathToNewId.set(key, id);
}
const aliases = {};
if (oldTree?.nodes) {
  for (const [id, node] of Object.entries(oldTree.nodes)) {
    if (fullNext.nodes[id] || !Array.isArray(node.path)) continue;
    let target = null;
    for (let i = node.path.length; i >= 0; i -= 1) {
      const hit = pathToNewId.get(node.path.slice(0, i).join(" "));
      if (hit) {
        target = hit;
        break;
      }
    }
    aliases[id] = target ?? fullNext.root;
  }
}

await writeJsonAtomic(path.join(LONDON_DIR, "tree.json"), compactTree);
await writeJsonAtomic(path.join(LONDON_DIR, "patterns.json"), compactPatterns);
await writeJsonAtomic(path.join(LONDON_DIR, "id-aliases.json"), aliases);
console.log(
  `promote-london-next: tree/patterns compact promoted; ${Object.keys(aliases).length} id aliases`,
);

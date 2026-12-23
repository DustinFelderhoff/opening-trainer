// Promotes the validated London "next" compact build into live app content.
// Writes compact tree/patterns to content/london/{tree,patterns}.json plus the
// old-node-id alias map/meta for removed ids. Deterministic and idempotent:
// - The 11 same-id move-changed nodes are renamed to `<oldId>~<newSan>` so an
//   old card on the old id can never be read as mastery for the new move; the
//   old ids are excluded from the alias map.
// - Payload schema is bumped to 2 so stale cached payloads are evicted.
// - Alias targets are remapped through the rename table.
// Never hand-edit the live files; rerun this script after building next.
import { readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_ROOT = path.resolve(HERE, "..");
const LONDON_DIR = path.join(CONTENT_ROOT, "london");
const NEXT_DIR = path.join(LONDON_DIR, "next");
const COMPACT_DIR = path.join(NEXT_DIR, "compact");
const PAYLOAD_SCHEMA = 2;

async function readJson(file) {
  return JSON.parse(await readFile(file, "utf8"));
}

async function writeJsonAtomic(file, value) {
  const tmp = `${file}.tmp`;
  await writeFile(tmp, `${JSON.stringify(value)}\n`, "utf8");
  await rename(tmp, file);
}

const fullNext = await readJson(path.join(NEXT_DIR, "tree.json"));
const fullPatterns = await readJson(path.join(NEXT_DIR, "patterns.json"));
const sourceTree = await readJson(path.join(COMPACT_DIR, "tree.json"));
const sourcePatterns = await readJson(path.join(COMPACT_DIR, "patterns.json"));

const changedEntries = Array.isArray(sourceTree.idDiff?.sameIdMoveChanged)
  ? sourceTree.idDiff.sameIdMoveChanged
  : [];
const renameMap = new Map();
for (const entry of changedEntries) {
  if (typeof entry?.id !== "string" || typeof entry?.newMove !== "string") continue;
  const suffix = entry.newMove.replace(/[^A-Za-z0-9+#=]/g, "");
  renameMap.set(entry.id, `${entry.id}~${suffix}`);
}
const renameId = (id) => (typeof id === "string" && renameMap.has(id) ? renameMap.get(id) : id);

function promoteTree(source) {
  const tree = JSON.parse(JSON.stringify(source));
  const renamedNodes = {};
  for (const [id, rawNode] of Object.entries(tree.nodes)) {
    const node = rawNode;
    if (node && typeof node === "object") {
      const fullNode = fullNext.nodes[id];
      node.pl = typeof fullNode?.plan === "string" ? fullNode.plan : (node.pl ?? "");
      if (Array.isArray(fullNode?.aliases) && fullNode.aliases.length > 0) {
        node.ax = JSON.parse(JSON.stringify(fullNode.aliases));
      }
      if (node.p !== null && node.p !== undefined) node.p = renameId(node.p);
      if (Array.isArray(node.r)) {
        node.r = node.r.map((reply) =>
          Array.isArray(reply) ? [reply[0], renameId(reply[1])] : reply,
        );
      }
    }
    renamedNodes[renameId(id)] = node;
  }
  tree.nodes = renamedNodes;
  if (Array.isArray(tree.families)) {
    for (const family of tree.families) {
      if (family && typeof family === "object") family.rootNode = renameId(family.rootNode);
    }
  }
  if (Array.isArray(tree.legacyLines)) {
    for (const line of tree.legacyLines) {
      if (line && typeof line === "object") line.mappedTo = renameId(line.mappedTo);
    }
  }
  if (Array.isArray(tree.sideLessons)) {
    for (const lesson of tree.sideLessons) {
      if (lesson && typeof lesson === "object") lesson.attachNode = renameId(lesson.attachNode);
    }
  }
  if (Array.isArray(tree.sideFamilies)) {
    for (const family of tree.sideFamilies) {
      if (!family || typeof family !== "object") continue;
      family.parentNode = renameId(family.parentNode);
      if (family.nodes && typeof family.nodes === "object") {
        for (const node of Object.values(family.nodes)) {
          if (node && typeof node === "object" && typeof node.parent === "string") {
            node.parent = renameId(node.parent);
          }
        }
      }
    }
  }
  if (Array.isArray(tree.coverage)) {
    for (const entry of tree.coverage) {
      if (entry && typeof entry === "object" && typeof entry.reachedNode === "string") {
        entry.reachedNode = renameId(entry.reachedNode);
      }
    }
  }
  tree.root = renameId(tree.root);
  if (tree.idDiff && typeof tree.idDiff === "object") {
    tree.idDiff = {
      ...tree.idDiff,
      keptFromCurrent:
        typeof tree.idDiff.keptFromCurrent === "number"
          ? Math.max(0, tree.idDiff.keptFromCurrent - changedEntries.length)
          : tree.idDiff.keptFromCurrent,
      newIds:
        typeof tree.idDiff.newIds === "number"
          ? tree.idDiff.newIds + changedEntries.length
          : tree.idDiff.newIds,
      sameIdMoveChanged: changedEntries.map((entry) => ({
        ...entry,
        oldId: entry.id,
        id: renameId(entry.id),
      })),
    };
  }
  tree.schema = PAYLOAD_SCHEMA;
  return tree;
}

const promotedTree = promoteTree(sourceTree);
const fullPatternById = new Map(
  (Array.isArray(fullPatterns.patterns) ? fullPatterns.patterns : []).map((p) => [p.id, p]),
);
const promotedPatterns = JSON.parse(JSON.stringify(sourcePatterns));
promotedPatterns.schema = PAYLOAD_SCHEMA;
if (Array.isArray(promotedPatterns.patterns)) {
  for (const pattern of promotedPatterns.patterns) {
    const fullPattern = fullPatternById.get(pattern.id);
    if (fullPattern && typeof fullPattern.idea === "string") {
      pattern.idea = fullPattern.idea;
    }
  }
}

let existingAliases = {};
try {
  existingAliases = await readJson(path.join(LONDON_DIR, "id-aliases.json"));
} catch {
  existingAliases = {};
}

let currentTree = null;
try {
  const current = await readJson(path.join(LONDON_DIR, "tree.json"));
  if (current?.format !== "london-next-compact/1") currentTree = current;
} catch {
  currentTree = null;
}

let baseAliases = {};
if (currentTree?.nodes) {
  const pathToNewId = new Map();
  for (const [id, node] of Object.entries(fullNext.nodes)) {
    const key = Array.isArray(node.path) ? node.path.join(" ") : "";
    if (!pathToNewId.has(key)) pathToNewId.set(key, id);
  }
  for (const [id, node] of Object.entries(currentTree.nodes)) {
    if (fullNext.nodes[id] || !Array.isArray(node.path)) continue;
    let target = null;
    for (let i = node.path.length; i >= 0; i -= 1) {
      const hit = pathToNewId.get(node.path.slice(0, i).join(" "));
      if (hit) {
        target = hit;
        break;
      }
    }
    baseAliases[id] = target ?? fullNext.root;
  }
} else if (existingAliases && typeof existingAliases === "object") {
  baseAliases = existingAliases;
}

const changedOldIds = new Set(renameMap.keys());
const aliases = {};
for (const [oldId, target] of Object.entries(baseAliases).sort(([a], [b]) =>
  a.localeCompare(b),
)) {
  if (changedOldIds.has(oldId) || typeof target !== "string") continue;
  const mapped = renameId(target);
  if (!promotedTree.nodes[mapped]) continue;
  aliases[oldId] = mapped;
}

const aliasMeta = {
  contentId: promotedTree.contentId,
  format: promotedTree.format,
  schema: promotedTree.schema,
  removedIds: (Array.isArray(promotedTree.idDiff?.removedIds)
    ? promotedTree.idDiff.removedIds
    : []
  ).slice().sort(),
};

await writeJsonAtomic(path.join(LONDON_DIR, "tree.json"), promotedTree);
await writeJsonAtomic(path.join(LONDON_DIR, "patterns.json"), promotedPatterns);
await writeJsonAtomic(path.join(LONDON_DIR, "id-aliases.json"), aliases);
await writeJsonAtomic(path.join(LONDON_DIR, "id-alias-meta.json"), aliasMeta);
console.log(
  `promote-london-next: tree/patterns compact promoted (schema ${PAYLOAD_SCHEMA}, ${renameMap.size} renamed move ids); ${Object.keys(aliases).length} id aliases`,
);

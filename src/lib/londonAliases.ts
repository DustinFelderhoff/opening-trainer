import aliases from "../../content/london/id-aliases.json";
import aliasMeta from "../../content/london/id-alias-meta.json";

/** Old London tree node id -> current tree node id (generated at promotion). */
export const LONDON_NODE_ALIASES: Record<string, string> = aliases;

/** Identity of the promoted tree the alias table was generated for. */
export const LONDON_ALIAS_META: {
  contentId: string;
  format: string;
  schema: number;
  removedIds: string[];
} = aliasMeta;

export function resolveLondonNodeId(nodeId: string): string {
  return LONDON_NODE_ALIASES[nodeId] ?? nodeId;
}

/**
 * True only when the loaded tree carries the same contentId/format/schema and
 * idDiff.removedIds the alias table was generated against, and every alias
 * resolves to a node in it. Stale/old trees never apply alias rewrites.
 */
export function treeMatchesLondonAliasSet(tree: {
  contentId?: unknown;
  format?: unknown;
  schema?: unknown;
  idDiff?: { removedIds?: unknown } | null;
  nodes?: Record<string, unknown> | null;
} | null | undefined): boolean {
  if (!tree || typeof tree !== "object") return false;
  if (tree.contentId !== LONDON_ALIAS_META.contentId) return false;
  if (tree.format !== LONDON_ALIAS_META.format) return false;
  if (tree.schema !== LONDON_ALIAS_META.schema) return false;
  const removed = tree.idDiff?.removedIds;
  if (!Array.isArray(removed) || removed.length !== LONDON_ALIAS_META.removedIds.length) {
    return false;
  }
  const expected = new Set(LONDON_ALIAS_META.removedIds);
  if (removed.some((id) => typeof id !== "string" || !expected.has(id))) return false;
  const nodes = tree.nodes;
  if (!nodes || typeof nodes !== "object") return false;
  for (const [oldId, newId] of Object.entries(LONDON_NODE_ALIASES)) {
    if (oldId in nodes) return false;
    if (!newId || !(newId in nodes)) return false;
    if (oldId === newId) return false;
  }
  return true;
}

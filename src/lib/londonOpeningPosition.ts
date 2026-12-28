import { loadLondonContent, type LondonTree } from "./londonContent";
import { OPENING_SPECS, type OpeningSpec } from "./openingSpec";

export interface OpeningPositionRef {
  openingId: string;
  nodeId: string;
}

function boardKey(fen: string): string {
  // Placement, side to move and castling: the move counters never matter for the same position.
  return fen.split(" ").slice(0, 3).join(" ");
}

/** The opening tree position that has this board, if any of the given trees reaches it. */
export function findOpeningPosition(
  fen: string,
  trees: ReadonlyArray<{ spec: OpeningSpec; tree: LondonTree }>,
): OpeningPositionRef | null {
  const key = boardKey(fen);
  for (const { spec, tree } of trees) {
    for (const node of Object.values(tree.nodes)) {
      if (boardKey(node.fen) === key) return { openingId: spec.id, nodeId: node.id };
    }
  }
  return null;
}

/** Loads every opening's tree (cache-first, skipping any that cannot load offline). */
export async function loadAllOpeningTrees(): Promise<Array<{ spec: OpeningSpec; tree: LondonTree }>> {
  const loaded: Array<{ spec: OpeningSpec; tree: LondonTree }> = [];
  for (const spec of OPENING_SPECS) {
    try {
      const result = await loadLondonContent(undefined, spec);
      if (result.ok) loaded.push({ spec, tree: result.content.tree });
    } catch {
      // An opening that is not available offline is simply not offered.
    }
  }
  return loaded;
}

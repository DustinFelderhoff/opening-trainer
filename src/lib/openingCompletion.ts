import { cardIdFor, type OpeningSpec, type OpeningSide } from "./openingSpec";
import { isMastered } from "./srs";
import type { Card } from "./types";

/** Tree-based completion of one opening: learned (recalled once), solid (21+ days), total nodes. */
export interface OpeningCompletion {
  id: string;
  title: string;
  side: OpeningSide;
  learned: number;
  solid: number;
  total: number;
}

export function openingCompletion(
  spec: OpeningSpec,
  nodeIds: Iterable<string>,
  cards: Record<string, Card>,
): OpeningCompletion {
  const seen = new Set<string>();
  let learned = 0;
  let solid = 0;
  for (const nodeId of nodeIds) {
    if (seen.has(nodeId)) continue;
    seen.add(nodeId);
    const card = cards[cardIdFor(spec, nodeId)];
    if (!card) continue;
    if (card.reps >= 1) learned += 1;
    if (isMastered(card)) solid += 1;
  }
  return {
    id: spec.id,
    title: spec.title,
    side: spec.side,
    learned,
    solid,
    total: seen.size,
  };
}

export function totalCompletion(rows: readonly OpeningCompletion[]): {
  learned: number;
  solid: number;
  total: number;
} {
  let learned = 0;
  let solid = 0;
  let total = 0;
  for (const row of rows) {
    learned += row.learned;
    solid += row.solid;
    total += row.total;
  }
  return { learned, solid, total };
}

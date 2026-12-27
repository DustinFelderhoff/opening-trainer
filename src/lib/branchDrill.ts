import type { LondonNode, LondonTree } from "./londonContent";
import { londonCardId } from "./londonSrs";
import type { ProgressData } from "./types";

/**
 * Branch drill: after White's first move the opponent replies, then the learner
 * plays move 2 and move 3. A scenario is one (reply, reply) path through the
 * London tree. Pure logic, no UI, lazy-only.
 */
export interface BranchScenario {
  /** Stable id: `<move2NodeId>` or `<move2NodeId>><move3NodeId>`. */
  id: string;
  /** Opponent's reply to move 1 and the node where the learner plays move 2. */
  firstReply: string;
  move2: string;
  /** Opponent's reply to move 2 and the node where the learner plays move 3. */
  secondReply: string | null;
  move3: string | null;
  familyId: string | null;
}

export type BranchStatus = "new" | "missed" | "due" | "learning" | "mastered";

/** Every (reply, reply) path from the root: move 2 node, then move 3 node. */
export function branchScenarios(tree: LondonTree): BranchScenario[] {
  const root = tree.nodes[tree.root];
  if (!root) return [];
  const out: BranchScenario[] = [];
  const seen = new Set<string>();
  const push = (scenario: BranchScenario) => {
    if (seen.has(scenario.id)) return;
    seen.add(scenario.id);
    out.push(scenario);
  };
  for (const first of root.replies) {
    const move2 = tree.nodes[first.child];
    if (!move2) continue;
    const familyId = move2.family ?? move2.families[0] ?? null;
    const seconds = move2.replies.filter((reply) => tree.nodes[reply.child]);
    if (seconds.length === 0) {
      push({
        id: move2.id,
        firstReply: first.san,
        move2: move2.id,
        secondReply: null,
        move3: null,
        familyId,
      });
      continue;
    }
    for (const second of seconds) {
      push({
        id: `${move2.id}>${second.child}`,
        firstReply: first.san,
        move2: move2.id,
        secondReply: second.san,
        move3: second.child,
        familyId,
      });
    }
  }
  return out;
}

export function scenarioNodeIds(scenario: BranchScenario): string[] {
  return scenario.move3 ? [scenario.move2, scenario.move3] : [scenario.move2];
}

export function scenarioById(
  tree: LondonTree,
  id: string,
): BranchScenario | null {
  return branchScenarios(tree).find((scenario) => scenario.id === id) ?? null;
}

/** The learner's moves for a scenario as nodes (move 2, then move 3 if any). */
export function scenarioNodes(
  tree: LondonTree,
  scenario: BranchScenario,
): LondonNode[] {
  return scenarioNodeIds(scenario)
    .map((id) => tree.nodes[id])
    .filter((node): node is LondonNode => Boolean(node));
}

/**
 * Worst status over the scenario's nodes: new, then missed, due, learning,
 * mastered. A scenario is only mastered when every node is.
 */
export function scenarioStatus(
  progress: ProgressData,
  scenario: BranchScenario,
  today: string,
  masteredDays: number,
): BranchStatus {
  const statuses = scenarioNodeIds(scenario).map((nodeId) => {
    const card = progress.cards?.[londonCardId(nodeId)];
    if (!card) return "new" as const;
    if (card.lapses > 0 && card.intervalDays < masteredDays) {
      return "missed" as const;
    }
    if (card.due <= today) return "due" as const;
    return card.intervalDays >= masteredDays
      ? ("mastered" as const)
      : ("learning" as const);
  });
  for (const rank of ["new", "missed", "due", "learning"] as const) {
    if (statuses.includes(rank)) return rank;
  }
  return "mastered";
}

const PRIORITY: Record<BranchStatus, number> = {
  new: 0,
  missed: 1,
  due: 2,
  learning: 3,
  mastered: 4,
};

/**
 * Next scenario to play: unseen first, then missed, due, learning, mastered.
 * Ties follow tree order. Never returns the scenario just played unless it is
 * the only one, so "Next" always feels different.
 */
export function pickNextScenario(
  tree: LondonTree,
  progress: ProgressData,
  today: string,
  masteredDays: number,
  excludeId?: string | null,
): BranchScenario | null {
  const all = branchScenarios(tree);
  if (all.length === 0) return null;
  const pool = all.length > 1 ? all.filter((s) => s.id !== excludeId) : all;
  let best: BranchScenario | null = null;
  let bestRank = Infinity;
  for (const scenario of pool) {
    const rank = PRIORITY[scenarioStatus(progress, scenario, today, masteredDays)];
    if (rank < bestRank) {
      best = scenario;
      bestRank = rank;
    }
  }
  return best;
}

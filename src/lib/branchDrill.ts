import { Chess } from "chess.js";
import type { LondonNode, LondonTree } from "./londonContent";
import { fenAfterMove, judgeMove } from "./londonTree";
import { londonCardId } from "./londonSrs";
import type { ProgressData } from "./types";

/** `nodeId` value that routes the London trainer screen to the reply drill. */
export const BRANCH_ROUTE = "branch";

export interface BoardMove {
  from: string;
  to: string;
  san: string;
}

/** The last move of a SAN path (null for an empty or unplayable path). */
export function lastMoveOfPath(path: string[]): BoardMove | null {
  try {
    const chess = new Chess();
    let last: BoardMove | null = null;
    for (const san of path) {
      const move = chess.move(san);
      last = { from: move.from, to: move.to, san: move.san };
    }
    return last;
  } catch {
    return null;
  }
}

export interface BranchRun {
  scenarioId: string;
  /** 0 = move 2, 1 = move 3. */
  step: number;
  fen: string;
  lastMove: BoardMove | null;
  phase: "move" | "miss" | "reply" | "done";
  missPlayed: string | null;
  hinted: boolean;
  /** The current node has already been graded (first attempt or hint). */
  graded: boolean;
}

export function startRun(
  tree: LondonTree,
  scenario: BranchScenario,
): BranchRun {
  const node = tree.nodes[scenario.move2];
  return {
    scenarioId: scenario.id,
    step: 0,
    fen: node.fen,
    lastMove: lastMoveOfPath(node.path),
    phase: "move",
    missPlayed: null,
    hinted: false,
    graded: false,
  };
}

export function runNode(
  tree: LondonTree,
  scenario: BranchScenario,
  run: BranchRun,
): LondonNode {
  const id = run.step === 0 || !scenario.move3 ? scenario.move2 : scenario.move3;
  return tree.nodes[id];
}

export interface RunAttempt {
  outcome: "correct" | "wrong" | "ignored";
  run: BranchRun;
  /** First graded result for this node, or null when already graded. */
  grade: boolean | null;
}

/** One board attempt. A miss keeps the board live so the learner just moves the right piece. */
export function runAttempt(
  tree: LondonTree,
  scenario: BranchScenario,
  run: BranchRun,
  from: string,
  to: string,
): RunAttempt {
  if (run.phase !== "move" && run.phase !== "miss") {
    return { outcome: "ignored", run, grade: null };
  }
  const node = runNode(tree, scenario, run);
  const result = judgeMove(node, from, to);
  if (result.outcome === "wrong") {
    return {
      outcome: "wrong",
      run: {
        ...run,
        phase: "miss",
        missPlayed: result.san ?? "not this move",
        graded: true,
      },
      grade: run.graded ? null : false,
    };
  }
  if (result.outcome !== "correct") return { outcome: "ignored", run, grade: null };
  const fen = fenAfterMove(node.fen, node.correct);
  const lastMove = result.uci
    ? { from: result.uci.slice(0, 2), to: result.uci.slice(2, 4), san: node.correct }
    : null;
  const more = run.step === 0 && scenario.move3 !== null;
  return {
    outcome: "correct",
    run: {
      ...run,
      fen,
      lastMove,
      phase: more ? "reply" : "done",
      missPlayed: null,
      graded: true,
    },
    grade: run.graded ? null : true,
  };
}

/** Hint counts as a failed first attempt and shows the taught move. */
export function runHint(run: BranchRun): { run: BranchRun; grade: boolean | null } {
  if (run.phase !== "move") return { run, grade: null };
  return {
    run: { ...run, hinted: true, graded: true },
    grade: run.graded ? null : false,
  };
}

/** Opponent's second reply: plays it on the board and starts move 3. */
export function runReply(
  tree: LondonTree,
  scenario: BranchScenario,
  run: BranchRun,
): BranchRun {
  if (run.phase !== "reply" || !scenario.move3 || !scenario.secondReply) return run;
  const next = tree.nodes[scenario.move3];
  let lastMove: BoardMove | null = null;
  try {
    const chess = new Chess(run.fen);
    const move = chess.move(scenario.secondReply);
    lastMove = { from: move.from, to: move.to, san: move.san };
  } catch {
    lastMove = null;
  }
  return {
    scenarioId: run.scenarioId,
    step: 1,
    fen: next.fen,
    lastMove,
    phase: "move",
    missPlayed: null,
    hinted: false,
    graded: false,
  };
}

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

export interface BranchSummary {
  total: number;
  mastered: number;
  due: number;
  fresh: number;
  missed: number;
}

/** Counts per status for the list header. Each scenario counts once. */
export function branchSummary(
  tree: LondonTree,
  progress: ProgressData,
  today: string,
  masteredDays: number,
): BranchSummary {
  const out: BranchSummary = { total: 0, mastered: 0, due: 0, fresh: 0, missed: 0 };
  for (const scenario of branchScenarios(tree)) {
    out.total += 1;
    const status = scenarioStatus(progress, scenario, today, masteredDays);
    if (status === "mastered") out.mastered += 1;
    else if (status === "due") out.due += 1;
    else if (status === "new") out.fresh += 1;
    else if (status === "missed") out.missed += 1;
  }
  return out;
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

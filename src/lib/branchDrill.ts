import { Chess } from "chess.js";
import type { LondonNode, LondonTree } from "./londonContent";
import { correctMove, fenAfterMove, judgeMove } from "./londonTree";
import { LONDON_SPEC, cardIdFor, opponentSide, type OpeningSpec, type OpeningSide } from "./openingSpec";
import { explainPunish } from "./punish";
import type { ProgressData } from "./types";

/**
 * Reply drill: after White's first move the opponent replies, then the learner
 * plays move 2, 3 ... up to a chosen depth. A scenario is one path of tree
 * nodes. When the book ends before the chosen depth, Stockfish takes over.
 * Pure logic, no UI, lazy-only.
 */

/** `nodeId` value that routes the London trainer screen to the reply drill. */
export const BRANCH_ROUTE = "branch";

/** Last move number practised. 0 = play on (book, then the engine) without a limit. */
export const BRANCH_DEPTHS = [3, 4, 5, 6, 8, 0] as const;
export const DEFAULT_BRANCH_DEPTH = 3;
/** Hard stop for play-on so a game cannot run forever. */
export const PLAY_ON_LAST_MOVE = 40;
/** An off-book move within this many centipawns of the engine's best counts as correct. */
export const ENGINE_TOLERANCE_CP = 15;

export function normalizeDepth(value: unknown): number {
  return (BRANCH_DEPTHS as readonly unknown[]).includes(value)
    ? (value as number)
    : DEFAULT_BRANCH_DEPTH;
}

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

export interface BranchScenario {
  /** `node>node>...` (one node = move 2 only). Stable across depths. */
  id: string;
  /** Learner's nodes: nodes[0] is move 2, nodes[1] is move 3 ... */
  nodes: string[];
  /** Black's reply played before each node: replies[0] answers move 1. */
  replies: string[];
  familyId: string | null;
}

export type BranchStatus = "new" | "missed" | "due" | "learning" | "mastered";

/** Opponent games that reached each node, keyed by node id. */
export type OwnCounts = Record<string, number>;

function maxNodesFor(depth: number): number {
  return depth === 0 ? Infinity : Math.max(1, depth - 1);
}

function makeScenario(
  tree: LondonTree,
  nodes: string[],
  replies: string[],
): BranchScenario {
  const first = tree.nodes[nodes[0]];
  return {
    id: nodes.join(">"),
    nodes,
    replies,
    familyId: first?.family ?? first?.families?.[0] ?? null,
  };
}

/** Every book path from the root, `depth` moves deep (3 = moves 2 and 3). */
export function branchScenarios(
  tree: LondonTree,
  depth = DEFAULT_BRANCH_DEPTH,
): BranchScenario[] {
  const root = tree.nodes[tree.root];
  if (!root) return [];
  const limit = maxNodesFor(depth);
  const out: BranchScenario[] = [];
  const seen = new Set<string>();
  const walk = (nodeId: string, nodes: string[], replies: string[]) => {
    const node = tree.nodes[nodeId];
    const next = node.replies.filter(
      (reply) => tree.nodes[reply.child] && !nodes.includes(reply.child),
    );
    if (nodes.length >= limit || next.length === 0) {
      const scenario = makeScenario(tree, nodes, replies);
      if (!seen.has(scenario.id)) {
        seen.add(scenario.id);
        out.push(scenario);
      }
      return;
    }
    for (const reply of next) {
      walk(reply.child, [...nodes, reply.child], [...replies, reply.san]);
    }
  };
  for (const first of root.replies) {
    if (tree.nodes[first.child]) walk(first.child, [first.child], [first.san]);
  }
  return out;
}

/**
 * Rebuilds a scenario from its id at the given depth. A shorter id is extended
 * along the main reply; a longer one is cut.
 */
function linkToChild(
  node: LondonNode,
  childId: string,
): { san: string; child: string } | undefined {
  const main = node.replies.find((reply) => reply.child === childId);
  if (main) return main;
  for (const branch of node.alternateBranches ?? []) {
    const alternate = branch.replies.find((reply) => reply.child === childId);
    if (alternate) return alternate;
  }
  return undefined;
}

export function scenarioById(
  tree: LondonTree,
  id: string,
  depth = DEFAULT_BRANCH_DEPTH,
): BranchScenario | null {
  const root = tree.nodes[tree.root];
  const ids = id.split(">");
  if (!root || ids.some((part) => !tree.nodes[part])) return null;
  const limit = maxNodesFor(depth);
  const first = linkToChild(root, ids[0]);
  if (!first) return null;
  const nodes = [ids[0]];
  const replies = [first.san];
  for (let i = 1; i < ids.length; i += 1) {
    const link = linkToChild(tree.nodes[nodes[i - 1]], ids[i]);
    if (!link) return null;
    nodes.push(ids[i]);
    replies.push(link.san);
  }
  while (nodes.length < limit) {
    const link = tree.nodes[nodes[nodes.length - 1]].replies.find(
      (reply) => tree.nodes[reply.child] && !nodes.includes(reply.child),
    );
    if (!link) break;
    nodes.push(link.child);
    replies.push(link.san);
  }
  return makeScenario(tree, nodes.slice(0, limit), replies.slice(0, limit));
}

export function scenarioNodeIds(scenario: BranchScenario): string[] {
  return scenario.nodes;
}

/** The learner's moves for a scenario as nodes. */
export function scenarioNodes(
  tree: LondonTree,
  scenario: BranchScenario,
): LondonNode[] {
  return scenario.nodes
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
  spec: OpeningSpec = LONDON_SPEC,
): BranchStatus {
  const statuses = scenario.nodes.map((nodeId) => {
    const card = progress.cards?.[cardIdFor(spec, nodeId)];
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
  depth = DEFAULT_BRANCH_DEPTH,
  spec: OpeningSpec = LONDON_SPEC,
): BranchSummary {
  const out: BranchSummary = { total: 0, mastered: 0, due: 0, fresh: 0, missed: 0 };
  for (const scenario of branchScenarios(tree, depth)) {
    out.total += 1;
    const status = scenarioStatus(progress, scenario, today, masteredDays, spec);
    if (status === "mastered") out.mastered += 1;
    else if (status === "due") out.due += 1;
    else if (status === "new") out.fresh += 1;
    else if (status === "missed") out.missed += 1;
  }
  return out;
}

/** True when opponents in your own games have played into this scenario's first reply. */
export function isFromYourGames(scenario: BranchScenario, own?: OwnCounts): boolean {
  return (own?.[scenario.nodes[0]] ?? 0) > 0;
}

function compareOwn(a: BranchScenario, b: BranchScenario, own?: OwnCounts): number {
  const length = Math.max(a.nodes.length, b.nodes.length);
  for (let i = 0; i < length; i += 1) {
    const diff = (own?.[b.nodes[i]] ?? 0) - (own?.[a.nodes[i]] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Practice order. Tiers: 0 your games and new/missed/due, 1 book and
 * new/missed/due, 2 your games still learning, 3 book still learning,
 * 4 mastered. Inside a tier the replies opponents play most come first, then
 * tree order.
 */
export function orderedScenarios(
  tree: LondonTree,
  progress: ProgressData,
  today: string,
  masteredDays: number,
  depth = DEFAULT_BRANCH_DEPTH,
  own?: OwnCounts,
  spec: OpeningSpec = LONDON_SPEC,
): BranchScenario[] {
  const tier = (scenario: BranchScenario): number => {
    const status = scenarioStatus(progress, scenario, today, masteredDays, spec);
    const mine = isFromYourGames(scenario, own);
    if (status === "mastered") return 4;
    if (status === "learning") return mine ? 2 : 3;
    return mine ? 0 : 1;
  };
  return branchScenarios(tree, depth)
    .map((scenario, index) => ({ scenario, index, tier: tier(scenario) }))
    .sort(
      (a, b) =>
        a.tier - b.tier ||
        compareOwn(a.scenario, b.scenario, own) ||
        a.index - b.index,
    )
    .map((entry) => entry.scenario);
}

export interface PickOptions {
  excludeId?: string | null;
  depth?: number;
  own?: OwnCounts;
  /** Scenario ids played this session, oldest first. Drives the variety below. */
  recent?: string[];
  /** The opening being drilled (card ids and the side). Defaults to London. */
  spec?: OpeningSpec;
}

/** Path prefixes of a scenario id (`a`, `a>b`, ...) keyed to the last time each was played. */
function lastSeenByPrefix(recent: string[]): Map<string, number> {
  const seen = new Map<string, number>();
  recent.forEach((id, at) => {
    const parts = id.split(">");
    for (let k = 1; k <= parts.length; k += 1) seen.set(parts.slice(0, k).join(">"), at);
  });
  return seen;
}

/**
 * Next scenario to play. Your opponents' replies and new/missed lines rank
 * first, but the pick spreads across *different* replies: it takes the reply
 * (then the sub-reply, and so on) you have seen least recently, so every reply
 * your opponents use gets a turn before any comes round again. A missed line
 * comes back after the others, not straight away. Mastered lines are last. Never
 * returns the scenario just played unless it is the only one.
 */
export function pickNextScenario(
  tree: LondonTree,
  progress: ProgressData,
  today: string,
  masteredDays: number,
  options: PickOptions = {},
): BranchScenario | null {
  const ordered = orderedScenarios(
    tree,
    progress,
    today,
    masteredDays,
    options.depth ?? DEFAULT_BRANCH_DEPTH,
    options.own,
    options.spec,
  );
  if (ordered.length === 0) return null;
  let pool =
    ordered.length > 1 ? ordered.filter((s) => s.id !== options.excludeId) : ordered;
  const open = pool.filter(
    (s) => scenarioStatus(progress, s, today, masteredDays, options.spec) !== "mastered",
  );
  if (open.length > 0) pool = open;
  const recent = options.recent ?? [];
  if (recent.length === 0 || pool.length <= 1) return pool[0] ?? null;

  // A line already played this session waits until every other line has had its turn.
  const played = new Set(recent);
  const unplayed = pool.filter((s) => !played.has(s.id));
  if (unplayed.length > 0) pool = unplayed;
  if (pool.length <= 1) return pool[0] ?? null;

  const seen = lastSeenByPrefix(recent);
  const exact = new Map(recent.map((id, at) => [id, at]));
  const width = Math.max(...pool.map((s) => s.nodes.length));
  // Least recently seen reply first, then sub-reply, and so on; the line itself last.
  const keyOf = (s: BranchScenario): number[] => [
    ...s.nodes.map((_, k) => seen.get(s.nodes.slice(0, k + 1).join(">")) ?? -1),
    ...Array<number>(width - s.nodes.length).fill(-1),
    exact.get(s.id) ?? -1,
  ];
  let best = pool[0];
  let bestKey = keyOf(best);
  for (const candidate of pool.slice(1)) {
    const key = keyOf(candidate);
    for (let i = 0; i <= width; i += 1) {
      const a = key[i] ?? -1;
      const b = bestKey[i] ?? -1;
      if (a !== b) {
        if (a < b) {
          best = candidate;
          bestKey = key;
        }
        break;
      }
    }
  }
  return best;
}

/* ------------------------------ one run ------------------------------ */

export interface EngineLine {
  uci: string;
  /** White's point of view. */
  score: { type: "cp" | "mate"; value: number };
  /** Principal variation, UCI, starting with `uci`. */
  pv?: string[];
}

/** An opponent move that gave the learner a clear edge. */
export interface Slip {
  /** The opponent's move, UCI. */
  uci: string;
  /** Position before it (opponent to move), or "" when only the position after is known. */
  fenBefore: string;
  /** Position after it, used when the earlier one is unknown (mistakes from your games). */
  fenAfter?: string;
  /** Pre-move hint that never names a move or square. */
  idea: string;
}

/** The practice opponent's move counts as a slip at this win-chance drop (matches the coach's puzzle cut-off). */
export const SLIP_WIN_PCT_LOSS = 12;

function winPct(cp: number): number {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

/**
 * Build a slip when the opponent's move cost them at least SLIP_WIN_PCT_LOSS
 * win chance: `before` is the full-strength search of their position, `after`
 * the search of the position they created. Scores are White's point of view.
 */
export function makeSlip(
  fenBefore: string,
  uci: string,
  before: EngineLine[],
  after: EngineLine[],
  learnerSide: OpeningSide = "white",
): Slip | null {
  if (before.length === 0 || after.length === 0) return null;
  // Scores are White's point of view. A Black opponent's best is the lowest White score;
  // a White opponent (you play Black) wants the highest.
  const sign = opponentSide(learnerSide) === "black" ? -1 : 1;
  const bestForOpponent = sign * lineCp(before[0].score);
  const playedForOpponent = sign * lineCp(after[0].score);
  if (winPct(bestForOpponent) - winPct(playedForOpponent) < SLIP_WIN_PCT_LOSS) return null;
  const best = after[0];
  const facts = explainPunish({
    fenBefore,
    opponentMove: uci,
    line: best.pv && best.pv.length > 0 ? best.pv : [best.uci],
  });
  return { uci, fenBefore, idea: facts.idea };
}

export interface BranchRun {
  scenarioId: string;
  /** Index into the scenario's nodes while the book lasts. */
  step: number;
  fen: string;
  lastMove: BoardMove | null;
  /** think = waiting for the engine's candidate moves. */
  phase: "move" | "miss" | "reply" | "think" | "done";
  missPlayed: string | null;
  hinted: boolean;
  /** The current node has already been graded (first attempt or hint). */
  graded: boolean;
  /** Chosen depth (0 = play on). */
  depth: number;
  /** Number of the move the learner is playing now (2 = first practised). */
  moveNo: number;
  /** Past the book: the engine replies and grades. */
  engine: boolean;
  lines: EngineLine[] | null;
  engineError?: boolean;
  /** Set while the learner is facing an opponent slip. */
  slip?: Slip | null;
  /** What the learner's punishing move did, kept on screen after the move. */
  punish?: string[] | null;
}

export function startRun(
  tree: LondonTree,
  scenario: BranchScenario,
  depth = DEFAULT_BRANCH_DEPTH,
): BranchRun {
  const node = tree.nodes[scenario.nodes[0]];
  return {
    scenarioId: scenario.id,
    step: 0,
    fen: node.fen,
    lastMove: lastMoveOfPath(node.path),
    phase: "move",
    missPlayed: null,
    hinted: false,
    graded: false,
    depth,
    moveNo: 2,
    engine: false,
    lines: null,
  };
}

/** The book node being played, or null once the engine has taken over. */
export function runNode(
  tree: LondonTree,
  scenario: BranchScenario,
  run: BranchRun,
): LondonNode | null {
  if (run.engine) return null;
  const id = scenario.nodes[Math.min(run.step, scenario.nodes.length - 1)];
  return tree.nodes[id] ?? null;
}

export interface RunAttempt {
  outcome: "correct" | "wrong" | "ignored";
  run: BranchRun;
  /** First graded result for this book node, or null (engine moves are never graded). */
  grade: boolean | null;
}

/** Score as centipawns for comparisons; a mate counts as a huge advantage. */
export function lineCp(score: EngineLine["score"]): number {
  if (score.type === "cp") return score.value;
  const sign = score.value >= 0 ? 1 : -1;
  return sign * (10000 - Math.min(Math.abs(score.value), 100));
}

/** Correct when the move is among the engine's lines and within the tolerance of the best. */
export function engineJudge(
  lines: EngineLine[],
  uci: string,
  toleranceCp = ENGINE_TOLERANCE_CP,
  learnerSide: OpeningSide = "white",
): boolean {
  if (lines.length === 0) return false;
  if (lines[0].uci === uci) return true;
  const hit = lines.find((line) => line.uci === uci);
  // Scores are White's point of view: a Black learner's loss is the rise in the White score.
  const sign = learnerSide === "white" ? 1 : -1;
  return Boolean(
    hit && sign * (lineCp(lines[0].score) - lineCp(hit.score)) <= toleranceCp,
  );
}

function applyUci(
  fen: string,
  uci: string,
): { fen: string; move: BoardMove } | null {
  try {
    const chess = new Chess(fen);
    const move = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      ...(uci.length > 4 ? { promotion: uci.slice(4) } : {}),
    });
    return { fen: chess.fen(), move: { from: move.from, to: move.to, san: move.san } };
  } catch {
    return null;
  }
}

function attemptUci(fen: string, from: string, to: string): string | null {
  try {
    const chess = new Chess(fen);
    const piece = chess.get(from as never) as { type: string } | undefined;
    if (!piece) return null;
    const promotes = piece.type === "p" && (to.endsWith("8") || to.endsWith("1"));
    const move = chess.move({ from, to, ...(promotes ? { promotion: "q" } : {}) });
    return `${move.from}${move.to}${move.promotion ?? ""}`;
  } catch {
    return null;
  }
}

function playsOn(run: BranchRun, fen: string): boolean {
  const next = run.moveNo + 1;
  if (run.depth === 0 ? next > PLAY_ON_LAST_MOVE : next > run.depth) return false;
  try {
    return !new Chess(fen).isGameOver();
  } catch {
    return false;
  }
}

/**
 * Applies a new depth to the run in progress. A run still being played just takes
 * the new limit. A run that already ended at the old limit carries on: the
 * opponent plays the next book reply, or the engine takes over when the book is
 * out. Lowering the depth never cuts below where the learner already is.
 */
export function runWithDepth(tree: LondonTree, run: BranchRun, depth: number): BranchRun {
  if (run.depth === depth) return run;
  const base: BranchRun = { ...run, depth };
  const scenario = scenarioById(tree, run.scenarioId, depth);
  if (!run.engine && scenario && run.step >= scenario.nodes.length) return run;
  if (run.phase !== "done" || run.engineError) return base;
  if (!run.engine && scenario && run.step + 1 < scenario.nodes.length) {
    // More book to play: undo the move-number step taken when the run ended.
    return { ...base, phase: "reply", engine: false, moveNo: run.moveNo - 1, lines: null };
  }
  // `moveNo` was already advanced when the run ended; the check uses the move just played.
  if (playsOn({ ...base, moveNo: run.moveNo - 1 }, run.fen)) {
    return { ...base, phase: "reply", engine: true, lines: null, punish: null };
  }
  return base;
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
  if (run.engine) return engineAttempt(run, from, to);
  const node = runNode(tree, scenario, run);
  if (!node) return { outcome: "ignored", run, grade: null };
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
  // Another move the Lichess lines make here is correct too. When the lines carry on with it,
  // follow its own subtree; otherwise the book (or chosen depth) ends here.
  const playedSan = result.alternative && result.san ? result.san : node.correct;
  const fen = fenAfterMove(node.fen, playedSan);
  const lastMove = result.uci
    ? { from: result.uci.slice(0, 2), to: result.uci.slice(2, 4), san: playedSan }
    : null;
  let alternateScenarioId: string | null = null;
  if (result.alternative && result.san) {
    const prefix = scenario.nodes.slice(0, run.step + 1);
    if (prefix.length + 1 <= maxNodesFor(run.depth)) {
      const branch = (node.alternateBranches ?? []).find(
        (item) => item.san === result.san,
      );
      const reply = branch?.replies.find(
        (item) => tree.nodes[item.child] && !prefix.includes(item.child),
      );
      if (reply) alternateScenarioId = [...prefix, reply.child].join(">");
    }
  }
  const hasBook =
    alternateScenarioId !== null ||
    (!result.alternative && run.step + 1 < scenario.nodes.length);
  const moveNo = hasBook ? run.moveNo : run.moveNo + 1;
  const goesOn = !hasBook && playsOn(run, fen);
  return {
    outcome: "correct",
    run: {
      ...run,
      scenarioId: alternateScenarioId ?? run.scenarioId,
      fen,
      lastMove,
      phase: hasBook || goesOn ? "reply" : "done",
      engine: goesOn,
      moveNo,
      lines: null,
      missPlayed: null,
      graded: true,
    },
    grade: run.graded ? null : true,
  };
}

function engineAttempt(run: BranchRun, from: string, to: string): RunAttempt {
  const uci = attemptUci(run.fen, from, to);
  if (!uci || !run.lines) return { outcome: "ignored", run, grade: null };
  const learnerSide: OpeningSide = run.fen.split(" ")[1] === "b" ? "black" : "white";
  if (!engineJudge(run.lines, uci, ENGINE_TOLERANCE_CP, learnerSide)) {
    const played = applyUci(run.fen, uci);
    return {
      outcome: "wrong",
      run: { ...run, phase: "miss", missPlayed: played?.move.san ?? "not this move" },
      grade: null,
    };
  }
  const played = applyUci(run.fen, uci);
  if (!played) return { outcome: "ignored", run, grade: null };
  const goesOn = playsOn(run, played.fen);
  let punish: string[] | null = null;
  if (run.slip) {
    const entry = run.lines.find((line) => line.uci === uci);
    punish = explainPunish({
      fenBefore: run.slip.fenBefore || undefined,
      fenAfter: run.slip.fenAfter,
      opponentMove: run.slip.uci,
      line: entry?.pv && entry.pv.length > 0 ? entry.pv : [uci],
    }).after;
  }
  return {
    outcome: "correct",
    run: {
      ...run,
      fen: played.fen,
      lastMove: played.move,
      phase: goesOn ? "reply" : "done",
      moveNo: run.moveNo + 1,
      lines: null,
      missPlayed: null,
      slip: null,
      punish: punish && punish.length > 0 ? punish : null,
    },
    grade: null,
  };
}

/** Hint counts as a failed first attempt (book nodes) and shows the taught move. */
export function runHint(run: BranchRun): { run: BranchRun; grade: boolean | null } {
  if (run.phase !== "move") return { run, grade: null };
  return {
    run: { ...run, hinted: true, graded: true },
    grade: run.engine || run.graded ? null : false,
  };
}

/** The move to show as a hint or after a miss: the taught move, or the engine's top line. */
export function runGuide(
  tree: LondonTree,
  scenario: BranchScenario,
  run: BranchRun,
): BoardMove | null {
  const node = runNode(tree, scenario, run);
  if (node) {
    const move = correctMove(node);
    return { from: move.from, to: move.to, san: move.san };
  }
  const best = run.lines?.[0];
  if (!best) return null;
  return applyUci(run.fen, best.uci)?.move ?? null;
}

/** Book reply: plays Black's next tree reply and starts the next book move. */
export function runReply(
  tree: LondonTree,
  scenario: BranchScenario,
  run: BranchRun,
): BranchRun {
  const nextStep = run.step + 1;
  if (run.phase !== "reply" || run.engine || nextStep >= scenario.nodes.length) {
    return run;
  }
  const next = tree.nodes[scenario.nodes[nextStep]];
  let lastMove: BoardMove | null = null;
  try {
    const chess = new Chess(run.fen);
    const move = chess.move(scenario.replies[nextStep]);
    lastMove = { from: move.from, to: move.to, san: move.san };
  } catch {
    lastMove = null;
  }
  return {
    ...run,
    step: nextStep,
    fen: next.fen,
    lastMove,
    phase: "move",
    moveNo: run.moveNo + 1,
    missPlayed: null,
    hinted: false,
    graded: false,
    lines: null,
  };
}

/** Engine reply applied to the board; the engine then analyses for the learner's move. */
export function runEngineReply(run: BranchRun, uci: string): BranchRun {
  const played = applyUci(run.fen, uci);
  if (!played) return { ...run, phase: "done" };
  let over = false;
  try {
    over = new Chess(played.fen).isGameOver();
  } catch {
    over = true;
  }
  return {
    ...run,
    fen: played.fen,
    lastMove: played.move,
    phase: over ? "done" : "think",
    hinted: false,
    lines: null,
  };
}

export function runEngineLines(
  run: BranchRun,
  lines: EngineLine[],
  slip: Slip | null = null,
): BranchRun {
  if (lines.length === 0) return { ...run, phase: "done", engineError: true };
  return {
    ...run,
    phase: "move",
    lines,
    hinted: false,
    missPlayed: null,
    slip,
    punish: null,
  };
}

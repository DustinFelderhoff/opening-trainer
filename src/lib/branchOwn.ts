import { Chess } from "chess.js";
import type { CoachPack } from "./coachPack";
import type { LondonTree } from "./londonContent";
import type { OwnCounts } from "./branchDrill";
import { LONDON_SPEC, type OpeningSide, type OpeningSpec } from "./openingSpec";

/** A White game as the SAN moves of both sides in order. */
export interface OwnGame {
  moves: string[];
}

const boardKey = (fen: string) => fen.split(" ").slice(0, 3).join(" ");

/** White games from the stored coach pack that carry per-move data. */
export function gamesFromPack(
  pack: CoachPack | null | undefined,
  side: OpeningSide = "white",
): OwnGame[] {
  const games: OwnGame[] = [];
  for (const game of pack?.games ?? []) {
    const moves = game.review?.moves;
    if (game.userColor === side && Array.isArray(moves) && moves.length > 0) {
      games.push({ moves: moves.map((move) => move.san) });
    }
  }
  return games;
}

/**
 * How many of your games reached each tree position (White to move, after
 * Black's reply). Matched by position, so move-order changes still count.
 * Counts only; nothing identifying is kept.
 */
export function ownNodeCounts(
  tree: LondonTree,
  games: OwnGame[],
  side: OpeningSide = "white",
): OwnCounts {
  const learnerTurn = side === "white" ? "w" : "b";
  const byBoard = new Map<string, string[]>();
  for (const node of Object.values(tree.nodes)) {
    const key = boardKey(node.fen);
    byBoard.set(key, [...(byBoard.get(key) ?? []), node.id]);
  }
  const counts: OwnCounts = {};
  for (const game of games) {
    const reached = new Set<string>();
    try {
      const chess = new Chess();
      for (const san of game.moves) {
        chess.move(san);
        if (chess.turn() !== learnerTurn) continue;
        for (const id of byBoard.get(boardKey(chess.fen())) ?? []) reached.add(id);
      }
    } catch {
      // A game that cannot be replayed contributes what it reached so far.
    }
    for (const id of reached) counts[id] = (counts[id] ?? 0) + 1;
  }
  return counts;
}

/** Small baked sample (first replies only) used until your own games are available. */
export function firstReplyFallback(tree: LondonTree): OwnCounts {
  const own = (tree.teachingOrder as { ownGames?: { firstReplyCounts?: Record<string, number> } })
    .ownGames?.firstReplyCounts;
  const counts: OwnCounts = {};
  const root = tree.nodes[tree.root];
  for (const [san, count] of Object.entries(own ?? {})) {
    const reply = root?.replies.find((item) => item.san === san);
    if (reply && typeof count === "number" && count > 0) counts[reply.child] = count;
  }
  return counts;
}

/** Counts from the stored games when they carry moves, otherwise the baked sample. */
export async function loadOwnCounts(
  tree: LondonTree,
  spec: OpeningSpec = LONDON_SPEC,
): Promise<OwnCounts> {
  try {
    const { loadStoredCoachPack } = await import("./coachHistory");
    const games = gamesFromPack(await loadStoredCoachPack(), spec.side);
    if (games.length > 0) {
      const counts = ownNodeCounts(tree, games, spec.side);
      if (Object.values(counts).some((count) => count > 0)) return counts;
    }
  } catch {
    // Offline or storage trouble: use the sample.
  }
  return firstReplyFallback(tree);
}

import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import type { PuzzleRecord } from "./codec";
import {
  advancePuzzleReply,
  attemptPuzzleMove,
  createPuzzleState,
  failureAttempts,
  getPuzzleExpectedHint,
  isFirstTryPuzzle,
  isPuzzleUserTurn,
  puzzleAttemptCount,
  puzzlePanelState,
  puzzleSolverColor,
  retryPuzzleMove,
  revealPuzzleSolution,
} from "./puzzle";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function fenAfter(plies: string[]): string {
  const chess = new Chess(START_FEN);
  for (const uci of plies) {
    chess.move({
      from: uci.slice(0, 2) as never,
      to: uci.slice(2, 4) as never,
      ...(uci.length > 4 ? { promotion: uci[4] } : {}),
    });
  }
  return chess.fen();
}

function synthetic(id: string, moves: string[]): PuzzleRecord {
  return {
    id,
    fen: START_FEN,
    moves,
    rating: 1000,
    band: "1000-1199",
    focus: "middlegame-tactics",
    themes: [],
  };
}

const LINE: PuzzleRecord = {
  id: "li-test",
  fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
  moves: ["e2e4", "e7e5", "g1f3"],
  rating: 1000,
  band: "1000-1199",
  focus: "london",
  themes: ["opening"],
};

const MATE_IN_ONE: PuzzleRecord = {
  id: "li-mate",
  fen: "7k/8/5KQ1/8/8/8/8/R7 w - - 0 1",
  moves: ["g6g7"],
  rating: 1200,
  band: "1200-1399",
  focus: "middlegame-tactics",
  themes: ["mate", "mateIn1"],
};

describe("puzzle solver", () => {
  it("ignores illegal moves without failure and advances the reply one ply at a time", () => {
    let state = createPuzzleState(LINE);
    expect(puzzleSolverColor(LINE.fen)).toBe("white");
    const illegal = attemptPuzzleMove(LINE, state, "e2", "e5");
    expect(illegal.outcome).toBe("illegal");
    expect(illegal.failedNow).toBe(false);
    expect(illegal.state).toBe(state);
    expect(illegal.message).toMatch(/isn't legal/i);

    const first = attemptPuzzleMove(LINE, state, "e2", "e4");
    expect(first.outcome).toBe("correct");
    expect(first.state.nextMoveIndex).toBe(1);
    expect(first.state.fen).toBe(fenAfter(["e2e4"]));
    expect(isPuzzleUserTurn(first.state)).toBe(false);
    expect(attemptPuzzleMove(LINE, first.state, "g1", "f3").outcome).toBe(
      "ignored",
    );
    expect(getPuzzleExpectedHint(LINE, first.state)).toBeNull();
    state = advancePuzzleReply(LINE, first.state);
    expect(state.nextMoveIndex).toBe(2);
    expect(state.fen).toBe(fenAfter(["e2e4", "e7e5"]));
    expect(advancePuzzleReply(LINE, state)).toBe(state);
    const solved = attemptPuzzleMove(LINE, state, "g1", "f3");
    expect(solved.outcome).toBe("solved");
    expect(solved.state.solved).toBe(true);
    expect(solved.state.failed).toBe(false);
    expect(isFirstTryPuzzle(solved.state)).toBe(true);
  });

  it("records the first legal wrong move immediately with a hint and keeps retry available", () => {
    let state = createPuzzleState(LINE);
    const wrong = attemptPuzzleMove(LINE, state, "d2", "d4");
    expect(wrong.outcome).toBe("wrong");
    expect(wrong.failedNow).toBe(true);
    expect(wrong.state.failed).toBe(true);
    expect(wrong.state.wrongMoves).toBe(1);
    expect(wrong.state.fen).toBe(LINE.fen);
    expect(wrong.state.hint).toMatchObject({ from: "e2", to: "e4", san: "e4" });
    expect(failureAttempts(wrong.state, false)).toBe(2);
    state = wrong.state;

    const wrongAgain = attemptPuzzleMove(LINE, state, "d2", "d4");
    expect(wrongAgain.failedNow).toBe(false);
    expect(wrongAgain.state.wrongMoves).toBe(2);

    const retried = retryPuzzleMove(state);
    expect(retried.hint).toBeNull();
    expect(retried.failed).toBe(true);

    const good = attemptPuzzleMove(LINE, retried, "e2", "e4");
    expect(good.outcome).toBe("correct");
    const afterReply = advancePuzzleReply(LINE, good.state);
    const done = attemptPuzzleMove(LINE, afterReply, "g1", "f3");
    expect(done.state.solved).toBe(true);
    expect(isFirstTryPuzzle(done.state)).toBe(false);
    expect(puzzleAttemptCount(done.state)).toBe(2);
  });

  it("accepts any legal checkmating move when the expected move is mate in one", () => {
    const state = createPuzzleState(MATE_IN_ONE);
    const alt = attemptPuzzleMove(MATE_IN_ONE, state, "a1", "a8");
    expect(alt.outcome).toBe("solved");
    expect(alt.state.solved).toBe(true);
    expect(alt.state.failed).toBe(false);
    expect(getPuzzleExpectedHint(MATE_IN_ONE, state)).toMatchObject({
      from: "g6",
      to: "g7",
      san: "Qg7#",
    });
  });

  it("show solution auto-plays remaining moves and marks failed immediately once", () => {
    const fresh = createPuzzleState(LINE);
    const reveal = revealPuzzleSolution(LINE, fresh);
    expect(reveal.failedNow).toBe(true);
    expect(reveal.state.revealed).toBe(true);
    expect(reveal.state.solved).toBe(false);
    expect(reveal.state.failed).toBe(true);
    expect(failureAttempts(reveal.state, true)).toBe(2);
    expect(reveal.state.fen).toContain("5N2");

    const again = revealPuzzleSolution(LINE, reveal.state);
    expect(again.failedNow).toBe(false);
    expect(again.outcome).toBe("ignored");

    // Reveal after a wrong move does not log a second failure.
    const wrong = attemptPuzzleMove(LINE, fresh, "d2", "d4");
    const afterWrong = revealPuzzleSolution(LINE, wrong.state);
    expect(afterWrong.failedNow).toBe(false);
    expect(afterWrong.state.revealed).toBe(true);
  });

  it("reveal skips malformed solution moves instead of stopping the loop", () => {
    const puzzle = synthetic("bad-solution", ["e2e4", "not-a-move", "e7e5"]);
    const reveal = revealPuzzleSolution(puzzle, createPuzzleState(puzzle));
    expect(reveal.state.nextMoveIndex).toBe(3);
    expect(reveal.state.fen).toBe(fenAfter(["e2e4", "e7e5"]));
    expect(reveal.state.revealed).toBe(true);
  });

  it("skips an unplayable stored reply mid-line so the next user move stays playable", () => {
    const puzzle = synthetic("bad-reply", ["e2e4", "a1a8", "g1f3"]);
    const afterMove = attemptPuzzleMove(
      puzzle,
      createPuzzleState(puzzle),
      "e2",
      "e4",
    ).state;
    expect(afterMove.nextMoveIndex).toBe(1);
    const afterReply = advancePuzzleReply(puzzle, afterMove);
    expect(afterReply).not.toBe(afterMove);
    expect(afterReply.nextMoveIndex).toBe(2);
    expect(afterReply.fen).toBe(fenAfter(["e2e4"]));
    expect(afterReply.solved).toBe(false);
    expect(isPuzzleUserTurn(afterReply)).toBe(true);
    expect(afterReply.message).toBe("Correct — keep going.");
    // The turn is not stranded: reveal still completes the attempted puzzle.
    const revealed = revealPuzzleSolution(puzzle, afterReply);
    expect(revealed.state.revealed).toBe(true);
    expect(revealed.state.nextMoveIndex).toBe(3);
  });

  it("finishes the line when the last stored reply is unplayable instead of stranding the turn", () => {
    const puzzle = synthetic("bad-final-reply", ["e2e4", "not-a-move"]);
    const afterMove = attemptPuzzleMove(
      puzzle,
      createPuzzleState(puzzle),
      "e2",
      "e4",
    ).state;
    const afterReply = advancePuzzleReply(puzzle, afterMove);
    expect(afterReply).not.toBe(afterMove);
    expect(afterReply.solved).toBe(true);
    expect(afterReply.nextMoveIndex).toBe(2);
    expect(afterReply.fen).toBe(fenAfter(["e2e4"]));
    expect(afterReply.message).toBe("Solved!");
  });

  it("completes the line when a divergent mating move makes the stored reply illegal", () => {
    const puzzle: PuzzleRecord = {
      ...MATE_IN_ONE,
      id: "li-mate-alt-reply",
      moves: ["g6g7", "h8g7"],
    };
    const alt = attemptPuzzleMove(
      puzzle,
      createPuzzleState(puzzle),
      "a1",
      "a8",
    );
    expect(alt.outcome).toBe("correct");
    expect(alt.state.nextMoveIndex).toBe(1);
    const afterReply = advancePuzzleReply(puzzle, alt.state);
    expect(afterReply).not.toBe(alt.state);
    expect(afterReply.solved).toBe(true);
    expect(afterReply.nextMoveIndex).toBe(2);
    expect(afterReply.fen).toBe(alt.state.fen);
  });
});

describe("multi-move puzzle ply sequence", () => {
  function playExact(puzzle: PuzzleRecord) {
    let state = createPuzzleState(puzzle);
    const fens: string[] = [];
    const outcomes: string[] = [];
    for (let i = 0; i < puzzle.moves.length; i += 1) {
      const uci = puzzle.moves[i];
      const expectedFen = fenAfter(puzzle.moves.slice(0, i + 1));
      if (i % 2 === 0) {
        const result = attemptPuzzleMove(
          puzzle,
          state,
          uci.slice(0, 2),
          uci.slice(2, 4),
        );
        outcomes.push(result.outcome);
        state = result.state;
      } else {
        const next = advancePuzzleReply(puzzle, state);
        expect(next).not.toBe(state);
        state = next;
      }
      expect(state.nextMoveIndex).toBe(i + 1);
      expect(state.fen).toBe(expectedFen);
      fens.push(state.fen);
    }
    return { state, fens, outcomes };
  }

  it("2 user moves: plays user ply, reply ply, user ply, reply ply without skipping", () => {
    const puzzle = synthetic("p2", ["e2e4", "e7e5", "g1f3", "b8c6"]);
    const { state, fens, outcomes } = playExact(puzzle);
    expect(outcomes).toEqual(["correct", "correct"]);
    expect(fens).toEqual([
      fenAfter(["e2e4"]),
      fenAfter(["e2e4", "e7e5"]),
      fenAfter(["e2e4", "e7e5", "g1f3"]),
      fenAfter(["e2e4", "e7e5", "g1f3", "b8c6"]),
    ]);
    expect(state.nextMoveIndex).toBe(4);
    expect(state.solved).toBe(true);
  });

  it("3 user moves: solves on the final user move with no leftover ply", () => {
    const puzzle = synthetic("p3", [
      "e2e4",
      "e7e5",
      "g1f3",
      "b8c6",
      "f1b5",
    ]);
    const { state, fens, outcomes } = playExact(puzzle);
    expect(outcomes).toEqual(["correct", "correct", "solved"]);
    expect(fens).toHaveLength(5);
    expect(fens[4]).toBe(
      fenAfter(["e2e4", "e7e5", "g1f3", "b8c6", "f1b5"]),
    );
    expect(state.nextMoveIndex).toBe(5);
    expect(state.solved).toBe(true);
  });

  it("4 user moves: keeps exactly one ply per state transition until the line ends", () => {
    const puzzle = synthetic("p4", [
      "e2e4",
      "e7e5",
      "g1f3",
      "b8c6",
      "f1b5",
      "a7a6",
      "b5a4",
      "g8f6",
    ]);
    const { state, fens, outcomes } = playExact(puzzle);
    expect(outcomes).toEqual(["correct", "correct", "correct", "correct"]);
    expect(fens).toHaveLength(8);
    for (let i = 0; i < fens.length; i += 1) {
      expect(fens[i]).toBe(fenAfter(puzzle.moves.slice(0, i + 1)));
    }
    expect(state.nextMoveIndex).toBe(8);
    expect(state.solved).toBe(true);
  });
});

describe("puzzlePanelState Retry recovery", () => {
  it("shows Retry while the local failure is visible", () => {
    expect(puzzlePanelState({ showFailure: true, terminal: false })).toEqual({
      activeFailed: true,
      showRetry: true,
      showHint: false,
    });
  });

  it("returns to the neutral box after Retry while grading stays failed", () => {
    const state = attemptPuzzleMove(LINE, createPuzzleState(LINE), "d2", "d4").state;
    expect(state.failed).toBe(true);
    const afterRetry = retryPuzzleMove(state);
    expect(afterRetry.failed).toBe(true);
    expect(puzzlePanelState({ showFailure: false, terminal: false })).toEqual({
      activeFailed: false,
      showRetry: false,
      showHint: true,
    });
    expect(afterRetry.message).toBe("Your turn — play the best move.");
  });

  it("reports no panel actions once terminal", () => {
    expect(puzzlePanelState({ showFailure: true, terminal: true })).toEqual({
      activeFailed: false,
      showRetry: false,
      showHint: false,
    });
    expect(puzzlePanelState({ showFailure: false, terminal: true })).toEqual({
      activeFailed: false,
      showRetry: false,
      showHint: false,
    });
  });
});

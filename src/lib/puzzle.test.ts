import { describe, expect, it } from "vitest";
import type { PuzzleRecord } from "./codec";
import {
  attemptPuzzleMove,
  createPuzzleState,
  failureAttempts,
  getPuzzleExpectedHint,
  isFirstTryPuzzle,
  puzzleAttemptCount,
  puzzlePanelState,
  puzzleSolverColor,
  retryPuzzleMove,
  revealPuzzleSolution,
} from "./puzzle";

const LINE: PuzzleRecord = {
  id: "li-test",
  fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
  moves: ["e2e4", "e7e5", "g1f3"],
  rating: 1000,
  band: "1000-1199",
  focus: "london",
  themes: ["opening"],
  openingTags: [],
  popularity: 0,
  nbPlays: 0,
};

const MATE_IN_ONE: PuzzleRecord = {
  id: "li-mate",
  fen: "7k/8/5KQ1/8/8/8/8/R7 w - - 0 1",
  moves: ["g6g7"],
  rating: 1200,
  band: "1200-1399",
  focus: "middlegame-tactics",
  themes: ["mate", "mateIn1"],
  openingTags: [],
  popularity: 0,
  nbPlays: 0,
};

describe("puzzle solver", () => {
  it("ignores illegal moves without failure and auto-plays opponent replies", () => {
    let state = createPuzzleState(LINE);
    expect(puzzleSolverColor(LINE.fen)).toBe("white");
    const illegal = attemptPuzzleMove(LINE, state, "e2", "e5");
    expect(illegal.outcome).toBe("illegal");
    expect(illegal.failedNow).toBe(false);
    expect(illegal.state).toBe(state);
    expect(illegal.message).toMatch(/isn't legal/i);

    const first = attemptPuzzleMove(LINE, state, "e2", "e4");
    expect(first.outcome).toBe("correct");
    expect(first.state.nextMoveIndex).toBe(2);
    expect(first.state.fen).toContain("4p3");
    state = first.state;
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
    const done = attemptPuzzleMove(LINE, good.state, "g1", "f3");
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

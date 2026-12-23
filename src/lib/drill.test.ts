import { describe, expect, it } from "vitest";
import {
  createDrill,
  currentFen,
  expectedMove,
  expectedSan,
  isOwnPieceAt,
  isUserTurn,
  playUserMove,
  retryMissedMove,
  userMoveProgress,
} from "./drill";
import type { OpeningLine } from "./types";

const LONDON: OpeningLine = {
  id: "test-london",
  name: "London System",
  eco: "D02",
  color: "white",
  moves: ["d4", "d5", "Bf4", "Nf6", "Nf3", "e6", "e3"],
};

const CARO_KANN: OpeningLine = {
  id: "test-caro-kann",
  name: "Caro-Kann Defense",
  eco: "B10",
  color: "black",
  moves: ["e4", "c6", "d4", "d5"],
};

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

describe("drill setup", () => {
  it("lets White move first and auto-plays nothing at the start", () => {
    const state = createDrill(LONDON);
    expect(state.cursor).toBe(0);
    expect(state.complete).toBe(false);
    expect(state.mistakes).toBe(0);
    expect(state.lastOpponentMove).toBeNull();
    expect(isUserTurn(state)).toBe(true);
    expect(expectedSan(state)).toBe("d4");
    expect(expectedMove(state)).toEqual({ san: "d4", from: "d2", to: "d4" });
    expect(currentFen(state)).toBe(START_FEN);
    expect(userMoveProgress(state)).toEqual({ played: 0, total: 4 });
  });

  it("auto-plays White's opening move when the user plays Black", () => {
    const state = createDrill(CARO_KANN);
    expect(state.cursor).toBe(1);
    expect(state.complete).toBe(false);
    expect(state.lastOpponentMove).toBe("e4");
    expect(isUserTurn(state)).toBe(true);
    expect(expectedSan(state)).toBe("c6");
    expect(expectedMove(state)).toEqual({ san: "c6", from: "c7", to: "c6" });
    expect(currentFen(state)).toContain("4P3");
    expect(userMoveProgress(state)).toEqual({ played: 0, total: 2 });
  });

  it("memoises the expected move per position and cursor", () => {
    const state = createDrill(LONDON);
    const first = expectedMove(state);
    expect(expectedMove(state)).toBe(first);
    expect(expectedMove({ ...state })).toBe(first);
    const nextTurn = { ...state, cursor: 2, lastOpponentMove: "d5" };
    const second = expectedMove(nextTurn);
    expect(second).toEqual({ san: "Bf4", from: "c1", to: "f4" });
    expect(expectedMove(nextTurn)).toBe(second);
  });

  it("recognises the user's own pieces in the current position", () => {
    const white = createDrill(LONDON);
    expect(isOwnPieceAt(white, "d2")).toBe(true);
    expect(isOwnPieceAt(white, "d7")).toBe(false);
    expect(isOwnPieceAt(white, "e4")).toBe(false);

    const black = createDrill(CARO_KANN);
    expect(isOwnPieceAt(black, "c7")).toBe(true);
    expect(isOwnPieceAt(black, "e4")).toBe(false);
  });
});

describe("drill validation for White", () => {
  it("rejects a legal but different move, marks a mistake and leaves the cursor", () => {
    const state = createDrill(LONDON);
    const result = playUserMove(state, { from: "e2", to: "e4" });

    expect(result.correct).toBe(false);
    expect(result.expectedSan).toBe("d4");
    expect(result.userMove).toBe("e4");
    expect(result.opponentMove).toBeNull();
    expect(result.lineComplete).toBe(false);
    expect(result.passed).toBe(false);
    expect(result.state.cursor).toBe(0);
    expect(result.state.mistakes).toBe(1);
    expect(isUserTurn(result.state)).toBe(true);
    expect(state.mistakes).toBe(0);
  });

  it("does not count an illegal move as a mistake and leaves the state unchanged", () => {
    const state = createDrill(LONDON);
    const result = playUserMove(state, { from: "e2", to: "e5" });
    expect(result.correct).toBe(false);
    expect(result.illegal).toBe(true);
    expect(result.expectedSan).toBe("d4");
    expect(result.userMove).toBeNull();
    expect(result.state.mistakes).toBe(0);
    expect(result.state.cursor).toBe(0);
    expect(result.state).toBe(state);

    // The line can still be passed cleanly after an illegal attempt.
    let next = playUserMove(result.state, { from: "d2", to: "d4" }).state;
    next = playUserMove(next, { from: "c1", to: "f4" }).state;
    next = playUserMove(next, { from: "g1", to: "f3" }).state;
    const last = playUserMove(next, { from: "e2", to: "e3" });
    expect(last.lineComplete).toBe(true);
    expect(last.passed).toBe(true);
    expect(last.state.mistakes).toBe(0);
  });

  it("treats an illegal SAN string as a non-mistake and does not mutate state", () => {
    const state = createDrill(LONDON);
    const result = playUserMove(state, "Qh5");
    expect(result.correct).toBe(false);
    expect(result.illegal).toBe(true);
    expect(result.state.mistakes).toBe(0);
    expect(result.state).toBe(state);
  });

  it("accepts SAN strings as move input", () => {
    const state = createDrill(LONDON);
    expect(playUserMove(state, "e4").correct).toBe(false);
    const correct = playUserMove(state, "d4");
    expect(correct.correct).toBe(true);
    expect(correct.state.cursor).toBe(2);
  });

  it("plays the opponent reply automatically after a correct move", () => {
    const state = createDrill(LONDON);
    const result = playUserMove(state, { from: "d2", to: "d4" });

    expect(result.correct).toBe(true);
    expect(result.expectedSan).toBe("d4");
    expect(result.userMove).toBe("d4");
    expect(result.opponentMove).toBe("d5");
    expect(result.state.cursor).toBe(2);
    expect(result.state.lastOpponentMove).toBe("d5");
    expect(result.state.mistakes).toBe(0);
    expect(result.lineComplete).toBe(false);
    expect(expectedSan(result.state)).toBe("Bf4");
    expect(currentFen(result.state)).toContain("3P4");
    expect(userMoveProgress(result.state)).toEqual({ played: 1, total: 4 });
  });

  it("completes the line after the user's last move and grades a clean run as passed", () => {
    let state = createDrill(LONDON);
    const moves = [
      { from: "d2", to: "d4" },
      { from: "c1", to: "f4" },
      { from: "g1", to: "f3" },
      { from: "e2", to: "e3" },
    ];
    let last = playUserMove(state, moves[0]);
    state = last.state;
    expect(last.opponentMove).toBe("d5");

    last = playUserMove(state, moves[1]);
    state = last.state;
    expect(last.opponentMove).toBe("Nf6");

    last = playUserMove(state, moves[2]);
    state = last.state;
    expect(last.opponentMove).toBe("e6");

    last = playUserMove(state, moves[3]);
    expect(last.correct).toBe(true);
    expect(last.opponentMove).toBeNull();
    expect(last.lineComplete).toBe(true);
    expect(last.passed).toBe(true);
    expect(last.state.complete).toBe(true);
    expect(last.state.cursor).toBe(7);
    expect(expectedSan(last.state)).toBeNull();
    expect(isUserTurn(last.state)).toBe(false);
    expect(userMoveProgress(last.state)).toEqual({ played: 4, total: 4 });
  });

  it("fails the line if any earlier attempt was wrong", () => {
    let state = createDrill(LONDON);
    state = playUserMove(state, { from: "e2", to: "e4" }).state; // wrong
    state = playUserMove(state, { from: "d2", to: "d4" }).state;
    state = playUserMove(state, { from: "c1", to: "f4" }).state;
    state = playUserMove(state, { from: "g1", to: "f3" }).state;
    const last = playUserMove(state, { from: "e2", to: "e3" });

    expect(last.correct).toBe(true);
    expect(last.lineComplete).toBe(true);
    expect(last.passed).toBe(false);
    expect(last.state.mistakes).toBe(1);
  });
});

describe("retryMissedMove", () => {
  it("does not add another mistake for a legal wrong retry", () => {
    const state = createDrill(LONDON);
    const first = playUserMove(state, { from: "e2", to: "e4" });
    expect(first.state.mistakes).toBe(1);
    const retry = retryMissedMove(first.state, { from: "c2", to: "c4" });
    expect(retry.correct).toBe(false);
    expect(retry.illegal).toBe(false);
    expect(retry.expectedSan).toBe("d4");
    expect(retry.userMove).toBe("c4");
    expect(retry.state.mistakes).toBe(1);
    expect(retry.state.cursor).toBe(first.state.cursor);
    expect(retry.state).toBe(first.state);
  });

  it("ignores illegal retry attempts without changing state", () => {
    const state = createDrill(LONDON);
    const retry = retryMissedMove(state, { from: "d2", to: "d5" });
    expect(retry.correct).toBe(false);
    expect(retry.illegal).toBe(true);
    expect(retry.state).toBe(state);
    expect(retry.state.mistakes).toBe(0);
  });

  it("advances on the correct missed move and keeps prior mistakes for passed", () => {
    const state = createDrill(LONDON);
    const missed = playUserMove(state, { from: "e2", to: "e4" });
    const retry = retryMissedMove(missed.state, { from: "d2", to: "d4" });
    expect(retry.correct).toBe(true);
    expect(retry.opponentMove).toBe("d5");
    expect(retry.state.cursor).toBe(2);
    expect(retry.state.mistakes).toBe(1);
    expect(retry.lineComplete).toBe(false);
    expect(retry.passed).toBe(false);
  });

  it("reports passed only on a clean completed line", () => {
    // A clean state (no KO) retried on the expected move completes cleanly.
    const cleanState = createDrill(CARO_KANN);
    const retry = retryMissedMove(cleanState, "c6");
    expect(retry.correct).toBe(true);
    expect(retry.state.mistakes).toBe(0);
    const next = retryMissedMove(retry.state, "d5");
    expect(next.lineComplete).toBe(true);
    expect(next.passed).toBe(true);
  });
});

describe("drill validation for Black", () => {
  it("auto-plays the opponent reply after Black's move", () => {
    const state = createDrill(CARO_KANN);
    const result = playUserMove(state, { from: "c7", to: "c6" });

    expect(result.correct).toBe(true);
    expect(result.opponentMove).toBe("d4");
    expect(result.state.cursor).toBe(3);
    expect(result.state.lastOpponentMove).toBe("d4");
    expect(expectedSan(result.state)).toBe("d5");
    expect(result.lineComplete).toBe(false);
    expect(userMoveProgress(result.state)).toEqual({ played: 1, total: 2 });
  });

  it("rejects the wrong Black move, then completes and fails after a mistake", () => {
    let state = createDrill(CARO_KANN);
    const wrong = playUserMove(state, { from: "c7", to: "c5" });
    expect(wrong.correct).toBe(false);
    expect(wrong.expectedSan).toBe("c6");
    expect(wrong.expectedSan).not.toBe("c5");
    state = wrong.state;
    expect(state.mistakes).toBe(1);
    expect(state.cursor).toBe(1);

    const first = playUserMove(state, { from: "c7", to: "c6" });
    expect(first.correct).toBe(true);
    expect(first.lineComplete).toBe(false);

    const last = playUserMove(first.state, { from: "d7", to: "d5" });
    expect(last.correct).toBe(true);
    expect(last.opponentMove).toBeNull();
    expect(last.lineComplete).toBe(true);
    expect(last.passed).toBe(false);
    expect(last.state.cursor).toBe(4);
    expect(last.state.mistakes).toBe(1);
  });

  it("passes a clean Black run", () => {
    let state = createDrill(CARO_KANN);
    state = playUserMove(state, { from: "c7", to: "c6" }).state;
    const last = playUserMove(state, { from: "d7", to: "d5" });
    expect(last.lineComplete).toBe(true);
    expect(last.passed).toBe(true);
    expect(last.state.mistakes).toBe(0);
  });

  it("does not count an illegal Black move as a mistake and still passes a clean run", () => {
    const state = createDrill(CARO_KANN);
    const illegal = playUserMove(state, { from: "c7", to: "c4" });
    expect(illegal.correct).toBe(false);
    expect(illegal.illegal).toBe(true);
    expect(illegal.state.mistakes).toBe(0);
    expect(illegal.state).toBe(state);

    let next = playUserMove(illegal.state, { from: "c7", to: "c6" }).state;
    const last = playUserMove(next, { from: "d7", to: "d5" });
    expect(last.lineComplete).toBe(true);
    expect(last.passed).toBe(true);
    expect(last.state.mistakes).toBe(0);
  });

  it("does not accept a user move when it is not the user's turn", () => {
    const state = { ...createDrill(LONDON), cursor: 1 };
    const result = playUserMove(state, { from: "d2", to: "d4" });
    expect(result.correct).toBe(false);
    expect(result.illegal).toBe(false);
    expect(result.expectedSan).toBeNull();
    expect(result.state).toBe(state);
  });
});

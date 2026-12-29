import { describe, expect, it } from "vitest";
import {
  applyEngineMove,
  applyUserMove,
  canTakeBack,
  createPlayOnState,
  newPlayOnGame,
  takeBack,
  type PlayOnState,
} from "./playOn";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const BLACK_TO_MOVE_FEN = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1";
const WHITE_MATES_IN_ONE = "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1";
const STALEMATE_FEN = "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1";
const INSUFFICIENT_FEN = "4k3/8/8/8/8/8/8/4K3 w - - 0 1";

function start(fen = START_FEN): PlayOnState {
  const state = createPlayOnState(fen);
  if (!state) throw new Error("bad test fen");
  return state;
}

function play(
  state: PlayOnState,
  user: string,
  engine?: string,
): PlayOnState {
  const afterUser = applyUserMove(state, user);
  return engine ? applyEngineMove(afterUser, engine) : afterUser;
}

describe("playOn state", () => {
  it("starts from a White-to-move FEN with the learner on move and nothing to take back", () => {
    const state = start();
    expect(state.startFen).toBe(START_FEN);
    expect(state.fen).toBe(START_FEN);
    expect(state.turn).toBe("w");
    expect(state.thinking).toBe(false);
    expect(state.result).toBeNull();
    expect(state.history).toEqual([]);
    expect(state.lastMove).toBeNull();
    expect(canTakeBack(state)).toBe(false);
    expect(createPlayOnState("not a fen")).toBeNull();
  });

  it("starts with the engine to move when Black is to move at line end", () => {
    const state = start(BLACK_TO_MOVE_FEN);
    expect(state.turn).toBe("b");
    expect(state.thinking).toBe(true);
    expect(canTakeBack(state)).toBe(false);
    expect(takeBack(state)).toBe(state);
  });

  it("applies a user move and an engine reply with SAN/UCI history and last move", () => {
    const afterUser = applyUserMove(start(), "e2e4");
    expect(afterUser.turn).toBe("b");
    expect(afterUser.thinking).toBe(true);
    expect(afterUser.history).toEqual([{ uci: "e2e4", san: "e4", color: "w" }]);
    expect(afterUser.lastMove).toEqual({ from: "e2", to: "e4" });
    expect(canTakeBack(afterUser)).toBe(true);

    const afterEngine = applyEngineMove(afterUser, "e7e5");
    expect(afterEngine.turn).toBe("w");
    expect(afterEngine.thinking).toBe(false);
    expect(afterEngine.history).toEqual([
      { uci: "e2e4", san: "e4", color: "w" },
      { uci: "e7e5", san: "e5", color: "b" },
    ]);
    expect(afterEngine.lastMove).toEqual({ from: "e7", to: "e5" });
    expect(afterEngine.fen).not.toBe(afterUser.fen);
  });

  it("accepts move objects and promotions", () => {
    const state = start("4k3/P7/8/8/8/8/8/4K3 w - - 0 1");
    const after = applyUserMove(state, { from: "a7", to: "a8", promotion: "q" });
    expect(after.history[0]?.uci).toBe("a7a8q");
    expect(after.history[0]?.san).toContain("=Q");
    expect(after.lastMove).toEqual({ from: "a7", to: "a8" });
  });

  it("ignores illegal and out-of-turn moves", () => {
    const state = start();
    expect(applyUserMove(state, "e2e5")).toBe(state);
    expect(applyUserMove(state, "not-a-move")).toBe(state);
    expect(applyEngineMove(state, "e7e5")).toBe(state);

    const afterUser = applyUserMove(state, "e2e4");
    expect(applyUserMove(afterUser, "d2d4")).toBe(afterUser);
    expect(applyEngineMove(afterUser, "e7e5zz")).toBe(afterUser);
    expect(applyEngineMove(afterUser, "e2e4")).toBe(afterUser);
  });

  it("takes back the pending user move while the engine is thinking", () => {
    const afterUser = applyUserMove(start(), "e2e4");
    const back = takeBack(afterUser);
    expect(back.fen).toBe(START_FEN);
    expect(back.history).toEqual([]);
    expect(back.turn).toBe("w");
    expect(back.thinking).toBe(false);
    expect(back.lastMove).toBeNull();
  });

  it("takes back the full turn pair after the engine replied", () => {
    let state = play(start(), "e2e4", "e7e5");
    state = play(state, "g1f3", "b8c6");
    const back = takeBack(state);
    expect(back.history).toEqual([
      { uci: "e2e4", san: "e4", color: "w" },
      { uci: "e7e5", san: "e5", color: "b" },
    ]);
    expect(back.turn).toBe("w");
    expect(back.thinking).toBe(false);
    expect(back.lastMove).toEqual({ from: "e7", to: "e5" });
    // Position matches the earlier after-1...e5 state.
    expect(back.fen).toBe(play(start(), "e2e4", "e7e5").fen);

    const allTheWayBack = takeBack(back);
    expect(allTheWayBack.fen).toBe(START_FEN);
    expect(allTheWayBack.history).toEqual([]);
    expect(takeBack(allTheWayBack)).toBe(allTheWayBack);
  });

  it("keeps the engine's first move when taking back a user move", () => {
    const afterEngineFirst = applyEngineMove(start(BLACK_TO_MOVE_FEN), "e7e5");
    expect(afterEngineFirst.turn).toBe("w");
    expect(afterEngineFirst.thinking).toBe(false);
    expect(canTakeBack(afterEngineFirst)).toBe(false);

    const afterUser = applyUserMove(afterEngineFirst, "d2d4");
    expect(afterUser.thinking).toBe(true);
    const back = takeBack(afterUser);
    expect(back.history).toEqual([
      { uci: "e7e5", san: "e5", color: "b" },
    ]);
    expect(back.turn).toBe("w");
    expect(back.thinking).toBe(false);
    expect(back.lastMove).toEqual({ from: "e7", to: "e5" });
  });

  it("records checkmate by the engine and lets take back undo it", () => {
    let state = play(start(), "f2f3", "e7e5");
    state = play(state, "g2g4", "d8h4");
    expect(state.result).toEqual({ type: "checkmate", winner: "b" });
    expect(state.thinking).toBe(false);
    expect(state.history.at(-1)).toEqual({
      uci: "d8h4",
      san: "Qh4#",
      color: "b",
    });
    // Further moves are ignored once the game is over.
    expect(applyUserMove(state, "a2a3")).toBe(state);

    const back = takeBack(state);
    expect(back.result).toBeNull();
    expect(back.history.map((move) => move.uci)).toEqual(["f2f3", "e7e5"]);
    expect(back.turn).toBe("w");
    expect(back.thinking).toBe(false);
    expect(back.lastMove).toEqual({ from: "e7", to: "e5" });
  });

  it("records checkmate by the learner and takes back the game-ending move", () => {
    const state = applyUserMove(start(WHITE_MATES_IN_ONE), "d1d8");
    expect(state.result).toEqual({ type: "checkmate", winner: "w" });
    expect(state.thinking).toBe(false);
    expect(state.history[0]?.san).toContain("#");
    const back = takeBack(state);
    expect(back.result).toBeNull();
    expect(back.history).toEqual([]);
    expect(back.fen).toBe(WHITE_MATES_IN_ONE);
    expect(back.lastMove).toBeNull();
  });

  it("detects stalemate, insufficient material and threefold repetition", () => {
    expect(start(STALEMATE_FEN).result).toEqual({ type: "stalemate" });
    expect(start(STALEMATE_FEN).thinking).toBe(false);
    expect(start(INSUFFICIENT_FEN).result).toEqual({
      type: "draw",
      reason: "insufficient-material",
    });

    let state = play(start(), "g1f3", "g8f6");
    state = play(state, "f3g1", "f6g8");
    expect(state.result).toBeNull();
    state = play(state, "g1f3", "g8f6");
    state = play(state, "f3g1", "f6g8");
    expect(state.result).toEqual({ type: "draw", reason: "threefold" });
    expect(state.thinking).toBe(false);
    expect(state.history).toHaveLength(8);
  });

  it("offers a fresh game from the same starting position", () => {
    const played = play(start(), "e2e4", "e7e5");
    const fresh = newPlayOnGame(played);
    expect(fresh.startFen).toBe(START_FEN);
    expect(fresh.fen).toBe(START_FEN);
    expect(fresh.history).toEqual([]);
    expect(fresh.turn).toBe("w");
    expect(fresh.thinking).toBe(false);
    expect(fresh.result).toBeNull();
    expect(fresh.lastMove).toBeNull();

    const freshBlack = newPlayOnGame(start(BLACK_TO_MOVE_FEN));
    expect(freshBlack.thinking).toBe(true);
  });
});

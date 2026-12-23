import { describe, expect, it } from "vitest";
import { createDrill, playUserMove } from "./drill";
import {
  MISS_REPLAY_MS,
  advanceReplay,
  onWrongMove,
  startDrill,
  startRetry,
  startWalkthrough,
} from "./drillSession";
import type { OpeningLine } from "./types";

const LONDON: OpeningLine = {
  id: "test-london",
  name: "London System",
  eco: "D02",
  color: "white",
  moves: ["d4", "d5", "Bf4", "Nf6", "Nf3", "e6", "e3"],
};

describe("drillSession", () => {
  it("starts in drilling with zeroed replay state", () => {
    expect(startDrill()).toEqual({
      phase: "drilling",
      replayPly: 0,
      replayTo: 0,
      replayReturn: "retry",
      missPly: null,
      missSan: null,
      retryExpected: null,
    });
    expect(MISS_REPLAY_MS).toBe(600);
  });

  it("records a miss and replays from ply 0 to the missed position then retries", () => {
    let drill = createDrill(LONDON);
    drill = playUserMove(drill, "d4").state; // cursor 2 (d5 auto-played)
    const missed = playUserMove(drill, "e4");
    expect(missed.correct).toBe(false);
    const view = startDrill();
    const replay = onWrongMove(view, missed.state);
    expect(replay).toEqual({
      phase: "replay",
      replayPly: 0,
      replayTo: 2,
      replayReturn: "retry",
      missPly: 2,
      missSan: "Bf4",
      retryExpected: null,
    });
    let current = replay;
    current = advanceReplay(current, missed.state);
    expect(current.phase).toBe("replay");
    expect(current.replayPly).toBe(1);
    current = advanceReplay(current, missed.state);
    expect(current.phase).toBe("retry");
    expect(current.replayPly).toBe(2);
    expect(current.retryExpected).toEqual({ san: "Bf4", from: "c1", to: "f4" });
  });

  it("handles a miss on the first move (replay target 0)", () => {
    const drill = createDrill(LONDON);
    const missed = playUserMove(drill, "e4");
    const replay = onWrongMove(startDrill(), missed.state);
    expect(replay.missPly).toBe(0);
    expect(replay.missSan).toBe("d4");
    expect(replay.replayTo).toBe(0);
    const next = advanceReplay(replay, missed.state);
    expect(next.phase).toBe("retry");
    expect(next.retryExpected).toEqual({ san: "d4", from: "d2", to: "d4" });
  });

  it("replays a full walkthrough and returns to the failed result", () => {
    const line = { moves: ["d4", "d5", "Bf4"] };
    const view = startWalkthrough(
      startDrill(),
      line,
      { passed: false, mistakes: 1 },
    );
    expect(view).toEqual({
      phase: "replay",
      replayPly: 0,
      replayTo: 3,
      replayReturn: "result",
      missPly: null,
      missSan: null,
      retryExpected: null,
    });
    const drill = createDrill(LONDON);
    let current = view;
    current = advanceReplay(current, drill);
    expect(current.replayPly).toBe(1);
    current = advanceReplay(current, drill);
    expect(current.replayPly).toBe(2);
    current = advanceReplay(current, drill);
    expect(current.phase).toBe("result");
  });

  it("ignores advanceReplay outside the replay phase", () => {
    const drill = createDrill(LONDON);
    const view = startDrill();
    expect(advanceReplay(view, drill)).toBe(view);
  });

  it("startRetry resets the drill and view without regrading", () => {
    let drill = createDrill(LONDON);
    drill = playUserMove(drill, "e4").state;
    drill = playUserMove(drill, "d4").state;
    expect(drill.mistakes).toBe(1);
    const retried = startRetry(drill);
    expect(retried.view).toEqual(startDrill());
    expect(retried.drill.mistakes).toBe(0);
    expect(retried.drill.cursor).toBe(0);
    expect(retried.drill.complete).toBe(false);
  });

  it("startRetry auto-plays the opponent opening move for a Black line", () => {
    const caro: OpeningLine = {
      id: "test-caro",
      name: "Caro-Kann",
      eco: "B10",
      color: "black",
      moves: ["e4", "c6", "d4", "d5"],
    };
    let drill = createDrill(caro);
    drill = { ...drill, mistakes: 2, cursor: 3, lastOpponentMove: "d4" };
    const retried = startRetry(drill);
    expect(retried.drill.cursor).toBe(1);
    expect(retried.drill.lastOpponentMove).toBe("e4");
    expect(retried.drill.mistakes).toBe(0);
  });
});

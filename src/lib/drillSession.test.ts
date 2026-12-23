import { describe, expect, it } from "vitest";
import { createDrill, playUserMove, retryMissedMove } from "./drill";
import {
  MISS_REPLAY_MS,
  advanceReplay,
  drillMissTitle,
  drillResultSummary,
  onWrongMove,
  replayFenIndex,
  shouldGradeDrillResult,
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

  it("records a miss and replays from ply 0 through the missed position then retries", () => {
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
    expect(replayFenIndex(replay, missed.state)).toBe(0);
    let current = advanceReplay(replay, missed.state);
    expect(current.phase).toBe("replay");
    expect(current.replayPly).toBe(1);
    expect(replayFenIndex(current, missed.state)).toBe(1);
    current = advanceReplay(current, missed.state);
    expect(current.phase).toBe("replay");
    expect(current.replayPly).toBe(2);
    expect(replayFenIndex(current, missed.state)).toBe(2);
    current = advanceReplay(current, missed.state);
    expect(current.phase).toBe("retry");
    expect(current.replayPly).toBe(2);
    expect(current.retryExpected).toEqual({ san: "Bf4", from: "c1", to: "f4" });
    // Retry shows the position just before the missed move.
    expect(replayFenIndex(current, missed.state)).toBe(2);
  });

  it("skips replay on a miss on the very first ply and goes straight to retry", () => {
    const drill = createDrill(LONDON);
    const missed = playUserMove(drill, "e4");
    const next = onWrongMove(startDrill(), missed.state);
    expect(next.phase).toBe("retry");
    expect(next.missPly).toBe(0);
    expect(next.missSan).toBe("d4");
    expect(next.replayTo).toBe(0);
    expect(next.retryExpected).toEqual({ san: "d4", from: "d2", to: "d4" });
    expect(replayFenIndex(next, missed.state)).toBe(0);
    expect(advanceReplay(next, missed.state)).toBe(next);
  });

  it("replays a full walkthrough through the final ply and returns to the failed result", () => {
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
    const frames: Array<{ phase: string; replayPly: number; fenIndex: number }> = [];
    let current = view;
    frames.push({
      phase: current.phase,
      replayPly: current.replayPly,
      fenIndex: replayFenIndex(current, drill),
    });
    current = advanceReplay(current, drill);
    expect(current.phase).toBe("replay");
    expect(current.replayPly).toBe(1);
    frames.push({ phase: current.phase, replayPly: current.replayPly, fenIndex: replayFenIndex(current, drill) });
    current = advanceReplay(current, drill);
    expect(current.replayPly).toBe(2);
    frames.push({ phase: current.phase, replayPly: current.replayPly, fenIndex: replayFenIndex(current, drill) });
    current = advanceReplay(current, drill);
    // Final ply renders for one tick before returning to result.
    expect(current.phase).toBe("replay");
    expect(current.replayPly).toBe(3);
    frames.push({ phase: current.phase, replayPly: current.replayPly, fenIndex: replayFenIndex(current, drill) });
    current = advanceReplay(current, drill);
    expect(current.phase).toBe("result");
    frames.push({ phase: current.phase, replayPly: current.replayPly, fenIndex: replayFenIndex(current, drill) });
    expect(frames).toEqual([
      { phase: "replay", replayPly: 0, fenIndex: 0 },
      { phase: "replay", replayPly: 1, fenIndex: 1 },
      { phase: "replay", replayPly: 2, fenIndex: 2 },
      { phase: "replay", replayPly: 3, fenIndex: 3 },
      { phase: "result", replayPly: 3, fenIndex: 3 },
    ]);
  });

  it("replayFenIndex follows drill cursor while drilling and the missed ply in retry", () => {
    let drill = createDrill(LONDON);
    const start = startDrill();
    expect(replayFenIndex(start, drill)).toBe(0);
    drill = playUserMove(drill, "d4").state; // cursor 2
    expect(replayFenIndex(start, drill)).toBe(2);
    const missed = playUserMove(drill, "e4");
    const retry = onWrongMove(start, missed.state);
    expect(retry.phase).toBe("replay");
    expect(replayFenIndex(retry, missed.state)).toBe(0);
    for (let i = 0; i < 2; i += 1) {
      const next = advanceReplay(retry, missed.state);
      if (i === 0) expect(replayFenIndex(next, missed.state)).toBe(1);
    }
    const retry2 = advanceReplay(advanceReplay(retry, missed.state), missed.state);
    expect(retry2.phase).toBe("replay");
    expect(replayFenIndex(retry2, missed.state)).toBe(2);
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

describe("drill result helpers", () => {
  it("keeps a mid-line miss ply through a correct retry and the rest of the line", () => {
    const drill = createDrill(LONDON);
    const first = playUserMove(drill, "d4").state; // cursor 2
    const missed = playUserMove(first, "e4"); // legal wrong, cursor 2
    expect(missed.state.mistakes).toBe(1);
    const missPly = missed.state.cursor;
    let state = retryMissedMove(missed.state, { from: "c1", to: "f4" }).state;
    state = playUserMove(state, { from: "g1", to: "f3" }).state; // Nf3, e6 auto
    const last = playUserMove(state, { from: "e2", to: "e3" }); // completes line
    expect(last.correct).toBe(true);
    expect(last.lineComplete).toBe(true);
    const summary = drillResultSummary(last.state, missPly);
    expect(summary).toEqual({ passed: false, mistakes: 1, missPly: 2 });
    expect(drillMissTitle(summary.missPly)).toBe("Missed on move 3");
    expect(drillMissTitle(null)).toBe("Completed with a miss");
  });

  it("grades the first completion once and never again on a clean retry", () => {
    const drill = createDrill(LONDON);
    const clean = playUserMove(
      playUserMove(
        playUserMove(
          playUserMove(drill, "d4").state,
          "Bf4",
        ).state,
        "Nf3",
      ).state,
      "e3",
    ).state;
    const first = drillResultSummary(clean, null);
    expect(first).toEqual({ passed: true, mistakes: 0, missPly: null });
    expect(shouldGradeDrillResult(false, first)).toBe(true);
    expect(shouldGradeDrillResult(true, first)).toBe(false);
    // A clean retry after a missed attempt still has passed=true but is ungraded.
    const miss = drillResultSummary(
      playUserMove(createDrill(LONDON), "e4").state,
      0,
    );
    expect(shouldGradeDrillResult(false, miss)).toBe(true);
    expect(shouldGradeDrillResult(true, miss)).toBe(false);
    expect(shouldGradeDrillResult(false, null)).toBe(false);
  });
});

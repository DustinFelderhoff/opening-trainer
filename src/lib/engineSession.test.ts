import { describe, expect, it } from "vitest";
import {
  DEFAULT_ELO,
  DEFAULT_MOVETIME_MS,
  EngineSession,
  formatScore,
  scoreToBarFraction,
  sideToMoveFromFen,
  toWhitePerspective,
  type EngineScore,
  type EngineTransport,
  type EngineTransportFactory,
} from "./engineSession";

const WHITE_FEN =
  "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const BLACK_TO_MOVE_FEN =
  "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";

class MockTransport implements EngineTransport {
  sent: string[] = [];
  onLine: ((line: string) => void) | null = null;
  onError: ((error: Error) => void) | null = null;
  terminated = false;
  autoReady = true;
  onSend: ((command: string) => void) | null = null;

  send(command: string): void {
    this.sent.push(command);
    if (command === "uci") {
      queueMicrotask(() => this.emit("uciok"));
    }
    if (command === "isready" && this.autoReady) {
      queueMicrotask(() => this.emit("readyok"));
    }
    this.onSend?.(command);
  }

  emit(line: string): void {
    this.onLine?.(line);
  }

  fail(error = new Error("worker crashed")): void {
    this.onError?.(error);
  }

  terminate(): void {
    this.terminated = true;
  }

  count(command: string): number {
    return this.sent.filter((entry) => entry === command).length;
  }

  indexOf(command: string): number {
    return this.sent.indexOf(command);
  }
}

async function flush(): Promise<void> {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
}

function harness() {
  const transports: MockTransport[] = [];
  let factoryCalls = 0;
  const factory: EngineTransportFactory = async () => {
    factoryCalls += 1;
    const transport = new MockTransport();
    transports.push(transport);
    return transport;
  };
  const session = new EngineSession(factory);
  return {
    session,
    transports,
    factoryCalls: () => factoryCalls,
    latest: () => transports[transports.length - 1]!,
  };
}

async function expectAbort(promise: Promise<unknown>): Promise<void> {
  await expect(promise).rejects.toMatchObject({ name: "AbortError" });
}

describe("engineSession analyseLines", () => {
  it("asks for MultiPV lines at a fixed depth and returns them best first, White's view", async () => {
    const h = harness();
    const pending = h.session.analyseLines(BLACK_TO_MOVE_FEN, { multiPv: 3, depth: 12 });
    await flush();
    const t = h.latest();
    expect(t.sent).toContain("setoption name MultiPV value 3");
    expect(t.sent).toContain("go depth 12");
    expect(t.sent.some((c) => c.startsWith("go movetime"))).toBe(false);
    t.emit("info depth 12 multipv 2 score cp 10 pv d7d5 e4d5");
    t.emit("info depth 12 multipv 1 score cp 30 pv e7e5 g1f3");
    t.emit("info depth 12 multipv 3 score mate -2 lowerbound pv a7a6");
    t.emit("info depth 12 multipv 3 score cp -40 pv h7h6");
    t.emit("bestmove e7e5");
    const result = await pending;
    expect(result.depth).toBe(12);
    // Black to move: UCI scores are from Black's side, so White's view is negated.
    expect(result.lines).toEqual([
      { uci: "e7e5", score: { type: "cp", value: -30 }, pv: ["e7e5", "g1f3"] },
      { uci: "d7d5", score: { type: "cp", value: -10 }, pv: ["d7d5", "e4d5"] },
      { uci: "h7h6", score: { type: "cp", value: 40 }, pv: ["h7h6"] },
    ]);
  });

  it("resets MultiPV to 1 for later single-line searches", async () => {
    const h = harness();
    const lines = h.session.analyseLines(WHITE_FEN, { multiPv: 4 });
    await flush();
    h.latest().emit("info depth 12 multipv 1 score cp 20 pv e2e4");
    h.latest().emit("bestmove e2e4");
    await lines;
    const single = h.session.analyse(WHITE_FEN, { movetimeMs: 100 });
    await flush();
    expect(h.latest().sent.filter((c) => c.startsWith("setoption name MultiPV"))).toEqual([
      "setoption name MultiPV value 1",
      "setoption name MultiPV value 4",
      "setoption name MultiPV value 1",
    ]);
    h.latest().emit("info depth 5 score cp 5 pv d2d4");
    h.latest().emit("bestmove d2d4");
    await single;
  });
});

describe("engineSession lifecycle", () => {
  it("does not create a worker until first use and reuses it afterwards", async () => {
    const h = harness();
    expect(h.factoryCalls()).toBe(0);
    expect(h.session.isStarted).toBe(false);

    const first = h.session.analyse(WHITE_FEN, { movetimeMs: 100 });
    expect(h.factoryCalls()).toBe(1);
    await flush();
    expect(h.session.isStarted).toBe(true);
    expect(h.latest().sent[0]).toBe("uci");
    expect(h.latest().sent).toContain("isready");

    h.latest().emit("info depth 6 score cp 10 pv e2e4");
    h.latest().emit("bestmove e2e4");
    await expect(first).resolves.toMatchObject({ bestMoveUci: "e2e4" });

    const second = h.session.analyse(WHITE_FEN, { movetimeMs: 150 });
    await flush();
    expect(h.factoryCalls()).toBe(1);
    h.latest().emit("info depth 8 score cp 25 pv d2d4");
    h.latest().emit("bestmove d2d4");
    await expect(second).resolves.toMatchObject({ bestMoveUci: "d2d4", depth: 8 });
  });

  it("dispose() is a no-op before first use and terminates a started worker", async () => {
    const h = harness();
    h.session.dispose();
    expect(h.factoryCalls()).toBe(0);

    const pending = h.session.analyse(WHITE_FEN);
    await flush();
    const transport = h.latest();
    const settled = pending.catch((error: unknown) => error);
    h.session.dispose();
    expect(transport.terminated).toBe(true);
    expect(transport.sent).toContain("quit");
    expect(h.session.isStarted).toBe(false);
    const error = await settled;
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("disposed");
  });

  it("starts a fresh worker after dispose()", async () => {
    const h = harness();
    const first = h.session.analyse(WHITE_FEN);
    await flush();
    const firstTransport = h.latest();
    firstTransport.emit("bestmove e2e4");
    await first;
    h.session.dispose();
    expect(firstTransport.terminated).toBe(true);

    const second = h.session.analyse(WHITE_FEN, { movetimeMs: 50 });
    await flush();
    expect(h.factoryCalls()).toBe(2);
    expect(h.latest()).not.toBe(firstTransport);
    h.latest().emit("info depth 5 score cp 12 pv c2c4");
    h.latest().emit("bestmove c2c4");
    await expect(second).resolves.toMatchObject({ bestMoveUci: "c2c4" });
  });

  it("rejects pending work with a worker error and restarts on the next request", async () => {
    const h = harness();
    const pending = h.session.analyse(WHITE_FEN);
    await flush();
    const first = h.latest();
    first.fail();
    await expect(pending).rejects.toThrow(/worker error/i);
    expect(first.terminated).toBe(true);

    const next = h.session.analyse(WHITE_FEN, { movetimeMs: 50 });
    await flush();
    expect(h.factoryCalls()).toBe(2);
    h.latest().emit("info depth 4 score cp -5 pv e2e4");
    h.latest().emit("bestmove e2e4");
    await expect(next).resolves.toMatchObject({
      score: { type: "cp", value: -5 },
    });
  });
});

describe("engineSession analyse", () => {
  it("sends position, movetime and returns a white-perspective cp score", async () => {
    const h = harness();
    const pending = h.session.analyse(WHITE_FEN);
    await flush();
    const t = h.latest();
    expect(t.sent).toContain(`position fen ${WHITE_FEN}`);
    expect(t.sent).toContain(`go movetime ${DEFAULT_MOVETIME_MS}`);

    t.emit("info depth 1 score cp 5 pv e2e4");
    t.emit("info depth 12 seldepth 18 multipv 1 score cp 34 nodes 100 pv e2e4 e7e5");
    t.emit("bestmove e2e4 ponder e7e5");
    const result = await pending;
    expect(result).toEqual({
      score: { type: "cp", value: 34 },
      bestMoveUci: "e2e4",
      depth: 12,
    });
  });

  it("flips cp scores into White's perspective when Black is to move", async () => {
    const h = harness();
    const pending = h.session.analyse(BLACK_TO_MOVE_FEN, { movetimeMs: 200 });
    await flush();
    const t = h.latest();
    expect(t.sent).toContain("go movetime 200");
    t.emit("info depth 10 score cp -45 pv d7d5");
    t.emit("bestmove d7d5");
    await expect(pending).resolves.toEqual({
      score: { type: "cp", value: 45 },
      bestMoveUci: "d7d5",
      depth: 10,
    });
  });

  it("handles mate scores and flips them for the side to move", async () => {
    const h = harness();

    const whiteMates = h.session.analyse(WHITE_FEN, { movetimeMs: 100 });
    await flush();
    h.latest().emit("info depth 14 score mate 3 pv e2e4");
    h.latest().emit("bestmove e2e4");
    await expect(whiteMates).resolves.toMatchObject({
      score: { type: "mate", value: 3 },
    });

    const whiteMatesInTwo = h.session.analyse(BLACK_TO_MOVE_FEN, { movetimeMs: 100 });
    await flush();
    // Black to move, score mate -2: Black gets mated in 2, so White mates in 2.
    h.latest().emit("info depth 16 score mate -2 pv d7d5");
    h.latest().emit("bestmove d7d5");
    await expect(whiteMatesInTwo).resolves.toMatchObject({
      score: { type: "mate", value: 2 },
      depth: 16,
    });

    const blackMates = h.session.analyse(BLACK_TO_MOVE_FEN, { movetimeMs: 100 });
    await flush();
    h.latest().emit("info depth 16 score mate 4 pv d7d5");
    h.latest().emit("bestmove d7d5");
    await expect(blackMates).resolves.toMatchObject({
      score: { type: "mate", value: -4 },
    });
  });

  it("ignores bound scores and keeps the last exact evaluation", async () => {
    const h = harness();
    const pending = h.session.analyse(WHITE_FEN);
    await flush();
    h.latest().emit("info depth 8 score cp 20 pv e2e4");
    h.latest().emit("info depth 9 score cp 80 lowerbound pv e2e4");
    h.latest().emit("info depth 9 score cp -90 upperbound pv e2e4");
    h.latest().emit("bestmove e2e4");
    await expect(pending).resolves.toMatchObject({
      score: { type: "cp", value: 20 },
      depth: 9,
    });
  });

  it("rejects when the engine reports no move", async () => {
    const h = harness();
    const pending = h.session.analyse(WHITE_FEN);
    await flush();
    h.latest().emit("info depth 3 score cp 10 pv e2e4");
    h.latest().emit("bestmove (none)");
    await expect(pending).rejects.toThrow(/no move/i);
  });
});

describe("engineSession cancellation", () => {
  it("a new request cancels the previous search and resyncs before searching", async () => {
    const h = harness();
    const first = h.session.analyse(WHITE_FEN, { movetimeMs: 300 });
    const firstSettled = first.catch((error: unknown) => error);
    await flush();
    const t = h.latest();
    expect(t.count("stop")).toBe(0);
    t.autoReady = false;

    const second = h.session.analyse(BLACK_TO_MOVE_FEN, { movetimeMs: 250 });
    const firstError = await firstSettled;
    expect(firstError).toMatchObject({ name: "AbortError" });

    await flush();
    const stopIndex = t.indexOf("stop");
    expect(stopIndex).toBeGreaterThanOrEqual(0);
    expect(t.sent.lastIndexOf("isready")).toBeGreaterThan(stopIndex);
    // The new search must not start until the engine confirms it is ready.
    expect(t.sent).not.toContain(`position fen ${BLACK_TO_MOVE_FEN}`);
    expect(t.sent).not.toContain("go movetime 250");

    // The stopped search finally emits its bestmove; new search still waits.
    t.emit("info depth 20 score cp 999 pv a2a3");
    t.emit("bestmove a2a3");
    await flush();
    expect(t.sent).not.toContain(`position fen ${BLACK_TO_MOVE_FEN}`);

    t.emit("readyok");
    await flush();
    expect(t.indexOf(`position fen ${BLACK_TO_MOVE_FEN}`)).toBeGreaterThan(stopIndex);
    expect(t.sent).toContain("go movetime 250");

    t.emit("info depth 9 score cp -30 pv e7e5");
    t.emit("bestmove e7e5");
    await expect(second).resolves.toEqual({
      score: { type: "cp", value: 30 },
      bestMoveUci: "e7e5",
      depth: 9,
    });
    // The first search's late evaluation must never leak into the second.
    expect(t.count("go movetime 300")).toBe(1);
  });

  it("aborting via AbortSignal rejects the active search and stops the engine", async () => {
    const h = harness();
    const controller = new AbortController();
    const pending = h.session.analyse(WHITE_FEN, {
      movetimeMs: 300,
      signal: controller.signal,
    });
    await flush();
    const t = h.latest();
    t.autoReady = false;
    controller.abort();
    await expectAbort(pending);
    await flush();
    expect(t.sent).toContain("stop");
    expect(t.sent).toContain("isready");

    // A later search syncs first, then proceeds normally.
    const next = h.session.analyse(WHITE_FEN, { movetimeMs: 100 });
    await flush();
    expect(t.count("isready")).toBe(2);
    expect(t.sent).not.toContain("go movetime 100");
    t.emit("readyok");
    await flush();
    t.emit("info depth 7 score cp 15 pv d2d4");
    t.emit("bestmove d2d4");
    await expect(next).resolves.toMatchObject({ bestMoveUci: "d2d4", depth: 7 });
  });

  it("an already-aborted signal rejects without starting the worker", async () => {
    const h = harness();
    const controller = new AbortController();
    controller.abort();
    await expectAbort(h.session.analyse(WHITE_FEN, { signal: controller.signal }));
    await expectAbort(
      h.session.playMove(WHITE_FEN, { signal: controller.signal }),
    );
    expect(h.factoryCalls()).toBe(0);
    expect(h.session.isStarted).toBe(false);
  });

  it("cancels a queued search that is still waiting for the worker to start", async () => {
    let resolveTransport: ((transport: MockTransport) => void) | null = null;
    const created: MockTransport[] = [];
    const session = new EngineSession(
      () =>
        new Promise<MockTransport>((resolve) => {
          resolveTransport = resolve;
        }).then((transport) => {
          created.push(transport);
          return transport;
        }),
    );
    const first = session.analyse(WHITE_FEN);
    const firstSettled = first.catch((error: unknown) => error);
    const second = session.analyse(WHITE_FEN, { movetimeMs: 120 });
    expect(await firstSettled).toMatchObject({ name: "AbortError" });

    resolveTransport!(new MockTransport());
    await flush();
    const t = created[0]!;
    expect(t.sent).not.toContain("go movetime 300");
    expect(t.sent).toContain("go movetime 120");
    t.emit("info depth 3 score cp 0 pv e2e4");
    t.emit("bestmove e2e4");
    await expect(second).resolves.toMatchObject({ bestMoveUci: "e2e4" });
  });
});

describe("engineSession playMove", () => {
  it("limits strength with UCI_LimitStrength/UCI_Elo and returns the UCI move", async () => {
    const h = harness();
    const pending = h.session.playMove(WHITE_FEN, { movetimeMs: 400 });
    await flush();
    const t = h.latest();
    expect(t.sent).toContain("setoption name UCI_LimitStrength value true");
    expect(t.sent).toContain(`setoption name UCI_Elo value ${DEFAULT_ELO}`);
    expect(t.sent).toContain(`position fen ${WHITE_FEN}`);
    expect(t.sent).toContain("go movetime 400");

    t.emit("info depth 8 score cp 55 pv e2e4 e7e5");
    t.emit("bestmove e2e4 ponder e7e5");
    await expect(pending).resolves.toBe("e2e4");
  });

  it("uses the requested Elo, clamps it and resets limit strength for analyse", async () => {
    const h = harness();
    const pending = h.session.playMove(WHITE_FEN, { elo: 9999, movetimeMs: 50 });
    await flush();
    const t = h.latest();
    expect(t.sent).toContain("setoption name UCI_Elo value 3190");
    t.emit("info depth 6 score cp 10 pv d2d4");
    t.emit("bestmove d2d4");
    await expect(pending).resolves.toBe("d2d4");

    const analysePending = h.session.analyse(WHITE_FEN, { movetimeMs: 50 });
    await flush();
    expect(t.sent).toContain("setoption name UCI_LimitStrength value false");
    t.emit("info depth 6 score cp 10 pv d2d4");
    t.emit("bestmove d2d4");
    await expect(analysePending).resolves.toMatchObject({ bestMoveUci: "d2d4" });

    const lowPending = h.session.playMove(WHITE_FEN, { elo: 100, movetimeMs: 50 });
    await flush();
    expect(t.sent).toContain("setoption name UCI_Elo value 1320");
    expect(t.count("setoption name UCI_LimitStrength value true")).toBe(2);
    t.emit("info depth 4 score cp 0 pv e2e4");
    t.emit("bestmove e2e4");
    await expect(lowPending).resolves.toBe("e2e4");
  });

  it("only resends UCI_Elo when the rating changes", async () => {
    const h = harness();
    const one = h.session.playMove(WHITE_FEN, { elo: 1600, movetimeMs: 50 });
    await flush();
    const t = h.latest();
    t.emit("bestmove e2e4");
    await one;

    const two = h.session.playMove(WHITE_FEN, { elo: 1600, movetimeMs: 50 });
    await flush();
    t.emit("bestmove d2d4");
    await expect(two).resolves.toBe("d2d4");
    expect(t.count("setoption name UCI_Elo value 1600")).toBe(1);
    expect(t.count("setoption name UCI_LimitStrength value true")).toBe(1);

    const three = h.session.playMove(WHITE_FEN, { elo: 2000, movetimeMs: 50 });
    await flush();
    t.emit("bestmove c2c4");
    await three;
    expect(t.count("setoption name UCI_Elo value 2000")).toBe(1);
    expect(t.count("setoption name UCI_LimitStrength value true")).toBe(1);
  });
});

describe("score helpers", () => {
  it("reads the side to move from a FEN", () => {
    expect(sideToMoveFromFen(WHITE_FEN)).toBe("w");
    expect(sideToMoveFromFen(BLACK_TO_MOVE_FEN)).toBe("b");
    expect(sideToMoveFromFen("garbage")).toBe("w");
  });

  it("toWhitePerspective flips scores for Black and keeps White scores", () => {
    const cp: EngineScore = { type: "cp", value: -40 };
    const mate: EngineScore = { type: "mate", value: 2 };
    expect(toWhitePerspective(cp, "w")).toEqual({ type: "cp", value: -40 });
    expect(toWhitePerspective(cp, "b")).toEqual({ type: "cp", value: 40 });
    expect(toWhitePerspective(mate, "b")).toEqual({ type: "mate", value: -2 });
    expect(toWhitePerspective({ type: "cp", value: 0 }, "b")).toEqual({
      type: "cp",
      value: 0,
    });
    // Zero must not become -0.
    const zero = toWhitePerspective({ type: "mate", value: 0 }, "b");
    expect(Object.is(zero.value, 0)).toBe(true);
  });

  it("scoreToBarFraction maps white advantage to 0..1 and clamps", () => {
    expect(scoreToBarFraction({ type: "cp", value: 0 })).toBeCloseTo(0.5, 6);
    const small = scoreToBarFraction({ type: "cp", value: 50 });
    expect(small).toBeGreaterThan(0.5);
    expect(small).toBeLessThan(0.56);
    expect(scoreToBarFraction({ type: "cp", value: -50 })).toBeCloseTo(1 - small, 6);
    expect(scoreToBarFraction({ type: "cp", value: 300 })).toBeGreaterThan(
      scoreToBarFraction({ type: "cp", value: 100 }),
    );

    const extremeWhite = scoreToBarFraction({ type: "cp", value: 100_000 });
    const clampedWhite = scoreToBarFraction({ type: "cp", value: 1000 });
    expect(extremeWhite).toBe(clampedWhite);
    expect(extremeWhite).toBeLessThan(1);
    expect(extremeWhite).toBeGreaterThan(0.9);

    const extremeBlack = scoreToBarFraction({ type: "cp", value: -100_000 });
    const clampedBlack = scoreToBarFraction({ type: "cp", value: -1000 });
    expect(extremeBlack).toBe(clampedBlack);
    expect(extremeBlack).toBeGreaterThan(0);
    expect(extremeBlack).toBeLessThan(0.1);
    expect(extremeBlack).toBeLessThan(0.5);

    for (const value of [-50_000, -1000, -3, 0, 3, 1000, 50_000]) {
      const fraction = scoreToBarFraction({ type: "cp", value });
      expect(fraction).toBeGreaterThanOrEqual(0);
      expect(fraction).toBeLessThanOrEqual(1);
    }
  });

  it("scoreToBarFraction handles mate and invalid scores", () => {
    expect(scoreToBarFraction({ type: "mate", value: 3 })).toBe(1);
    expect(scoreToBarFraction({ type: "mate", value: 1 })).toBe(1);
    expect(scoreToBarFraction({ type: "mate", value: -2 })).toBe(0);
    expect(scoreToBarFraction({ type: "mate", value: 0 })).toBe(0.5);
    expect(scoreToBarFraction({ type: "mate", value: Number.NaN })).toBe(0.5);
    expect(scoreToBarFraction({ type: "cp", value: Number.POSITIVE_INFINITY })).toBe(0.5);
    expect(scoreToBarFraction({ type: "cp", value: Number.NaN })).toBe(0.5);
  });

  it("formatScore prints signed pawns for cp and M-labels for mate", () => {
    expect(formatScore({ type: "cp", value: 40 })).toBe("+0.4");
    expect(formatScore({ type: "cp", value: 120 })).toBe("+1.2");
    expect(formatScore({ type: "cp", value: 1234 })).toBe("+12.3");
    expect(formatScore({ type: "cp", value: -30 })).toBe("-0.3");
    expect(formatScore({ type: "cp", value: -5 })).toBe("0.0");
    expect(formatScore({ type: "cp", value: 0 })).toBe("0.0");
    expect(formatScore({ type: "cp", value: 4 })).toBe("0.0");
    expect(formatScore({ type: "cp", value: -4 })).toBe("0.0");
    expect(formatScore({ type: "mate", value: 3 })).toBe("M3");
    expect(formatScore({ type: "mate", value: 1 })).toBe("M1");
    expect(formatScore({ type: "mate", value: -2 })).toBe("-M2");
    expect(formatScore({ type: "mate", value: 0 })).toBe("M0");
  });
});

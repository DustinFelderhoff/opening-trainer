import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { scoreToBarFraction, type EngineScore } from "../lib/engineSession";
import {
  EvalBar,
  EvalBarController,
  EvalBarLive,
  clearEvalScoreCache,
  evalBarAriaLabel,
  evalBarWhitePct,
  type EvalEngine,
  type EvalBarSnapshot,
} from "./EvalBar";

const cp = (value: number): EngineScore => ({ type: "cp", value });
const mate = (value: number): EngineScore => ({ type: "mate", value });

async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fakeEngine() {
  const calls: Array<{
    fen: string;
    movetimeMs: number;
    signal?: AbortSignal;
  }> = [];
  let disposeCount = 0;
  let handler: (
    fen: string,
    options: { movetimeMs: number; signal?: AbortSignal },
  ) => Promise<{ score: EngineScore }> = async () => ({ score: cp(0) });
  const engine: EvalEngine = {
    analyse: (fen, options) => {
      calls.push({ fen, ...options });
      return handler(fen, options);
    },
    dispose: () => {
      disposeCount += 1;
    },
  };
  return {
    engine,
    calls,
    disposeCount: () => disposeCount,
    setHandler: (
      next: (
        fen: string,
        options: { movetimeMs: number; signal?: AbortSignal },
      ) => Promise<{ score: EngineScore }>,
    ) => {
      handler = next;
    },
  };
}

describe("EvalBar presentational", () => {
  it("maps centipawns with a clamped sigmoid and mates to 100/0", () => {
    expect(evalBarWhitePct(cp(0))).toBe(50);
    expect(evalBarWhitePct(cp(400))).toBe(
      Math.round(scoreToBarFraction(cp(400)) * 100),
    );
    expect(evalBarWhitePct(cp(400))).toBeGreaterThan(50);
    expect(evalBarWhitePct(cp(-400))).toBeLessThan(50);
    // Clamped at +/-1000 centipawns.
    expect(evalBarWhitePct(cp(1000))).toBe(evalBarWhitePct(cp(5000)));
    expect(evalBarWhitePct(cp(-1000))).toBe(evalBarWhitePct(cp(-5000)));
    expect(evalBarWhitePct(mate(3))).toBe(100);
    expect(evalBarWhitePct(mate(-2))).toBe(0);
  });

  it("builds plain-language labels without engine wording", () => {
    expect(evalBarAriaLabel(cp(0))).toBe("Evaluation: equal");
    expect(evalBarAriaLabel(cp(40))).toBe("Evaluation: White +0.4");
    expect(evalBarAriaLabel(cp(-210))).toBe("Evaluation: Black +2.1");
    expect(evalBarAriaLabel(mate(3))).toBe("White has mate in 3");
    expect(evalBarAriaLabel(mate(-2))).toBe("Black has mate in 2");
    for (const score of [cp(0), cp(40), cp(-210), mate(3), mate(-2)]) {
      expect(evalBarAriaLabel(score)).not.toMatch(/engine|Stockfish/i);
    }
  });

  it("renders tokens only, aria-hidden segments and a constant reserved slot", () => {
    const out = renderToStaticMarkup(
      <EvalBar score={cp(40)} orientation="white" />,
    );
    expect(out).toContain('data-eval-bar="ready"');
    expect(out).toContain(
      `data-eval-white-pct="${evalBarWhitePct(cp(40))}"`,
    );
    expect(out).toContain('role="img"');
    expect(out).toContain('aria-label="Evaluation: White +0.4"');
    expect(out).toContain("var(--board-bar-slot-h, 12px)");
    expect(out).toContain("var(--eval-bar-h, 8px)");
    expect(out).toContain("bg-ink");
    expect(out).toContain("bg-card");
    expect(out).toContain("bg-paper-deep");
    expect(out).toContain("border-ink-soft");
    expect(out).toContain("bg-amber-text");
    expect(out).toContain("flex-row");
    expect(out).not.toContain("flex-row-reverse");
    expect(out).not.toMatch(/role="status"|aria-live/);
    expect(out).not.toMatch(/#[0-9a-f]{3,8}|rgb\(|rgba\(/i);
    expect(out).not.toContain("tabindex");
    expect(out).toContain('aria-hidden="true"');
    expect(out).toContain("data-eval-white");
    expect(out).toContain("data-eval-black");
  });

  it("mirrors the White share for Black orientation", () => {
    const white = renderToStaticMarkup(
      <EvalBar score={cp(-120)} orientation="white" />,
    );
    const black = renderToStaticMarkup(
      <EvalBar score={cp(-120)} orientation="black" />,
    );
    const pct = evalBarWhitePct(cp(-120));
    expect(white).toContain(`data-eval-white-pct="${pct}"`);
    expect(black).toContain(`data-eval-white-pct="${pct}"`);
    expect(black).toContain("flex-row-reverse");
    expect(white).not.toContain("flex-row-reverse");
  });

  it("shows an empty reserved slot on EvalBarLive when inactive or disabled", () => {
    const inactive = renderToStaticMarkup(
      <EvalBarLive fen="8/8/8/8/8/8/8/K6k w - - 0 1" active={false} />,
    );
    const disabled = renderToStaticMarkup(
      <EvalBarLive fen="8/8/8/8/8/8/8/K6k w - - 0 1" enabled={false} />,
    );
    for (const out of [inactive, disabled]) {
      expect(out).toContain('data-eval-bar="empty"');
      expect(out).toContain("var(--board-bar-slot-h, 12px)");
      expect(out).not.toContain('role="img"');
      expect(out).not.toMatch(/role="status"|aria-live/);
    }
  });

  it("shows the empty slot before the first result arrives", () => {
    const out = renderToStaticMarkup(
      <EvalBarLive fen="8/8/8/8/8/8/8/K6k w - - 0 1" />,
    );
    expect(out).toContain('data-eval-bar="empty"');
    expect(out).not.toContain('role="img"');
  });
});

describe("EvalBarController lifecycle", () => {
  afterEach(() => {
    vi.useRealTimers();
    clearEvalScoreCache();
  });

  it("debounces 120 ms, searches 300 ms and caches per FEN", async () => {
    vi.useFakeTimers();
    const fake = fakeEngine();
    const loadEngine = vi.fn(async () => fake.engine);
    const cache = new Map<string, EngineScore>();
    const controller = new EvalBarController({ loadEngine, cache });
    const snaps: EvalBarSnapshot[] = [];
    controller.subscribe((snapshot) => snaps.push(snapshot));

    controller.setInput({ fen: "fen-a", active: true, enabled: true });
    expect(snaps.at(-1)?.status).toBe("loading");
    await vi.advanceTimersByTimeAsync(119);
    expect(loadEngine).not.toHaveBeenCalled();
    expect(fake.calls).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(loadEngine).toHaveBeenCalledTimes(1);
    expect(fake.calls).toEqual([
      expect.objectContaining({ fen: "fen-a", movetimeMs: 300 }),
    ]);
    expect(snaps.at(-1)).toEqual({
      status: "ready",
      score: { type: "cp", value: 0 },
    });
    expect(cache.get("fen-a")).toEqual({ type: "cp", value: 0 });

    // Same FEN again (after a different one): cache hit, no new search.
    controller.setInput({ fen: "fen-b", active: true, enabled: true });
    await vi.advanceTimersByTimeAsync(120);
    await flush();
    expect(fake.calls.map((call) => call.fen)).toEqual(["fen-a", "fen-b"]);
    controller.setInput({ fen: "fen-a", active: true, enabled: true });
    expect(snaps.at(-1)).toEqual({
      status: "ready",
      score: { type: "cp", value: 0 },
    });
    await vi.advanceTimersByTimeAsync(200);
    expect(fake.calls).toHaveLength(2);

    controller.dispose();
    expect(fake.disposeCount()).toBe(1);
  });

  it("keeps only the latest FEN and ignores stale results", async () => {
    vi.useFakeTimers();
    const fake = fakeEngine();
    const pendingA = deferred<{ score: EngineScore }>();
    const pendingB = deferred<{ score: EngineScore }>();
    fake.setHandler((fen) => (fen === "fen-a" ? pendingA.promise : pendingB.promise));
    const cache = new Map<string, EngineScore>();
    const controller = new EvalBarController({
      loadEngine: async () => fake.engine,
      cache,
    });
    const snaps: EvalBarSnapshot[] = [];
    controller.subscribe((snapshot) => snaps.push(snapshot));

    controller.setInput({ fen: "fen-a", active: true, enabled: true });
    await vi.advanceTimersByTimeAsync(120);
    await flush();
    expect(fake.calls).toHaveLength(1);
    const signalA = fake.calls[0]?.signal;
    expect(signalA?.aborted).toBe(false);

    controller.setInput({ fen: "fen-b", active: true, enabled: true });
    expect(signalA?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(120);
    await flush();
    expect(fake.calls.map((call) => call.fen)).toEqual(["fen-a", "fen-b"]);

    // A finishes late: ignored, never cached.
    pendingA.resolve({ score: cp(500) });
    await flush();
    expect(cache.has("fen-a")).toBe(false);
    expect(snaps.at(-1)?.status).toBe("loading");

    pendingB.resolve({ score: cp(-120) });
    await flush();
    expect(snaps.at(-1)).toEqual({
      status: "ready",
      score: { type: "cp", value: -120 },
    });
    expect(cache.get("fen-b")).toEqual({ type: "cp", value: -120 });
    controller.dispose();
  });

  it("disposes the engine when inactive, disabled, hidden or unmounted", async () => {
    vi.useFakeTimers();
    const fake = fakeEngine();
    const controller = new EvalBarController({
      loadEngine: async () => fake.engine,
      cache: new Map(),
    });
    const snaps: EvalBarSnapshot[] = [];
    controller.subscribe((snapshot) => snaps.push(snapshot));

    controller.setInput({ fen: "fen-a", active: true, enabled: true });
    await vi.advanceTimersByTimeAsync(120);
    await flush();
    expect(snaps.at(-1)?.status).toBe("ready");
    expect(fake.disposeCount()).toBe(0);

    controller.setInput({ fen: "fen-a", active: false, enabled: true });
    expect(fake.disposeCount()).toBe(1);
    expect(snaps.at(-1)).toEqual({ status: "idle", score: null });

    // Re-activating the same FEN shows the cached score without the engine.
    controller.setInput({ fen: "fen-a", active: true, enabled: true });
    expect(snaps.at(-1)?.status).toBe("ready");
    expect(fake.calls).toHaveLength(1);
    expect(fake.disposeCount()).toBe(1);

    controller.setInput({ fen: "fen-a", active: true, enabled: false });
    expect(fake.disposeCount()).toBe(1);
    expect(snaps.at(-1)).toEqual({ status: "idle", score: null });

    controller.setInput({ fen: "fen-b", active: true, enabled: true });
    controller.setHidden(true);
    expect(snaps.at(-1)).toEqual({ status: "idle", score: null });
    await vi.advanceTimersByTimeAsync(500);
    expect(fake.calls).toHaveLength(1);

    controller.setHidden(false);
    await vi.advanceTimersByTimeAsync(120);
    await flush();
    expect(fake.calls.map((call) => call.fen)).toEqual(["fen-a", "fen-b"]);

    const beforeDispose = fake.disposeCount();
    expect(beforeDispose).toBe(1);
    controller.dispose();
    expect(fake.disposeCount()).toBe(beforeDispose + 1);
    // Disposed controller ignores later input.
    controller.setInput({ fen: "fen-c", active: true, enabled: true });
    await vi.advanceTimersByTimeAsync(500);
    expect(fake.calls.map((call) => call.fen)).not.toContain("fen-c");
  });

  it("fails silently when the engine cannot load or rejects", async () => {
    vi.useFakeTimers();
    const failingLoad = new EvalBarController({
      loadEngine: async () => {
        throw new Error("chunk missing");
      },
      cache: new Map(),
    });
    const snaps: EvalBarSnapshot[] = [];
    failingLoad.subscribe((snapshot) => snaps.push(snapshot));
    failingLoad.setInput({ fen: "fen-a", active: true, enabled: true });
    await vi.advanceTimersByTimeAsync(120);
    await flush();
    expect(snaps.at(-1)).toEqual({ status: "failed", score: null });
    failingLoad.dispose();

    const fake = fakeEngine();
    fake.setHandler(async () => {
      throw new Error("worker crashed");
    });
    const failingSearch = new EvalBarController({
      loadEngine: async () => fake.engine,
      cache: new Map(),
    });
    const searchSnaps: EvalBarSnapshot[] = [];
    failingSearch.subscribe((snapshot) => searchSnaps.push(snapshot));
    failingSearch.setInput({ fen: "fen-a", active: true, enabled: true });
    await vi.advanceTimersByTimeAsync(120);
    await flush();
    expect(searchSnaps.at(-1)).toEqual({ status: "failed", score: null });
    expect(fake.disposeCount()).toBe(1);
    failingSearch.dispose();
  });

  it("ignores malformed scores without throwing", async () => {
    vi.useFakeTimers();
    const fake = fakeEngine();
    fake.setHandler(async () => ({ score: { type: "cp", value: Number.NaN } }));
    const controller = new EvalBarController({
      loadEngine: async () => fake.engine,
      cache: new Map(),
    });
    const snaps: EvalBarSnapshot[] = [];
    controller.subscribe((snapshot) => snaps.push(snapshot));
    controller.setInput({ fen: "fen-a", active: true, enabled: true });
    await vi.advanceTimersByTimeAsync(120);
    await flush();
    expect(snaps.at(-1)).toEqual({ status: "failed", score: null });
    controller.dispose();
  });
});

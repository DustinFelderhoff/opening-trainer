import { readFileSync } from "node:fs";
import { Chess } from "chess.js";
import { describe, expect, it, vi } from "vitest";
import {
  branchScenarios,
  runAttempt,
  runNode,
  runReply,
  startRun,
  type BranchRun,
} from "./branchDrill";
import {
  ENGINE_DEPTH,
  ENGINE_ELO,
  ENGINE_ELOS,
  ENGINE_REPLY_TIMEOUT_MS,
  ENGINE_REPLY_RETRY_TIMEOUT_MS,
  ENGINE_LINES,
  engineAdvance,
  type EngineApi,
} from "./branchEngine";
import { parseLondonContent, type LondonContent } from "./londonContent";

const { tree } = parseLondonContent(
  JSON.parse(readFileSync(new URL("../../content/london/tree.json", import.meta.url), "utf8")),
  JSON.parse(readFileSync(new URL("../../content/london/patterns.json", import.meta.url), "utf8")),
) as LondonContent;

function offBookRun(): BranchRun {
  const book = branchScenarios(tree, 0).sort((a, b) => a.nodes.length - b.nodes.length)[0];
  let run = startRun(tree, book, 0);
  for (let i = 0; i < book.nodes.length; i += 1) {
    const node = runNode(tree, book, run)!;
    run = runAttempt(tree, book, run, node.correctUci.slice(0, 2), node.correctUci.slice(2, 4)).run;
    if (i < book.nodes.length - 1) run = runReply(tree, book, run);
  }
  return run;
}

function fakeApi(overrides: Partial<EngineApi> = {}) {
  const calls: string[] = [];
  const api: EngineApi = {
    async playMove(fen, options) {
      calls.push(`play:${options.elo}`);
      const move = new Chess(fen).moves({ verbose: true })[0];
      return `${move.from}${move.to}`;
    },
    async analyseLines(fen, options) {
      calls.push(`lines:${options.multiPv}:${options.depth}`);
      const moves = new Chess(fen).moves({ verbose: true });
      return {
        lines: moves.slice(0, 3).map((m, i) => ({
          uci: `${m.from}${m.to}`,
          score: { type: "cp" as const, value: 30 - i * 5 },
          pv: [`${m.from}${m.to}`],
        })),
      };
    },
    dispose() {},
    ...overrides,
  };
  return { api, calls };
}

describe("engineAdvance", () => {
  it("checks the opponent's best, plays Black's reply as a ~1500 opponent, then lists good moves at a fixed depth", async () => {
    const run = offBookRun();
    expect(run.phase).toBe("reply");
    const { api, calls } = fakeApi();
    const next = await engineAdvance(run, api);
    expect(calls).toEqual([
      `lines:1:${ENGINE_DEPTH}`,
      `play:${ENGINE_ELO}`,
      `lines:${ENGINE_LINES}:${ENGINE_DEPTH}`,
    ]);
    expect(next.slip ?? null).toBeNull();
    expect(ENGINE_ELO).toBe(1500);
    expect(next.phase).toBe("move");
    expect(next.lines).toHaveLength(3);
    expect(next.lastMove?.san).toBeTruthy();
    expect(next.engine).toBe(true);
    expect(next.fen).not.toBe(run.fen);
  });

  it("uses the Play on human opponent dispatch when Human-like is selected", async () => {
    const seen: Array<{ difficulty: string; humanReady?: boolean }> = [];
    const { api } = fakeApi({
      async playOpponentMove(fen, options) {
        seen.push({ difficulty: options.difficulty, humanReady: options.humanReady });
        const move = new Chess(fen).moves({ verbose: true })[0];
        return `${move.from}${move.to}`;
      },
    });
    const next = await engineAdvance(offBookRun(), api, undefined, undefined, {
      difficulty: "human",
      humanReady: true,
    });
    expect(seen).toEqual([{ difficulty: "human", humanReady: true }]);
    expect(next.phase).toBe("move");
    expect(next.engine).toBe(true);
  });

  it("uses the chosen opponent strength", async () => {
    const calls: number[] = [];
    const { api } = fakeApi({
      async playMove(fen, options) {
        calls.push(options.elo);
        const move = new Chess(fen).moves({ verbose: true })[0];
        return `${move.from}${move.to}`;
      },
    });
    await engineAdvance(offBookRun(), api, undefined, ENGINE_ELOS.weaker);
    expect(calls).toEqual([1320]);
  });

  it("keeps a slip when the opponent's reply costs a lot of win chance, with a hint that names no move", async () => {
    const run = offBookRun();
    const { api } = fakeApi({
      async analyseLines(fen, options) {
        const moves = new Chess(fen).moves({ verbose: true });
        const m = moves[0];
        const score = options.multiPv === 1 ? 20 : 350;
        return {
          lines: [
            { uci: `${m.from}${m.to}`, score: { type: "cp" as const, value: score }, pv: [`${m.from}${m.to}`] },
          ],
        };
      },
    });
    const next = await engineAdvance(run, api);
    expect(next.slip?.fenBefore).toBe(run.fen);
    expect(next.slip?.uci).toMatch(/^[a-h][1-8][a-h][1-8]/);
    expect(typeof next.slip?.idea).toBe("string");
    expect(next.slip?.idea).not.toMatch(/[a-h][1-8]/);
    expect(next.punish ?? null).toBeNull();
  });

  it("does not call a small drop a slip", async () => {
    const { api } = fakeApi({
      async analyseLines(fen, options) {
        const m = new Chess(fen).moves({ verbose: true })[0];
        return {
          lines: [
            { uci: `${m.from}${m.to}`, score: { type: "cp" as const, value: options.multiPv === 1 ? 20 : 60 }, pv: [`${m.from}${m.to}`] },
          ],
        };
      },
    });
    expect((await engineAdvance(offBookRun(), api)).slip ?? null).toBeNull();
  });

  it("falls back to Easy when a stuck Play on reply never resolves", async () => {
    vi.useFakeTimers();
    try {
      const { api, calls } = fakeApi({
        async playOpponentMove() {
          return new Promise<string>(() => {});
        },
      });
      const promise = engineAdvance(offBookRun(), api, undefined, undefined, {
        difficulty: "human",
        humanReady: false,
      });
      await vi.advanceTimersByTimeAsync(ENGINE_REPLY_TIMEOUT_MS + ENGINE_REPLY_RETRY_TIMEOUT_MS);
      const next = await Promise.race([promise, Promise.resolve("pending")]);
      expect(next).not.toBe("pending");
      expect((next as BranchRun).phase).toBe("move");
      expect(calls).toContain(`play:${ENGINE_ELOS.club}`);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ends the run instead of hanging when the engine fails", async () => {
    const { api } = fakeApi({
      async playMove() {
        throw new Error("worker crashed");
      },
    });
    const next = await engineAdvance(offBookRun(), api);
    expect(next.phase).toBe("done");
    expect(next.engineError).toBe(true);
  });

  it("ends the run when the engine returns no candidate moves", async () => {
    const { api } = fakeApi({
      async analyseLines() {
        return { lines: [] };
      },
    });
    const next = await engineAdvance(offBookRun(), api);
    expect(next.phase).toBe("done");
    expect(next.engineError).toBe(true);
  });

  it("passes an abort through so a leaving learner never gets a late move", async () => {
    const { api } = fakeApi({
      async playMove() {
        const error = new Error("aborted");
        error.name = "AbortError";
        throw error;
      },
    });
    await expect(engineAdvance(offBookRun(), api)).rejects.toMatchObject({ name: "AbortError" });
  });

  it("only searches when the engine owes a reply or analysis", async () => {
    const run = offBookRun();
    const { api, calls } = fakeApi();
    expect(await engineAdvance({ ...run, phase: "move" }, api)).toMatchObject({ phase: "move" });
    expect(calls).toEqual([]);
  });
});

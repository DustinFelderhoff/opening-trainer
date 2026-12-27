import { readFileSync } from "node:fs";
import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import { branchScenarios, runAttempt, runEngineLines, startRun } from "./branchDrill";
import {
  bookMistakes,
  isMistakeId,
  mistakeById,
  mistakeRun,
  mistakesFromPack,
  MISTAKE_PREFIX,
} from "./branchMistakes";
import type { CoachPack } from "./coachPack";
import { parseLondonContent, type LondonContent } from "./londonContent";
import { IDEA_FREE_PIECE } from "./puzzleIdea";

const { tree } = parseLondonContent(
  JSON.parse(readFileSync(new URL("../../content/london/tree.json", import.meta.url), "utf8")),
  JSON.parse(readFileSync(new URL("../../content/london/patterns.json", import.meta.url), "utf8")),
) as LondonContent;

const BEFORE = "rnbqkbnr/pppp1ppp/4p3/8/3P4/5N2/PPP1PPPP/RNBQKB1R b KQkq - 1 2";
const AFTER = (() => {
  const c = new Chess(BEFORE);
  c.move("Qh4");
  return c.fen();
})();

function puzzle(overrides: Record<string, unknown> = {}) {
  return {
    id: "cr-1",
    type: "crush_puzzle",
    sideToMove: "white",
    phase: "opening",
    fen: AFTER,
    solutionUci: ["f3h4"],
    source: { playedUci: "d8h4", playedSan: "Qh4", moveNumber: 3 },
    ...overrides,
  };
}

const pack = (list: unknown[]) => ({ crushPuzzles: list }) as unknown as CoachPack;

describe("mistakesFromPack", () => {
  it("keeps valid opening mistakes from White games with a fixed hint", () => {
    const [m] = mistakesFromPack(pack([puzzle()]));
    expect(m.id).toBe(`${MISTAKE_PREFIX}cr-1`);
    expect(m.fen).toBe(AFTER);
    expect(m.opponentSan).toBe("Qh4");
    expect(m.moveNumber).toBe(3);
    expect(m.idea).toBe(IDEA_FREE_PIECE);
    expect(isMistakeId(m.id)).toBe(true);
    expect(isMistakeId("a>b")).toBe(false);
    expect(mistakeById([m], m.id)).toBe(m);
    expect(mistakeById([m], "mistake:none")).toBeNull();
  });

  it("skips other phases, Black games and anything that does not replay", () => {
    const list = [
      puzzle({ id: "mid", phase: "middlegame" }),
      puzzle({ id: "black", sideToMove: "black" }),
      puzzle({ id: "badfen", fen: "nope" }),
      puzzle({ id: "illegal", solutionUci: ["a1a8"] }),
      puzzle({ id: "empty", solutionUci: [] }),
      puzzle({ id: "badmove", source: { playedUci: "zz", playedSan: "Qh4", moveNumber: 3 } }),
      puzzle({ id: "nosan", source: { playedUci: "d8h4", playedSan: "", moveNumber: 3 } }),
      puzzle({ id: "ok" }),
    ];
    expect(mistakesFromPack(pack(list)).map((m) => m.id)).toEqual([`${MISTAKE_PREFIX}ok`]);
    expect(mistakesFromPack(null)).toEqual([]);
    expect(mistakesFromPack({} as CoachPack)).toEqual([]);
  });
});

describe("common mistakes at book positions (shipped data)", () => {
  const data = JSON.parse(
    readFileSync(new URL("../../content/london/mistakes.json", import.meta.url), "utf8"),
  ) as { items: unknown[] };
  const common = bookMistakes(tree, data);

  it("every shipped entry replays on the live tree and is kept", () => {
    expect(data.items.length).toBeGreaterThanOrEqual(10);
    expect(common).toHaveLength(data.items.length);
    expect(new Set(common.map((m) => m.id)).size).toBe(common.length);
    for (const m of common) {
      expect(m.kind).toBe("book");
      expect(m.fenBefore).toBeTruthy();
      expect(m.idea.length).toBeGreaterThan(0);
      expect(m.idea).not.toMatch(/[a-h][1-8]/);
    }
  });

  it("each one is a real position where the punishing move is accepted and explained plainly", () => {
    const book = branchScenarios(tree, 3)[0];
    for (const m of common) {
      const run = mistakeRun(m, 3);
      const first = m.solutionUci[0];
      const result = runAttempt(tree, book, run, first.slice(0, 2), first.slice(2, 4));
      expect(result.outcome).toBe("correct");
      const lines = result.run.punish ?? [];
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line.length).toBeLessThanOrEqual(110);
        expect(line).not.toMatch(/engine|Stockfish|\[CONFIRM|centipawn|\bcp\b/i);
      }
    }
  });

  it("skips malformed or unknown entries without throwing", () => {
    const bad = {
      items: [
        ["no-such-node", "e7e5", "e2e4"],
        [common[0] ? "d5" : "d5", "zz", "e2e4"],
        ["d5", "a7a6", ""],
        "nope",
        [1, 2, 3],
      ],
    };
    expect(bookMistakes(tree, bad)).toEqual([]);
    expect(bookMistakes(tree, null)).toEqual([]);
    expect(bookMistakes(tree, {})).toEqual([]);
  });
});

describe("mistakeRun", () => {
  const [m] = mistakesFromPack(pack([puzzle()]));
  const book = branchScenarios(tree, 3)[0];

  it("starts on the position after their mistake with their move as the last move", () => {
    const run = mistakeRun(m, 3);
    expect(run.fen).toBe(AFTER);
    expect(run.phase).toBe("move");
    expect(run.engine).toBe(true);
    expect(run.lastMove).toEqual({ from: "d8", to: "h4", san: "Qh4" });
    expect(run.slip?.idea).toBe(IDEA_FREE_PIECE);
  });

  it("accepts only the winning move, explains it, and stops at a shallow depth", () => {
    const run = mistakeRun(m, 3);
    const wrong = runAttempt(tree, book, run, "a2", "a3");
    expect(wrong.outcome).toBe("wrong");
    expect(wrong.grade).toBeNull();
    const right = runAttempt(tree, book, run, "f3", "h4");
    expect(right.outcome).toBe("correct");
    expect(right.grade).toBeNull();
    expect(right.run.punish).toEqual([
      "Black's queen on h4 is unprotected.",
      "Take the queen with Nxh4.",
      "In the main line you win a queen.",
    ]);
    expect(right.run.phase).toBe("done");
  });

  it("keeps playing against the opponent when play-on is chosen", () => {
    const right = runAttempt(tree, book, mistakeRun(m, 0), "f3", "h4");
    expect(right.run.phase).toBe("reply");
    expect(right.run.engine).toBe(true);
    const next = runEngineLines(
      { ...right.run, phase: "think" },
      [{ uci: "a2a3", score: { type: "cp", value: 5 } }],
    );
    expect(next.punish).toBeNull();
    expect(startRun(tree, book).engine).toBe(false);
  });
});

import { describe, expect, it, vi } from "vitest";
import { encodeCompactJson } from "./codec";
import type { CoachPack, CoachPuzzle } from "./coachPack";
import { decodeCoachPackBytes, validateCoachPack } from "./coachPackValidation";
import {
  buildCrushSections,
  crushNextLabel,
  crushPhaseOfPuzzle,
  crushPatternOfPuzzle,
  groupCrushPatterns,
} from "./crush";
import { buildCrushPuzzles } from "./coach/puzzles";

vi.mock("./storage", () => ({
  getMetaValue: vi.fn(),
  setMetaValue: vi.fn(),
}));
import { loadStoredCoachPack } from "./coachHistory";
import { getMetaValue } from "./storage";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const GAME_URL = "https://www.chess.com/game/live/12345678";

function puzzle(overrides: Partial<CoachPuzzle> & Pick<CoachPuzzle, "id">): CoachPuzzle {
  const base: Omit<CoachPuzzle, "id"> = {
    type: "crush_puzzle",
    title: `Crush the mistake — move 5 vs rival`,
    fen: START,
    sideToMove: "white",
    solutionSan: ["e4", "e5"],
    solutionUci: ["e2e4", "e7e5"],
    bestMove: { san: "e4", uci: "e2e4" },
    motifTags: [],
    motifEvidence: ["Opponent blundered with c6 at move 5."],
    evaluation: {
      bestForMover: { winPct: 70 },
      secondForMover: { winPct: 55 },
      gapWinPct: 15,
      gapCp: 90,
      multipv: 4,
      depth: 16,
      secondBestMoveSan: "d4",
    },
    source: {
      username: "tester",
      gameUrl: GAME_URL,
      gameDate: "2026-12-19T00:00:00.000Z",
      ply: 10,
      moveNumber: 5,
      color: "white",
      opponent: "rival",
      opponentRating: 900,
      openingEco: "B10",
      openingName: "Caro-Kann",
      playedSan: "c6",
      playedUci: "c7c6",
      classification: "blunder",
      winPctLoss: 25,
      cpLoss: 350,
      evalBefore: { kind: "cp", cp: 0 },
      evalAfter: { kind: "cp", cp: 60 },
      bestMoveSan: "e4",
      result: "win",
    },
  };
  return { ...base, ...overrides };
}

function packWith(crushPuzzles: unknown[]): unknown {
  return {
    schema: "coach-pack",
    schemaVersion: 1,
    generatedAt: "2026-12-20T12:00:00.000Z",
    username: "tester",
    visibility: "private-personal-data",
    source: {
      api: "Chess.com Published-Data API (public games, no login)",
      gamesAnalysed: 1,
      requestedGames: 100,
      months: ["2026-12"],
      sampleNote: "synthetic",
    },
    analysisSettings: {
      engine: "Stockfish 17.1 lite-single",
      mainPassDepth: 14,
      mainPassMultiPv: 1,
      puzzlePassDepth: 16,
      puzzlePassMultiPv: 4,
    },
    games: [{ id: "g1", url: GAME_URL }],
    puzzles: [],
    crushPuzzles,
    openingCards: [],
    patterns: {},
  };
}

describe("crush phase classification", () => {
  it("uses the stored phase when present", () => {
    expect(crushPhaseOfPuzzle(puzzle({ id: "a", phase: "endgame" }))).toBe("endgame");
    expect(crushPhaseOfPuzzle(puzzle({ id: "b", phase: "middlegame" }))).toBe("middlegame");
    expect(crushPhaseOfPuzzle(puzzle({ id: "c", phase: "opening" }))).toBe("opening");
  });

  it("falls back to the build-time phaseFor logic for older packs without a phase", () => {
    const legacy = (moveNumber: number, fen = START) =>
      puzzle({
        id: `old-${moveNumber}`,
        fen,
        source: {
          ...puzzle({ id: "base" }).source,
          moveNumber,
        },
      });
    expect(crushPhaseOfPuzzle(legacy(1))).toBe("opening");
    expect(crushPhaseOfPuzzle(legacy(10))).toBe("opening");
    expect(crushPhaseOfPuzzle(legacy(11))).toBe("middlegame");
    expect(crushPhaseOfPuzzle(legacy(40))).toBe("middlegame");
    const endgameFen = "8/8/8/8/8/4k3/4p3/4K3 w - - 0 40";
    expect(crushPhaseOfPuzzle(legacy(40, endgameFen))).toBe("endgame");
    expect(crushPhaseOfPuzzle(legacy(5, endgameFen))).toBe("endgame");
    const invalid = puzzle({
      id: "bad",
      source: { ...puzzle({ id: "x" }).source, moveNumber: 15 },
    });
    (invalid as { phase?: unknown }).phase = "late";
    expect(crushPhaseOfPuzzle(invalid)).toBe("middlegame");
  });
});

describe("crushNextLabel", () => {
  it("walks the section, then chains the next section, then offers another run", () => {
    expect(
      crushNextLabel({ hasNextInSection: true, hasNextSection: true }),
    ).toBe("Next puzzle");
    expect(
      crushNextLabel({ hasNextInSection: true, hasNextSection: false }),
    ).toBe("Next puzzle");
    expect(
      crushNextLabel({ hasNextInSection: false, hasNextSection: true }),
    ).toBe("Next section");
    expect(
      crushNextLabel({ hasNextInSection: false, hasNextSection: false }),
    ).toBe("Another run");
  });
});

describe("crush opponent mistake patterns", () => {
  it("groups by what the opponent played, with counts and distinct games", () => {
    const otherGame = "https://www.chess.com/game/live/99999999";
    const items = [
      puzzle({ id: "p1", source: { ...puzzle({ id: "x" }).source, playedSan: "Nf6", gameUrl: GAME_URL } }),
      puzzle({
        id: "p2",
        source: { ...puzzle({ id: "x" }).source, playedSan: "Nh5", gameUrl: otherGame },
      }),
      puzzle({
        id: "p3",
        source: { ...puzzle({ id: "x" }).source, playedSan: "Nf6", gameUrl: GAME_URL },
      }),
      puzzle({
        id: "p4",
        source: {
          ...puzzle({ id: "x" }).source,
          playedSan: "c6",
          classification: "mistake",
          gameUrl: GAME_URL,
        },
      }),
      puzzle({
        id: "p5",
        source: {
          ...puzzle({ id: "x" }).source,
          playedSan: "Qxd5+",
          classification: "blunder",
          gameUrl: otherGame,
        },
      }),
      puzzle({ id: "p6", motifTags: ["hanging_piece"], source: { ...puzzle({ id: "x" }).source } }),
    ];
    expect(crushPatternOfPuzzle(items[0])).toMatchObject({
      key: "Blunder:knight move",
      label: "Blunder: knight move",
    });
    expect(crushPatternOfPuzzle(items[4]).label).toBe("Blunder: queen capture");
    expect(crushPatternOfPuzzle(items[5]).label).toBe("Hanging piece");
    expect(crushPatternOfPuzzle(items[3]).label).toBe("Mistake: pawn move");

    const groups = groupCrushPatterns(items);
    expect(groups[0]).toEqual({
      key: "Blunder:knight move",
      label: "Blunder: knight move",
      count: 3,
      games: 2,
    });
    const byKey = new Map(groups.map((group) => [group.key, group]));
    expect(byKey.get("m:hanging_piece")).toMatchObject({ count: 1, games: 1 });
    expect(byKey.get("Mistake:pawn move")).toMatchObject({ count: 1, games: 1 });
    expect(byKey.get("Blunder:queen capture")).toMatchObject({ count: 1, games: 1 });
    expect(groups.reduce((sum, group) => sum + group.count, 0)).toBe(items.length);
  });

  it("splits puzzles into opening, middlegame and endgame sections", () => {
    const puzzles = [
      puzzle({ id: "open", phase: "opening", source: { ...puzzle({ id: "x" }).source, moveNumber: 3 } }),
      puzzle({ id: "mid", phase: "middlegame", source: { ...puzzle({ id: "x" }).source, moveNumber: 22 } }),
      puzzle({
        id: "late",
        phase: "endgame",
        source: { ...puzzle({ id: "x" }).source, moveNumber: 45, gameUrl: "https://www.chess.com/game/live/2" },
      }),
      puzzle({
        id: "legacy-open",
        source: { ...puzzle({ id: "x" }).source, moveNumber: 8 },
      }),
      puzzle({
        id: "legacy-mid",
        source: { ...puzzle({ id: "x" }).source, moveNumber: 18 },
      }),
    ];
    const sections = buildCrushSections(puzzles);
    expect(sections.map((section) => section.phase)).toEqual([
      "opening",
      "middlegame",
      "endgame",
    ]);
    expect(sections.map((section) => section.title)).toEqual([
      "Crush the opening",
      "Crush the middlegame",
      "Crush the endgame",
    ]);
    expect(sections[0].puzzles.map((p) => p.id)).toEqual(["open", "legacy-open"]);
    expect(sections[1].puzzles.map((p) => p.id)).toEqual(["mid", "legacy-mid"]);
    expect(sections[2].puzzles.map((p) => p.id)).toEqual(["late"]);
    expect(sections.map((section) => section.count)).toEqual([2, 2, 1]);
    expect(sections[0].gameCount).toBe(1);
    expect(sections[2].gameCount).toBe(1);
    expect(sections[2].patterns).toEqual([
      { key: "Blunder:pawn move", label: "Blunder: pawn move", count: 1, games: 1 },
    ]);
  });
});

describe("crush puzzle build and validation phase field", () => {
  const fen = "rnbqkbnr/pp1ppppp/2p5/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2";
  const engine = {
    async analyse() {
      return {
        bestMoveUci: "d2d4",
        lines: [
          { multipv: 1, score: { type: "cp", value: 60 }, pvUci: ["d2d4", "d7d5"] },
          { multipv: 2, score: { type: "cp", value: -80 }, pvUci: ["d2d3", "d7d5"] },
        ],
      };
    },
  };

  function analysisWithMove(move: Record<string, unknown>) {
    return {
      id: "game-12345678",
      url: GAME_URL,
      date: "2026-12-20T12:00:00.000Z",
      userColor: "white",
      opponent: { username: "rival", rating: 900 },
      opening: { ecoCode: "B10", ecoName: "Caro-Kann" },
      result: "win",
      moves: [
        {
          ply: 2,
          moveNumber: 1,
          byUser: false,
          classification: "blunder",
          winPctLoss: 25,
          cpLoss: 350,
          fenAfter: fen,
          san: "c6",
          uci: "c7c6",
          evalBefore: { kind: "cp", cp: 0 },
          evalAfter: { kind: "cp", cp: 60 },
          ...move,
        },
      ],
    };
  }

  it("stores the analysis phase on each crush puzzle", async () => {
    const built = await buildCrushPuzzles(engine as never, "tester", [
      analysisWithMove({ phase: "endgame" }) as never,
      analysisWithMove({ moveNumber: 12, phase: undefined }) as never,
    ]);
    expect(built.puzzles).toHaveLength(2);
    expect(built.puzzles[0].phase).toBe("endgame");
    expect(built.puzzles[1].phase).toBe("middlegame");
  });

  it("accepts optional phase and drops invalid crush puzzles instead of rejecting the pack", () => {
    const crush = puzzle({ id: "cr-1", phase: "opening" });
    const withoutPhase = { ...crush } as Record<string, unknown>;
    delete withoutPhase.phase;
    expect(validateCoachPack(packWith([withoutPhase])).ok).toBe(true);
    expect(validateCoachPack(packWith([{ ...withoutPhase, phase: "opening" }])).ok).toBe(true);
    expect(validateCoachPack(packWith([{ ...withoutPhase, phase: "endgame" }])).ok).toBe(true);

    const tooLongSolution = {
      ...crush,
      id: "cr-bad-solution",
      solutionUci: ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5", "a7a6", "b5a4"],
      solutionSan: ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Ba4"],
    };
    const unknownMotif = {
      ...crush,
      id: "cr-bad-motif",
      motifTags: ["not_a_motif"],
    };
    const missingGame = {
      ...crush,
      id: "cr-bad-game",
      source: { ...crush.source, gameUrl: "https://www.chess.com/game/live/00000000" },
    };
    const invalidPhase = { ...crush, id: "cr-bad-phase", phase: "late game" };

    // Old pack: each invalid crush puzzle is dropped, the valid one and the
    // rest of the pack still load (both direct validation and import decode).
    const mixed = packWith([crush, tooLongSolution, unknownMotif, missingGame, invalidPhase]);
    const checked = validateCoachPack(mixed);
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.pack.games).toHaveLength(1);
      expect(checked.pack.crushPuzzles?.map((p) => p.id)).toEqual(["cr-1"]);
    }
    const decoded = decodeCoachPackBytes(encodeCompactJson(mixed));
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.pack.crushPuzzles?.map((p) => p.id)).toEqual(["cr-1"]);
    }

    // A pack with no crushPuzzles at all still loads.
    const { crushPuzzles: _unused, ...withoutCrush } = packWith([]) as Record<string, unknown>;
    const noCrush = validateCoachPack(withoutCrush);
    expect(noCrush.ok).toBe(true);
    if (noCrush.ok) expect(noCrush.pack.crushPuzzles).toBeUndefined();

    // A non-array crushPuzzles container is also ignored rather than fatal.
    const badContainer = validateCoachPack({
      ...(packWith([]) as Record<string, unknown>),
      crushPuzzles: "not-an-array",
    });
    expect(badContainer.ok).toBe(true);
    if (badContainer.ok) expect(badContainer.pack.crushPuzzles).toEqual([]);

    // Personal puzzles stay strict.
    const badPersonal = {
      ...(packWith([]) as Record<string, unknown>),
      puzzles: [
        { ...crush, id: "pz-bad", type: "personal_puzzle", motifTags: ["not_a_motif"] },
      ],
    };
    expect(validateCoachPack(badPersonal).ok).toBe(false);
  });

  it("drops invalid crush puzzles when loading a stored old pack", async () => {
    const crush = puzzle({ id: "cr-old-valid", phase: "opening" });
    const oldBad = {
      ...crush,
      id: "cr-old-bad",
      solutionUci: ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5", "a7a6", "b5a4"],
    };
    const raw = encodeCompactJson(packWith([crush, oldBad]));
    vi.mocked(getMetaValue).mockResolvedValue(raw);
    const loaded = await loadStoredCoachPack();
    expect(loaded).not.toBeNull();
    expect(loaded?.games).toHaveLength(1);
    expect(loaded?.crushPuzzles?.map((p) => p.id)).toEqual(["cr-old-valid"]);
  });

  it("still maps a pack without crushPuzzles", () => {
    const pack = packWith([]) as CoachPack;
    expect(validateCoachPack(pack).ok).toBe(true);
    expect(buildCrushSections(pack.crushPuzzles ?? []).map((s) => s.count)).toEqual([0, 0, 0]);
  });
});

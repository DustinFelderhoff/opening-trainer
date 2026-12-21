import { describe, expect, it } from "vitest";
import { encodeCompactJson } from "./codec";
import {
  accuracyFromAvgWinPctLoss,
  buildGameReview,
  classifyMove,
  computeAccuracy,
  type ReviewAnalysisLike,
} from "./gameReview";
import {
  classificationLabel,
  classificationMark,
  formatEvalText,
  replaySanPrefix,
} from "./gameReviewFormat";
import {
  decodeCoachPackBytes,
  validateCoachPack,
} from "./coachPackValidation";
import type { CoachGameReview, CoachPack } from "./coachPack";

const GAME_URL = "https://www.chess.com/game/live/12345678";

function analysisFixture(): ReviewAnalysisLike {
  return {
    userColor: "white",
    positions: [
      {
        eval: { kind: "cp", cp: 20 },
        bestMoveSan: "e4",
        bestMoveUci: "e2e4",
        pvSan: ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6", "Ba4"],
      },
      {
        eval: { kind: "cp", cp: 25 },
        bestMoveSan: "e5",
        bestMoveUci: "e7e5",
        pvSan: ["e5", "Nf3"],
      },
      {
        eval: { kind: "cp", cp: 500 },
        bestMoveSan: "Nf3",
        bestMoveUci: "g1f3",
        pvSan: ["Nf3"],
      },
    ],
    moves: [
      {
        ply: 1,
        san: "e4",
        uci: "e2e4",
        byUser: true,
        classification: "ok",
        winPctLoss: 0,
        cpLoss: 0,
        evalBefore: { kind: "cp", cp: 20 },
        evalAfter: { kind: "cp", cp: 25 },
        motifs: [],
      },
      {
        ply: 2,
        san: "e5",
        uci: "e7e5",
        byUser: false,
        classification: null,
        winPctLoss: null,
        evalBefore: { kind: "cp", cp: 25 },
        evalAfter: { kind: "cp", cp: 500 },
        motifs: [],
      },
    ],
  };
}

function reviewFixture(): CoachGameReview {
  return buildGameReview(analysisFixture());
}

function packWithReview(review?: CoachGameReview): CoachPack {
  const game: CoachPack["games"][number] = {
    id: "g1",
    url: GAME_URL,
    date: "2026-12-19T00:00:00.000Z",
    timeClass: "rapid",
    timeControl: "600",
    rated: true,
    userColor: "white",
    user: { username: "tester", rating: 800 },
    opponent: { username: "other", rating: 810 },
    result: "win",
    termination: "normal",
    opening: { ecoCode: "A00", ecoName: "Test" },
    family: "Test",
    plyCount: 2,
    userMoves: 1,
    counts: { inaccuracy: 0, mistake: 0, blunder: 0 },
    totalWinPctLoss: 0,
    avgWinPctLossPerUserMove: 0,
    repertoire: null,
  };
  if (review) game.review = review;
  return {
    schema: "coach-pack",
    schemaVersion: 1,
    generatedAt: "2026-12-20T12:00:00.000Z",
    username: "tester",
    visibility: "private-personal-data",
    source: {
      api: "Chess.com Published-Data API (public games, no login)",
      gamesAnalysed: 1,
      requestedGames: 20,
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
    games: [game],
    puzzles: [],
    openingCards: [],
    patterns: {
      totals: {
        games: 1,
        userMoves: 1,
        inaccuracies: 0,
        mistakes: 0,
        blunders: 0,
        classified: 1,
        totalWinPctLoss: 0,
        avgWinPctLossPerUserMove: 0,
        results: { win: 1, draw: 0, loss: 0 },
      },
    },
  };
}

describe("game review accuracy helpers", () => {
  it("computes Lichess-style accuracy from average win% loss", () => {
    expect(accuracyFromAvgWinPctLoss(0)).toBe(100);
    expect(accuracyFromAvgWinPctLoss(10)).toBe(63.6);
    expect(accuracyFromAvgWinPctLoss(1000)).toBe(0);
    expect(accuracyFromAvgWinPctLoss(-5)).toBe(100);
    expect(accuracyFromAvgWinPctLoss(Number.NaN)).toBe(0);
    expect(computeAccuracy([])).toBeNull();
    expect(computeAccuracy([0, 0])).toBe(100);
    expect(computeAccuracy([0, 20])).toBe(accuracyFromAvgWinPctLoss(10));
  });

  it("formats evals and classification marks", () => {
    expect(formatEvalText({ kind: "cp", cp: 120 })).toBe("+1.2");
    expect(formatEvalText({ kind: "cp", cp: -30 })).toBe("-0.3");
    expect(formatEvalText({ kind: "cp", cp: 0 })).toBe("0.0");
    expect(formatEvalText({ kind: "mate", mate: 3 })).toBe("M3");
    expect(formatEvalText({ kind: "mate", mate: -2 })).toBe("-M2");
    expect(formatEvalText({ kind: "terminal", winner: "white" })).toBe("1-0");
    expect(formatEvalText({ kind: "terminal", winner: "draw" })).toBe("½-½");
    expect(formatEvalText(null)).toBe("—");
    expect(formatEvalText(undefined)).toBe("—");
    expect(classificationMark("blunder")).toBe("??");
    expect(classificationMark("mistake")).toBe("?");
    expect(classificationMark("inaccuracy")).toBe("?!");
    expect(classificationMark("ok")).toBe("");
    expect(classificationLabel("inaccuracy")).toBe("Inaccuracy");
  });

  it("replays only the legal SAN prefix and truncates illegal/truncated reviews", () => {
    const legal = replaySanPrefix([{ san: "e4" }, { san: "e5" }, { san: "Nf3" }]);
    expect(legal.moves).toHaveLength(3);
    expect(legal.fens).toHaveLength(4);

    const illegalMidway = replaySanPrefix([
      { san: "e4" },
      { san: "Qh5" },
      { san: "e5" },
    ]);
    expect(illegalMidway.moves.map((m) => m.san)).toEqual(["e4"]);
    expect(illegalMidway.fens).toHaveLength(2);

    const zeroLegal = replaySanPrefix([{ san: "not-a-move" }, { san: "e4" }]);
    expect(zeroLegal.moves).toHaveLength(0);
    expect(zeroLegal.fens).toHaveLength(1);
  });
});

describe("game review building", () => {
  it("classifies moves for either colour using the shared thresholds", () => {
    const userBlunder = classifyMove(
      { kind: "cp", cp: 0 },
      { kind: "cp", cp: -400 },
      "white",
    );
    expect(userBlunder.classification).toBe("blunder");
    expect(userBlunder.cpLoss).toBe(400);
    const opponentBlunder = classifyMove(
      { kind: "cp", cp: 25 },
      { kind: "cp", cp: 500 },
      "black",
    );
    expect(opponentBlunder.classification).toBe("blunder");
    expect(opponentBlunder.winLoss).toBeGreaterThan(20);
    expect(
      classifyMove({ kind: "cp", cp: 0 }, { kind: "cp", cp: -10 }, "white").classification,
    ).toBe("ok");
    expect(
      classifyMove({ kind: "cp", cp: 0 }, { kind: "cp", cp: -80 }, "white").classification,
    ).toBe("inaccuracy");
  });

  it("maps both sides into a compact review with start eval and accuracy", () => {
    const review = buildGameReview(analysisFixture());
    expect(review.startEval).toEqual({ kind: "cp", cp: 20 });
    expect(review.startWinPctWhite).toBeGreaterThan(50);
    expect(review.moves).toHaveLength(2);
    const [first, second] = review.moves;
    expect(first).toMatchObject({
      ply: 1,
      san: "e4",
      uci: "e2e4",
      byUser: true,
      classification: "ok",
      winPctLoss: 0,
      cpLoss: 0,
      evalAfter: { kind: "cp", cp: 25 },
      bestMoveSan: "e4",
      bestMoveUci: "e2e4",
    });
    expect(first.pvSan).toHaveLength(6);
    expect(second).toMatchObject({
      ply: 2,
      san: "e5",
      byUser: false,
      classification: "blunder",
      evalAfter: { kind: "cp", cp: 500 },
      bestMoveSan: "e5",
      bestMoveUci: "e7e5",
      pvSan: ["e5", "Nf3"],
    });
    expect(second.winPctLoss).toBeGreaterThan(20);
    expect(second.winPctWhiteAfter).toBeGreaterThan(50);
    expect(second.cpLoss).toBe(475);
    expect(review.accuracy.user).toBe(100);
    expect(review.accuracy.opponent).toBe(
      accuracyFromAvgWinPctLoss(second.winPctLoss),
    );
  });

  it("keeps mate/terminal evals and handles a side with no moves", () => {
    const review = buildGameReview({
      userColor: "black",
      positions: [
        { eval: { kind: "mate", mate: 2 }, bestMoveSan: "Qh7#", bestMoveUci: "d3h7" },
        { eval: { kind: "terminal", winner: "white" } },
      ],
      moves: [
        {
          ply: 1,
          san: "Qh7#",
          uci: "d3h7",
          byUser: false,
          classification: "ok",
          winPctLoss: 0,
          cpLoss: null,
          evalBefore: { kind: "mate", mate: 2 },
          evalAfter: { kind: "terminal", winner: "white" },
        },
      ],
    });
    expect(review.startEval).toEqual({ kind: "mate", mate: 2 });
    expect(review.startWinPctWhite).toBe(100);
    expect(review.moves[0].evalAfter).toEqual({ kind: "terminal", winner: "white" });
    expect(review.moves[0].winPctWhiteAfter).toBe(100);
    expect(review.accuracy.user).toBeNull();
    expect(review.accuracy.opponent).toBe(100);
  });

  it("marks missing or unusable evals as unknown and excludes them from accuracy", () => {
    const review = buildGameReview({
      userColor: "white",
      positions: [],
      moves: [
        {
          ply: 1,
          san: "e4",
          uci: "e2e4",
          byUser: true,
          classification: "ok",
          winPctLoss: 10,
          cpLoss: 0,
          evalBefore: { kind: "cp", cp: 0 },
          evalAfter: { kind: "cp", cp: -100 },
        },
        {
          ply: 2,
          san: "e5",
          uci: "e7e5",
          byUser: true,
          classification: "ok",
          winPctLoss: 0,
          cpLoss: 0,
        },
        {
          ply: 3,
          san: "Nf3",
          uci: "g1f3",
          byUser: false,
          evalBefore: { kind: "cp" },
          evalAfter: { kind: "bogus" },
        },
      ],
    });
    expect(review.moves[0].evalAfter).toEqual({ kind: "cp", cp: -100 });
    expect(review.moves[1].evalAfter).toBeNull();
    expect(review.moves[1].winPctWhiteAfter).toBe(50);
    expect(review.moves[2].evalAfter).toBeNull();
    expect(review.moves[2].classification).toBe("ok");
    expect(review.accuracy.user).toBe(accuracyFromAvgWinPctLoss(10));
    expect(review.accuracy.opponent).toBeNull();
  });

  it("keeps 20 games of 80 plies compact in LCJ1", () => {
    const reviews = Array.from({ length: 20 }, () => {
      const analysis = analysisFixture();
      analysis.moves = Array.from({ length: 80 }, (_, i) => ({
        ply: i + 1,
        san: i % 2 === 0 ? "Nf3" : "Nf6",
        uci: i % 2 === 0 ? "g1f3" : "g8f6",
        byUser: i % 2 === 0,
        classification: i % 11 === 0 ? "inaccuracy" : "ok",
        winPctLoss: i % 11 === 0 ? 6 : 0,
        cpLoss: 0,
        evalBefore: { kind: "cp", cp: 15 },
        evalAfter: { kind: "cp", cp: 12 },
        motifs: [],
      }));
      return buildGameReview(analysis);
    });
    const bytes = encodeCompactJson(reviews);
    expect(bytes.length).toBeLessThan(1_000_000);
  });
});

describe("game review validation and round-trip", () => {
  it("accepts packs with and without review and round-trips LCJ1", () => {
    const review = reviewFixture();
    const pack = packWithReview(review);
    expect(validateCoachPack(pack).ok).toBe(true);
    const decoded = decodeCoachPackBytes(encodeCompactJson(pack));
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.pack.games[0].review).toEqual(review);
    }

    const legacy = packWithReview();
    expect(validateCoachPack(legacy).ok).toBe(true);
    const legacyDecoded = decodeCoachPackBytes(encodeCompactJson(legacy));
    expect(legacyDecoded.ok).toBe(true);
    if (legacyDecoded.ok) {
      expect(legacyDecoded.pack.games[0].review).toBeUndefined();
    }
  });

  it("accepts a review with unknown (null) evals", () => {
    const review = reviewFixture();
    const unknown = {
      ...review,
      startEval: null,
      startWinPctWhite: 50,
      moves: [
        { ...review.moves[0], evalAfter: null, winPctWhiteAfter: 50 },
        ...review.moves.slice(1),
      ],
    };
    const pack = packWithReview(unknown as unknown as CoachGameReview);
    expect(validateCoachPack(pack).ok).toBe(true);
  });

  it("rejects malformed review data with table-driven cases", () => {
    const review = reviewFixture();
    const pack = packWithReview(review);
    const withReview = (next: unknown) => ({
      ...pack,
      games: [{ ...pack.games[0], review: next }],
    });
    const first = review.moves[0];
    const cases: Array<[string, unknown]> = [
      ["null review", null],
      ["empty object", {}],
      ["non-array moves", { ...review, moves: "bad" }],
      ["empty moves", { ...review, moves: [] }],
      [
        "too many moves",
        {
          ...review,
          moves: Array.from({ length: 1001 }, () => first),
        },
      ],
      ["bad classification", { ...review, moves: [{ ...first, classification: "brilliant" }] }],
      ["bad san", { ...review, moves: [{ ...first, san: "x".repeat(100) }] }],
      ["empty san", { ...review, moves: [{ ...first, san: "" }] }],
      ["bad uci", { ...review, moves: [{ ...first, uci: "zz" }] }],
      ["bad ply", { ...review, moves: [{ ...first, ply: 0 }] }],
      ["non-integer ply", { ...review, moves: [{ ...first, ply: 1.5 }] }],
      ["bad byUser", { ...review, moves: [{ ...first, byUser: "yes" }] }],
      ["winPctLoss > 100", { ...review, moves: [{ ...first, winPctLoss: 101 }] }],
      ["winPctLoss NaN", { ...review, moves: [{ ...first, winPctLoss: Number.NaN }] }],
      ["negative cpLoss", { ...review, moves: [{ ...first, cpLoss: -1 }] }],
      ["infinite cpLoss", { ...review, moves: [{ ...first, cpLoss: Number.POSITIVE_INFINITY }] }],
      [
        "bad eval cp NaN",
        { ...review, moves: [{ ...first, evalAfter: { kind: "cp", cp: Number.NaN } }] },
      ],
      [
        "bad eval kind",
        { ...review, moves: [{ ...first, evalAfter: { kind: "win", cp: 0 } }] },
      ],
      [
        "bad terminal eval",
        { ...review, moves: [{ ...first, evalAfter: { kind: "terminal", winner: "nobody" } }] },
      ],
      [
        "bad start eval",
        { ...review, startEval: { kind: "terminal", winner: "nobody" } },
      ],
      ["start win% out of range", { ...review, startWinPctWhite: 150 }],
      ["start win% NaN", { ...review, startWinPctWhite: Number.NaN }],
      ["winPctWhiteAfter > 100", { ...review, moves: [{ ...first, winPctWhiteAfter: 150 }] }],
      ["winPctWhiteAfter NaN", { ...review, moves: [{ ...first, winPctWhiteAfter: Number.NaN }] }],
      ["bad bestMoveSan", { ...review, moves: [{ ...first, bestMoveSan: "x".repeat(100) }] }],
      ["bad bestMoveUci", { ...review, moves: [{ ...first, bestMoveUci: "z" }] }],
      [
        "oversized pvSan",
        { ...review, moves: [{ ...first, pvSan: Array.from({ length: 13 }, () => "e4") }] },
      ],
      [
        "bad pvSan entry",
        { ...review, moves: [{ ...first, pvSan: [42] }] },
      ],
      [
        "bad motifs",
        { ...review, moves: [{ ...first, motifs: ["x".repeat(41)] }] },
      ],
      ["missing accuracy", { ...review, accuracy: undefined }],
      ["accuracy user > 100", { ...review, accuracy: { user: 101, opponent: null } }],
      ["accuracy opponent < 0", { ...review, accuracy: { user: null, opponent: -1 } }],
      ["accuracy NaN", { ...review, accuracy: { user: Number.NaN, opponent: null } }],
    ];
    for (const [name, badReview] of cases) {
      expect(validateCoachPack(withReview(badReview)).ok, name).toBe(false);
    }
    expect(validateCoachPack(withReview(review)).ok).toBe(true);
  });
});

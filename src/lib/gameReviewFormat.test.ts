import { describe, expect, it } from "vitest";
import {
  MISSED_KINDS,
  REVIEW_SETTINGS,
  REVIEW_VERSION,
  VERDICTS,
  accuracyText,
  classifyVerdict,
  clearMoveLine,
  deriveLegacyMoves,
  explainReviewMove,
  formatEvalText,
  keyMomentsOf,
  missedOverlay,
  moveAccuracy,
  moveHeading,
  resultLabel,
  verdictLabel,
  verdictTone,
} from "./gameReviewFormat";
import { buildGameReview } from "./gameReview";
import { ANALYSIS_SETTINGS } from "./coach/settings";
import type { CoachGameReview, CoachGameReviewMove } from "./coachPack";

const cp = (n: number) => ({ kind: "cp" as const, cp: n });
const mate = (n: number) => ({ kind: "mate" as const, mate: n });
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const AFTER_E4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";

describe("review settings and verdicts", () => {
  it("mirrors the documented REVIEW_SETTINGS and enum constants", () => {
    expect(REVIEW_VERSION).toBe(2);
    expect(VERDICTS).toEqual([
      "best",
      "excellent",
      "good",
      "inaccuracy",
      "mistake",
      "blunder",
    ]);
    expect(MISSED_KINDS).toEqual(["win", "mate"]);
    expect(REVIEW_SETTINGS.bands.inaccuracy).toEqual({
      winPctLoss: ANALYSIS_SETTINGS.classification.winPctLoss.inaccuracy,
      cpLoss: ANALYSIS_SETTINGS.classification.cpLoss.inaccuracy,
    });
    expect(REVIEW_SETTINGS.bands.mistake).toEqual({
      winPctLoss: ANALYSIS_SETTINGS.classification.winPctLoss.mistake,
      cpLoss: ANALYSIS_SETTINGS.classification.cpLoss.mistake,
    });
    expect(REVIEW_SETTINGS.bands.blunder).toEqual({
      winPctLoss: ANALYSIS_SETTINGS.classification.winPctLoss.blunder,
      cpLoss: ANALYSIS_SETTINGS.classification.cpLoss.blunder,
    });
    expect(REVIEW_SETTINGS.excellent).toEqual({ winPctLossBelow: 2, cpLossBelow: 20 });
    expect(REVIEW_SETTINGS.missedWin).toEqual({
      beforeWinPctAtLeast: 85,
      afterWinPctAtMost: 50,
    });
    expect(REVIEW_SETTINGS.whyMaxChars).toBe(200);
    expect(REVIEW_SETTINGS.replayDelayMs).toBe(350);
  });

  it("classifies best, excellent and good for both sides", () => {
    const best = classifyVerdict({
      beforeEval: cp(20),
      afterEval: cp(18),
      moverColor: "white",
      playedUci: "e2e4",
      bestMoveUci: "e2e4",
    });
    expect(best.grade).toBe("best");
    expect(best.classification).toBe("ok");
    expect(best.missed).toBeNull();

    const excellent = classifyVerdict({
      beforeEval: cp(0),
      afterEval: cp(-10),
      moverColor: "white",
      playedUci: "d2d4",
      bestMoveUci: "e2e4",
    });
    expect(excellent.grade).toBe("excellent");
    expect(excellent.cpLoss).toBe(10);

    const good = classifyVerdict({
      beforeEval: cp(0),
      afterEval: cp(-30),
      moverColor: "white",
      playedUci: "d2d4",
      bestMoveUci: "e2e4",
    });
    expect(good.grade).toBe("good");
    expect(good.cpLoss).toBe(30);

    const blackBest = classifyVerdict({
      beforeEval: cp(0),
      afterEval: cp(-100),
      moverColor: "black",
      playedUci: "e7e5",
      bestMoveUci: "e7e5",
    });
    expect(blackBest.grade).toBe("best");
    expect(blackBest.winPctLoss).toBe(0);
    const blackBad = classifyVerdict({
      beforeEval: cp(0),
      afterEval: cp(300),
      moverColor: "black",
      playedUci: "f7f6",
      bestMoveUci: "e7e5",
    });
    expect(blackBad.classification).toBe("blunder");
    expect(blackBad.cpLoss).toBe(300);
  });

  it("classifies inaccuracy/mistake/blunder by the worse of both bands", () => {
    for (const [drop, grade] of [
      [-60, "inaccuracy"],
      [-150, "mistake"],
      [-300, "blunder"],
    ] as const) {
      const result = classifyVerdict({
        beforeEval: cp(0),
        afterEval: cp(drop),
        moverColor: "white",
        playedUci: "a2a3",
        bestMoveUci: "e2e4",
      });
      expect(result.classification).toBe(grade);
      expect(result.grade).toBe(grade);
    }
    const viaWin = classifyVerdict({
      beforeEval: mate(2),
      afterEval: cp(0),
      moverColor: "white",
      playedUci: "a2a3",
      bestMoveUci: "e2e4",
    });
    expect(viaWin.cpLoss).toBeNull();
    expect(viaWin.winPctLoss).toBeGreaterThanOrEqual(20);
    expect(viaWin.classification).toBe("blunder");
  });

  it("applies missed win/mate only on flagged moves with precedence", () => {
    const missedWin = classifyVerdict({
      beforeEval: cp(700),
      afterEval: cp(0),
      moverColor: "white",
      playedUci: "d1d4",
      bestMoveUci: "d1d3",
    });
    expect(missedWin.missed).toBe("win");
    expect(missedWin.classification).toBe("blunder");
    const stillWinning = classifyVerdict({
      beforeEval: cp(700),
      afterEval: cp(450),
      moverColor: "white",
      playedUci: "d1d4",
      bestMoveUci: "d1d3",
    });
    expect(stillWinning.missed).toBeNull();
    const notFlagged = classifyVerdict({
      beforeEval: cp(700),
      afterEval: cp(650),
      moverColor: "white",
      playedUci: "d1d4",
      bestMoveUci: "d1d3",
    });
    expect(notFlagged.missed).toBeNull();

    const missedMate = classifyVerdict({
      beforeEval: mate(2),
      afterEval: cp(600),
      moverColor: "white",
      playedUci: "d1d4",
      bestMoveUci: "d1d3",
    });
    expect(missedMate.missed).toBe("mate");
    const keptMate = classifyVerdict({
      beforeEval: mate(2),
      afterEval: mate(5),
      moverColor: "white",
      playedUci: "d1d4",
      bestMoveUci: "d1d3",
    });
    expect(keptMate.missed).not.toBe("mate");
    const blackMate = classifyVerdict({
      beforeEval: mate(-2),
      afterEval: cp(600),
      moverColor: "black",
      playedUci: "g8f6",
      bestMoveUci: "g8f6",
    });
    expect(blackMate.missed).toBe("mate");
  });

  it("returns null grade when evals are missing or malformed", () => {
    const missing = classifyVerdict({
      beforeEval: null,
      afterEval: cp(10),
      moverColor: "white",
      playedUci: "e2e4",
      bestMoveUci: "e2e4",
    });
    expect(missing.grade).toBeNull();
    expect(missing.classification).toBe("ok");
    expect(missing.winPctLoss).toBe(0);
    expect(missing.cpLoss).toBeNull();
    const bogus = classifyVerdict({
      beforeEval: { kind: "cp", cp: Number.NaN },
      afterEval: { kind: "bogus" },
      moverColor: "white",
      playedUci: "e2e4",
      bestMoveUci: "e2e4",
    });
    expect(bogus.grade).toBeNull();
  });

  it("maps overlays, labels and tones for UI use", () => {
    expect(missedOverlay("mate")).toBe("Missed mate");
    expect(missedOverlay("win")).toBe("Missed win");
    expect(missedOverlay(null)).toBeNull();
    expect(missedOverlay({ missed: "win" })).toBe("Missed win");
    expect(verdictLabel("best", null)).toBe("Best");
    expect(verdictLabel("excellent", null)).toBe("Excellent");
    expect(verdictLabel("good", null)).toBe("Good");
    expect(verdictLabel("inaccuracy", null)).toBe("Inaccuracy");
    expect(verdictLabel("mistake", null)).toBe("Mistake");
    expect(verdictLabel("blunder", null)).toBe("Blunder");
    expect(verdictLabel("blunder", "win")).toBe("Missed win");
    expect(verdictLabel("blunder", "mate")).toBe("Missed mate");
    expect(verdictLabel(null, null)).toBeNull();
    expect(verdictTone("best", null)).toBe("success");
    expect(verdictTone("excellent", null)).toBe("success");
    expect(verdictTone("good", null)).toBe("neutral");
    expect(verdictTone("inaccuracy", null)).toBe("accent");
    expect(verdictTone("mistake", null)).toBe("accent");
    expect(verdictTone("blunder", null)).toBe("danger");
    expect(verdictTone("best", "win")).toBe("danger");
    expect(verdictTone(null, null)).toBe("danger");
  });
});

describe("review explanations and helpers", () => {
  it("explains flagged moves from stored facts only", () => {
    const why = explainReviewMove({
      grade: "blunder",
      missed: null,
      byUser: true,
      san: "Qd4",
      bestSan: "Qd3",
      replySan: "Nf6",
      motifs: ["hanging_piece"],
      pvSan: ["Qd3", "c5", "O-O-O"],
      winPctLoss: 72.6,
    });
    expect(why).toBe(
      "You played Qd4, a blunder (-72.6% winning chances). After the move, Nf6 wins material. The engine preferred Qd3 (Qd3 c5 O-O-O).",
    );
    expect(why!.length).toBeLessThanOrEqual(200);

    const noBest = explainReviewMove({
      grade: "mistake",
      missed: null,
      byUser: false,
      san: "Nf6",
      bestSan: null,
      replySan: null,
      motifs: [],
      pvSan: [],
      winPctLoss: 12,
    });
    expect(noBest).toContain("The opponent played Nf6");
    expect(noBest).not.toContain("preferred");
    expect(explainReviewMove({ grade: "best", san: "e4" })).toBeNull();
    expect(explainReviewMove({ grade: "good", san: "e4" })).toBeNull();
    const missedWhy = explainReviewMove({
      grade: "blunder",
      missed: "win",
      byUser: true,
      san: "Qd4",
      bestSan: "Qd3",
      pvSan: ["Qd3"],
      motifs: [],
      winPctLoss: 40,
    });
    expect(missedWhy!.startsWith("You were winning")).toBe(true);
    const missedMateWhy = explainReviewMove({
      grade: "blunder",
      missed: "mate",
      byUser: false,
      san: "Qh4",
      bestSan: "Qd3",
      pvSan: [],
      motifs: [],
    });
    expect(missedMateWhy).toContain("The opponent had a forced mate, but Qh4 lets it go.");
  });

  it("covers every motif clause and truthful fallbacks", () => {
    const base = {
      grade: "blunder" as const,
      missed: null,
      byUser: true,
      san: "Qd4",
      winPctLoss: 30,
    };
    expect(explainReviewMove({ ...base, motifs: ["hanging_piece"], replySan: "Nf6" })).toContain(
      "After the move, Nf6 wins material.",
    );
    expect(
      explainReviewMove({ ...base, byUser: false, motifs: ["hanging_piece"], replySan: "Nf6" }),
    ).toContain("After the move, Nf6 wins material for you.");
    expect(explainReviewMove({ ...base, motifs: ["hanging_pawn"], replySan: "Nf6" })).toContain(
      "After the move, Nf6 wins a pawn.",
    );
    expect(
      explainReviewMove({ ...base, motifs: ["missed_capture"], bestSan: "Qd8" }),
    ).toContain("The capture Qd8 was available.");
    expect(explainReviewMove({ ...base, motifs: ["king_safety"], replySan: "Qh4" })).toContain(
      "Qh4 strikes at the king.",
    );
    expect(
      explainReviewMove({ ...base, motifs: ["allowed_fork"], replySan: "Nf3" }),
    ).toContain("Nf3 forks your pieces.");
    expect(
      explainReviewMove({
        ...base,
        byUser: false,
        motifs: ["allowed_fork"],
        replySan: "Nf3",
      }),
    ).toContain("Nf3 forks the opponent's pieces.");
    expect(explainReviewMove({ ...base, motifs: ["allowed_pin"], replySan: "Bb4" })).toContain(
      "Bb4 creates a pin.",
    );
    const noClause = explainReviewMove({ ...base, motifs: ["opening_pawn_move"] });
    expect(noClause).not.toContain("After the move");
    expect(noClause).not.toContain("preferred");
    expect(explainReviewMove({ ...base, motifs: ["hanging_piece"], replySan: null })).toBe(
      "You played Qd4, a blunder (-30.0% winning chances).",
    );
    expect(explainReviewMove({ ...base, motifs: [], bestMoveSan: "Qd3", pvSan: ["Qd3", "c5"] })).toContain(
      "The engine preferred Qd3 (Qd3 c5).",
    );
    expect(explainReviewMove({ ...base, motifs: [], bestSan: "Qd3", pvSan: ["c5"] })).toBe(
      "You played Qd4, a blunder (-30.0% winning chances). The engine preferred Qd3.",
    );
    const long = explainReviewMove({
      ...base,
      san: "x".repeat(180),
      motifs: ["hanging_piece"],
      replySan: "Nf6",
      bestSan: "Qd3",
    });
    expect(long!.length).toBeLessThanOrEqual(200);
  });

  it("derives clear-move lines, headings, result and accuracy text", () => {
    expect(clearMoveLine("best", "Qd3")).toBe("The engine's top move.");
    expect(clearMoveLine("excellent", "Qd3")).toBe("Nearly as good as the engine's choice.");
    expect(clearMoveLine("good", "Qd3")).toBe("A sound move. The engine preferred Qd3.");
    expect(clearMoveLine("good", null)).toBe("A sound move.");
    expect(clearMoveLine("blunder", "Qd3")).toBeNull();
    expect(clearMoveLine(null, "Qd3")).toBeNull();
    expect(moveHeading({ ply: 23, san: "Qd4" })).toBe("12. Qd4");
    expect(moveHeading({ ply: 24, san: "Nf6" })).toBe("12... Nf6");
    expect(resultLabel("win")).toBe("Win");
    expect(resultLabel("loss")).toBe("Loss");
    expect(resultLabel("draw")).toBe("Draw");
    expect(accuracyText(86.42)).toBe("86.4%");
    expect(accuracyText(0)).toBe("0.0%");
    expect(accuracyText(null)).toBe("—");
    expect(accuracyText(Number.NaN)).toBe("—");
    expect(moveAccuracy(0)).toBe(100);
    expect(moveAccuracy(10)).toBe(63.6);
    expect(formatEvalText(cp(120))).toBe("+1.2");
  });

  it("computes key moments only from mistakes/blunders/misses, sorted ascending", () => {
    const moves = [
      { ply: 1, grade: "best" as const, missed: null, byUser: true },
      { ply: 2, grade: "inaccuracy" as const, missed: null, byUser: false },
      { ply: 3, grade: "blunder" as const, missed: null, byUser: true },
      { ply: 4, grade: "inaccuracy" as const, missed: "win" as const, byUser: false },
      { ply: 5, grade: null, missed: null, byUser: true },
    ];
    expect(keyMomentsOf(moves)).toEqual([
      { ply: 3, grade: "blunder", missed: null, byUser: true },
      { ply: 4, grade: "inaccuracy", missed: "win", byUser: false },
    ]);
    expect(
      keyMomentsOf([
        { ply: 6, grade: "mistake", missed: null, byUser: false },
        { ply: 2, grade: "blunder", missed: "mate", byUser: true },
      ]),
    ).toEqual([
      { ply: 2, grade: "blunder", missed: "mate", byUser: true },
      { ply: 6, grade: "mistake", missed: null, byUser: false },
    ]);
  });

  it("derives v2 move fields from a legacy v1 review", () => {
    const moves: CoachGameReviewMove[] = [
      {
        ply: 1,
        san: "e4",
        uci: "e2e4",
        byUser: true,
        classification: "ok",
        winPctLoss: 0,
        cpLoss: 0,
        evalAfter: cp(15),
        winPctWhiteAfter: 51.4,
        bestMoveSan: "e4",
        bestMoveUci: "e2e4",
        pvSan: ["e4", "e5"],
        motifs: [],
      },
      {
        ply: 2,
        san: "Qh4",
        uci: "d8h4",
        byUser: false,
        classification: "blunder",
        winPctLoss: 25.1,
        cpLoss: 305,
        evalAfter: cp(320),
        winPctWhiteAfter: 76.5,
        bestMoveSan: "e5",
        bestMoveUci: "e7e5",
        pvSan: ["e5"],
        motifs: [],
      },
    ];
    const legacy: CoachGameReview = {
      startEval: cp(20),
      startWinPctWhite: 51.8,
      moves,
      accuracy: { user: 97.8, opponent: 31.4 },
    };
    const derived = deriveLegacyMoves(legacy);
    expect(derived[0].grade).toBe("best");
    expect(derived[0].missed).toBeNull();
    expect(derived[0].replySan).toBe("e5");
    expect(derived[0].why).toBeNull();
    expect(derived[1].grade).toBe("blunder");
    expect(derived[1].missed).toBeNull();
    expect(derived[1].replySan).toBeNull();
    expect(derived[1].why).toContain("The opponent played Qh4, a blunder");
    expect(derived[1].why).toContain("The engine preferred e5.");
    expect(keyMomentsOf(derived)).toEqual([
      { ply: 2, grade: "blunder", missed: null, byUser: false },
    ]);
  });
});

describe("parity with tools/coach/lib/review.mjs fixtures", () => {
  it("buildGameReview matches buildReviewFromAnalysis on the shared selftest fixture", async () => {
    const refUrl = new URL("../../../tools/coach/lib/review.mjs", import.meta.url).href;
    const reference = (await import(/* @vite-ignore */ refUrl)) as {
      buildReviewFromAnalysis: (analysis: unknown) => {
        version: number;
        moves: Array<Record<string, unknown>>;
        keyMoments: unknown;
        accuracy: unknown;
      };
      validateReview: (review: unknown) => string[];
    };
    const analysis = {
      userColor: "white" as const,
      positions: [
        { fen: START, eval: cp(20), bestMoveSan: "e4", bestMoveUci: "e2e4", pvSan: ["e4", "e5"] },
        { fen: AFTER_E4, eval: cp(15), bestMoveSan: "e5", bestMoveUci: "e7e5", pvSan: ["e5", "Nf3"] },
        { fen: AFTER_E4, eval: cp(320), bestMoveSan: "d4", bestMoveUci: "d2d4", pvSan: ["d4"] },
      ],
      moves: [
        {
          ply: 1,
          san: "e4",
          uci: "e2e4",
          byUser: true,
          classification: "ok",
          winPctLoss: 0,
          cpLoss: 5,
          fenAfter: AFTER_E4,
          motifs: [],
        },
        {
          ply: 2,
          san: "Qh4",
          uci: "d8h4",
          byUser: false,
          classification: null,
          evalBefore: cp(15),
          evalAfter: cp(320),
          fenAfter: AFTER_E4,
        },
      ],
    };
    const expected = reference.buildReviewFromAnalysis(analysis);
    const actual = buildGameReview(analysis);
    expect(actual.version).toBe(expected.version);
    expect(actual.accuracy).toEqual(expected.accuracy);
    expect(actual.keyMoments).toEqual(expected.keyMoments);
    expect(actual.moves).toHaveLength(expected.moves.length);
    for (let i = 0; i < expected.moves.length; i += 1) {
      for (const field of ["grade", "missed", "replySan", "why"] as const) {
        expect(actual.moves[i][field], `move ${i}.${field}`).toEqual(
          expected.moves[i][field],
        );
      }
    }
    expect(reference.validateReview(actual)).toEqual([]);
  });
});

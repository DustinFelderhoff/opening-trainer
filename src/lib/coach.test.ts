import { describe, expect, it } from "vitest";
import { encodeCompactJson } from "./codec";
import {
  coachPackStatusLine,
  dueCoachOpeningCardIds,
  dueCoachPuzzleIds,
  mapCoachPackCrushPuzzles,
  mapCoachPackPuzzles,
  mapOpeningCards,
  type CoachPack,
} from "./coachPack";
import {
  decodeCoachPackBytes,
  validateCoachPack,
} from "./coachPackValidation";
import { buildCoachHistoryEntry } from "./coachHistory";
import { repertoire } from "../data";
import {
  evaluateOpeningCardMove,
  firstExistingLineId,
} from "./openingCard";
import { commitCoachOpeningCardAttempt, commitCoachPuzzleAttempt, emptyProgress } from "./progress";
import { newCard } from "./srs";
import {
  advancePuzzleReply,
  attemptPuzzleMove,
  createPuzzleState,
} from "./puzzle";
import { buildCrushPuzzles } from "./coach/puzzles";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const GAME_URL = "https://www.chess.com/game/live/12345678";

function syntheticPack(): CoachPack {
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
    games: [
      {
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
        counts: { inaccuracy: 0, mistake: 0, blunder: 1 },
        totalWinPctLoss: 20,
        avgWinPctLossPerUserMove: 20,
        repertoire: null,
      },
    ],
    puzzles: [
      {
        id: "pz-tester-12345678-p1",
        type: "personal_puzzle",
        title: "Test puzzle",
        fen: START,
        sideToMove: "white",
        solutionSan: ["e4", "e5"],
        solutionUci: ["e2e4", "e7e5"],
        bestMove: { san: "e4", uci: "e2e4" },
        motifTags: ["hanging_piece"],
        motifEvidence: ["synthetic evidence"],
        evaluation: {
          bestForMover: { winPct: 70 },
          secondForMover: { winPct: 60 },
          gapWinPct: 10,
          gapCp: 90,
          multipv: 4,
          depth: 16,
          secondBestMoveSan: "d4",
        },
        source: {
          username: "tester",
          gameUrl: GAME_URL,
          gameDate: "2026-12-19T00:00:00.000Z",
          ply: 1,
          moveNumber: 1,
          color: "white",
          opponent: "other",
          opponentRating: 810,
          openingEco: "A00",
          openingName: "Test",
          playedSan: "a3",
          playedUci: "a2a3",
          classification: "blunder",
          winPctLoss: 20,
          cpLoss: 300,
          evalBefore: { kind: "cp", cp: 0 },
          evalAfter: { kind: "cp", cp: -300 },
          bestMoveSan: "e4",
          result: "win",
        },
      },
    ],
    openingCards: [
      {
        id: "od-1234567890",
        type: "opening_deviation",
        title: "Test opening (White) — move 1: find the repertoire move",
        opening: { family: "Test opening", color: "white" },
        fen: START,
        sideToMove: "white",
        moveNumber: 1,
        prefixSan: [],
        acceptableMoves: ["e4", "d4"],
        bookMove: "e4",
        candidateLines: [
          {
            san: "e4",
            lineIds: ["missing-line", repertoire.openings[0].id],
            endorsement: 2,
            lineName: "Test line",
          },
        ],
        sources: [
          {
            gameUrl: GAME_URL,
            ply: 1,
            playedSan: "a3",
            result: "win",
          },
        ],
        sourceCount: 1,
      },
    ],
    patterns: {
      totals: {
        games: 1,
        userMoves: 1,
        inaccuracies: 0,
        mistakes: 0,
        blunders: 1,
        classified: 1,
        totalWinPctLoss: 20,
        avgWinPctLossPerUserMove: 20,
        results: { win: 1, draw: 0, loss: 0 },
        perGame: { userMoves: 1 },
      },
      byMotif: {
        hanging_piece: { count: 1, games: 1, recurring: false, examples: [] },
      },
      byTimeClass: [
        { timeClass: "rapid", games: 1, results: { win: 1, draw: 0, loss: 0 } },
      ],
      recurringThreshold: { minEvents: 3, minDistinctGames: 2 },
    },
  };
}

describe("coach pack validation and mapping", () => {
  it("accepts a valid pack as JSON or LCJ1 and reports newer versions", () => {
    const pack = syntheticPack();
    const ok = validateCoachPack(pack);
    expect(ok.ok).toBe(true);
    const bytes = encodeCompactJson(pack);
    const decoded = decodeCoachPackBytes(bytes);
    expect(decoded.ok).toBe(true);
    const json = new TextDecoder().decode(
      new TextEncoder().encode(JSON.stringify(pack)),
    );
    expect(decodeCoachPackBytes(new TextEncoder().encode(json)).ok).toBe(true);
    const newer = validateCoachPack({ ...pack, schemaVersion: 2 });
    expect(newer).toEqual({
      ok: false,
      message: "This coach pack was made by a newer version.",
    });
  });

  it("keeps puzzles whose game left the 100-game window, but only when the pack lists it as retired", () => {
    const pack = syntheticPack();
    const oldUrl = "https://example.test/game/retired";
    const kept = {
      ...pack,
      puzzles: [
        ...pack.puzzles,
        { ...pack.puzzles[0], id: "pz-retired", source: { ...pack.puzzles[0].source, gameUrl: oldUrl } },
      ],
    };
    expect(validateCoachPack(kept).ok).toBe(false);
    expect(validateCoachPack({ ...kept, retiredGameUrls: [oldUrl] }).ok).toBe(true);
    // The retired list does not let an unrelated URL through.
    expect(validateCoachPack({ ...kept, retiredGameUrls: ["https://example.test/other"] }).ok).toBe(false);
  });

  it("rejects invalid motif tags, FENs and acceptable moves", () => {
    const pack = syntheticPack();
    const badMotif = {
      ...pack,
      puzzles: [{ ...pack.puzzles[0], motifTags: ["not_a_motif"] }],
    };
    expect(validateCoachPack(badMotif).ok).toBe(false);
    const badFen = {
      ...pack,
      puzzles: [{ ...pack.puzzles[0], fen: "not a fen" }],
    };
    expect(validateCoachPack(badFen).ok).toBe(false);
    const badMove = {
      ...pack,
      openingCards: [
        { ...pack.openingCards[0], acceptableMoves: ["e5"], bookMove: "e5" },
      ],
    };
    expect(validateCoachPack(badMove).ok).toBe(false);
    expect(decodeCoachPackBytes(new Uint8Array([1, 2, 3])).ok).toBe(false);
  });

  it("builds the RUN-1 status line from pack fields", () => {
    expect(coachPackStatusLine(syntheticPack())).toBe(
      "Last analysed 2026-12-20 · 1 games · Stockfish 17.1 lite-single at depth 14 · 1 puzzles · 0 crush puzzles · 1 opening cards",
    );
  });

  it("maps puzzles with coach-pack source and skips invalid cards", () => {
    const pack = syntheticPack();
    const mapped = mapCoachPackPuzzles(pack);
    expect(mapped).toHaveLength(1);
    expect(mapped[0].record).toMatchObject({
      id: "pz-tester-12345678-p1",
      rating: null,
      band: null,
      focus: "own-game",
      source: "coach-pack",
      moves: ["e2e4", "e7e5"],
    });
    const cards = mapOpeningCards({
      ...pack,
      openingCards: [
        ...pack.openingCards,
        { ...pack.openingCards[0], id: "od-bad", acceptableMoves: ["e5"] },
      ],
    });
    expect(cards.map((entry) => entry.valid)).toEqual([true, false]);
  });

  it("builds crush puzzles from opponent mistakes and maps them for practice", async () => {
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
    const analysis = {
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
        },
      ],
    };
    const built = await buildCrushPuzzles(engine, "tester", [analysis]);
    expect(built.puzzles).toHaveLength(1);
    const crush = built.puzzles[0];
    expect(crush.type).toBe("crush_puzzle");
    expect(crush.id.startsWith("cr-")).toBe(true);
    expect(crush.fen).toBe(fen);
    expect(crush.solutionSan[0]).toBe("d4");
    expect(crush.source.playedSan).toBe("c6");
    const pack: CoachPack = {
      ...syntheticPack(),
      crushPuzzles: built.puzzles as CoachPack["crushPuzzles"],
    };
    const mapped = mapCoachPackCrushPuzzles(pack);
    expect(mapped).toHaveLength(1);
    expect(mapped[0].record.source).toBe("coach-pack");
    expect(mapped[0].record.moves[0]).toBe("d2d4");
  });

  it("treats new pack items as due and hides future/non-pack cards", () => {
    const pack = syntheticPack();
    const progress = emptyProgress();
    const puzzleId = pack.puzzles[0].id;
    const cardId = pack.openingCards[0].id;
    expect(dueCoachPuzzleIds(pack, progress, "2026-12-20")).toEqual([puzzleId]);
    expect(dueCoachOpeningCardIds(pack, progress, "2026-12-20")).toEqual([cardId]);
    const future = emptyProgress();
    future.cards[puzzleId] = newCard(puzzleId, "2026-12-20");
    future.cards[puzzleId].due = "2026-12-25";
    future.cards[cardId] = newCard(cardId, "2026-12-20");
    future.cards[cardId].due = "2026-12-21";
    expect(dueCoachPuzzleIds(pack, future, "2026-12-20")).toEqual([]);
    expect(dueCoachOpeningCardIds(pack, future, "2026-12-20")).toEqual([]);
    expect(
      dueCoachPuzzleIds({ puzzles: [] }, progress, "2026-12-20"),
    ).toEqual([]);
  });
});

describe("opening card drill logic", () => {
  it("accepts book and alternative repertoire moves and rejects others", () => {
    const card = syntheticPack().openingCards[0];
    const book = evaluateOpeningCardMove(card, "e2", "e4");
    expect(book.outcome).toBe("correct");
    expect(book.isAlternative).toBe(false);
    const alt = evaluateOpeningCardMove(card, "d2", "d4");
    expect(alt.outcome).toBe("correct");
    expect(alt.isAlternative).toBe(true);
    expect(alt.message).toContain("alternative");
    const wrong = evaluateOpeningCardMove(card, "a2", "a3");
    expect(wrong.outcome).toBe("wrong");
    expect(wrong.bookMoveSan).toBe("e4");
    expect(evaluateOpeningCardMove(card, "e2", "e5").outcome).toBe("illegal");
    expect(firstExistingLineId(card)).toBe(repertoire.openings[0].id);
  });
});

describe("coach history, puzzles and SRS grading", () => {
  it("builds a desktop-shaped history entry", () => {
    const pack = syntheticPack();
    const entry = buildCoachHistoryEntry(pack);
    expect(entry).toMatchObject({
      username: "tester",
      games: 1,
      months: ["2026-12"],
      gameUrls: [GAME_URL],
      puzzles: 1,
      openingCards: 1,
    });
    expect(entry.totals.results).toEqual({ win: 1, draw: 0, loss: 0 });
    expect(entry.motifRates.hanging_piece).toEqual({
      count: 1,
      games: 1,
      perGame: 1,
    });
    expect(entry.repertoire.userMovesTotal).toBe(0);
  });

  it("grades coach puzzles once, pays 8 XP once and keeps Today streak", () => {
    const puzzleId = "pz-tester-12345678-p1";
    const base = emptyProgress();
    const solved = commitCoachPuzzleAttempt(
      base,
      puzzleId,
      { solved: true, firstTrySolved: true, attempts: 1, gradeCard: true },
      true,
      "2026-12-20",
    );
    expect(solved.xpGained).toBe(10);
    expect(solved.progress.rewards?.xpBySource.puzzle).toBe(8);
    expect(solved.progress.rewards?.puzzleLog[puzzleId]).toMatchObject({
      source: "coach-pack",
      rating: null,
      band: null,
      focus: "own-game",
      xpAwarded: 8,
    });
    expect(solved.progress.cards[puzzleId]).toMatchObject({
      intervalDays: 1,
      reps: 1,
      due: "2026-12-21",
    });
    expect(solved.progress.reviews[0]).toMatchObject({
      lineId: puzzleId,
      kind: "coach-puzzle",
      passed: true,
    });
    expect(solved.progress.streak.current).toBe(1);

    const again = commitCoachPuzzleAttempt(
      solved.progress,
      puzzleId,
      { solved: true, firstTrySolved: true, attempts: 1 },
      false,
      "2026-12-20",
    );
    expect(again.xpGained).toBe(0);

    const failed = commitCoachPuzzleAttempt(
      emptyProgress(),
      puzzleId,
      { solved: false, firstTrySolved: false, attempts: 1, gradeCard: true },
      true,
      "2026-12-20",
    );
    expect(failed.xpGained).toBe(0);
    expect(failed.progress.cards[puzzleId].lapses).toBe(1);
    expect(failed.progress.cards[puzzleId].intervalDays).toBe(0);
    expect(failed.progress.reviews[0]).toMatchObject({
      kind: "coach-puzzle",
      passed: false,
    });
    expect(failed.progress.streak.current).toBe(1);
  });

  it("grades opening cards with SM-2 and distinct review kind", () => {
    const cardId = "od-1234567890";
    const pass = commitCoachOpeningCardAttempt(
      emptyProgress(),
      cardId,
      true,
      true,
      "2026-12-20",
    );
    expect(pass.cards[cardId]).toMatchObject({ intervalDays: 1, reps: 1 });
    expect(pass.reviews[0]).toMatchObject({
      lineId: cardId,
      kind: "opening-card",
      passed: true,
    });
    expect(pass.streak.current).toBe(1);
    const fail = commitCoachOpeningCardAttempt(
      emptyProgress(),
      cardId,
      false,
      false,
      "2026-12-20",
    );
    expect(fail.cards[cardId].lapses).toBe(1);
    expect(fail.streak.current).toBe(0);
  });

  it("plays a personal puzzle line one ply at a time", () => {
    const record = mapCoachPackPuzzles(syntheticPack())[0].record;
    const state = createPuzzleState(record);
    const wrong = attemptPuzzleMove(record, state, "a2", "a3");
    expect(wrong.outcome).toBe("wrong");
    const ok = attemptPuzzleMove(record, wrong.state, "e2", "e4");
    expect(ok.outcome).toBe("correct");
    expect(ok.state.nextMoveIndex).toBe(1);
    expect(ok.state.fen).not.toContain("4p3");
    const reply = advancePuzzleReply(record, ok.state);
    expect(reply.nextMoveIndex).toBe(2);
    expect(reply.fen).toContain("4p3");
    expect(reply.solved).toBe(true);
  });
});

import fs from "node:fs";
import path from "node:path";
import type { ComponentProps } from "react";
import { Chess, type Square } from "chess.js";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type {
  CoachEvalWhite,
  CoachGame,
  CoachGameReview,
  CoachGameReviewMove,
  CoachKeyMoment,
  CoachPuzzle,
} from "../lib/coachPack";
import { replaySanPrefix } from "../lib/gameReviewFormat";
import { GameReview, reviewKeyStep, type GameReviewProps } from "./GameReview";

const { stateQueue, boardProps, buttons, iconButtons, effects } = vi.hoisted(() => ({
  stateQueue: {
    values: [] as unknown[],
    index: 0,
    updates: [] as Array<{ slot: number; value: unknown }>,
  },
  boardProps: { current: null as Record<string, unknown> | null },
  buttons: [] as Record<string, unknown>[],
  iconButtons: [] as Record<string, unknown>[],
  effects: [] as Array<{ cb: () => void | (() => void); deps?: unknown[] }>,
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      void initial;
      if (stateQueue.index >= stateQueue.values.length) {
        throw new Error("useState queue exhausted: update GameReview state slots");
      }
      const slot = stateQueue.index++;
      const value = stateQueue.values[slot];
      return [
        value,
        (next: unknown) => {
          const resolved =
            typeof next === "function"
              ? (next as (current: unknown) => unknown)(value)
              : next;
          stateQueue.updates.push({ slot, value: resolved });
        },
      ];
    },
    useEffect: (cb: () => void | (() => void), deps?: unknown[]) => {
      effects.push({ cb, deps });
    },
  } as unknown as typeof actual;
});

vi.mock("./ChessBoard", () => ({
  ChessBoard: (props: Record<string, unknown>) => {
    boardProps.current = props;
    return null;
  },
}));

vi.mock("./ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./ui")>();
  return {
    ...actual,
    Button: (props: ComponentProps<typeof actual.Button>) => {
      buttons.push(props as unknown as Record<string, unknown>);
      return actual.Button(props);
    },
    IconButton: (props: ComponentProps<typeof actual.IconButton>) => {
      iconButtons.push(props as unknown as Record<string, unknown>);
      return actual.IconButton(props);
    },
  };
});

function mv(
  partial: Partial<CoachGameReviewMove> &
    Pick<CoachGameReviewMove, "ply" | "san" | "uci" | "byUser">,
): CoachGameReviewMove {
  return {
    classification: "ok",
    winPctLoss: 0,
    cpLoss: 0,
    evalAfter: { kind: "cp", cp: 0 },
    winPctWhiteAfter: 50,
    bestMoveSan: null,
    bestMoveUci: null,
    pvSan: [],
    motifs: [],
    grade: "good",
    missed: null,
    replySan: null,
    ...partial,
  };
}

function makeGame(
  id: string,
  review: CoachGameReview | undefined,
  overrides: Partial<CoachGame> = {},
): CoachGame {
  const game: CoachGame = {
    id,
    url: `https://www.chess.com/game/live/${id}`,
    date: "2026-12-18T00:00:00.000Z",
    timeClass: "blitz",
    timeControl: "300",
    rated: true,
    userColor: "white",
    user: { username: "tester", rating: 800 },
    opponent: { username: "other-test", rating: 900 },
    result: "win",
    termination: "normal",
    opening: { ecoCode: "C50", ecoName: "Italian Game" },
    family: "Italian",
    plyCount: 6,
    userMoves: 3,
    counts: { inaccuracy: 1, mistake: 0, blunder: 1 },
    totalWinPctLoss: 34,
    avgWinPctLossPerUserMove: 11.3,
    repertoire: null,
    ...overrides,
  };
  if (review) game.review = review;
  return game;
}

function mainReview(): CoachGameReview {
  return {
    version: 2,
    startEval: { kind: "cp", cp: 20 },
    startWinPctWhite: 52.9,
    accuracy: { user: 74.2, opponent: 88.1 },
    moves: [
      mv({
        ply: 1,
        san: "e4",
        uci: "e2e4",
        byUser: true,
        classification: "ok",
        winPctLoss: 0,
        cpLoss: 0,
        evalAfter: { kind: "cp", cp: 25 },
        winPctWhiteAfter: 53.6,
        bestMoveSan: "e4",
        bestMoveUci: "e2e4",
        pvSan: ["e4", "e5"],
        grade: "best",
        replySan: "e5",
      }),
      mv({
        ply: 2,
        san: "e5",
        uci: "e7e5",
        byUser: false,
        classification: "mistake",
        winPctLoss: 12.5,
        cpLoss: 135,
        evalAfter: { kind: "cp", cp: 160 },
        winPctWhiteAfter: 68.0,
        bestMoveSan: "c5",
        bestMoveUci: "c7c5",
        pvSan: ["c5", "Nf3"],
        motifs: ["opening_pawn_move"],
        grade: "mistake",
        replySan: "Nf3",
      }),
      mv({
        ply: 3,
        san: "Nf3",
        uci: "g1f3",
        byUser: true,
        classification: "inaccuracy",
        winPctLoss: 9.5,
        cpLoss: 100,
        evalAfter: { kind: "cp", cp: 60 },
        winPctWhiteAfter: 58.5,
        bestMoveSan: "d4",
        bestMoveUci: "d2d4",
        pvSan: ["d4", "exd4"],
        motifs: ["opening_pawn_move"],
        grade: "inaccuracy",
        replySan: null,
        why: "You played Nf3, an inaccuracy (-9.5% winning chances). The engine preferred d4.",
      }),
      mv({
        ply: 4,
        san: "Nc6",
        uci: "b8c6",
        byUser: false,
        classification: "ok",
        winPctLoss: 0.5,
        cpLoss: 5,
        evalAfter: { kind: "cp", cp: 55 },
        winPctWhiteAfter: 57.9,
        bestMoveSan: "Nc6",
        bestMoveUci: "b8c6",
        pvSan: ["Nc6"],
        grade: "best",
      }),
      mv({
        ply: 5,
        san: "Bc4",
        uci: "f1c4",
        byUser: true,
        classification: "blunder",
        winPctLoss: 25.0,
        cpLoss: 315,
        evalAfter: { kind: "cp", cp: -260 },
        winPctWhiteAfter: 32.0,
        bestMoveSan: "Bb5",
        bestMoveUci: "f1b5",
        pvSan: ["Bb5", "Nf6", "O-O"],
        motifs: ["hanging_piece"],
        grade: "blunder",
        replySan: "Nf6",
      }),
      mv({
        ply: 6,
        san: "d6",
        uci: "d7d6",
        byUser: false,
        classification: "ok",
        winPctLoss: 0.2,
        cpLoss: 10,
        evalAfter: { kind: "cp", cp: -250 },
        winPctWhiteAfter: 32.5,
        bestMoveSan: "d6",
        bestMoveUci: "d7d6",
        pvSan: ["d6"],
        grade: "best",
      }),
    ],
  };
}

const MAIN_SANS = ["e4", "e5", "Nf3", "Nc6", "Bc4", "d6"];
function mainFens(): string[] {
  return replaySanPrefix(MAIN_SANS.map((san) => ({ san }))).fens;
}

function applyUci(base: string, moves: Array<[string, string]>): string {
  const chess = new Chess(base);
  for (const [from, to] of moves) {
    chess.move({ from: from as Square, to: to as Square });
  }
  return chess.fen();
}

const QUEUE_SANS = ["e4", "e5", "Nf3", "Nc6"];
function queueFens(): string[] {
  return replaySanPrefix(QUEUE_SANS.map((san) => ({ san }))).fens;
}

interface RetryInit {
  index: number;
  start: number;
  revealed: boolean;
  wrongSan: string | null;
  solved: boolean;
  replayPly: number;
}

function retryState(overrides: Partial<RetryInit> = {}): RetryInit {
  return {
    index: 0,
    start: 0,
    revealed: false,
    wrongSan: null,
    solved: false,
    replayPly: 0,
    ...overrides,
  };
}

function puzzleFor(
  ply: number,
  solutionSan: string[],
  solutionUci: string[],
  playedSan: string,
  gameUrl = "https://www.chess.com/game/live/g1",
): CoachPuzzle {
  return {
    id: `p-${ply}-${solutionUci[0] ?? "x"}`,
    type: "personal_puzzle",
    title: "Synthetic retry puzzle",
    fen: "",
    sideToMove: "white",
    solutionSan,
    solutionUci,
    bestMove: { san: solutionSan[0] ?? "", uci: solutionUci[0] ?? "" },
    motifTags: [],
    motifEvidence: [],
    evaluation: {
      bestForMover: { winPct: 60 },
      secondForMover: { winPct: 55 },
      gapWinPct: 5,
      gapCp: 50,
      multipv: 2,
      depth: 16,
      secondBestMoveSan: "x",
    },
    source: {
      username: "tester",
      gameUrl,
      gameDate: "2026-12-18T00:00:00.000Z",
      ply,
      moveNumber: Math.ceil(ply / 2),
      color: "white",
      opponent: "other-test",
      opponentRating: 900,
      openingEco: "C50",
      openingName: "Italian Game",
      playedSan,
      playedUci: "",
      classification: "blunder",
      winPctLoss: 25,
      cpLoss: 315,
      evalBefore: { kind: "cp", cp: 55 },
      evalAfter: { kind: "cp", cp: -260 },
      bestMoveSan: solutionSan[0] ?? null,
      result: "win",
    },
  };
}

function mainPuzzle(): CoachPuzzle {
  return puzzleFor(
    5,
    ["Bb5", "Nf6", "O-O"],
    ["f1b5", "g8f6", "e1g1"],
    "Bc4",
  );
}

function queueGame(): CoachGame {
  const review: CoachGameReview = {
    version: 2,
    startEval: { kind: "cp", cp: 0 },
    startWinPctWhite: 50,
    accuracy: { user: 70, opponent: 75 },
    moves: [
      mv({
        ply: 1,
        san: "e4",
        uci: "e2e4",
        byUser: true,
        classification: "mistake",
        winPctLoss: 10,
        cpLoss: 150,
        evalAfter: { kind: "cp", cp: -100 },
        winPctWhiteAfter: 40,
        bestMoveSan: "d4",
        bestMoveUci: "d2d4",
        pvSan: ["d4", "d5", "c4"],
        motifs: ["opening_pawn_move"],
        grade: "mistake",
        replySan: "d5",
      }),
      mv({
        ply: 2,
        san: "e5",
        uci: "e7e5",
        byUser: false,
        evalAfter: { kind: "cp", cp: -100 },
        winPctWhiteAfter: 40,
        bestMoveSan: "e5",
        bestMoveUci: "e7e5",
        grade: "best",
      }),
      mv({
        ply: 3,
        san: "Nf3",
        uci: "g1f3",
        byUser: true,
        classification: "blunder",
        winPctLoss: 25,
        cpLoss: 315,
        evalAfter: { kind: "cp", cp: -350 },
        winPctWhiteAfter: 25,
        bestMoveSan: "Bc4",
        bestMoveUci: "f1c4",
        pvSan: ["Bc4", "Nf6"],
        motifs: ["hanging_piece"],
        grade: "blunder",
        replySan: "Nf6",
      }),
      mv({
        ply: 4,
        san: "Nc6",
        uci: "b8c6",
        byUser: false,
        evalAfter: { kind: "cp", cp: -350 },
        winPctWhiteAfter: 25,
        bestMoveSan: "Nc6",
        bestMoveUci: "b8c6",
        grade: "best",
      }),
    ],
  };
  return makeGame("g-queue", review, {
    url: "https://www.chess.com/game/live/g-queue",
    plyCount: 4,
    userMoves: 2,
    counts: { inaccuracy: 0, mistake: 1, blunder: 1 },
  });
}

function queuePuzzles(): CoachPuzzle[] {
  return [
    puzzleFor(
      1,
      ["d4", "d5", "c4"],
      ["d2d4", "d7d5", "c2c4"],
      "e4",
      "https://www.chess.com/game/live/g-queue",
    ),
    puzzleFor(
      3,
      ["Bc4", "Nf6"],
      ["f1c4", "g8f6"],
      "Nf3",
      "https://www.chess.com/game/live/g-queue",
    ),
  ];
}

function renderReview(
  options: {
    game?: CoachGame;
    step?: number;
    retry?: RetryInit | null;
    nextGame?: GameReviewProps["nextGame"];
    onOpenGame?: (gameId: string) => void;
    onExit?: () => void;
    puzzles?: CoachPuzzle[];
  } = {},
) {
  stateQueue.values = [options.step ?? 0, options.retry ?? null];
  stateQueue.index = 0;
  stateQueue.updates = [];
  effects.length = 0;
  boardProps.current = null;
  buttons.length = 0;
  iconButtons.length = 0;
  const game = options.game ?? makeGame("g1", mainReview());
  const onOpenGame = options.onOpenGame ?? vi.fn();
  const onExit = options.onExit ?? vi.fn();
  const markup = renderToStaticMarkup(
    <GameReview
      game={game}
      puzzles={options.puzzles ?? []}
      nextGame={
        options.nextGame === undefined
          ? { id: "g2", opponent: "next-opp" }
          : options.nextGame
      }
      onOpenGame={onOpenGame}
      onExit={onExit}
    />,
  );
  expect(stateQueue.index).toBe(2);
  return {
    markup,
    game,
    board: boardProps.current as Record<string, unknown> | null,
    buttons,
    iconButtons,
    updates: stateQueue.updates,
    effects,
    onOpenGame,
    onExit,
  };
}

const decodeEntities = (value: string) =>
  value
    .replace(/&#x27;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

const visibleText = (markup: string) =>
  decodeEntities(markup.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();

function buttonNamed(name: string) {
  const button = buttons.find((entry) => entry.children === name);
  expect(button, `button ${name}`).toBeTruthy();
  return button!;
}

function clickButton(name: string) {
  (buttonNamed(name).onClick as () => void)();
}

function buttonById(id: string) {
  const button = buttons.find((entry) => entry.id === id);
  expect(button, `button ${id}`).toBeTruthy();
  return button!;
}

function previousMistakeButton() {
  const button = iconButtons.find(
    (entry) => entry["aria-label"] === "Previous mistake",
  );
  expect(button).toBeTruthy();
  return button!;
}

function lastUpdate(updates: Array<{ slot: number; value: unknown }>) {
  return updates.length ? updates[updates.length - 1].value : undefined;
}

describe("GameReview practice shell", () => {
  it("renders the shell with fix-height rows, one status region and the step-0 summary", () => {
    const out = renderReview();
    const markup = out.markup;
    expect(markup).toContain("player-screen");
    expect(markup).toContain("puzzle-board-area");
    expect(markup).not.toContain("-mx-4");
    expect(markup).toContain("data-coach-bubble");
    expect(markup.match(/h-28/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(markup.match(/<h1/g)).toHaveLength(1);
    expect(markup).toContain(">Game review</h1>");
    expect(markup).toContain(">Back<");
    expect(markup).toMatch(
      /<div[^>]*data-practice-meter="true"[^>]*role="group"[^>]*aria-label="Evaluation meter"/,
    );
    expect(markup).toMatch(
      /data-practice-actions="true"[^>]*h-12[^>]*grid-cols-3/,
    );
    expect(markup).toContain("h-12");
    expect(markup).toContain("grid-cols-3");
    expect(markup.match(/role="status"/g)).toHaveLength(1);
    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-live="polite"');
    expect(markup).toContain('aria-atomic="true"');
    expect(markup).toContain("sr-only");
    expect(markup).not.toContain('role="progressbar"');
    expect(markup).not.toContain('role="img"');
    expect(markup).not.toContain('role="list"');
    expect(markup).not.toContain('role="listitem"');
    expect(markup.match(/role="slider"/g)).toHaveLength(1);
    expect(markup).toContain('aria-label="Evaluation graph — jump to move"');
    expect(markup).toContain('aria-valuemin="0"');
    expect(markup).toContain('aria-valuemax="6"');
    expect(markup).toContain('aria-valuenow="0"');
    expect(markup).toContain('aria-valuetext="Starting position"');
    expect(markup).toContain(">0/2<");
    expect(out.iconButtons).toHaveLength(1);
    expect(previousMistakeButton().disabled).toBe(true);

    expect(out.buttons.map((entry) => entry.children)).toEqual([
      "Back",
      "Forward",
      "Next mistake",
    ]);
    for (const entry of out.buttons) {
      expect(entry.size).toBe("sm");
      expect(entry.block).toBe(true);
    }
    expect(buttonNamed("Back").disabled).toBe(true);
    expect(buttonNamed("Forward").disabled).toBeFalsy();
    expect(buttonNamed("Next mistake").disabled).toBeFalsy();
    expect(buttonNamed("Next mistake")["aria-label"]).toBe(
      "Next mistake, key moment 1 of 2",
    );
    expect(buttonNamed("Next mistake").variant).toBe("secondary");

    const text = visibleText(markup);
    expect(text).toContain("Game summary");
    expect(text).toContain(
      "Italian Game. You played White. Your accuracy 74.2%, opponent 88.1%. Key moments: 2.",
    );
    expect(text).toContain(
      "You: 1 inaccuracies, 0 mistakes, 1 blunders · Opponent: 0, 1, 0.",
    );
    expect(text).toContain("Win · blitz");
    expect(markup).toContain("bg-sage text-pine-text");
    expect(markup).toContain(">Win<");
    expect(markup).toContain("data-coach-bubble=\"muted\"");

    expect(out.board).toBeTruthy();
    expect(out.board?.fen).toBe(mainFens()[0]);
    expect(out.board?.orientation).toBe("white");
    expect(out.board?.markers).toEqual([]);
    expect(out.board?.arrows).toEqual([]);
    expect(out.board?.animatePosition).toBe(true);
    expect(out.board?.ariaLabel).toBe(
      "Game review board, you played white, Starting position.",
    );
    expect(out.board?.ariaDescription).toBe(
      "Game review. Game summary. Your accuracy 74.2 percent, opponent 88.1 percent. 2 key moments.",
    );
    expect(markup).toContain(
      "Game summary. Your accuracy 74.2 percent, opponent 88.1 percent. 2 key moments.",
    );

    // Reset effect keyed on game id, keyboard effect keyed on step + N + mode,
    // timer effect and focus effect are registered unconditionally.
    expect(out.effects).toHaveLength(4);
    expect(out.effects[0].deps).toEqual(["g1"]);
    expect(out.effects[1].deps).toEqual([0, 6, false]);
  });

  it("shows clear and flagged moves with heading, side, verdict, explanation, note, markers and arrow", () => {
    const fens = mainFens();

    const step1 = renderReview({ step: 1 });
    expect(visibleText(step1.markup)).toContain("1. e4");
    expect(step1.markup).toContain("border-ink bg-ink");
    expect(step1.markup).toContain(">Best<");
    expect(step1.markup).toContain('data-coach-bubble="success"');
    expect(visibleText(step1.markup)).toContain("The engine's top move.");
    expect(visibleText(step1.markup)).toContain("Eval +0.3");
    expect(visibleText(step1.markup)).not.toContain("Best e4");
    expect(step1.board?.fen).toBe(fens[1]);
    expect(step1.board?.markers).toEqual([
      { square: "e2", kind: "danger" },
      { square: "e4", kind: "target" },
    ]);
    expect(step1.board?.arrows).toEqual([]);
    expect(step1.board?.ariaLabel).toBe(
      "Game review board, you played white, 1. e4.",
    );
    expect(step1.board?.ariaDescription).toBe(
      "Game review. 1. e4, your move, Best. The engine's top move. Evaluation +0.3.",
    );
    expect(step1.markup).toContain(
      'aria-valuetext="After 1. e4, Best, evaluation +0.3"',
    );
    expect(step1.markup).toContain(">0/2<");
    expect(buttonNamed("Next mistake")["aria-label"]).toBe(
      "Next mistake, key moment 1 of 2",
    );

    const step2 = renderReview({ step: 2 });
    expect(visibleText(step2.markup)).toContain("1... e5");
    expect(step2.markup).toContain("border-ink-soft bg-card");
    expect(step2.markup).toContain(">Mistake<");
    expect(step2.markup).toContain("bg-amber");
    expect(step2.markup).toContain('data-coach-bubble="warning"');
    expect(visibleText(step2.markup)).toContain(
      "The opponent played e5, a mistake (-12.5% winning chances). The engine preferred c5 (c5 Nf3).",
    );
    expect(visibleText(step2.markup)).toContain("Eval +1.6 · Best c5");
    expect(step2.board?.fen).toBe(fens[2]);
    expect(step2.board?.markers).toEqual([
      { square: "e7", kind: "danger" },
      { square: "e5", kind: "target" },
    ]);
    expect(step2.board?.arrows).toEqual([
      { from: "c7", to: "c5", kind: "warning" },
    ]);
    expect(step2.markup).toContain(
      'aria-valuetext="After 1... e5, Mistake, evaluation +1.6"',
    );
    expect(step2.markup).toContain(">1/2<");
    expect(step2.markup).toContain(
      "1... e5, opponent move, Mistake. The opponent played e5, a mistake (-12.5% winning chances). The engine preferred c5 (c5 Nf3). Evaluation +1.6.",
    );
    expect(buttonNamed("Next mistake")["aria-label"]).toBe(
      "Next mistake, key moment 2 of 2",
    );

    const step3 = renderReview({ step: 3 });
    expect(visibleText(step3.markup)).toContain("2. Nf3");
    expect(step3.markup).toContain(">Inaccuracy<");
    expect(step3.markup).toContain('data-coach-bubble="muted"');
    expect(visibleText(step3.markup)).toContain(
      "You played Nf3, an inaccuracy (-9.5% winning chances). The engine preferred d4.",
    );
    expect(visibleText(step3.markup)).toContain("Eval +0.6 · Best d4");
    expect(step3.board?.markers).toEqual([
      { square: "g1", kind: "danger" },
      { square: "f3", kind: "target" },
    ]);
    expect(step3.board?.arrows).toEqual([
      { from: "d2", to: "d4", kind: "warning" },
    ]);
    expect(step3.markup).toContain(
      'aria-valuetext="After 2. Nf3, Inaccuracy, evaluation +0.6"',
    );

    const step4 = renderReview({ step: 4 });
    expect(visibleText(step4.markup)).toContain("2... Nc6");
    expect(step4.markup).toContain(">Best<");
    expect(step4.markup).toContain('data-coach-bubble="success"');
    expect(visibleText(step4.markup)).toContain("Eval +0.6");
    expect(step4.board?.markers).toEqual([
      { square: "b8", kind: "danger" },
      { square: "c6", kind: "target" },
    ]);
    expect(step4.board?.arrows).toEqual([]);

    const step5 = renderReview({ step: 5 });
    expect(visibleText(step5.markup)).toContain("3. Bc4");
    expect(step5.markup).toContain(">Blunder<");
    expect(step5.markup).toContain("bg-brick-soft");
    expect(step5.markup).toContain('data-coach-bubble="warning"');
    expect(visibleText(step5.markup)).toContain(
      "You played Bc4, a blunder (-25.0% winning chances). After the move, Nf6 wins material. The engine preferred Bb5 (Bb5 Nf6 O-O).",
    );
    expect(visibleText(step5.markup)).toContain("Eval -2.6 · Best Bb5");
    expect(step5.board?.markers).toEqual([
      { square: "f1", kind: "danger" },
      { square: "c4", kind: "target" },
    ]);
    expect(step5.board?.arrows).toEqual([
      { from: "f1", to: "b5", kind: "warning" },
    ]);
    expect(step5.markup).toContain(
      'aria-valuetext="After 3. Bc4, Blunder, evaluation -2.6"',
    );
    expect(step5.markup).toContain(">2/2<");
    expect(buttonNamed("Next mistake").disabled).toBe(true);
    expect(step5.markup).not.toContain("Retry this move");
    expect(visibleText(step5.markup)).toContain(
      "3. Bc4, your move, Blunder. You played Bc4, a blunder (-25.0% winning chances). After the move, Nf6 wins material. The engine preferred Bb5 (Bb5 Nf6 O-O). Evaluation -2.6.",
    );
  });

  it("never invents a verdict or eval when the move has no stored evaluation", () => {
    const review: CoachGameReview = {
      version: 2,
      startEval: { kind: "cp", cp: 0 },
      startWinPctWhite: 50,
      accuracy: { user: null, opponent: null },
      moves: [
        mv({
          ply: 1,
          san: "e4",
          uci: "e2e4",
          byUser: true,
          classification: "ok",
          evalAfter: null as unknown as CoachEvalWhite,
          winPctWhiteAfter: 50,
          bestMoveSan: null,
          bestMoveUci: null,
          pvSan: [],
          grade: null,
          missed: null,
          replySan: null,
        }),
        mv({
          ply: 2,
          san: "e5",
          uci: "e7e5",
          byUser: false,
          grade: "good",
        }),
      ],
    };
    const out = renderReview({
      game: makeGame("g-unknown", review),
      step: 1,
    });
    expect(visibleText(out.markup)).toContain("1. e4");
    expect(out.markup).not.toContain(">Best<");
    expect(out.markup).not.toContain(">Good<");
    expect(out.markup).not.toContain(">Excellent<");
    expect(visibleText(out.markup)).toContain(
      "No evaluation is stored for this move.",
    );
    expect(visibleText(out.markup)).toContain("Eval —");
    expect(out.markup).toContain('data-coach-bubble="muted"');
    expect(out.markup).toContain(
      'aria-valuetext="After 1. e4, no verdict, evaluation —"',
    );
    expect(out.markup).toContain("width:50%");
    expect(out.markup).not.toContain("<polyline");
    expect(out.board?.markers).toEqual([
      { square: "e2", kind: "danger" },
      { square: "e4", kind: "target" },
    ]);
    expect(out.board?.ariaDescription).toBe(
      "Game review. 1. e4, your move, no verdict. No evaluation is stored for this move. Evaluation —.",
    );
    const summary = renderReview({
      game: makeGame("g-unknown", review),
      step: 0,
    });
    expect(summary.markup).toContain("Your accuracy —, opponent —.");
  });

  it("shows the missed mate and missed win overlays with their explanations", () => {
    function missedGame(kind: "win" | "mate"): CoachGame {
      const moves = [
        mv({
          ply: 1,
          san: "e4",
          uci: "e2e4",
          byUser: true,
          grade: "best",
          bestMoveSan: "e4",
          bestMoveUci: "e2e4",
          evalAfter: { kind: "cp", cp: 100 },
          winPctWhiteAfter: 63.0,
        }),
        mv({
          ply: 2,
          san: "e5",
          uci: "e7e5",
          byUser: false,
          grade: "best",
          bestMoveSan: "e5",
          bestMoveUci: "e7e5",
        }),
        mv({
          ply: 3,
          san: "Bc4",
          uci: "f1c4",
          byUser: true,
          classification: "blunder",
          winPctLoss: 30.0,
          cpLoss: 400,
          evalAfter: { kind: "cp", cp: -100 },
          winPctWhiteAfter: 35.0,
          bestMoveSan: "Qh5",
          bestMoveUci: "d1h5",
          pvSan: ["Qh5"],
          grade: "blunder",
          missed: kind,
        }),
        mv({
          ply: 4,
          san: "Nc6",
          uci: "b8c6",
          byUser: false,
          grade: "best",
          bestMoveSan: "Nc6",
          bestMoveUci: "b8c6",
        }),
      ];
      const review: CoachGameReview = {
        version: 2,
        startEval: { kind: "cp", cp: 0 },
        startWinPctWhite: 50,
        accuracy: { user: 60, opponent: 70 },
        moves,
        keyMoments: [
          { ply: 3, grade: "blunder", missed: kind, byUser: true } satisfies CoachKeyMoment,
        ],
      };
      return makeGame(kind === "mate" ? "g-mate" : "g-win", review);
    }

    const mate = renderReview({ game: missedGame("mate"), step: 3 });
    expect(visibleText(mate.markup)).toContain("2. Bc4");
    expect(visibleText(mate.markup)).toContain("Missed mate");
    expect(mate.markup).toContain("bg-brick-soft");
    expect(mate.markup).toContain('data-coach-bubble="warning"');
    expect(visibleText(mate.markup)).toContain(
      "You had a forced mate, but Bc4 lets it go. The engine preferred Qh5.",
    );
    expect(mate.board?.markers).toEqual([
      { square: "f1", kind: "danger" },
      { square: "c4", kind: "target" },
    ]);
    expect(mate.board?.arrows).toEqual([
      { from: "d1", to: "h5", kind: "warning" },
    ]);
    expect(mate.markup).toContain(">1/1<");

    const win = renderReview({ game: missedGame("win"), step: 3 });
    expect(visibleText(win.markup)).toContain("Missed win");
    expect(visibleText(win.markup)).toContain(
      "You were winning, but Bc4 throws the win away. The engine preferred Qh5.",
    );
  });

  it("steps Back/Forward including into the end state and never traps the walkthrough", () => {
    const start = renderReview({ step: 0 });
    expect(buttonNamed("Back").disabled).toBe(true);
    clickButton("Forward");
    expect(lastUpdate(start.updates)).toBe(1);

    const mid = renderReview({ step: 3 });
    clickButton("Back");
    expect(lastUpdate(mid.updates)).toBe(2);
    clickButton("Forward");
    expect(lastUpdate(mid.updates)).toBe(4);

    const penultimate = renderReview({ step: 5 });
    expect(buttonNamed("Forward").disabled).toBe(false);
    clickButton("Forward");
    expect(lastUpdate(penultimate.updates)).toBe(6);
  });

  it("navigates key moments across both colours, disables at the ends and shows the count", () => {
    const step0 = renderReview({ step: 0 });
    expect(step0.markup).toContain(">0/2<");
    clickButton("Next mistake");
    expect(lastUpdate(step0.updates)).toBe(2);
    (previousMistakeButton().onClick as () => void)();
    expect(step0.updates).toHaveLength(1);

    const step1 = renderReview({ step: 1 });
    expect(step1.markup).toContain(">0/2<");
    expect(buttonNamed("Next mistake")["aria-label"]).toBe(
      "Next mistake, key moment 1 of 2",
    );
    clickButton("Next mistake");
    expect(lastUpdate(step1.updates)).toBe(2);

    const step2 = renderReview({ step: 2 });
    expect(step2.markup).toContain(">1/2<");
    expect(previousMistakeButton().disabled).toBe(true);
    expect(buttonNamed("Next mistake")["aria-label"]).toBe(
      "Next mistake, key moment 2 of 2",
    );
    clickButton("Next mistake");
    expect(lastUpdate(step2.updates)).toBe(5);

    const step3 = renderReview({ step: 3 });
    expect(step3.markup).toContain(">1/2<");
    expect(previousMistakeButton().disabled).toBe(false);
    (previousMistakeButton().onClick as () => void)();
    expect(lastUpdate(step3.updates)).toBe(2);
    expect(buttonNamed("Next mistake")["aria-label"]).toBe(
      "Next mistake, key moment 2 of 2",
    );

    const step5 = renderReview({ step: 5 });
    expect(step5.markup).toContain(">2/2<");
    expect(buttonNamed("Next mistake").disabled).toBe(true);
    clickButton("Next mistake");
    expect(step5.updates).toHaveLength(0);
    (previousMistakeButton().onClick as () => void)();
    expect(lastUpdate(step5.updates)).toBe(2);

    const step6 = renderReview({ step: 6 });
    expect(step6.markup).toContain(">2/2<");
    (previousMistakeButton().onClick as () => void)();
    expect(lastUpdate(step6.updates)).toBe(5);
  });

  it("shows the end state with Back, Review again and Next game in place", () => {
    const onOpenGame = vi.fn();
    const onExit = vi.fn();
    const out = renderReview({ step: 6, onOpenGame, onExit });
    const fens = mainFens();
    const text = visibleText(out.markup);
    expect(text).toContain("Game summary");
    expect(text).toContain(
      "Italian Game. You played White. Your accuracy 74.2%, opponent 88.1%. Key moments: 2.",
    );
    expect(out.buttons.map((entry) => entry.children)).toEqual([
      "Back",
      "Review again",
      "Next game",
    ]);
    expect(out.buttons.map((entry) => entry.children)).not.toContain("Forward");
    expect(out.buttons.map((entry) => entry.children)).not.toContain(
      "Next mistake",
    );
    const nextGame = buttonNamed("Next game");
    expect(nextGame.variant).toBe("primary");
    expect(nextGame.size).toBe("sm");
    expect(nextGame.block).toBe(true);
    expect(nextGame.disabled).toBe(false);
    expect(nextGame["aria-label"]).toBe("Next game vs next-opp");
    (nextGame.onClick as () => void)();
    expect(onOpenGame).toHaveBeenCalledWith("g2");
    expect(onExit).not.toHaveBeenCalled();

    clickButton("Back");
    expect(lastUpdate(out.updates)).toBe(5);
    clickButton("Review again");
    expect(lastUpdate(out.updates)).toBe(0);

    expect(out.board?.fen).toBe(fens[6]);
    expect(out.board?.markers).toEqual([]);
    expect(out.board?.arrows).toEqual([]);
    expect(out.board?.ariaLabel).toBe(
      "Game review board, you played white, Final position.",
    );
    expect(out.markup).toContain('aria-valuetext="Final position"');
    expect(out.markup).toContain(
      "Game summary. Your accuracy 74.2 percent, opponent 88.1 percent. 2 key moments.",
    );

    const noNext = renderReview({ step: 6, nextGame: null, onOpenGame });
    onOpenGame.mockClear();
    const disabledNext = buttonNamed("Next game");
    expect(disabledNext.disabled).toBe(true);
    expect(disabledNext["aria-label"]).toBeUndefined();
    (disabledNext.onClick as () => void)();
    expect(onOpenGame).not.toHaveBeenCalled();
    expect(noNext.onExit).not.toHaveBeenCalled();

    // Next game in place resets the review when the game changes.
    const reset = renderReview({ step: 5 });
    const resetEffect = reset.effects.find(
      (effect) => effect.deps?.length === 1 && effect.deps[0] === "g1",
    );
    expect(resetEffect).toBeTruthy();
    resetEffect!.cb();
    expect(
      reset.updates.some((update) => update.slot === 0 && update.value === 0),
    ).toBe(true);
    expect(
      reset.updates.some((update) => update.slot === 1 && update.value === null),
    ).toBe(true);
  });

  it("renders the Moves unavailable state in the shell with Back when no move replays", () => {
    const review: CoachGameReview = {
      version: 2,
      startEval: { kind: "cp", cp: 0 },
      startWinPctWhite: 50,
      accuracy: { user: 50, opponent: 50 },
      moves: [mv({ ply: 1, san: "Qz9", uci: "a1a2", byUser: true, grade: "best" })],
    };
    const onExit = vi.fn();
    const out = renderReview({
      game: makeGame("g-empty", review),
      onExit,
    });
    const text = visibleText(out.markup);
    expect(text).toContain("Game review");
    expect(text).toContain("Moves unavailable");
    expect(text).toContain("This game's stored moves could not be replayed.");
    expect(out.markup).toContain('data-coach-bubble="muted"');
    expect(out.markup).toContain("data-practice-meter");
    expect(out.markup).not.toContain('role="slider"');
    expect(out.markup.match(/role="progressbar"/g)).toHaveLength(1);
    expect(out.markup).toContain('aria-label="Review progress"');
    expect(out.markup).toContain('aria-valuemax="1"');
    expect(out.markup).toContain('aria-valuenow="0"');
    expect(out.buttons.map((entry) => entry.children)).toEqual(["Back"]);
    expect(out.buttons[0].block).toBe(true);
    expect(out.buttons[0].className).toBe("col-span-3");
    clickButton("Back");
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(out.board?.fen).toBe(mainFens()[0]);
    expect(out.board?.markers).toEqual([]);
    expect(out.board?.arrows).toEqual([]);
    expect(out.board?.ariaLabel).toBe(
      "Game review board, you played white, Starting position.",
    );
    expect(decodeEntities(out.markup)).toContain(
      "Moves unavailable. This game's stored moves could not be replayed.",
    );
    expect(out.markup.match(/role="status"/g)).toHaveLength(1);
  });

  it("stops replaying cleanly when a later SAN is corrupted", () => {
    const review: CoachGameReview = {
      version: 2,
      startEval: { kind: "cp", cp: 0 },
      startWinPctWhite: 50,
      accuracy: { user: 70, opponent: 70 },
      moves: [
        mv({
          ply: 1,
          san: "e4",
          uci: "e2e4",
          byUser: true,
          grade: "best",
          bestMoveSan: "e4",
          bestMoveUci: "e2e4",
        }),
        mv({ ply: 2, san: "e5", uci: "e7e5", byUser: false, grade: "best" }),
        mv({ ply: 3, san: "Qz9", uci: "a1a2", byUser: true, grade: "best" }),
        mv({ ply: 4, san: "Nf3", uci: "g1f3", byUser: true, grade: "best" }),
      ],
    };
    const out = renderReview({ game: makeGame("g-corrupt", review), step: 1 });
    expect(visibleText(out.markup)).toContain("1. e4");
    expect(out.board?.fen).toBe(mainFens()[1]);
    expect(out.markup).not.toContain("Qz9");
  });

  it("derives verdicts, explanations and key moments for legacy v1 reviews", () => {
    const legacyMoves: CoachGameReviewMove[] = [
      {
        ply: 1,
        san: "e4",
        uci: "e2e4",
        byUser: true,
        classification: "ok",
        winPctLoss: 0,
        cpLoss: 0,
        evalAfter: { kind: "cp", cp: 0 },
        winPctWhiteAfter: 50,
        bestMoveSan: "e4",
        bestMoveUci: "e2e4",
        pvSan: ["e4", "e5"],
        motifs: [],
      },
      {
        ply: 2,
        san: "e5",
        uci: "e7e5",
        byUser: false,
        classification: "blunder",
        winPctLoss: 25.0,
        cpLoss: 300,
        evalAfter: { kind: "cp", cp: 300 },
        winPctWhiteAfter: 75.1,
        bestMoveSan: "c5",
        bestMoveUci: "c7c5",
        pvSan: ["c5"],
        motifs: [],
      },
      {
        ply: 3,
        san: "Nf3",
        uci: "g1f3",
        byUser: true,
        classification: "ok",
        winPctLoss: 0,
        cpLoss: 5,
        evalAfter: { kind: "cp", cp: 300 },
        winPctWhiteAfter: 75.1,
        bestMoveSan: "Nf3",
        bestMoveUci: "g1f3",
        pvSan: ["Nf3"],
        motifs: [],
      },
      {
        ply: 4,
        san: "Nc6",
        uci: "b8c6",
        byUser: false,
        classification: "ok",
        winPctLoss: 0,
        cpLoss: 0,
        evalAfter: { kind: "cp", cp: 300 },
        winPctWhiteAfter: 75.1,
        bestMoveSan: "Nc6",
        bestMoveUci: "b8c6",
        pvSan: ["Nc6"],
        motifs: [],
      },
    ];
    const legacy: CoachGameReview = {
      startEval: { kind: "cp", cp: 0 },
      startWinPctWhite: 50,
      accuracy: { user: 80.1, opponent: 70.2 },
      moves: legacyMoves,
    };
    const game = makeGame("g-legacy", legacy);
    const summary = renderReview({ game, step: 0 });
    expect(visibleText(summary.markup)).toContain(
      "Your accuracy 80.1%, opponent 70.2%. Key moments: 1.",
    );
    expect(buttonNamed("Next mistake")["aria-label"]).toBe(
      "Next mistake, key moment 1 of 1",
    );

    const step2 = renderReview({ game, step: 2 });
    expect(visibleText(step2.markup)).toContain("1... e5");
    expect(step2.markup).toContain(">Blunder<");
    expect(step2.markup).toContain("bg-brick-soft");
    expect(step2.markup).toContain('data-coach-bubble="warning"');
    const body = visibleText(step2.markup);
    expect(body).toContain("The opponent played e5, a blunder");
    expect(body).toContain("(-25.0% winning chances)");
    expect(body).toContain("The engine preferred c5.");
    expect(step2.markup).toContain(">1/1<");
    expect(step2.board?.arrows).toEqual([
      { from: "c7", to: "c5", kind: "warning" },
    ]);

    const step3 = renderReview({ game, step: 3 });
    expect(visibleText(step3.markup)).toContain("2. Nf3");
    expect(step3.markup).toContain(">Best<");
    expect(step3.markup).toContain('data-coach-bubble="success"');
    (previousMistakeButton().onClick as () => void)();
    expect(lastUpdate(step3.updates)).toBe(2);
  });
});

describe("GameReview retry (ungraded)", () => {
  it("offers Retry this move only for the user's mistake/blunder with a matching puzzle", () => {
    const withPuzzle = renderReview({ step: 5, puzzles: [mainPuzzle()] });
    expect(withPuzzle.markup).toContain("Retry this move");
    const retryButton = buttonNamed("Retry this move");
    expect(retryButton.variant).toBe("primary");
    expect(retryButton.size).toBe("sm");
    expect(retryButton.block).toBe(true);
    const regionStart = withPuzzle.markup.indexOf('role="region"');
    const regionEnd = withPuzzle.markup.indexOf("</div>", regionStart);
    const buttonIndex = withPuzzle.markup.indexOf("Retry this move");
    expect(buttonIndex).toBeGreaterThan(regionStart);
    expect(buttonIndex).toBeLessThan(regionEnd);
    (retryButton.onClick as () => void)();
    expect(lastUpdate(withPuzzle.updates)).toEqual(retryState());

    for (const step of [0, 1, 2, 3, 4, 6]) {
      expect(
        renderReview({ step, puzzles: [mainPuzzle()] }).markup,
      ).not.toContain("Retry this move");
    }
    expect(
      renderReview({ step: 2, puzzles: [puzzleFor(2, ["c5"], ["c7c5"], "e5")] })
        .markup,
    ).not.toContain("Retry this move");
    expect(
      renderReview({ step: 3, puzzles: [puzzleFor(3, ["d4"], ["d2d4"], "Nf3")] })
        .markup,
    ).not.toContain("Retry this move");
    expect(renderReview({ step: 5 }).markup).not.toContain("Retry this move");
    expect(
      renderReview({
        step: 5,
        puzzles: [
          puzzleFor(
            5,
            ["Bb5"],
            ["f1b5"],
            "Bc4",
            "https://www.chess.com/game/live/other",
          ),
        ],
      }).markup,
    ).not.toContain("Retry this move");
    const noSolution = {
      ...mainPuzzle(),
      solutionSan: [],
      solutionUci: [],
    };
    expect(
      renderReview({ step: 5, puzzles: [noSolution] }).markup,
    ).not.toContain("Retry this move");
  });

  it("swaps to the ungraded retry meter, bar and coach without spoilers", () => {
    const out = renderReview({
      step: 5,
      retry: retryState(),
      puzzles: [mainPuzzle()],
    });
    const text = visibleText(out.markup);
    expect(text).toContain("Find a better move");
    expect(out.markup).toContain("border-ink bg-ink");
    expect(text).toContain("Retry");
    expect(out.markup).toContain("bg-sand");
    expect(out.markup).toContain('data-coach-bubble="muted"');
    expect(text).toContain(
      "In this game you played Bc4 (move 3). Find the move the engine preferred.",
    );
    expect(text).toContain("Puzzle 1 of 1 · ungraded");
    expect(text).not.toContain("Bb5");
    expect(text).not.toContain("Eval ");
    expect(text).not.toContain("Best ");
    expect(out.markup.match(/role="progressbar"/g)).toHaveLength(1);
    expect(out.markup).toContain('aria-label="Retry progress, mistake 1 of 1"');
    expect(out.markup).toContain('aria-valuenow="1"');
    expect(out.markup).toContain('aria-valuemax="1"');
    expect(out.markup).toContain(">1/1<");
    expect(out.markup).not.toContain('role="slider"');
    expect(out.markup).not.toContain('role="img"');
    expect(out.markup).not.toContain("Evaluation meter");
    expect(out.buttons.map((entry) => entry.children)).toEqual([
      "Hint",
      "Exit retry",
      "Skip",
    ]);
    expect(out.buttons.every((entry) => entry.variant === "secondary")).toBe(
      true,
    );
    expect(
      out.buttons.every(
        (entry) =>
          entry.size === "sm" && entry.block === true && entry.stacked === true,
      ),
    ).toBe(true);
    expect(buttonById("review-retry-hint").disabled).toBe(false);
    expect(out.markup).toContain('id="review-retry-hint"');
    expect(out.markup).toContain('id="review-retry-exit"');
    expect(out.markup).toContain('id="review-retry-skip"');
    expect(out.markup).toContain("grid-cols-3");
    expect(out.markup).toContain("data-practice-actions");
    expect(out.markup).not.toContain("Retry this move");
    expect(out.iconButtons).toHaveLength(0);
    expect(out.board?.fen).toBe(mainFens()[4]);
    expect(out.board?.interactiveColor).toBe("white");
    expect(out.board?.markers).toEqual([]);
    expect(out.board?.arrows).toEqual([]);
    expect(out.board?.onAttempt).toBeTypeOf("function");
    expect(out.board?.ariaLabel).toBe(
      "Game review board, you played white, retry position.",
    );
    expect(out.board?.ariaDescription).toBe(
      "Game review. Find a better move. In this game you played Bc4 (move 3). Find the move the engine preferred. Puzzle 1 of 1 · ungraded",
    );
    expect(out.markup).toContain(
      "Find a better move. In this game you played Bc4 (move 3). Find the move the engine preferred. Puzzle 1 of 1 · ungraded",
    );
    expect(out.markup.match(/role="status"/g)).toHaveLength(1);
    expect(out.markup.match(/h-28/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });

  it("handles hint, wrong moves, illegal moves and correct moves on the board", () => {
    const hinting = renderReview({
      step: 5,
      retry: retryState(),
      puzzles: [mainPuzzle()],
    });
    (buttonById("review-retry-hint").onClick as () => void)();
    expect(lastUpdate(hinting.updates)).toEqual(
      retryState({ revealed: true }),
    );

    const hinted = renderReview({
      step: 5,
      retry: retryState({ revealed: true }),
      puzzles: [mainPuzzle()],
    });
    expect(visibleText(hinted.markup)).toContain(
      "In this game you played Bc4 (move 3). Find the move the engine preferred. Play Bb5 (f1 → b5).",
    );
    expect(hinted.board?.arrows).toEqual([
      { from: "f1", to: "b5", kind: "warning" },
    ]);
    expect(hinted.board?.markers).toEqual([]);
    expect(hinted.board?.fen).toBe(mainFens()[4]);
    expect(hinted.board?.interactiveColor).toBe("white");
    expect(buttonById("review-retry-hint").disabled).toBe(true);

    const attempting = renderReview({
      step: 5,
      retry: retryState(),
      puzzles: [mainPuzzle()],
    });
    const attempt = attempting.board?.onAttempt as (
      from: string,
      to: string,
    ) => string;
    expect(attempt("e2", "e5")).toBe("ignored");
    expect(attempting.updates).toHaveLength(0);
    expect(attempt("f1", "c4")).toBe("wrong");
    expect(attempting.updates).toHaveLength(2);
    expect(attempting.updates[0]).toEqual({ slot: 0, value: 5 });
    expect(attempting.updates[1]).toEqual({
      slot: 1,
      value: retryState({ wrongSan: "Bc4" }),
    });

    const correct = renderReview({
      step: 5,
      retry: retryState(),
      puzzles: [mainPuzzle()],
    });
    const play = correct.board?.onAttempt as (
      from: string,
      to: string,
    ) => string;
    expect(play("f1", "b5")).toBe("correct");
    expect(correct.updates).toHaveLength(2);
    expect(correct.updates[0]).toEqual({ slot: 0, value: 5 });
    expect(correct.updates[1]).toEqual({
      slot: 1,
      value: retryState({ solved: true, replayPly: 1 }),
    });

    const wrong = renderReview({
      step: 5,
      retry: retryState({ wrongSan: "Bc4" }),
      puzzles: [mainPuzzle()],
    });
    const wrongText = visibleText(wrong.markup);
    expect(wrongText).toContain("Not quite");
    expect(wrongText).toContain(
      "Bc4 isn't the move. The engine preferred Bb5.",
    );
    expect(wrongText).toContain("Puzzle 1 of 1 · ungraded");
    expect(wrong.markup).toContain('data-coach-bubble="warning"');
    expect(wrong.board?.arrows).toEqual([
      { from: "f1", to: "b5", kind: "warning" },
    ]);
    expect(wrong.board?.markers).toEqual([]);
    expect(wrong.board?.fen).toBe(mainFens()[4]);
    expect(wrong.board?.interactiveColor).toBe("white");
    expect(wrong.board?.onAttempt).toBeTypeOf("function");
    expect(buttonById("review-retry-hint").disabled).toBe(true);
    expect(decodeEntities(wrong.markup)).toContain(
      "Not quite. Bc4 isn't the move. The engine preferred Bb5. Puzzle 1 of 1 · ungraded",
    );

    const solved = renderReview({
      step: 5,
      retry: retryState({ solved: true, replayPly: 1 }),
      puzzles: [mainPuzzle()],
    });
    const solvedText = visibleText(solved.markup);
    expect(solvedText).toContain("Correct — Bb5");
    expect(solved.markup).toContain('data-coach-bubble="success"');
    expect(solvedText).toContain(
      "Bb5 is the move. In the game you played Bc4.",
    );
    expect(solvedText).toContain("Line: Bb5 Nf6 O-O");
    expect(solvedText).not.toContain("Puzzle 1 of 1");
    expect(solved.board?.markers).toEqual([]);
    expect(solved.board?.arrows).toEqual([
      { from: "f1", to: "b5", kind: "warning" },
    ]);
    expect(solved.board?.interactiveColor).toBeUndefined();
    expect(solved.board?.onAttempt).toBeUndefined();
    expect(solved.board?.fen).toBe(
      applyUci(mainFens()[4], [["f1", "b5"]]),
    );
    expect(solved.buttons.map((entry) => entry.children)).toEqual([
      "Exit retry",
      "Back to review",
    ]);
    expect(buttonById("review-retry-exit").variant).toBe("secondary");
    expect(buttonById("review-retry-back").variant).toBe("primary");
    expect(solved.markup).toContain("grid-cols-2");
    expect(solved.markup).not.toContain("Hint");
    expect(solved.markup).not.toContain(">Skip<");
    expect(solved.markup).not.toContain('role="slider"');
    expect(solved.markup.match(/role="progressbar"/g)).toHaveLength(1);
    expect(solved.markup).toContain(
      'aria-label="Retry progress, mistake 1 of 1"',
    );
    expect(decodeEntities(solved.markup)).toContain(
      "Correct — Bb5. Bb5 is the move. In the game you played Bc4. Line: Bb5 Nf6 O-O",
    );
    (buttonById("review-retry-back").onClick as () => void)();
    expect(solved.updates).toEqual([{ slot: 1, value: null }]);
  });

  it("replays the stored solution PV at 350ms, stops at the end, and cleans up the timer", () => {
    const fens = mainFens();
    const solved = renderReview({
      step: 5,
      retry: retryState({ solved: true, replayPly: 1 }),
      puzzles: [mainPuzzle()],
    });
    const setTimeoutSpy = vi.fn((_cb: () => void, _ms: number) => 7);
    const clearTimeoutSpy = vi.fn((_id: number) => {});
    vi.stubGlobal("window", {
      setTimeout: setTimeoutSpy,
      clearTimeout: clearTimeoutSpy,
    });
    try {
      const cleanup = solved.effects[2].cb();
      expect(setTimeoutSpy).toHaveBeenCalledTimes(1);
      expect(setTimeoutSpy.mock.calls[0][1]).toBe(350);
      setTimeoutSpy.mock.calls[0][0]();
      expect(lastUpdate(solved.updates)).toMatchObject({
        solved: true,
        replayPly: 2,
      });
      expect(typeof cleanup).toBe("function");
      (cleanup as () => void)();
      expect(clearTimeoutSpy).toHaveBeenCalledWith(7);
    } finally {
      vi.unstubAllGlobals();
    }

    const replay2 = renderReview({
      step: 5,
      retry: retryState({ solved: true, replayPly: 2 }),
      puzzles: [mainPuzzle()],
    });
    expect(replay2.board?.fen).toBe(
      applyUci(fens[4], [
        ["f1", "b5"],
        ["g8", "f6"],
      ]),
    );
    const replay3 = renderReview({
      step: 5,
      retry: retryState({ solved: true, replayPly: 3 }),
      puzzles: [mainPuzzle()],
    });
    expect(replay3.board?.fen).toBe(
      applyUci(fens[4], [
        ["f1", "b5"],
        ["g8", "f6"],
        ["e1", "g1"],
      ]),
    );
    vi.stubGlobal("window", {
      setTimeout: setTimeoutSpy,
      clearTimeout: clearTimeoutSpy,
    });
    try {
      setTimeoutSpy.mockClear();
      const cleanup = replay3.effects[2].cb();
      expect(setTimeoutSpy).not.toHaveBeenCalled();
      expect(cleanup).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }

    const single = {
      ...mainPuzzle(),
      solutionSan: ["Bb5"],
      solutionUci: ["f1b5"],
    };
    const singleOut = renderReview({
      step: 5,
      retry: retryState({ solved: true, replayPly: 1 }),
      puzzles: [single],
    });
    expect(visibleText(singleOut.markup)).toContain("Line: Bb5");
    vi.stubGlobal("window", {
      setTimeout: setTimeoutSpy,
      clearTimeout: clearTimeoutSpy,
    });
    try {
      setTimeoutSpy.mockClear();
      const cleanup = singleOut.effects[2].cb();
      expect(setTimeoutSpy).not.toHaveBeenCalled();
      expect(cleanup).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("moves focus to an enabled retry bar button on entry and after solving", () => {
    const focusSpy = vi.fn();
    const getById = vi.fn((id: string) => ({
      id,
      disabled: false,
      focus: focusSpy,
    }));
    vi.stubGlobal("document", { getElementById: getById });
    try {
      const solving = renderReview({
        step: 5,
        retry: retryState(),
        puzzles: [mainPuzzle()],
      });
      solving.effects[3].cb();
      expect(getById).toHaveBeenLastCalledWith("review-retry-hint");
      expect(focusSpy).toHaveBeenCalledTimes(1);

      const next = renderReview({
        game: queueGame(),
        step: 1,
        retry: retryState({ solved: true, replayPly: 1 }),
        puzzles: queuePuzzles(),
      });
      next.effects[3].cb();
      expect(getById).toHaveBeenLastCalledWith("review-retry-next");

      const last = renderReview({
        step: 5,
        retry: retryState({ solved: true, replayPly: 1 }),
        puzzles: [mainPuzzle()],
      });
      last.effects[3].cb();
      expect(getById).toHaveBeenLastCalledWith("review-retry-back");

      focusSpy.mockClear();
      const walkthrough = renderReview({ step: 5, puzzles: [mainPuzzle()] });
      walkthrough.effects[3].cb();
      expect(focusSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("chains the user's retryable mistakes from the entered one without wrapping", () => {
    const game = queueGame();
    const puzzles = queuePuzzles();
    const qfens = queueFens();

    const start = renderReview({ game, step: 1, puzzles });
    (buttonNamed("Retry this move").onClick as () => void)();
    expect(lastUpdate(start.updates)).toEqual(retryState());

    const fromThird = renderReview({ game, step: 3, puzzles });
    (buttonNamed("Retry this move").onClick as () => void)();
    expect(lastUpdate(fromThird.updates)).toEqual(
      retryState({ index: 1, start: 1 }),
    );

    const solvingFirst = renderReview({
      game,
      step: 1,
      retry: retryState(),
      puzzles,
    });
    expect(visibleText(solvingFirst.markup)).toContain(
      "Puzzle 1 of 2 · ungraded",
    );
    expect(solvingFirst.markup).toContain(
      'aria-label="Retry progress, mistake 1 of 2"',
    );
    expect(solvingFirst.markup).toContain(">1/2<");
    expect(solvingFirst.board?.fen).toBe(qfens[0]);
    expect(solvingFirst.board?.interactiveColor).toBe("white");
    (buttonById("review-retry-exit").onClick as () => void)();
    expect(solvingFirst.updates).toEqual([{ slot: 1, value: null }]);

    const skipping = renderReview({
      game,
      step: 1,
      retry: retryState(),
      puzzles,
    });
    (buttonById("review-retry-skip").onClick as () => void)();
    expect(skipping.updates).toEqual([
      { slot: 0, value: 1 },
      { slot: 1, value: retryState({ index: 1, start: 0 }) },
    ]);

    const solvingSecond = renderReview({
      game,
      step: 1,
      retry: retryState({ index: 1, start: 0 }),
      puzzles,
    });
    expect(visibleText(solvingSecond.markup)).toContain(
      "Puzzle 2 of 2 · ungraded",
    );
    expect(solvingSecond.markup).toContain(
      'aria-label="Retry progress, mistake 2 of 2"',
    );
    expect(solvingSecond.markup).toContain(">2/2<");
    expect(solvingSecond.board?.fen).toBe(qfens[2]);
    const hintSecond = buttonById("review-retry-hint");
    (hintSecond.onClick as () => void)();
    expect(lastUpdate(solvingSecond.updates)).toEqual(
      retryState({ index: 1, start: 0, revealed: true }),
    );
    (buttonById("review-retry-hint").onClick as () => void)();
    const hintedSecond = renderReview({
      game,
      step: 1,
      retry: retryState({ index: 1, start: 0, revealed: true }),
      puzzles,
    });
    expect(visibleText(hintedSecond.markup)).toContain("Play Bc4 (f1 → c4).");
    expect(hintedSecond.board?.arrows).toEqual([
      { from: "f1", to: "c4", kind: "warning" },
    ]);
    expect(hintedSecond.board?.fen).toBe(qfens[2]);

    const skipLast = renderReview({
      game,
      step: 1,
      retry: retryState({ index: 1, start: 0 }),
      puzzles,
    });
    (buttonById("review-retry-skip").onClick as () => void)();
    expect(skipLast.updates).toEqual([
      { slot: 0, value: 3 },
      { slot: 1, value: null },
    ]);

    const solvedFirst = renderReview({
      game,
      step: 1,
      retry: retryState({ index: 0, start: 0, solved: true, replayPly: 1 }),
      puzzles,
    });
    expect(solvedFirst.buttons.map((entry) => entry.children)).toEqual([
      "Exit retry",
      "Next mistake",
    ]);
    expect(buttonById("review-retry-next").variant).toBe("primary");
    (buttonById("review-retry-next").onClick as () => void)();
    expect(lastUpdate(solvedFirst.updates)).toEqual(
      retryState({ index: 1, start: 0 }),
    );

    const solvedLast = renderReview({
      game,
      step: 1,
      retry: retryState({ index: 1, start: 0, solved: true, replayPly: 1 }),
      puzzles,
    });
    expect(solvedLast.buttons.map((entry) => entry.children)).toEqual([
      "Exit retry",
      "Back to review",
    ]);
    expect(buttonById("review-retry-back").variant).toBe("primary");

    const enteredThird = renderReview({
      game,
      step: 3,
      retry: retryState({ index: 1, start: 1 }),
      puzzles,
    });
    expect(visibleText(enteredThird.markup)).toContain(
      "Puzzle 1 of 1 · ungraded",
    );
    expect(enteredThird.markup).toContain(
      'aria-label="Retry progress, mistake 1 of 1"',
    );
    expect(enteredThird.board?.fen).toBe(qfens[2]);
  });
});

describe("reviewKeyStep", () => {
  const plain = (key: string, extra: Record<string, unknown> = {}) => ({
    key,
    defaultPrevented: false,
    target: { tagName: "DIV", isContentEditable: false },
    ...extra,
  });

  it("maps walkthrough keys and clamps at both ends", () => {
    expect(reviewKeyStep(plain("ArrowRight"), 0, 6)).toBe(1);
    expect(reviewKeyStep(plain("ArrowRight"), 6, 6)).toBe(6);
    expect(reviewKeyStep(plain("ArrowLeft"), 3, 6)).toBe(2);
    expect(reviewKeyStep(plain("ArrowLeft"), 0, 6)).toBe(0);
    expect(reviewKeyStep(plain("Home"), 4, 6)).toBe(0);
    expect(reviewKeyStep(plain("End"), 2, 6)).toBe(6);
    expect(reviewKeyStep(plain("Enter"), 2, 6)).toBeNull();
  });

  it("ignores handled events, inputs, textareas and contentEditable targets", () => {
    expect(
      reviewKeyStep(plain("ArrowRight", { defaultPrevented: true }), 1, 6),
    ).toBeNull();
    expect(
      reviewKeyStep(plain("ArrowRight", { target: { tagName: "INPUT" } }), 1, 6),
    ).toBeNull();
    expect(
      reviewKeyStep(
        plain("ArrowLeft", { target: { tagName: "TEXTAREA" } }),
        1,
        6,
      ),
    ).toBeNull();
    expect(
      reviewKeyStep(
        plain("End", {
          target: { tagName: "DIV", isContentEditable: true },
        }),
        1,
        6,
      ),
    ).toBeNull();
  });
});

describe("Game review locality, read-only and styling guards", () => {
  const root = process.cwd();
  const read = (relative: string) =>
    fs.readFileSync(path.join(root, relative), "utf8");

  it("keeps review modules lazy and out of eager modules", () => {
    const reviewMeter = read("src/components/ReviewMeter.tsx");
    const gameReview = read("src/components/GameReview.tsx");
    expect(gameReview).toContain('from "./ReviewMeter"');
    expect(reviewMeter).not.toContain("gameReviewFormat");

    for (const file of [
      "src/App.tsx",
      "src/main.tsx",
      "src/components/ChesscomGames.tsx",
      "src/components/ui.tsx",
      "src/screens/TodayScreen.tsx",
    ]) {
      const source = read(file);
      expect(source).not.toContain("ReviewMeter");
      expect(source).not.toContain("gameReviewFormat");
    }
    const app = read("src/App.tsx");
    expect(app).toContain('import("./components/GameReview")');
    expect(app).toContain("handleOpenReviewGame");
    expect(app).toContain("puzzles={reviewPuzzles}");
    expect(app).toContain("nextGame={reviewNextGame}");
    expect(app).toContain("onOpenGame={handleOpenReviewGame}");
    expect(app).toMatch(
      /const handleOpenReviewGame = \(gameId: string\) => \{[\s\S]*?\};/,
    );
    const handler = app.match(
      /const handleOpenReviewGame = \(gameId: string\) => \{[\s\S]*?\};/,
    )?.[0];
    expect(handler).toBeTruthy();
    expect(handler).not.toContain("pendingScrollRef");
    expect(read("src/components/ChesscomGames.tsx")).not.toContain(
      "gameReviewFormat",
    );
  });

  it("does not call fetch or any storage/grading API from the review screen", () => {
    const sources = [
      read("src/components/GameReview.tsx"),
      read("src/components/ReviewMeter.tsx"),
    ];
    for (const source of sources) {
      expect(source).not.toMatch(/\bfetch\s*\(/);
      expect(source).not.toMatch(/localStorage|sessionStorage|indexedDB/);
      expect(source).not.toMatch(
        /setMetaValue|saveStored|recordPuzzleAttempt|onGrade|\bpersist\b|\bgrade\s*\(|rewards|streak|puzzleLog|\bXP\b/,
      );
    }
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    try {
      renderReview({ step: 2 });
      clickButton("Next mistake");
      (previousMistakeButton().onClick as () => void)();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("writes no storage, grading, XP or network during the full retry flow", () => {
    const fetchSpy = vi.fn();
    const storageSpy = {
      getItem: vi.fn(),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    };
    const idbSpy = { open: vi.fn() };
    vi.stubGlobal("fetch", fetchSpy);
    vi.stubGlobal("localStorage", storageSpy);
    vi.stubGlobal("indexedDB", idbSpy);
    try {
      const game = queueGame();
      const puzzles = queuePuzzles();
      const entry = renderReview({ game, step: 1, puzzles });
      (buttonNamed("Retry this move").onClick as () => void)();
      expect(entry.updates).toHaveLength(1);

      const solving = renderReview({
        game,
        step: 1,
        retry: retryState(),
        puzzles,
      });
      (buttonById("review-retry-hint").onClick as () => void)();
      let out = renderReview({
        game,
        step: 1,
        retry: retryState({ revealed: true }),
        puzzles,
      });
      let attempt = out.board?.onAttempt as (
        from: string,
        to: string,
      ) => string;
      expect(attempt("e2", "e4")).toBe("wrong");
      out = renderReview({
        game,
        step: 1,
        retry: retryState({ wrongSan: "e4", revealed: true }),
        puzzles,
      });
      attempt = out.board?.onAttempt as (from: string, to: string) => string;
      expect(attempt("d2", "d4")).toBe("correct");

      const solved = renderReview({
        game,
        step: 1,
        retry: retryState({ index: 0, start: 0, solved: true, replayPly: 1 }),
        puzzles,
      });
      const solvedLabels = solved.buttons.map((entry) => entry.children);
      (buttonById("review-retry-next").onClick as () => void)();
      (buttonById("review-retry-exit").onClick as () => void)();
      const skipped = renderReview({
        game,
        step: 1,
        retry: retryState(),
        puzzles,
      });
      (buttonById("review-retry-skip").onClick as () => void)();
      const last = renderReview({
        game,
        step: 3,
        retry: retryState({ index: 1, start: 0 }),
        puzzles,
      });
      (buttonById("review-retry-skip").onClick as () => void)();
      const exited = renderReview({
        game,
        step: 1,
        retry: retryState(),
        puzzles,
      });
      (buttonById("review-retry-exit").onClick as () => void)();

      expect(solving.updates).toHaveLength(1);
      expect(solvedLabels).toContain("Next mistake");
      expect(skipped.updates.length).toBeGreaterThan(0);
      expect(last.updates.length).toBeGreaterThan(0);
      expect(exited.updates).toEqual([{ slot: 1, value: null }]);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(storageSpy.getItem).not.toHaveBeenCalled();
      expect(storageSpy.setItem).not.toHaveBeenCalled();
      expect(storageSpy.removeItem).not.toHaveBeenCalled();
      expect(idbSpy.open).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps GameReview free of hand-written appearance classes and old list markup", () => {
    const source = read("src/components/GameReview.tsx");
    for (const token of [
      "review-moves",
      "classificationMark",
      "prefixAccuracy",
      "badgeClass",
      "bg-pine",
      "bg-sage",
      "bg-brick-soft",
      "bg-amber",
      "bg-amber-soft",
      "bg-card",
      "bg-paper",
      "border-paper-deep",
      "border-sage-deep",
      "rounded-2xl",
      "rounded-3xl",
      "shadow-",
      "font-display",
      "text-xs",
      "text-[15px]",
      'role="progressbar"',
      'role="list"',
      'role="img"',
      'role="alert"',
      'role="listitem"',
      "rgba(",
      "bg-[#",
      "h-20",
      "h-28",
      "<h1",
      "<h2",
      "brilliant",
      "great",
      "aria-expanded",
      "aria-current",
      "sticky",
      "backdrop-blur",
    ]) {
      expect(source, token).not.toContain(token);
    }
    expect(source).not.toMatch(/\b[hw]-\[/);

    const meter = read("src/components/ReviewMeter.tsx");
    expect(meter).not.toContain("text-xs");
    expect(meter).not.toContain('role="progressbar"');
    expect(meter).not.toContain('role="img"');
    expect(meter).not.toMatch(/#[0-9a-f]{3,6}\b/i);
    expect(meter).not.toContain("rgba(");

    expect(read("src/index.css")).not.toContain(".review-moves");
  });
});

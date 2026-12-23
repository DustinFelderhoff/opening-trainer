import fs from "node:fs";
import path from "node:path";
import type { ComponentProps } from "react";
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

function renderReview(
  options: {
    game?: CoachGame;
    step?: number;
    nextGame?: GameReviewProps["nextGame"];
    onOpenGame?: (gameId: string) => void;
    onExit?: () => void;
    puzzles?: CoachPuzzle[];
  } = {},
) {
  stateQueue.values = [options.step ?? 0];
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
  expect(stateQueue.index).toBe(1);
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
    expect(markup).toContain("-mx-4");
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

    // Reset effect keyed on game id, keyboard effect keyed on step + N.
    expect(out.effects).toHaveLength(2);
    expect(out.effects[0].deps).toEqual(["g1"]);
    expect(out.effects[1].deps).toEqual([0, 6]);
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
      'aria-valuetext="After 1. e4, best, evaluation +0.3"',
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
      'aria-valuetext="After 1... e5, mistake, evaluation +1.6"',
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
      'aria-valuetext="After 2. Nf3, inaccuracy, evaluation +0.6"',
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
      'aria-valuetext="After 3. Bc4, blunder, evaluation -2.6"',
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
    expect(lastUpdate(reset.updates)).toBe(0);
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
        /setMetaValue|saveStored|recordPuzzleAttempt|\bpersist\b|\bgrade\s*\(/,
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

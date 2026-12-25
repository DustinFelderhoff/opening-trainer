import { renderToStaticMarkup } from "react-dom/server";
import { Chess } from "chess.js";
import { describe, expect, it, vi } from "vitest";
import type { PuzzleRecord } from "../lib/codec";
import {
  attemptPuzzleMove,
  createPuzzleState,
  revealPuzzleSolution,
  type PuzzlePlayerState,
} from "../lib/puzzle";
import { PuzzlePlayer } from "./PuzzlePlayer";

const { harness, lazyStubs } = vi.hoisted(() => {
  const ThreatCaption = () => null;
  const PuzzleIdeaLine = () => null;
  const attachThreatOverlayFor = (
    _board: unknown,
    getThreat: () => unknown,
  ) => {
    harness.attached = getThreat;
    return { redraw() {}, destroy() {} };
  };
  return {
    harness: {
      values: [] as unknown[],
      index: 0,
      updates: [] as Array<{ slot: number; value: unknown }>,
      effects: [] as Array<{ cb: () => void | (() => void); deps?: unknown[] }>,
      board: null as Record<string, unknown> | null,
      attached: null as (() => unknown) | null,
    },
    lazyStubs: { ThreatCaption, PuzzleIdeaLine, attachThreatOverlayFor },
  };
});

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      void initial;
      const slot = harness.index++;
      const value = harness.values[slot];
      return [
        value,
        (next: unknown) => {
          const resolved =
            typeof next === "function"
              ? (next as (current: unknown) => unknown)(value)
              : next;
          harness.updates.push({ slot, value: resolved });
        },
      ];
    },
    useEffect: (cb: () => void | (() => void), deps?: unknown[]) => {
      harness.effects.push({ cb, deps });
    },
  } as unknown as typeof actual;
});

vi.mock("../components/ChessBoard", () => ({
  ChessBoard: (props: Record<string, unknown>) => {
    harness.board = { ...props, __kind: "chess" };
    return null;
  },
}));

vi.mock("../lib/explainPrefs", () => ({
  readExplainPref: vi.fn(async () => true),
}));

vi.mock("../components/explainFeatures", () => ({
  loadBoardThreat: vi.fn(async () => ({
    ThreatCaption: lazyStubs.ThreatCaption,
    attachThreatOverlayFor: lazyStubs.attachThreatOverlayFor,
  })),
  loadPuzzleIdea: vi.fn(async () => ({
    PuzzleIdeaLine: lazyStubs.PuzzleIdeaLine,
  })),
}));

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function fenAfter(plies: string[]): string {
  const chess = new Chess(START_FEN);
  for (const uci of plies) {
    chess.move({
      from: uci.slice(0, 2) as never,
      to: uci.slice(2, 4) as never,
    });
  }
  return chess.fen();
}

const PUZZLE: PuzzleRecord = {
  id: "p-multi",
  fen: START_FEN,
  moves: ["e2e4", "e7e5", "g1f3", "b8c6"],
  rating: 1000,
  band: "1000-1199",
  focus: "middlegame-tactics",
  themes: [],
};

function renderPlayer(
  values: unknown[],
  handlers: {
    onRecordAttempt: ReturnType<typeof vi.fn>;
    onNext?: () => void;
    onSolved?: (firstTry: boolean) => void;
  },
  puzzle: PuzzleRecord = PUZZLE,
) {
  harness.values = values;
  harness.index = 0;
  harness.updates = [];
  harness.effects = [];
  harness.board = null;
  harness.attached = null;
  const markup = renderToStaticMarkup(
    <PuzzlePlayer
      puzzle={puzzle}
      onRecordAttempt={
        handlers.onRecordAttempt as unknown as Parameters<
          typeof PuzzlePlayer
        >[0]["onRecordAttempt"]
      }
      onExit={() => {}}
      onNext={handlers.onNext}
      onSolved={handlers.onSolved}
    />,
  );
  expect(harness.index).toBe(7);
  return {
    markup,
    board: harness.board!,
    updates: harness.updates,
    effects: harness.effects,
  };
}

function playerValues(
  player: PuzzlePlayerState,
  extra: Partial<{
    feedback: string;
    hintVisible: boolean;
    showFailure: boolean;
    result: unknown;
    explainOn: boolean;
    explainUi: unknown;
  }> = {},
): unknown[] {
  return [
    player,
    extra.feedback ?? player.message,
    extra.hintVisible ?? false,
    extra.showFailure ?? false,
    extra.result ?? null,
    extra.explainOn ?? false,
    extra.explainUi ?? null,
  ];
}

function explainUiStub(record: {
  caption?: Record<string, unknown>;
  idea?: Record<string, unknown>;
  getThreat?: () => unknown;
}) {
  const attach = (_board: unknown, getThreat: () => unknown) => {
    record.getThreat = getThreat;
    return { redraw() {}, destroy() {} };
  };
  const Caption = (props: Record<string, unknown>) => {
    record.caption = props;
    return props.enabled && props.visible ? (
      <div data-threat-caption="">caption</div>
    ) : null;
  };
  const Idea = (props: Record<string, unknown>) => {
    record.idea = props;
    return props.enabled ? <p data-puzzle-idea="">idea</p> : null;
  };
  return { a: attach, c: Caption, i: Idea };
}

function attachedThreat(
  view: ReturnType<typeof renderPlayer>,
  record: { getThreat?: () => unknown },
) {
  const extension = view.board.overlayExtension as
    | ((board: unknown) => void)
    | undefined;
  expect(extension).toBeTypeOf("function");
  extension!({});
  expect(record.getThreat).toBeTypeOf("function");
  return record.getThreat!() as {
    fen: string;
    lastMove: { from: string; to: string } | null;
    enabled: boolean;
    visible: boolean;
  };
}

function apply(values: unknown[], updates: Array<{ slot: number; value: unknown }>) {
  const next = [...values];
  for (const update of updates) next[update.slot] = update.value;
  return next;
}

describe("PuzzlePlayer ply-by-ply replies", () => {
  it("plays user move, then one animated reply ply, then the next user move", () => {
    const player = createPuzzleState(PUZZLE);
    let values: unknown[] = playerValues(player);
    const onRecordAttempt = vi.fn((..._args: unknown[]) => ({
      xpGained: 10,
      unlockedBadgeIds: [] as string[],
    }));
    const onSolved = vi.fn();
    const onNext = vi.fn();

    let view = renderPlayer(values, { onRecordAttempt, onSolved, onNext });
    expect(view.board.fen).toBe(START_FEN);
    expect(view.board.interactiveColor).toBe("white");

    // User plays the first move: only that ply is applied immediately.
    const first = view.board.onAttempt as (from: string, to: string) => string;
    expect(first("e2", "e4")).toBe("correct");
    values = apply(values, view.updates);
    view = renderPlayer(values, { onRecordAttempt, onSolved, onNext });
    expect(view.board.fen).toBe(fenAfter(["e2e4"]));
    expect(view.board.fen).not.toBe(fenAfter(["e2e4", "e7e5"]));
    expect(view.board.interactiveColor).toBeUndefined();
    expect((view.board.onAttempt as (f: string, t: string) => string)("g1", "f3")).toBe(
      "ignored",
    );

    // The reply is scheduled on a timer, one ply at a time.
    const setTimeoutSpy = vi.fn((_cb: () => void, _ms: number) => 7);
    const clearTimeoutSpy = vi.fn((_id: number) => {});
    vi.stubGlobal("window", {
      setTimeout: setTimeoutSpy,
      clearTimeout: clearTimeoutSpy,
    });
    try {
      const cleanup = view.effects[1].cb();
      expect(setTimeoutSpy).toHaveBeenCalledTimes(1);
      expect(setTimeoutSpy.mock.calls[0][1]).toBe(350);
      setTimeoutSpy.mock.calls[0][0]();
      if (typeof cleanup === "function") cleanup();
      expect(clearTimeoutSpy).toHaveBeenCalledWith(7);
    } finally {
      vi.unstubAllGlobals();
    }
    values = apply(values, view.updates);
    view = renderPlayer(values, { onRecordAttempt, onSolved, onNext });
    expect(view.board.fen).toBe(fenAfter(["e2e4", "e7e5"]));
    expect(view.board.interactiveColor).toBe("white");
    expect(onRecordAttempt).not.toHaveBeenCalled();

    // Second user move, then the final reply solves and grades the puzzle.
    const second = view.board.onAttempt as (from: string, to: string) => string;
    expect(second("g1", "f3")).toBe("correct");
    values = apply(values, view.updates);
    view = renderPlayer(values, { onRecordAttempt, onSolved, onNext });
    expect(view.board.fen).toBe(fenAfter(["e2e4", "e7e5", "g1f3"]));
    expect(onRecordAttempt).not.toHaveBeenCalled();

    const setTimeoutSpy2 = vi.fn((_cb: () => void, _ms: number) => 8);
    vi.stubGlobal("window", {
      setTimeout: setTimeoutSpy2,
      clearTimeout: vi.fn((_id: number) => {}),
    });
    try {
      view.effects[1].cb();
      setTimeoutSpy2.mock.calls[0][0]();
    } finally {
      vi.unstubAllGlobals();
    }
    values = apply(values, view.updates);
    view = renderPlayer(values, { onRecordAttempt, onSolved, onNext });
    expect(view.board.fen).toBe(
      fenAfter(["e2e4", "e7e5", "g1f3", "b8c6"]),
    );
    expect(view.board.interactiveColor).toBeUndefined();
    expect(onRecordAttempt).toHaveBeenCalledTimes(1);
    expect(onRecordAttempt.mock.calls[0][1]).toEqual({
      solved: true,
      firstTrySolved: true,
      attempts: 1,
      gradeCard: true,
    });
    expect(onSolved).toHaveBeenCalledWith(true);
    expect(view.markup).toContain("Solved on the first try");
  });

  it("keeps the reply effect keyed to puzzle id/fen and disables hint/reveal while waiting", () => {
    const player = createPuzzleState(PUZZLE);
    let values: unknown[] = playerValues(player);
    const onRecordAttempt = vi.fn(() => ({
      xpGained: 10,
      unlockedBadgeIds: [] as string[],
    }));
    let view = renderPlayer(values, { onRecordAttempt });
    expect(view.effects[1].deps).toEqual([values[0], PUZZLE.id, PUZZLE.fen]);
    const attempt = view.board.onAttempt as (from: string, to: string) => string;
    expect(attempt("e2", "e4")).toBe("correct");
    values = apply(values, view.updates);
    view = renderPlayer(values, { onRecordAttempt });
    expect(view.board.interactiveColor).toBeUndefined();
    expect(view.markup).toMatch(
      /<button[^>]*disabled=""[^>]*>Show hint \(free\)<\/button>/,
    );
    expect(view.markup).toMatch(
      /<button[^>]*disabled=""[^>]*>Show solution<\/button>/,
    );
  });

  it("solves the line instead of freezing when a divergent mating move makes the stored reply illegal", () => {
    const altMate: PuzzleRecord = {
      ...PUZZLE,
      id: "p-alt-mate",
      fen: "7k/8/5KQ1/8/8/8/8/R7 w - - 0 1",
      moves: ["g6g7", "h8g7"],
    };
    const player = createPuzzleState(altMate);
    let values: unknown[] = playerValues(player);
    const onRecordAttempt = vi.fn((..._args: unknown[]) => ({
      xpGained: 10,
      unlockedBadgeIds: [] as string[],
    }));
    const onSolved = vi.fn();
    let view = renderPlayer(values, { onRecordAttempt, onSolved }, altMate);
    const attempt = view.board.onAttempt as (from: string, to: string) => string;
    expect(attempt("a1", "a8")).toBe("correct");
    values = apply(values, view.updates);
    view = renderPlayer(values, { onRecordAttempt, onSolved }, altMate);
    expect(view.board.interactiveColor).toBeUndefined();

    const setTimeoutSpy = vi.fn((_cb: () => void, _ms: number) => 9);
    vi.stubGlobal("window", {
      setTimeout: setTimeoutSpy,
      clearTimeout: vi.fn((_id: number) => {}),
    });
    try {
      view.effects[1].cb();
      setTimeoutSpy.mock.calls[0][0]();
    } finally {
      vi.unstubAllGlobals();
    }
    values = apply(values, view.updates);
    view = renderPlayer(values, { onRecordAttempt, onSolved }, altMate);
    expect(onRecordAttempt).toHaveBeenCalledTimes(1);
    expect(onRecordAttempt.mock.calls[0][1]).toEqual({
      solved: true,
      firstTrySolved: true,
      attempts: 1,
      gradeCard: true,
    });
    expect(onSolved).toHaveBeenCalledWith(true);
    expect(view.markup).toContain("Solved on the first try");
  });

  it("marks a 1-ply boss puzzle solved on the user move without scheduling a reply", () => {
    const mate: PuzzleRecord = {
      ...PUZZLE,
      id: "p-mate",
      fen: "7k/8/5KQ1/8/8/8/8/R7 w - - 0 1",
      moves: ["g6g7"],
    };
    const player = createPuzzleState(mate);
    const values: unknown[] = playerValues(player);
    const onRecordAttempt = vi.fn(() => ({
      xpGained: 10,
      unlockedBadgeIds: [],
    }));
    harness.values = values;
    harness.index = 0;
    harness.updates = [];
    harness.effects = [];
    harness.board = null;
    renderToStaticMarkup(
      <PuzzlePlayer
        puzzle={mate}
        onRecordAttempt={
          onRecordAttempt as unknown as Parameters<
            typeof PuzzlePlayer
          >[0]["onRecordAttempt"]
        }
        onExit={() => {}}
      />,
    );
    const onAttempt = harness.board!.onAttempt as (
      from: string,
      to: string,
    ) => string;
    expect(onAttempt("g6", "g7")).toBe("correct");
    expect(onRecordAttempt).toHaveBeenCalledTimes(1);
    const solvedState = harness.updates.find(
      (update) => update.slot === 0,
    )?.value as PuzzlePlayerState;
    expect(solvedState.solved).toBe(true);
    expect(solvedState.nextMoveIndex).toBe(1);
  });
});

describe("PuzzlePlayer accessible context and result copy", () => {
  it("restores the board aria context and XP=0 result explanations", () => {
    const player = createPuzzleState(PUZZLE);
    const onRecordAttempt = vi.fn(() => ({
      xpGained: 0,
      unlockedBadgeIds: [] as string[],
    }));
    let view = renderPlayer(playerValues(player), { onRecordAttempt });
    expect(view.board.ariaLabel).toBe(
      "Puzzle 1000 1000-1199, Middlegame tactics. You play White.",
    );
    expect(view.board.ariaDescription).toBe(
      `Puzzle mode. You play White. ${player.message}`,
    );

    const revealed = revealPuzzleSolution(PUZZLE, player).state;
    view = renderPlayer(
      playerValues(revealed, {
        result: { s: false, f: false, x: 0, p: false, u: [] },
      }),
      { onRecordAttempt },
    );
    expect(view.markup).toContain("Solution shown — no XP");
    expect(view.markup).toContain("No XP — solution was shown.");

    view = renderPlayer(
      playerValues(player, {
        result: { s: true, f: false, x: 0, p: false, u: [] },
      }),
      { onRecordAttempt },
    );
    expect(view.markup).toContain("Solved — no XP for this retry");
    expect(view.markup).toContain("No XP — this retry does not pay.");
  });
});

describe("PuzzlePlayer explanation gating", () => {
  const terminalResult = { s: false, f: false, x: 0, p: false, u: [] };

  it("keeps the same ChessBoard element when the pref flips or the lazy chunk arrives", () => {
    const player = createPuzzleState(PUZZLE);
    const record: {
      board?: Record<string, unknown>;
      caption?: Record<string, unknown>;
      idea?: Record<string, unknown>;
      getThreat?: () => unknown;
    } = {};
    const ui = explainUiStub(record);
    const onRecordAttempt = vi.fn(() => ({
      xpGained: 0,
      unlockedBadgeIds: [] as string[],
    }));

    let view = renderPlayer(
      playerValues(player, { explainOn: true, explainUi: null }),
      { onRecordAttempt },
    );
    expect(view.board.__kind).toBe("chess");
    expect(view.board.overlayExtension).toBeUndefined();

    view = renderPlayer(
      playerValues(player, { explainOn: false, explainUi: ui }),
      { onRecordAttempt },
    );
    expect(view.board.__kind).toBe("chess");
    expect(view.board.overlayExtension).toBeUndefined();

    view = renderPlayer(
      playerValues(player, { explainOn: true, explainUi: ui }),
      { onRecordAttempt },
    );
    expect(view.board.__kind).toBe("chess");
    expect(view.board.overlayExtension).toBeTypeOf("function");
    attachedThreat(view, record);

    view = renderPlayer(
      playerValues(player, { explainOn: false, explainUi: ui }),
      { onRecordAttempt },
    );
    expect(view.board.__kind).toBe("chess");
    expect(view.board.overlayExtension).toBeUndefined();
    expect(view.markup).not.toContain("data-puzzle-idea");
  });

  it("keeps ChessBoard with no idea line or caption when the pref is OFF", () => {
    const player = createPuzzleState(PUZZLE);
    const record: {
      board?: Record<string, unknown>;
      caption?: Record<string, unknown>;
      idea?: Record<string, unknown>;
      getThreat?: () => unknown;
    } = {};
    const ui = explainUiStub(record);
    const onRecordAttempt = vi.fn(() => ({
      xpGained: 0,
      unlockedBadgeIds: [] as string[],
    }));

    let view = renderPlayer(
      playerValues(player, { explainOn: false, explainUi: ui }),
      { onRecordAttempt },
    );
    expect(view.board.__kind).toBe("chess");
    expect(view.markup).not.toContain("data-puzzle-idea");
    expect(view.markup).not.toContain("data-threat-caption");
    expect(record).toEqual({});

    const terminalPlayer = revealPuzzleSolution(PUZZLE, player).state;
    view = renderPlayer(
      playerValues(terminalPlayer, {
        result: terminalResult,
        explainOn: false,
        explainUi: ui,
      }),
      { onRecordAttempt },
    );
    expect(view.board.__kind).toBe("chess");
    expect(view.markup).not.toContain("data-puzzle-idea");
    expect(view.markup).not.toContain("data-threat-caption");
    expect(record).toEqual({});
  });

  it("shows the idea line before the move and hides overlay/caption while deciding", () => {
    const player = createPuzzleState(PUZZLE);
    const record: {
      board?: Record<string, unknown>;
      caption?: Record<string, unknown>;
      idea?: Record<string, unknown>;
      getThreat?: () => unknown;
    } = {};
    const ui = explainUiStub(record);
    const view = renderPlayer(
      playerValues(player, { explainOn: true, explainUi: ui }),
      { onRecordAttempt: vi.fn() },
    );

    expect(view.board.__kind).toBe("chess");
    expect(attachedThreat(view, record)).toEqual({
      fen: START_FEN,
      lastMove: null,
      enabled: true,
      visible: false,
    });
    expect(record.idea).toEqual({
      fen: START_FEN,
      solverColor: "white",
      solution: PUZZLE.moves,
      enabled: true,
    });
    expect(record.caption).toBeUndefined();
    expect(view.markup).toContain("data-puzzle-idea");
    expect(view.markup).not.toContain("data-threat-caption");
  });

  it("hides the idea line while waiting for the opponent reply", () => {
    const player = createPuzzleState(PUZZLE);
    const waiting = attemptPuzzleMove(PUZZLE, player, "e2", "e4").state;
    const record: {
      board?: Record<string, unknown>;
      caption?: Record<string, unknown>;
      idea?: Record<string, unknown>;
      getThreat?: () => unknown;
    } = {};
    const ui = explainUiStub(record);
    const view = renderPlayer(
      playerValues(waiting, { explainOn: true, explainUi: ui }),
      { onRecordAttempt: vi.fn() },
    );

    expect(view.board.__kind).toBe("chess");
    expect(attachedThreat(view, record)).toMatchObject({
      lastMove: { from: "e2", to: "e4" },
      visible: false,
    });
    expect(record.idea).toBeUndefined();
    expect(record.caption).toBeUndefined();
    expect(view.markup).not.toContain("data-puzzle-idea");
    expect(view.markup).not.toContain("data-threat-caption");
  });

  it("keeps overlay/caption hidden while retrying a failed puzzle", () => {
    const player = createPuzzleState(PUZZLE);
    const failed = attemptPuzzleMove(PUZZLE, player, "g1", "f3").state;
    const record: {
      board?: Record<string, unknown>;
      caption?: Record<string, unknown>;
      idea?: Record<string, unknown>;
      getThreat?: () => unknown;
    } = {};
    const ui = explainUiStub(record);
    const view = renderPlayer(
      playerValues(failed, {
        showFailure: true,
        explainOn: true,
        explainUi: ui,
      }),
      { onRecordAttempt: vi.fn() },
    );

    expect(view.board.__kind).toBe("chess");
    expect(attachedThreat(view, record)).toMatchObject({ visible: false });
    expect(record.idea).toMatchObject({
      fen: PUZZLE.fen,
      solverColor: "white",
      solution: PUZZLE.moves,
      enabled: true,
    });
    expect(record.caption).toBeUndefined();
    expect(view.markup).toContain("data-puzzle-idea");
    expect(view.markup).not.toContain("data-threat-caption");
  });

  it("shows overlay/caption with the last move after the solution is revealed", () => {
    const player = createPuzzleState(PUZZLE);
    const terminalPlayer = revealPuzzleSolution(PUZZLE, player).state;
    const record: {
      board?: Record<string, unknown>;
      caption?: Record<string, unknown>;
      idea?: Record<string, unknown>;
      getThreat?: () => unknown;
    } = {};
    const ui = explainUiStub(record);
    const view = renderPlayer(
      playerValues(terminalPlayer, {
        result: terminalResult,
        explainOn: true,
        explainUi: ui,
      }),
      { onRecordAttempt: vi.fn() },
    );

    expect(view.board.__kind).toBe("chess");
    expect(attachedThreat(view, record)).toEqual({
      fen: terminalPlayer.fen,
      lastMove: { from: "b8", to: "c6" },
      enabled: true,
      visible: true,
    });
    expect(record.caption).toEqual({
      fen: terminalPlayer.fen,
      lastMove: { from: "b8", to: "c6" },
      enabled: true,
      visible: true,
    });
    expect(record.idea).toBeUndefined();
    expect(view.markup).toContain("data-threat-caption");
    expect(view.markup).not.toContain("data-puzzle-idea");
  });

  it("reads the pref lazily and loads the lazy feature modules", async () => {
    const player = createPuzzleState(PUZZLE);
    const listeners: Record<string, (event: unknown) => void> = {};
    const addEventListener = vi.fn((name: string, fn: (event: unknown) => void) => {
      listeners[name] = fn;
    });
    const removeEventListener = vi.fn();
    vi.stubGlobal("window", { addEventListener, removeEventListener });
    try {
      const view = renderPlayer(playerValues(player), {
        onRecordAttempt: vi.fn(),
      });
      const cleanup = view.effects[2].cb();
      await vi.waitFor(() => {
        expect(
          harness.updates.some(
            (update) => update.slot === 5 && update.value === true,
          ),
        ).toBe(true);
        expect(harness.updates.some((update) => update.slot === 6)).toBe(true);
      });
      const uiUpdate = harness.updates.find((update) => update.slot === 6)
        ?.value as Record<string, unknown>;
      expect(uiUpdate.a).toBe(lazyStubs.attachThreatOverlayFor);
      expect(uiUpdate.c).toBe(lazyStubs.ThreatCaption);
      expect(uiUpdate.i).toBe(lazyStubs.PuzzleIdeaLine);
      expect(addEventListener).toHaveBeenCalledWith(
        "explain-prefs-changed",
        expect.any(Function),
      );
      const handler = listeners["explain-prefs-changed"];
      handler({ detail: { key: "explainPuzzlesCrush", value: false } });
      expect(
        harness.updates.some(
          (update) => update.slot === 5 && update.value === false,
        ),
      ).toBe(true);
      if (typeof cleanup === "function") cleanup();
      expect(removeEventListener).toHaveBeenCalledWith(
        "explain-prefs-changed",
        handler,
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

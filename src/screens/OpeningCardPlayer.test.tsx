import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Chess } from "chess.js";
import type { CoachOpeningCard } from "../lib/coachPack";

const { stateQueue, boardProps, threatBoard, threatCaption } = vi.hoisted(
  () => ({
    stateQueue: {
      values: [] as unknown[],
      index: 0,
    },
    boardProps: { current: null as Record<string, unknown> | null },
    threatBoard: { current: null as Record<string, unknown> | null },
    threatCaption: { current: null as Record<string, unknown> | null },
  }),
);

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      void initial;
      if (stateQueue.index >= stateQueue.values.length) {
        throw new Error("useState queue exhausted");
      }
      const slot = stateQueue.index++;
      return [
        stateQueue.values[slot],
        (next: unknown) => {
          void next;
        },
      ];
    },
  } as unknown as typeof actual;
});

vi.mock("../components/ChessBoard", () => ({
  ChessBoard: (props: Record<string, unknown>) => {
    boardProps.current = props;
    return null;
  },
}));

import { OpeningCardPlayer } from "./OpeningCardPlayer";

const fakeThreatModule = {
  attachThreatOverlayFor: (
    _board: unknown,
    getThreat: () => unknown,
  ) => {
    threatBoard.current = { getThreat };
    return { redraw() {}, destroy() {} };
  },
  ThreatCaption: (props: Record<string, unknown>) => {
    threatCaption.current = props;
    return createElement("div", { "data-threat-caption": "" });
  },
};

function attachedThreat() {
  const extension = boardProps.current?.overlayExtension as
    | ((board: unknown) => void)
    | undefined;
  expect(extension).toBeTypeOf("function");
  extension!({});
  const getThreat = threatBoard.current?.getThreat as
    | (() => unknown)
    | undefined;
  expect(getThreat).toBeTypeOf("function");
  return getThreat!() as {
    fen: string;
    lastMove: { from: string; to: string; san?: string } | null;
    enabled: boolean;
    visible: boolean;
  };
}

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const AFTER_D4 = new Chess(START_FEN);
AFTER_D4.move("d4");
const AFTER_D4_FEN = AFTER_D4.fen();

const card: CoachOpeningCard = {
  id: "card-1",
  type: "opening_deviation",
  title: "London System",
  opening: { family: "London System", color: "white" },
  fen: START_FEN,
  sideToMove: "white",
  moveNumber: 1,
  prefixSan: [],
  acceptableMoves: ["d4"],
  bookMove: "d4",
  candidateLines: [],
  sources: [],
  sourceCount: 0,
};

const noop = () => {};

function renderPlayer(options: {
  passed?: boolean | null;
  threatEnabled?: boolean;
  withModule?: boolean;
  resultFen?: string;
  playedSan?: string;
} = {}) {
  const passed = options.passed ?? null;
  const result =
    passed === null
      ? null
      : {
          passed,
          playedSan: options.playedSan ?? "d4",
          bookMoveSan: "d4",
          alternative: false,
        };
  stateQueue.values = [
    result,
    null, // the tree position the card's board is found at (none here)
    "Find the repertoire move.",
    options.resultFen ?? (passed ? AFTER_D4_FEN : START_FEN),
    options.withModule === false
      ? null
      : { module: fakeThreatModule, enabled: options.threatEnabled ?? true },
  ];
  stateQueue.index = 0;
  boardProps.current = null;
  threatBoard.current = null;
  threatCaption.current = null;
  const markup = renderToStaticMarkup(
    <OpeningCardPlayer
      card={card}
      onAttempt={noop}
      onShowPosition={noop}
      onExit={noop}
      onNext={noop}
    />,
  );
  expect(stateQueue.index).toBe(5);
  return markup;
}

describe("OpeningCardPlayer threat overlay wiring", () => {
  it("wires the lazy threat overlay and caption into the fixed card slot after a correct answer", () => {
    const out = renderPlayer({ passed: true });
    const threat = attachedThreat();
    expect(threat.enabled).toBe(true);
    expect(threat.visible).toBe(true);
    expect(threat.fen).toBe(AFTER_D4_FEN);
    expect(threat.lastMove).toEqual({ from: "d2", to: "d4", san: "d4" });
    expect(out).toMatch(
      /player-slot--cards[\s\S]*data-threat-caption/,
    );
    expect(threatCaption.current?.fen).toBe(AFTER_D4_FEN);
    expect(threatCaption.current?.visible).toBe(true);
    expect(out.match(/role="status"/g)).toBeNull();

    renderPlayer({ passed: false });
    const wrongThreat = attachedThreat();
    expect(wrongThreat.visible).toBe(true);
    expect(wrongThreat.lastMove).toBeNull();
    expect(threatCaption.current).toBeNull();

    renderPlayer({ passed: true, threatEnabled: false });
    expect(boardProps.current?.overlayExtension).toBeUndefined();
    expect(threatCaption.current).toBeNull();

    renderPlayer({ passed: true, withModule: false });
    expect(boardProps.current?.fen).toBe(AFTER_D4_FEN);
    expect(boardProps.current?.overlayExtension).toBeUndefined();
  });

  it("keeps the overlay hidden while the user is deciding and renders ChessBoard before lazy load", () => {
    const withModule = renderPlayer({});
    expect(attachedThreat().visible).toBe(false);
    expect(withModule).not.toContain("data-threat-caption");

    renderPlayer({ withModule: false });
    expect(boardProps.current?.fen).toBe(START_FEN);
    expect(boardProps.current?.interactiveColor).toBe("white");
    expect(boardProps.current?.overlayExtension).toBeUndefined();
  });

  it("never swaps away from ChessBoard when the lazy module or preference changes", () => {
    for (const options of [
      {},
      { passed: true },
      { passed: true, threatEnabled: false },
      { passed: true, withModule: false },
    ]) {
      renderPlayer(options);
      expect(boardProps.current?.fen).toBeDefined();
      expect(boardProps.current?.role).toBeUndefined();
      expect(boardProps.current?.["data-fake-threat-board"]).toBeUndefined();
    }
  });
});

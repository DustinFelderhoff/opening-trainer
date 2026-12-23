import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CoachGame, CoachGameReview, CoachPack } from "../lib/coachPack";
import { ChesscomGames } from "./ChesscomGames";

const { buttons } = vi.hoisted(() => ({
  buttons: [] as Record<string, unknown>[],
}));

vi.mock("./ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./ui")>();
  return {
    ...actual,
    Button: (props: ComponentProps<typeof actual.Button>) => {
      buttons.push(props as unknown as Record<string, unknown>);
      return actual.Button(props);
    },
  };
});

function review(accuracy: { user: number | null; opponent: number | null }): CoachGameReview {
  return {
    startEval: { kind: "cp", cp: 10 },
    startWinPctWhite: 51.4,
    accuracy,
    moves: [],
  };
}

function game(
  id: string,
  overrides: Partial<CoachGame> = {},
): CoachGame {
  return {
    id,
    url: `https://www.chess.com/game/live/${id}`,
    date: "2026-12-18T00:00:00.000Z",
    timeClass: "blitz",
    timeControl: "300",
    rated: true,
    userColor: "white",
    user: { username: "tester", rating: 800 },
    opponent: { username: "other-test", rating: 810 },
    result: "win",
    termination: "normal",
    opening: { ecoCode: "A00", ecoName: "Test opening" },
    family: "Test",
    plyCount: 20,
    userMoves: 10,
    counts: { inaccuracy: 2, mistake: 1, blunder: 3 },
    totalWinPctLoss: 73,
    avgWinPctLossPerUserMove: 7.3,
    repertoire: null,
    ...overrides,
  };
}

function pack(games: CoachGame[]): CoachPack {
  return {
    schema: "coach-pack",
    schemaVersion: 1,
    generatedAt: "2026-12-20T12:00:00.000Z",
    username: "tester",
    visibility: "private-personal-data",
    source: {
      api: "Chess.com Published-Data API (public games, no login)",
      gamesAnalysed: games.length,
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
    games,
    puzzles: [],
    openingCards: [],
    patterns: {
      totals: {
        games: games.length,
        userMoves: 10,
        inaccuracies: 2,
        mistakes: 1,
        blunders: 3,
        classified: 10,
        totalWinPctLoss: 73,
        avgWinPctLossPerUserMove: 7.3,
        results: { win: 1, draw: 0, loss: 0 },
      },
    },
  };
}

function renderGames(
  games: CoachGame[],
  onReviewGame?: (gameId: string) => void,
) {
  buttons.length = 0;
  const onExpandedChange = vi.fn();
  const onShowAllChange = vi.fn();
  const markup = renderToStaticMarkup(
    <ChesscomGames
      coachPack={pack(games)}
      username="tester"
      onReviewGame={onReviewGame ?? vi.fn()}
      expanded
      showAll
      onExpandedChange={onExpandedChange}
      onShowAllChange={onShowAllChange}
    />,
  );
  return { markup, buttons, onExpandedChange, onShowAllChange };
}

function rowOf(markup: string, opponent: string): string {
  const marker = `vs ${opponent}`;
  const at = markup.indexOf(marker);
  expect(at).toBeGreaterThan(-1);
  const start = markup.lastIndexOf("<li", at);
  const end = markup.indexOf("</li>", at);
  return markup.slice(start, end + 5);
}

describe("ChesscomGames accuracy line", () => {
  it("shows stored accuracy with one decimal, drops the avg-loss fragment and keeps counts", () => {
    const onReview = vi.fn();
    const reviewed = game("g1", {
      review: review({ user: 86.42, opponent: 91.2 }),
    });
    const { markup, buttons: captured } = renderGames([reviewed], onReview);
    const row = rowOf(markup, "other-test");
    expect(row).toContain("Accuracy: you 86.4% · opp 91.2%");
    expect(row).toContain("2 inaccuracies · 1 mistakes · 3 blunders");
    expect(row).not.toContain("win chance lost per move");
    expect(row).toContain("Test opening");
    expect(row).toContain("View game on Chess.com");
    expect(row).toContain('href="https://www.chess.com/game/live/g1"');
    expect(row).toContain('aria-label="Review game vs other-test"');
    expect(row).toContain(">Review<");
    const reviewButton = captured.find(
      (props) => props["aria-label"] === "Review game vs other-test",
    );
    expect(reviewButton).toBeTruthy();
    expect(reviewButton?.variant).toBe("secondary");
    expect(reviewButton?.size).toBe("sm");
    expect(reviewButton?.onClick).toBeTypeOf("function");
    (reviewButton?.onClick as () => void)();
    expect(onReview).toHaveBeenCalledWith("g1");

    // Accuracy is the last info line, before the external link and Review button.
    expect(row.indexOf("Accuracy:")).toBeGreaterThan(row.indexOf("Evaluation:"));
    expect(row.indexOf("Accuracy:")).toBeLessThan(row.indexOf("View game on Chess.com"));

    // The external link is not wrapped in a whole-row button.
    const rowButtons = row.match(/<button[^>]*>[^]*?<\/button>/g) ?? [];
    expect(rowButtons.some((button) => button.includes("View game on Chess.com"))).toBe(false);
  });

  it("renders an em dash for null or non-finite accuracy values", () => {
    const nulls = game("g2", {
      review: review({ user: null, opponent: Number.NaN }),
      opponent: { username: "nullable", rating: null },
    });
    const { markup } = renderGames([nulls]);
    const row = rowOf(markup, "nullable");
    expect(row).toContain("Accuracy: you — · opp —");
    expect(row).not.toContain("NaN");
    expect(row).not.toContain("win chance lost per move");
  });

  it("leaves unreviewed games unchanged (no accuracy line, no Review button)", () => {
    const unreviewed = game("g3", {
      opponent: { username: "plain-opp", rating: 900 },
    });
    const { markup, buttons: captured } = renderGames([unreviewed]);
    const row = rowOf(markup, "plain-opp");
    expect(row).not.toContain("Accuracy:");
    expect(row).toContain("7.3% win chance lost per move");
    expect(row).toContain("2 inaccuracies · 1 mistakes · 3 blunders");
    expect(row).toContain("View game on Chess.com");
    expect(row).not.toContain(">Review<");
    expect(
      captured.some((props) => props["aria-label"] === "Review game vs plain-opp"),
    ).toBe(false);
  });

  it("shows both reviewed and unreviewed rows in pack order", () => {
    const first = game("g4", {
      opponent: { username: "newer-opp", rating: null },
      review: review({ user: 70, opponent: 65.56 }),
    });
    const second = game("g5", {
      opponent: { username: "older-opp", rating: null },
    });
    const { markup } = renderGames([first, second]);
    expect(markup.indexOf("newer-opp")).toBeLessThan(markup.indexOf("older-opp"));
    expect(rowOf(markup, "newer-opp")).toContain("Accuracy: you 70.0% · opp 65.6%");
    expect(rowOf(markup, "older-opp")).not.toContain("Accuracy:");
  });
});

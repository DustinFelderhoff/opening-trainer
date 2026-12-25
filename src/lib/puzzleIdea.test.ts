import { describe, expect, it } from "vitest";
import {
  generatePuzzleIdea,
  IDEA_CHECK,
  IDEA_CHECKMATE,
  IDEA_FALLBACK_BLACK,
  IDEA_FALLBACK_WHITE,
  IDEA_FORK,
  IDEA_FREE_PIECE,
  type PuzzleIdeaInput,
} from "./puzzleIdea";

const ALL_PHRASES = [
  IDEA_CHECKMATE,
  IDEA_FREE_PIECE,
  IDEA_FORK,
  IDEA_CHECK,
  IDEA_FALLBACK_WHITE,
  IDEA_FALLBACK_BLACK,
];

const fixtures: Array<{ name: string; input: PuzzleIdeaInput; expected: string }> = [
  {
    name: "mate in one",
    input: {
      fen: "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1",
      solution: ["Ra8#"],
    },
    expected: IDEA_CHECKMATE,
  },
  {
    name: "free piece (quiet capture of undefended knight)",
    input: {
      fen: "4k3/7n/8/8/8/3B4/8/4K3 w - - 0 1",
      solution: ["Bxh7"],
    },
    expected: IDEA_FREE_PIECE,
  },
  {
    name: "free piece with check outranks check",
    input: {
      fen: "4k3/8/8/1n6/8/8/4B3/4K3 w - - 0 1",
      solution: ["Bxb5+"],
    },
    expected: IDEA_FREE_PIECE,
  },
  {
    name: "free piece via en passant",
    input: {
      fen: "7k/8/8/3pP3/8/8/8/K7 w - d6 0 1",
      solution: ["exd6"],
    },
    expected: IDEA_FREE_PIECE,
  },
  {
    name: "knight fork",
    input: {
      fen: "4k3/8/2r3b1/8/8/5N2/8/4K3 w - - 0 1",
      solution: ["Ne5"],
    },
    expected: IDEA_FORK,
  },
  {
    name: "fork outranks check",
    input: {
      fen: "8/3k4/2r3b1/8/8/5N2/8/4K3 w - - 0 1",
      solution: ["Ne5+"],
    },
    expected: IDEA_FORK,
  },
  {
    name: "check but not mate",
    input: {
      fen: "4k3/8/8/8/8/8/8/4KR2 w - - 0 1",
      solution: ["Rf8+"],
    },
    expected: IDEA_CHECK,
  },
  {
    name: "check with opponent reply is still check",
    input: {
      fen: "4k3/8/8/8/8/8/8/4KR2 w - - 0 1",
      solution: ["Rf8+", "Kxf8"],
    },
    expected: IDEA_CHECK,
  },
  {
    name: "defended capture that gives check is not a free piece",
    input: {
      fen: "4k3/4r3/8/8/8/8/8/4R1K1 w - - 0 1",
      solution: ["Rxe7+"],
    },
    expected: IDEA_CHECK,
  },
  {
    name: "quiet move falls back to White",
    input: {
      fen: "4k3/8/8/8/8/8/8/4K1N1 w - - 0 1",
      solution: ["Ne2"],
    },
    expected: IDEA_FALLBACK_WHITE,
  },
  {
    name: "quiet move falls back to Black from FEN side to move",
    input: {
      fen: "4k3/8/8/8/8/8/8/4K1N1 b - - 0 1",
      solution: ["Kd8"],
    },
    expected: IDEA_FALLBACK_BLACK,
  },
  {
    name: "empty solution falls back",
    input: {
      fen: "4k3/8/8/8/8/8/8/4K1N1 w - - 0 1",
      solution: [],
    },
    expected: IDEA_FALLBACK_WHITE,
  },
  {
    name: "unparsable first move falls back",
    input: {
      fen: "4k3/8/8/8/8/8/8/4K1N1 w - - 0 1",
      solution: ["Qz9"],
    },
    expected: IDEA_FALLBACK_WHITE,
  },
  {
    name: "unparsable later move falls back",
    input: {
      fen: "4k3/8/8/8/8/8/8/4KR2 w - - 0 1",
      solution: ["Rf8+", "notamove"],
    },
    expected: IDEA_FALLBACK_WHITE,
  },
  {
    name: "invalid FEN falls back to White",
    input: {
      fen: "not a fen",
      solution: ["e4"],
    },
    expected: IDEA_FALLBACK_WHITE,
  },
  {
    name: "invalid FEN with black solver color still falls back to White",
    input: {
      fen: "not a fen",
      solverColor: "black",
      solution: ["e4"],
    },
    expected: IDEA_FALLBACK_WHITE,
  },
  {
    name: "unknown colour falls back to FEN side to move",
    input: {
      fen: "4k3/8/8/8/8/8/8/4K1N1 b - - 0 1",
      solverColor: "green" as unknown as "white",
      solution: ["Kd8"],
    },
    expected: IDEA_FALLBACK_BLACK,
  },
  {
    name: "explicit solverColor black overrides FEN side to move for fallback",
    input: {
      fen: "4k3/8/8/8/8/8/8/4K1N1 w - - 0 1",
      solverColor: "black",
      solution: ["Ne2"],
    },
    expected: IDEA_FALLBACK_BLACK,
  },
];

describe("generatePuzzleIdea", () => {
  for (const fixture of fixtures) {
    it(`classifies ${fixture.name}`, () => {
      expect(generatePuzzleIdea(fixture.input)).toBe(fixture.expected);
    });
  }

  it("is deterministic", () => {
    for (const fixture of fixtures) {
      expect(generatePuzzleIdea(fixture.input)).toBe(
        generatePuzzleIdea(fixture.input),
      );
    }
  });

  it("never names a move or square and only emits fixed phrases", () => {
    for (const fixture of fixtures) {
      const idea = generatePuzzleIdea(fixture.input);
      expect(ALL_PHRASES).toContain(idea);
      expect(idea).not.toMatch(/[a-h][1-8]/);
      expect(idea).not.toMatch(/engine/i);
      expect(idea.length).toBeLessThanOrEqual(48);
      for (const move of fixture.input.solution ?? []) {
        expect(idea).not.toContain(move);
      }
    }
  });

  it("never throws on malformed input", () => {
    const malformed = [
      null,
      undefined,
      {},
      { fen: 42, solution: ["e4"] },
      { fen: "4k3/8/8/8/8/8/8/4K1N1 w - - 0 1", solution: null },
      { fen: "4k3/8/8/8/8/8/8/4K1N1 w - - 0 1", solution: [42] },
    ];
    for (const input of malformed) {
      const idea = generatePuzzleIdea(input as unknown as PuzzleIdeaInput);
      expect(ALL_PHRASES).toContain(idea);
      expect(idea.length).toBeLessThanOrEqual(48);
    }
  });
});

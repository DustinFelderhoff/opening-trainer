import { describe, expect, it } from "vitest";
import { openingCompletion, totalCompletion } from "./openingCompletion";
import { CARO_KANN_SPEC, LONDON_SPEC } from "./openingSpec";
import type { Card } from "./types";

function card(lineId: string, reps: number, intervalDays: number): Card {
  return {
    lineId,
    ease: 2.5,
    intervalDays,
    reps,
    due: "2027-01-01",
    lapses: 0,
  };
}

describe("openingCompletion", () => {
  it("counts learned (recalled once), solid (21+ day interval) and total positions from the tree", () => {
    const cards: Record<string, Card> = {
      "london:a": card("london:a", 1, 0),
      "london:b": card("london:b", 3, 21),
      "london:c": card("london:c", 5, 40),
      "london:not-in-tree": card("london:not-in-tree", 9, 90),
      "caro-kann:a": card("caro-kann:a", 4, 30),
    };
    const result = openingCompletion(
      LONDON_SPEC,
      ["a", "b", "c", "d", "a"],
      cards,
    );
    expect(result).toEqual({
      id: "london",
      title: "London",
      side: "white",
      learned: 3,
      solid: 2,
      total: 4,
    });
  });

  it("ignores cards from other openings and duplicate node ids", () => {
    const cards: Record<string, Card> = {
      "caro-kann:x": card("caro-kann:x", 2, 30),
    };
    expect(openingCompletion(CARO_KANN_SPEC, ["x", "y", "x"], cards)).toEqual({
      id: "caro-kann",
      title: "Caro-Kann",
      side: "black",
      learned: 1,
      solid: 1,
      total: 2,
    });
  });

  it("does not count a card as learned until it was recalled once", () => {
    const cards: Record<string, Card> = {
      "london:a": card("london:a", 0, 0),
    };
    expect(openingCompletion(LONDON_SPEC, ["a"], cards)).toMatchObject({
      learned: 0,
      solid: 0,
      total: 1,
    });
  });
});

describe("totalCompletion", () => {
  it("sums learned, solid and total across openings", () => {
    const rows = [
      openingCompletion(LONDON_SPEC, ["a", "b"], {
        "london:a": card("london:a", 2, 30),
      }),
      openingCompletion(CARO_KANN_SPEC, ["x", "y", "z"], {
        "caro-kann:x": card("caro-kann:x", 1, 2),
        "caro-kann:y": card("caro-kann:y", 4, 25),
      }),
    ];
    expect(totalCompletion(rows)).toEqual({ learned: 3, solid: 2, total: 5 });
  });
});

import { describe, expect, it } from "vitest";
import { IDEA_CHECKMATE, IDEA_FREE_PIECE } from "./puzzleIdea";
import { explainPunish } from "./punish";

const BANNED = /engine|Stockfish|\[CONFIRM|centipawn|\bcp\b|depth/i;

describe("explainPunish", () => {
  it("names an unprotected piece the opponent moved into and the capture that wins it", () => {
    const facts = explainPunish({
      fenBefore: "rnbqkbnr/pppp1ppp/4p3/8/3P4/5N2/PPP1PPPP/RNBQKB1R b KQkq - 1 2",
      opponentMove: "Qh4",
      line: ["f3h4"],
    });
    expect(facts.slip).toBe("Black's queen on h4 is unprotected.");
    expect(facts.how).toBe("Take the queen with Nxh4.");
    expect(facts.win).toBe("In the main line you win a queen.");
    expect(facts.idea).toBe(IDEA_FREE_PIECE);
    expect(facts.after).toEqual([facts.slip, facts.how, facts.win]);
  });

  it("says when the opponent's move took a defender away", () => {
    const facts = explainPunish({
      fenBefore: "8/3k4/2n5/1B6/8/8/8/4K3 b - - 0 1",
      opponentMove: "Ke7",
      line: ["b5c6"],
    });
    expect(facts.slip).toBe("Black's move left the knight on c6 unprotected.");
    expect(facts.how).toBe("Take the knight with Bxc6.");
    expect(facts.win).toBe("In the main line you win a piece.");
  });

  it("works from the position after the mistake and does not claim a cause", () => {
    const after = "rnb1kbnr/pppp1ppp/4p3/8/3P3q/5N2/PPP1PPPP/RNBQKB1R w KQkq - 2 3";
    const facts = explainPunish({ fenAfter: after, opponentMove: "d8h4", line: ["f3h4"] });
    expect(facts.slip).toBe("Black's queen on h4 is unprotected.");
    expect(facts.how).toBe("Take the queen with Nxh4.");
    expect(facts.win).toBe("In the main line you win a queen.");
    expect(facts.idea).toBe(IDEA_FREE_PIECE);
    expect(explainPunish({ opponentMove: "e4", line: [] })).toEqual({
      idea: "",
      slip: null,
      how: null,
      win: null,
      after: [],
    });
  });

  it("accepts UCI for the opponent's move and reports a mating line", () => {
    const facts = explainPunish({
      fenBefore: "rnbqkbnr/ppppp1pp/5p2/8/3PP3/8/PPP2PPP/RNBQKBNR b KQkq - 0 2",
      opponentMove: "g7g5",
      line: ["d1h5"],
    });
    expect(facts.idea).toBe(IDEA_CHECKMATE);
    expect(facts.win).toBe("The main line ends in checkmate.");
    expect(facts.how).toContain("Qh5");
    expect(facts.slip).toBeNull();
  });

  it("uses the attack caption when the winning move is quiet", () => {
    const facts = explainPunish({
      fenBefore: "4k3/3p4/2n5/8/8/8/8/4KB2 b - - 0 1",
      opponentMove: "Kd8",
      line: ["f1b5"],
    });
    expect(facts.how).toMatch(/^Bb5 now attacks c6\./);
  });

  it("keeps every line short and free of internal wording", () => {
    const cases = [
      { fenBefore: "rnbqkbnr/pppp1ppp/4p3/8/3P4/5N2/PPP1PPPP/RNBQKB1R b KQkq - 1 2", opponentMove: "Qh4", line: ["f3h4"] },
      { fenBefore: "8/3k4/2n5/1B6/8/8/8/4K3 b - - 0 1", opponentMove: "Ke7", line: ["b5c6"] },
    ];
    for (const input of cases) {
      const facts = explainPunish(input);
      for (const text of [facts.idea, ...facts.after]) {
        expect(text.length).toBeLessThanOrEqual(110);
        expect(text).not.toMatch(BANNED);
      }
    }
  });

  it("never throws on bad input and gives empty facts", () => {
    const empty = { idea: "", slip: null, how: null, win: null, after: [] };
    expect(explainPunish({ fenBefore: "nope", opponentMove: "e4", line: [] })).toEqual(empty);
    expect(
      explainPunish({
        fenBefore: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        opponentMove: "Zz9",
        line: ["e2e4"],
      }),
    ).toEqual(empty);
  });

  it("ignores an illegal winning line but still explains the slip", () => {
    const facts = explainPunish({
      fenBefore: "rnbqkbnr/pppp1ppp/4p3/8/3P4/5N2/PPP1PPPP/RNBQKB1R b KQkq - 1 2",
      opponentMove: "Qh4",
      line: ["a1a8"],
    });
    expect(facts.slip).toBe("Black's queen on h4 is unprotected.");
    expect(facts.how).toBeNull();
    expect(facts.win).toBeNull();
  });
});

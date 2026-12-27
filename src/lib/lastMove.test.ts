import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { lastMoveBetween } from "./lastMove";

const start = new Chess().fen();

describe("lastMoveBetween", () => {
  it("finds a normal move", () => {
    const c = new Chess();
    c.move("e4");
    expect(lastMoveBetween(start, c.fen())).toEqual({ from: "e2", to: "e4" });
  });

  it("finds castling by the king's squares", () => {
    const c = new Chess("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
    const before = c.fen();
    c.move("O-O");
    expect(lastMoveBetween(before, c.fen())).toEqual({ from: "e1", to: "g1" });
  });

  it("finds a promotion and a capture", () => {
    const p = new Chess("8/P6k/8/8/8/8/8/K7 w - - 0 1");
    const before = p.fen();
    p.move("a8=Q");
    expect(lastMoveBetween(before, p.fen())).toEqual({ from: "a7", to: "a8" });
    const x = new Chess("4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1");
    const b2 = x.fen();
    x.move("exd5");
    expect(lastMoveBetween(b2, x.fen())).toEqual({ from: "e4", to: "d5" });
  });

  it("shows the later move when your move and the reply arrive together", () => {
    const c = new Chess();
    c.move("e4");
    c.move("e5");
    expect(lastMoveBetween(start, c.fen())).toEqual({ from: "e7", to: "e5" });
  });

  it("returns null for a jump, a reset, no change or bad input", () => {
    const c = new Chess();
    c.move("e4");
    c.move("e5");
    c.move("Nf3");
    expect(lastMoveBetween(start, c.fen())).toBeNull();
    expect(lastMoveBetween(start, start)).toBeNull();
    expect(lastMoveBetween(null, start)).toBeNull();
    expect(lastMoveBetween("nonsense", start)).toBeNull();
  });
});

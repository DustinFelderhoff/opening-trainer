import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CrushPunish } from "./CrushPunish";
import { explainPunish } from "../lib/punish";

const AFTER = "rnb1kbnr/pppp1ppp/4p3/8/3P3q/5N2/PPP1PPPP/RNBQKB1R w KQkq - 2 3";

describe("CrushPunish", () => {
  it("renders nothing until the explanation has loaded", () => {
    expect(
      renderToStaticMarkup(<CrushPunish fen={AFTER} playedUci="d8h4" line={["f3h4"]} />),
    ).toBe("");
  });

  it("explains the puzzle from the position after the mistake, in plain words", () => {
    const facts = explainPunish({ fenAfter: AFTER, opponentMove: "d8h4", line: ["f3h4"] });
    expect(facts.after.join(" ")).toBe(
      "Black's queen on h4 is unprotected. Take the queen with Nxh4. In the main line you win a queen.",
    );
  });
});

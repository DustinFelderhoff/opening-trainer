import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PuzzleIdeaLine } from "./PuzzleIdea";

const IDEA_PHRASES = [
  "Checkmate is hiding in plain sight.",
  "Look for a free piece.",
  "Look for a fork.",
  "Start with a check.",
  "Find the best move for White.",
  "Find the best move for Black.",
];

describe("PuzzleIdeaLine", () => {
  it("renders one phrase line with the planned class and no live region", () => {
    const out = renderToStaticMarkup(
      <PuzzleIdeaLine
        fen="not a valid fen"
        solution={["e2e4"]}
        enabled
      />,
    );
    expect(out).toContain("data-puzzle-idea");
    expect(out).toContain(
      'class="text-body leading-snug text-ink-soft"',
    );
    expect(out.match(/<p/g)).toHaveLength(1);
    expect(out).toContain("Find the best move for White.");
    expect(out).not.toMatch(/role="status"|aria-live/);
    expect(out).not.toContain("rounded-");
    expect(out).not.toContain("shadow-");
  });

  it("renders only fixed phrases for a real puzzle position", () => {
    const out = renderToStaticMarkup(
      <PuzzleIdeaLine
        fen="6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1"
        solution={["d1d8"]}
        enabled
      />,
    );
    expect(IDEA_PHRASES.some((phrase) => out.includes(phrase))).toBe(true);
    expect(out).not.toMatch(/d1|d8/i);
  });

  it("returns null when disabled or not in the pre-move state", () => {
    expect(
      renderToStaticMarkup(
        <PuzzleIdeaLine fen="bad" solution={["e2e4"]} enabled={false} />,
      ),
    ).toBe("");
    expect(
      renderToStaticMarkup(
        <PuzzleIdeaLine fen="bad" solution={["e2e4"]} enabled visible={false} />,
      ),
    ).toBe("");
  });
});

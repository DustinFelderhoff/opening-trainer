import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { EvalBar, evalBarLabel } from "./EvalBar";

describe("EvalBar", () => {
  it("labels White's share in plain words", () => {
    expect(evalBarLabel(0.5)).toBe("About even");
    expect(evalBarLabel(0.7)).toBe("White is ahead");
    expect(evalBarLabel(0.95)).toBe("White is winning");
    expect(evalBarLabel(0.3)).toBe("Black is ahead");
    expect(evalBarLabel(0.05)).toBe("Black is winning");
  });

  it("fills the light part by White's share and exposes the label", () => {
    const out = renderToStaticMarkup(<EvalBar fraction={0.75} />);
    expect(out).toContain('data-eval-bar="ready"');
    expect(out).toContain("width:75%");
    expect(out).toContain('aria-label="White is ahead"');
  });

  it("shows a neutral half-full bar while checking", () => {
    const out = renderToStaticMarkup(<EvalBar fraction={null} />);
    expect(out).toContain('data-eval-bar="loading"');
    expect(out).toContain("width:50%");
    expect(out).toContain("Checking who is ahead");
  });

  it("never shows engine wording or numbers", () => {
    for (const fraction of [null, 0.02, 0.5, 0.98]) {
      const text = renderToStaticMarkup(<EvalBar fraction={fraction} />).replace(/<[^>]+>/g, " ");
      expect(text).not.toMatch(/engine|Stockfish|centipawn|\bcp\b|[+−-]\d/i);
    }
  });

  it("respects reduced motion (animation only when motion is allowed)", () => {
    const out = renderToStaticMarkup(<EvalBar fraction={0.6} />);
    expect(out).toContain("motion-safe:transition-[width]");
  });
});

import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Chessboard } from "cm-chessboard";

vi.mock("./ChessBoard", () => ({
  ChessBoard: () => <div className="board-shell" role="img" />,
}));

import {
  attachThreatOverlay,
  buildThreatOverlay,
  ThreatBoard,
  ThreatCaption,
  type OverlayView,
  type SvgSpec,
} from "./BoardThreat";
import { computeThreatModel } from "../lib/threats";

const WHITE_FEN = "1n2k3/8/8/8/5B2/8/8/4K3 b - - 0 1";
const BLACK_FEN = "1N2k3/8/8/8/5b2/8/8/4K3 w - - 0 1";
const MOVE = { from: "c1", to: "f4", san: "Bf4" };

function view(): OverlayView {
  return {
    squareWidth: 50,
    squareHeight: 50,
    squareToPoint(square: string) {
      const file = square.charCodeAt(0) - 97;
      const rank = Number(square[1]);
      return { x: file * 50, y: (8 - rank) * 50 };
    },
  };
}

function flatten(specs: SvgSpec[]): SvgSpec[] {
  return specs.flatMap((spec) => [spec, ...flatten(spec.children ?? [])]);
}

function findAll(specs: SvgSpec[], tag: string) {
  return flatten(specs).filter((spec) => spec.tag === tag);
}

describe("buildThreatOverlay", () => {
  it("draws last-move squares, an arrow and a dashed ring + ! badge for an unprotected piece", () => {
    const model = computeThreatModel({ fen: WHITE_FEN, lastMove: MOVE });
    expect(model).not.toBeNull();
    const specs = buildThreatOverlay(model, view());

    const lastMoves = specs.filter((s) => "data-threat-last-move" in s.attrs);
    expect(lastMoves.map((s) => s.attrs["data-threat-last-move"])).toEqual([
      "c1",
      "f4",
    ]);
    // Square highlight has an inset outline and a corner path shape.
    expect(findAll(lastMoves, "rect").length).toBeGreaterThanOrEqual(4);
    expect(findAll(lastMoves, "path").length).toBeGreaterThanOrEqual(2);

    const arrows = specs.filter((s) => "data-threat-arrow" in s.attrs);
    expect(arrows.map((s) => s.attrs["data-threat-arrow"])).toEqual(["f4b8"]);
    // Arrowhead is a polygon shape, not colour-only.
    expect(findAll(arrows, "polygon")).toHaveLength(2);

    const markers = specs.filter(
      (s) => s.attrs["data-threat-marker"] === "unprotected",
    );
    expect(markers).toHaveLength(1);
    expect(markers[0].attrs["data-square"]).toBe("b8");
    const circles = findAll(markers, "circle");
    expect(circles.some((c) => String(c.attrs["stroke-dasharray"] ?? "").length > 0)).toBe(true);
    expect(circles.some((c) => c.attrs.fill === "var(--color-brick)")).toBe(true);
    const texts = findAll(markers, "text");
    expect(texts).toHaveLength(1);
    expect(texts[0].text).toBe("!");
    expect(texts[0].attrs.fill).toBe("var(--color-ink)");
  });

  it("works for a Black last mover and never emits raw colours", () => {
    const model = computeThreatModel({ fen: BLACK_FEN, lastMove: MOVE });
    expect(model?.moverColor).toBe("black");
    const specs = buildThreatOverlay(model, view());
    expect(
      specs.some(
        (s) =>
          s.attrs["data-threat-marker"] === "unprotected" &&
          s.attrs["data-square"] === "b8",
      ),
    ).toBe(true);
    const serialized = JSON.stringify(specs);
    expect(serialized).not.toMatch(/#[0-9a-f]{3,8}|rgb\(|rgba\(/i);
    expect(serialized).toContain("var(--color-ink)");
    expect(serialized).toContain("var(--color-paper)");
    expect(serialized).toContain("var(--color-brick)");
  });

  it("returns no shapes for a null model or a zero-size view", () => {
    expect(buildThreatOverlay(null, view())).toEqual([]);
    const model = computeThreatModel({ fen: WHITE_FEN, lastMove: MOVE });
    expect(
      buildThreatOverlay(model, { ...view(), squareWidth: 0 }),
    ).toEqual([]);
  });
});

describe("attachThreatOverlay", () => {
  it("is a safe no-op when the board has no SVG view", () => {
    const controller = attachThreatOverlay(
      { view: {} } as unknown as Chessboard,
      () => null,
    );
    expect(() => controller.redraw()).not.toThrow();
    expect(() => controller.destroy()).not.toThrow();
  });
});

describe("ThreatCaption", () => {
  it("renders one muted StatusLine paragraph with the model caption and no live region", () => {
    const out = renderToStaticMarkup(
      <ThreatCaption
        fen={WHITE_FEN}
        lastMove={MOVE}
        enabled
        visible
        className="mt-1"
      />,
    );
    expect(out).toContain("data-threat-caption");
    expect(out).toContain('data-status-line="muted"');
    expect(out.match(/<p/g)).toHaveLength(1);
    expect(out).toMatch(
      /<p[^>]*data-status-line="muted"[^>]*data-threat-caption/,
    );
    expect(out).not.toContain("<div");
    expect(out).toContain(
      "Bf4 now attacks b8. Knight on b8 is unprotected.",
    );
    expect(out).not.toMatch(/role="status"|aria-live/);
    expect(out).not.toContain("shadow-");
    expect(out).not.toContain("rounded-");
  });

  it("renders nothing when disabled, hidden or the model is unavailable", () => {
    expect(
      renderToStaticMarkup(
        <ThreatCaption fen={WHITE_FEN} lastMove={MOVE} enabled={false} visible />,
      ),
    ).toBe("");
    expect(
      renderToStaticMarkup(
        <ThreatCaption fen={WHITE_FEN} lastMove={MOVE} enabled visible={false} />,
      ),
    ).toBe("");
    expect(
      renderToStaticMarkup(
        <ThreatCaption fen={WHITE_FEN} lastMove={null} enabled visible />,
      ),
    ).toBe("");
  });
});

describe("ThreatBoard", () => {
  it("renders the same board shell as ChessBoard without overlay DOM in markup", () => {
    const out = renderToStaticMarkup(
      <ThreatBoard
        fen={WHITE_FEN}
        orientation="white"
        threat={{ fen: WHITE_FEN, lastMove: MOVE, enabled: true, visible: true }}
      />,
    );
    expect(out).toContain('class="board-shell"');
    expect(out).toContain('role="img"');
    expect(out).not.toContain("data-threat-overlay");
    expect(out).not.toContain("data-threat-marker");
  });
});

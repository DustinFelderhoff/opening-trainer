import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("cm-chessboard", () => ({
  Chessboard: class {},
  COLOR: { white: "white", black: "black" },
  INPUT_EVENT_TYPE: {
    moveInputStarted: "moveInputStarted",
    validateMoveInput: "validateMoveInput",
    moveInputCanceled: "moveInputCanceled",
    moveInputFinished: "moveInputFinished",
  },
}));
vi.mock("cm-chessboard/src/extensions/arrows/Arrows.js", () => ({
  Arrows: class {},
  ARROW_TYPE: { default: {}, warning: {} },
}));
vi.mock("cm-chessboard/src/extensions/markers/Markers.js", () => ({
  Markers: class {},
  MARKER_TYPE: { circleDanger: {}, circlePrimary: {}, dot: {} },
}));

import { ChessBoard } from "./ChessBoard";

const FEN = "1n2k3/8/8/8/5B2/8/8/4K3 b - - 0 1";

describe("ChessBoard seam", () => {
  it("renders identical board markup with or without the overlay extension prop", () => {
    const plain = renderToStaticMarkup(
      <ChessBoard fen={FEN} orientation="white" />,
    );
    const withOverlay = renderToStaticMarkup(
      <ChessBoard
        fen={FEN}
        orientation="white"
        overlayExtension={() => () => {}}
      />,
    );
    expect(withOverlay).toBe(plain);
    expect(withOverlay).toContain('class="board-shell"');
    expect(withOverlay).not.toContain("threat");
  });

  it("keeps aria label/description and hint marker props intact", () => {
    const out = renderToStaticMarkup(
      <ChessBoard
        fen={FEN}
        orientation="black"
        markers={[{ square: "b8", kind: "danger" }]}
        arrows={[{ from: "f4", to: "b8", kind: "warning" }]}
        ariaLabel="Short label"
        ariaDescription="Position description"
      />,
    );
    expect(out).toContain('aria-label="Short label"');
    expect(out).toContain("Position description");
    expect(out).not.toContain("Engine:");
  });
});

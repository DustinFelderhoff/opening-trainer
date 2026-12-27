import { useEffect, useId, useRef } from "react";
import { Chess } from "chess.js";
import {
  Chessboard,
  COLOR,
  INPUT_EVENT_TYPE,
  type BoardColor,
  type MoveInputEvent,
} from "cm-chessboard";
import { Arrows, ARROW_TYPE } from "cm-chessboard/src/extensions/arrows/Arrows.js";
import { Markers, MARKER_TYPE } from "cm-chessboard/src/extensions/markers/Markers.js";
import { describeFen } from "../lib/chessText";
import { lastMoveBetween } from "../lib/lastMove";
import type { Color } from "../lib/types";

export type AttemptOutcome = "correct" | "wrong" | "ignored";
export type HintMarkerKind = "danger" | "target" | "dot";
export type HintArrowKind = "warning";

export interface BoardMarker {
  square: string;
  kind: HintMarkerKind;
}

export interface BoardArrow {
  from: string;
  to: string;
  kind: HintArrowKind;
}

export interface ChessBoardProps {
  fen: string;
  /** Side shown at the bottom of the board. */
  orientation: Color;
  /** When set, only this side's pieces accept move input. Omit to make the board read-only. */
  interactiveColor?: Color;
  markers?: BoardMarker[];
  arrows?: BoardArrow[];
  animatePosition?: boolean;
  onAttempt?: (from: string, to: string) => AttemptOutcome;
  /** Short accessible name for the board, e.g. "Chessboard: White to move". */
  ariaLabel?: string;
  /** Longer text alternative with position details and move list. */
  ariaDescription?: string;
  /** Optional lazy overlay hook; invoked once after board creation, cleaned up before destroy. */
  overlayExtension?: (board: Chessboard) => void | (() => void);
}

const BOARD_COLOR: Record<Color, BoardColor> = {
  white: COLOR.white,
  black: COLOR.black,
};

// The Wikimedia (Cburnett/Rfc1394, CC BY-SA 3.0) piece sprite copied from
// cm-chessboard's assets/pieces/standard.svg. The non-commercial "staunty" sprite is
// deliberately not shipped.
const PIECE_SPRITE = "pieces/chessboard-sprite.svg";
const ASSETS_URL = "./assets/";

// Own marker type (square fill under the pieces); styled in chessboard-subset.css.
const LAST_MOVE_MARKER = { class: "marker-last", slice: "markerSquare" };

function markerType(kind: HintMarkerKind) {
  if (kind === "danger") {
    return MARKER_TYPE.circleDanger;
  }
  if (kind === "target") {
    return MARKER_TYPE.circlePrimary;
  }
  return MARKER_TYPE.dot;
}

function arrowType(kind: HintArrowKind) {
  return kind === "warning" ? ARROW_TYPE.warning : ARROW_TYPE.default;
}

/**
 * Thin React wrapper around cm-chessboard.
 *
 * Position changes flow one way (fen prop -> board). User move attempts are reported
 * through onAttempt; only "correct" lets cm-chessboard complete the move, anything
 * else snaps the piece back so React remains the source of truth.
 */
export function ChessBoard({
  fen,
  orientation,
  interactiveColor,
  markers,
  arrows,
  animatePosition = true,
  onAttempt,
  ariaLabel,
  ariaDescription,
  overlayExtension,
}: ChessBoardProps) {
  const descriptionId = useId();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const boardRef = useRef<Chessboard | null>(null);
  const initialRef = useRef({ fen, orientation });
  const interactiveRef = useRef<Color | undefined>(interactiveColor);
  const onAttemptRef = useRef(onAttempt);
  const fenRef = useRef(fen);
  const prevFenRef = useRef<string | null>(fen);
  const overlayExtensionRef = useRef(overlayExtension);
  const appliedOverlayRef = useRef<typeof overlayExtension>(undefined);
  const overlayCleanupRef = useRef<(() => void) | null>(null);

  interactiveRef.current = interactiveColor;
  onAttemptRef.current = onAttempt;
  fenRef.current = fen;
  overlayExtensionRef.current = overlayExtension;

  const clearLegalMoves = (board: Chessboard) => {
    board.removeLegalMovesMarkers?.();
  };

  const showLegalMoves = (board: Chessboard, square: string) => {
    clearLegalMoves(board);
    try {
      const chess = new Chess(fenRef.current);
      const moves = chess.moves({ square: square as never, verbose: true });
      if (moves.length > 0) {
        board.addLegalMovesMarkers?.(moves);
      }
    } catch {
      // Ignore malformed or non-selectable positions.
    }
  };

  // Re-run marker/arrow effects only when the actual hints change.
  const markersKey = JSON.stringify(markers ?? []);
  const arrowsKey = JSON.stringify(arrows ?? []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return;
    }

    const initial = initialRef.current;
    const board = new Chessboard(host, {
      position: initial.fen,
      orientation: BOARD_COLOR[initial.orientation],
      responsive: true,
      assetsUrl: ASSETS_URL,
      assetsCache: true,
      style: {
        showCoordinates: true,
        animationDuration: 180,
        pieces: {
          file: PIECE_SPRITE,
          tileSize: 40,
        },
      },
      extensions: [
        { class: Markers, props: { autoMarkers: MARKER_TYPE.frame } },
        { class: Arrows },
      ],
    });
    boardRef.current = board;
    const activeOverlay = overlayExtensionRef.current;
    const cleanupOverlay = activeOverlay?.(board);
    overlayCleanupRef.current =
      typeof cleanupOverlay === "function" ? cleanupOverlay : null;
    appliedOverlayRef.current = activeOverlay;

    const handleInput = (event: MoveInputEvent): boolean | void => {
      if (event.type === INPUT_EVENT_TYPE.moveInputStarted) {
        if (interactiveRef.current === undefined) {
          return false;
        }
        showLegalMoves(board, event.squareFrom);
        return true;
      }
      if (event.type === INPUT_EVENT_TYPE.validateMoveInput) {
        clearLegalMoves(board);
        if (interactiveRef.current === undefined || !event.squareTo) {
          return false;
        }
        const outcome =
          onAttemptRef.current?.(event.squareFrom, event.squareTo) ?? "ignored";
        return outcome === "correct";
      }
      if (
        event.type === INPUT_EVENT_TYPE.moveInputCanceled ||
        event.type === INPUT_EVENT_TYPE.moveInputFinished
      ) {
        clearLegalMoves(board);
      }
      return undefined;
    };

    // Input is restricted to the bottom side; in Drill mode that is always the user.
    board.enableMoveInput(handleInput, BOARD_COLOR[initial.orientation]);

    return () => {
      overlayCleanupRef.current?.();
      overlayCleanupRef.current = null;
      appliedOverlayRef.current = undefined;
      board.disableMoveInput();
      board.destroy();
      boardRef.current = null;
    };
  }, []);

  useEffect(() => {
    const board = boardRef.current;
    if (!board || appliedOverlayRef.current === overlayExtension) return;
    overlayCleanupRef.current?.();
    overlayCleanupRef.current = null;
    const cleanup = overlayExtension?.(board);
    overlayCleanupRef.current = typeof cleanup === "function" ? cleanup : null;
    appliedOverlayRef.current = overlayExtension;
  }, [overlayExtension]);

  useEffect(() => {
    const board = boardRef.current;
    if (!board) {
      return;
    }
    board.removeLegalMovesMarkers?.();
    // Always-on last-move highlight, derived from the previous position.
    board.removeMarkers?.(LAST_MOVE_MARKER);
    const last = lastMoveBetween(prevFenRef.current, fen);
    prevFenRef.current = fen;
    if (last) {
      board.addMarker?.(LAST_MOVE_MARKER, last.from);
      board.addMarker?.(LAST_MOVE_MARKER, last.to);
    }
    void board.setPosition(fen, animatePosition);
  }, [fen, animatePosition]);

  useEffect(() => {
    const board = boardRef.current;
    if (!board) {
      return;
    }
    // Only clear hint marker types; leave the extension's own selection frames alone.
    board.removeMarkers?.(MARKER_TYPE.circleDanger);
    board.removeMarkers?.(MARKER_TYPE.circlePrimary);
    board.removeMarkers?.(MARKER_TYPE.dot);
    board.removeArrows?.(ARROW_TYPE.warning);

    const parsedMarkers = JSON.parse(markersKey) as BoardMarker[];
    for (const marker of parsedMarkers) {
      board.addMarker?.(markerType(marker.kind), marker.square);
    }
    const parsedArrows = JSON.parse(arrowsKey) as BoardArrow[];
    for (const arrow of parsedArrows) {
      board.addArrow?.(arrowType(arrow.kind), arrow.from, arrow.to);
    }
  }, [markersKey, arrowsKey]);

  const positionDescription = describeFen(fen);
  const label = ariaLabel ?? `Chessboard. ${positionDescription}`;
  const description = ariaDescription
    ? `${ariaDescription} ${positionDescription}`
    : positionDescription;

  return (
    <div className="board-shell">
      <div
        className="board-wrap"
        role="img"
        aria-label={label}
        aria-describedby={descriptionId}
      >
        {/* cm-chessboard renders an interactive SVG; hide its noisy internal
            DOM from assistive tech and expose the described wrapper instead. */}
        <div ref={hostRef} aria-hidden="true" />
      </div>
      <p id={descriptionId} className="sr-only">
        {description}
      </p>
    </div>
  );
}

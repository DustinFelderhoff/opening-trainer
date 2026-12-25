// Minimal ambient declarations for the parts of cm-chessboard (v8.15) used by
// Opening Trainer. The package ships plain ES modules without TypeScript types.

declare module "cm-chessboard" {
  export type BoardColor = "white" | "black";

  export interface MarkerType {
    readonly class: string;
    readonly slice?: string;
    readonly position?: string;
  }

  export interface ArrowType {
    readonly class: string;
  }

  export const COLOR: {
    readonly white: BoardColor;
    readonly black: BoardColor;
  };

  export const FEN: {
    readonly start: string;
    readonly empty: string;
  };

  export const INPUT_EVENT_TYPE: {
    readonly moveInputStarted: "moveInputStarted";
    readonly movingOverSquare: "movingOverSquare";
    readonly validateMoveInput: "validateMoveInput";
    readonly moveInputCanceled: "moveInputCanceled";
    readonly moveInputFinished: "moveInputFinished";
  };

  export interface MoveInputEvent {
    type: string;
    chessboard: Chessboard;
    squareFrom: string;
    squareTo?: string;
    square?: string;
    piece?: string | null;
    legalMove?: boolean;
    animate?: boolean;
    reason?: string;
    moveInputCallbackResult?: boolean | void;
  }

  export type MoveInputHandler = (event: MoveInputEvent) => boolean | void;

  export interface ChessboardOptions {
    position?: string;
    orientation?: BoardColor;
    responsive?: boolean;
    assetsUrl?: string;
    assetsCache?: boolean;
    style?: Record<string, unknown>;
    extensions?: Array<{ class: unknown; props?: Record<string, unknown> }>;
  }

  export interface BoardView {
    svg: SVGSVGElement;
    markersTopLayer?: SVGGElement;
    squareToPoint(square: string): { x: number; y: number };
    squareWidth: number;
    squareHeight: number;
  }

  export class Chessboard {
    constructor(context: HTMLElement, props?: ChessboardOptions);
    context: HTMLElement;
    view: BoardView;
    enableMoveInput(handler: MoveInputHandler, color?: BoardColor): void;
    disableMoveInput(): void;
    cancelMoveInput(): void;
    isMoveInputEnabled(): boolean;
    setPosition(fen: string, animated?: boolean): Promise<void>;
    getPosition(): string;
    setOrientation(color: BoardColor, animated?: boolean): Promise<void>;
    getOrientation(): BoardColor;
    getPiece(square: string): string | null;
    destroy(): void;
    addMarker?(type: MarkerType, square: string): void;
    removeMarkers?(type?: MarkerType, square?: string): void;
    addLegalMovesMarkers?(moves: Array<{ to: string; promotion?: string }>): void;
    removeLegalMovesMarkers?(): void;
    addArrow?(type: ArrowType, from: string, to: string): void;
    removeArrows?(type?: ArrowType, from?: string, to?: string): void;
  }
}

declare module "cm-chessboard/src/extensions/markers/Markers.js" {
  interface MarkerType {
    readonly class: string;
    readonly slice?: string;
    readonly position?: string;
  }

  export const MARKER_TYPE: {
    readonly frame: MarkerType;
    readonly framePrimary: MarkerType;
    readonly frameDanger: MarkerType;
    readonly circle: MarkerType;
    readonly circlePrimary: MarkerType;
    readonly circleDanger: MarkerType;
    readonly circleDangerFilled: MarkerType;
    readonly square: MarkerType;
    readonly dot: MarkerType;
    readonly bevel: MarkerType;
  };

  export class Markers {
    constructor(chessboard: unknown, props?: Record<string, unknown>);
  }
}

declare module "cm-chessboard/src/extensions/arrows/Arrows.js" {
  interface ArrowType {
    readonly class: string;
  }

  export const ARROW_TYPE: {
    readonly default: ArrowType;
    readonly success: ArrowType;
    readonly secondary: ArrowType;
    readonly warning: ArrowType;
    readonly info: ArrowType;
    readonly danger: ArrowType;
  };

  export class Arrows {
    constructor(chessboard: unknown, props?: Record<string, unknown>);
  }
}

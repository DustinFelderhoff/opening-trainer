import { useCallback, useEffect, useMemo, useRef } from "react";
import type { Chessboard } from "cm-chessboard";
import { ChessBoard, type ChessBoardProps } from "./ChessBoard";
import {
  computeThreatModel,
  type ThreatModel,
  type ThreatMove,
} from "../lib/threats";
import { StatusLine } from "./ui";

export interface ThreatOverlayInput {
  fen: string;
  lastMove?: ThreatMove | null;
  enabled: boolean;
  visible: boolean;
}

export interface ThreatBoardProps extends ChessBoardProps {
  threat: ThreatOverlayInput;
}

export interface ThreatCaptionProps extends ThreatOverlayInput {
  className?: string;
}

export interface OverlayView {
  squareToPoint(square: string): { x: number; y: number };
  squareWidth: number;
  squareHeight: number;
}

export interface SvgSpec {
  tag: string;
  attrs: Record<string, string | number>;
  text?: string;
  children?: SvgSpec[];
}

const SVG_NS = "http://www.w3.org/2000/svg";
const TOKEN_INK = "var(--color-ink)";
const TOKEN_PAPER = "var(--color-paper)";
const TOKEN_BRICK = "var(--color-brick)";

function threatModelFor(threat: ThreatOverlayInput): ThreatModel | null {
  if (!threat.enabled || !threat.visible) return null;
  return computeThreatModel({ fen: threat.fen, lastMove: threat.lastMove });
}

function useThreatModel(threat: ThreatOverlayInput): ThreatModel | null {
  const last = threat.lastMove;
  const key = last ? `${last.from}|${last.to}|${last.san ?? ""}` : "";
  return useMemo(
    () => threatModelFor(threat),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [threat.fen, threat.enabled, threat.visible, key],
  );
}

function squareBox(view: OverlayView, square: string) {
  const point = view.squareToPoint(square);
  const w = view.squareWidth;
  const h = view.squareHeight;
  return {
    x: point.x,
    y: point.y,
    w,
    h,
    cx: point.x + w / 2,
    cy: point.y + h / 2,
    size: Math.min(w, h),
  };
}

/**
 * Pure SVG shape description for the threat overlay. Uses only design tokens
 * (never raw colours) and shape-based markers (outline + corner, arrowheads,
 * dashed ring + circular ! badge).
 */
export function buildThreatOverlay(
  model: ThreatModel | null,
  view: OverlayView,
): SvgSpec[] {
  if (!model || !view || !(view.squareWidth > 0) || !(view.squareHeight > 0)) {
    return [];
  }
  const specs: SvgSpec[] = [];

  // Last-move squares: inset outline plus a corner bracket shape.
  for (const square of [model.lastMove.from, model.lastMove.to]) {
    const box = squareBox(view, square);
    const inset = Math.max(2, box.size * 0.055);
    const rx = Math.max(4, box.size * 0.14);
    const x = box.x + inset;
    const y = box.y + inset;
    const w = box.w - inset * 2;
    const h = box.h - inset * 2;
    const corner = box.size * 0.3;
    const path = `M ${x + corner} ${y} L ${x} ${y} L ${x} ${y + corner}`;
    specs.push({
      tag: "g",
      attrs: { "data-threat-last-move": square },
      children: [
        {
          tag: "rect",
          attrs: {
            x,
            y,
            width: w,
            height: h,
            rx,
            fill: "none",
            stroke: TOKEN_PAPER,
            "stroke-width": Math.max(4, box.size * 0.085),
          },
        },
        {
          tag: "rect",
          attrs: {
            x,
            y,
            width: w,
            height: h,
            rx,
            fill: "none",
            stroke: TOKEN_INK,
            "stroke-width": Math.max(2, box.size * 0.04),
          },
        },
        {
          tag: "path",
          attrs: {
            d: path,
            fill: "none",
            stroke: TOKEN_PAPER,
            "stroke-width": Math.max(4, box.size * 0.085),
            "stroke-linecap": "round",
            "stroke-linejoin": "round",
          },
        },
        {
          tag: "path",
          attrs: {
            d: path,
            fill: "none",
            stroke: TOKEN_INK,
            "stroke-width": Math.max(2, box.size * 0.04),
            "stroke-linecap": "round",
            "stroke-linejoin": "round",
          },
        },
      ],
    });
  }

  // Arrows from the moved piece to every attacked enemy piece.
  for (const arrow of model.arrows) {
    const from = squareBox(view, arrow.from);
    const to = squareBox(view, arrow.to);
    const dx = to.cx - from.cx;
    const dy = to.cy - from.cy;
    const length = Math.hypot(dx, dy);
    if (length < 1) continue;
    const ux = dx / length;
    const uy = dy / length;
    const size = Math.min(from.size, to.size);
    const startX = from.cx + ux * size * 0.3;
    const startY = from.cy + uy * size * 0.3;
    const tipX = to.cx - ux * size * 0.18;
    const tipY = to.cy - uy * size * 0.18;
    const head = Math.max(7, size * 0.3);
    const half = Math.max(4, size * 0.16);
    const baseX = tipX - ux * head;
    const baseY = tipY - uy * head;
    const px = -uy * half;
    const py = ux * half;
    const line = {
      x1: startX,
      y1: startY,
      x2: baseX,
      y2: baseY,
      "stroke-linecap": "round",
      fill: "none",
    };
    specs.push({
      tag: "g",
      attrs: { "data-threat-arrow": `${arrow.from}${arrow.to}` },
      children: [
        {
          tag: "line",
          attrs: {
            ...line,
            stroke: TOKEN_PAPER,
            "stroke-width": Math.max(5, size * 0.11),
          },
        },
        {
          tag: "line",
          attrs: {
            ...line,
            stroke: TOKEN_INK,
            "stroke-width": Math.max(2.5, size * 0.055),
          },
        },
        {
          tag: "polygon",
          attrs: {
            points: `${baseX + px},${baseY + py} ${tipX},${tipY} ${baseX - px},${baseY - py}`,
            fill: TOKEN_PAPER,
            stroke: TOKEN_PAPER,
            "stroke-width": Math.max(2, size * 0.05),
            "stroke-linejoin": "round",
          },
        },
        {
          tag: "polygon",
          attrs: {
            points: `${baseX + px},${baseY + py} ${tipX},${tipY} ${baseX - px},${baseY - py}`,
            fill: TOKEN_INK,
          },
        },
      ],
    });
  }

  // Unprotected attacked pieces: dashed ring plus circular ! badge.
  for (const target of model.unprotected) {
    const box = squareBox(view, target.square);
    const ringRadius = box.size * 0.37;
    const badgeRadius = box.size * 0.18;
    const badgeCx = box.cx + box.size * 0.32;
    const badgeCy = box.cy - box.size * 0.32;
    const dash = Math.max(4, box.size * 0.12);
    const gap = Math.max(3, box.size * 0.08);
    specs.push({
      tag: "g",
      attrs: {
        "data-threat-marker": "unprotected",
        "data-square": target.square,
      },
      children: [
        {
          tag: "circle",
          attrs: {
            cx: box.cx,
            cy: box.cy,
            r: ringRadius,
            fill: "none",
            stroke: TOKEN_PAPER,
            "stroke-width": Math.max(4.5, box.size * 0.09),
          },
        },
        {
          tag: "circle",
          attrs: {
            cx: box.cx,
            cy: box.cy,
            r: ringRadius,
            fill: "none",
            stroke: TOKEN_INK,
            "stroke-width": Math.max(2.2, box.size * 0.045),
            "stroke-dasharray": `${dash} ${gap}`,
          },
        },
        {
          tag: "circle",
          attrs: {
            cx: badgeCx,
            cy: badgeCy,
            r: badgeRadius,
            fill: TOKEN_BRICK,
            stroke: TOKEN_PAPER,
            "stroke-width": Math.max(3, box.size * 0.065),
          },
        },
        {
          tag: "circle",
          attrs: {
            cx: badgeCx,
            cy: badgeCy,
            r: badgeRadius,
            fill: TOKEN_BRICK,
            stroke: TOKEN_INK,
            "stroke-width": Math.max(1.5, box.size * 0.03),
          },
        },
        {
          tag: "text",
          attrs: {
            x: badgeCx,
            y: badgeCy,
            "text-anchor": "middle",
            "dominant-baseline": "central",
            fill: TOKEN_INK,
            "font-size": Math.max(14, box.size * 0.24),
            "font-weight": "700",
            "font-family": "system-ui, sans-serif",
          },
          text: "!",
        },
      ],
    });
  }

  return specs;
}

function createSvgElement(spec: SvgSpec): SVGElement {
  const element = document.createElementNS(SVG_NS, spec.tag);
  for (const [name, value] of Object.entries(spec.attrs)) {
    element.setAttribute(name, String(value));
  }
  if (spec.text) element.textContent = spec.text;
  for (const child of spec.children ?? []) {
    element.appendChild(createSvgElement(child));
  }
  return element;
}

export interface ThreatOverlayController {
  redraw(): void;
  destroy(): void;
}

/**
 * Attaches the lazy threat overlay group inside cm-chessboard's own SVG and
 * redraws it on model changes and board resizes without touching hint markers
 * or arrows.
 */
export function attachThreatOverlay(
  board: Chessboard,
  getModel: () => ThreatModel | null,
): ThreatOverlayController {
  const view = board.view;
  const svg = view?.svg;
  if (!view || !svg || typeof document === "undefined") {
    return { redraw() {}, destroy() {} };
  }
  const parent = view.markersTopLayer ?? svg;
  const group = document.createElementNS(SVG_NS, "g");
  group.setAttribute("data-threat-overlay", "true");
  group.setAttribute("aria-hidden", "true");
  group.setAttribute("pointer-events", "none");
  parent.insertBefore(group, parent.firstChild);

  let destroyed = false;
  let frame: number | null = null;
  let observer: ResizeObserver | null = null;

  const redraw = () => {
    if (destroyed) return;
    while (group.firstChild) group.removeChild(group.firstChild);
    const specs = buildThreatOverlay(getModel(), view);
    for (const spec of specs) group.appendChild(createSvgElement(spec));
  };

  const schedule = () => {
    if (destroyed) return;
    if (typeof requestAnimationFrame === "function") {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        redraw();
      });
    } else {
      redraw();
    }
  };

  if (typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver(schedule);
    observer.observe(board.context);
  }
  if (typeof window !== "undefined") {
    window.addEventListener("resize", schedule);
  }
  redraw();

  return {
    redraw,
    destroy() {
      destroyed = true;
      observer?.disconnect();
      if (typeof window !== "undefined") {
        window.removeEventListener("resize", schedule);
      }
      if (frame !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(frame);
        frame = null;
      }
      group.remove();
    },
  };
}

export function attachThreatOverlayFor(
  board: Chessboard,
  getThreat: () => ThreatOverlayInput,
): ThreatOverlayController {
  return attachThreatOverlay(board, () => threatModelFor(getThreat()));
}

export function ThreatBoard({ threat, ...boardProps }: ThreatBoardProps) {
  const model = useThreatModel(threat);
  const modelRef = useRef<ThreatModel | null>(model);
  modelRef.current = model;
  const controllerRef = useRef<ThreatOverlayController | null>(null);

  const overlayExtension = useCallback((board: Chessboard) => {
    const controller = attachThreatOverlay(board, () => modelRef.current);
    controllerRef.current = controller;
    return () => {
      if (controllerRef.current === controller) controllerRef.current = null;
      controller.destroy();
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.redraw();
  }, [model]);

  return <ChessBoard {...boardProps} overlayExtension={overlayExtension} />;
}

export function ThreatCaption({
  fen,
  lastMove,
  enabled,
  visible,
  className,
}: ThreatCaptionProps) {
  const model = useThreatModel({ fen, lastMove, enabled, visible });
  if (!model) return null;
  return (
    <div data-threat-caption="" className={className}>
      <StatusLine>{model.caption}</StatusLine>
    </div>
  );
}

import { ChevronLeftIcon } from "./Icons";
import { IconButton } from "./ui";

export interface ReviewMeterPoint {
  /** White's win percentage (0..100); null when no eval is stored. */
  winPctWhite: number | null;
}

export interface ReviewMeterProps {
  /** Steps 0..N (start + after each move); missing eval = null. */
  points: ReviewMeterPoint[];
  step: number;
  onSeek: (step: number) => void;
  valueText: (step: number) => string;
  /** Ascending key-moment plies (accent ticks). */
  keyPlies: number[];
  /** Subset of keyPlies drawn in danger colour (blunder / missed). */
  dangerPlies?: number[];
  keyCount: string;
  onPrevMistake: () => void;
  prevDisabled: boolean;
}

export interface MeterKeyEvent {
  key: string;
  preventDefault(): void;
}

/** Handles graph slider keys; returns true when the key was consumed. */
export function handleReviewMeterKey(
  event: MeterKeyEvent,
  step: number,
  maxStep: number,
  onSeek: (step: number) => void,
): boolean {
  let target: number | null = null;
  if (event.key === "ArrowLeft") target = Math.max(0, step - 1);
  else if (event.key === "ArrowRight") target = Math.min(maxStep, step + 1);
  else if (event.key === "Home") target = 0;
  else if (event.key === "End") target = maxStep;
  if (target === null) return false;
  event.preventDefault();
  onSeek(target);
  return true;
}

/** Maps a pointer x position inside the graph to the nearest step. */
export function meterStepFromClientX(
  clientX: number,
  left: number,
  width: number,
  maxStep: number,
): number {
  if (width <= 0 || maxStep <= 0) return 0;
  const ratio = (clientX - left) / width;
  return Math.max(0, Math.min(maxStep, Math.round(ratio * maxStep)));
}

function clampPercent(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, value));
}

function xFor(index: number, count: number): number {
  return count <= 1 ? 0 : (index / (count - 1)) * 100;
}

function yFor(winPct: number): number {
  return 30 - (winPct / 100) * 30;
}

export function ReviewMeter({
  points,
  step,
  onSeek,
  valueText,
  keyPlies,
  dangerPlies = [],
  keyCount,
  onPrevMistake,
  prevDisabled,
}: ReviewMeterProps) {
  const maxStep = Math.max(0, points.length - 1);
  const current = Math.max(0, Math.min(maxStep, step));
  const whiteShare = clampPercent(points[current]?.winPctWhite) ?? 50;
  const cursorX = xFor(current, points.length);

  const runs: Array<Array<{ index: number; value: number }>> = [];
  let run: Array<{ index: number; value: number }> = [];
  points.forEach((point, index) => {
    const value = clampPercent(point.winPctWhite);
    if (value === null) {
      if (run.length > 0) runs.push(run);
      run = [];
    } else {
      run.push({ index, value });
    }
  });
  if (run.length > 0) runs.push(run);

  const danger = new Set(dangerPlies);
  const ticks = keyPlies
    .filter((ply) => ply >= 0 && ply <= maxStep)
    .map((ply) => ({
      ply,
      x: xFor(ply, points.length),
      stroke: danger.has(ply) ? "var(--color-brick)" : "var(--color-amber)",
    }));

  return (
    <div className="flex h-11 w-full items-stretch gap-3">
      <div
        role="slider"
        tabIndex={0}
        aria-label="Evaluation graph — jump to move"
        aria-valuemin={0}
        aria-valuemax={maxStep}
        aria-valuenow={current}
        aria-valuetext={valueText(current)}
        className="relative flex h-11 min-w-0 flex-1 cursor-pointer touch-none select-none flex-col justify-center gap-1"
        onKeyDown={(event) => {
          handleReviewMeterKey(event, current, maxStep, onSeek);
        }}
        onPointerDown={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          onSeek(meterStepFromClientX(event.clientX, rect.left, rect.width, maxStep));
        }}
        onPointerMove={(event) => {
          if (event.buttons !== 1) return;
          const rect = event.currentTarget.getBoundingClientRect();
          onSeek(meterStepFromClientX(event.clientX, rect.left, rect.width, maxStep));
        }}
      >
        <div className="h-1.5 overflow-hidden rounded-full bg-ink" aria-hidden="true">
          <div className="h-full bg-sage" style={{ width: `${whiteShare}%` }} />
        </div>
        <svg
          viewBox="0 0 100 30"
          preserveAspectRatio="none"
          className="h-7 w-full"
          aria-hidden="true"
        >
          <line
            x1="0"
            y1="15"
            x2="100"
            y2="15"
            stroke="var(--color-paper-deep)"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
          {runs.map((segment) =>
            segment.length > 1 ? (
              <g key={`seg-${segment[0].index}`}>
                <polygon
                  points={[
                    `${xFor(segment[0].index, points.length).toFixed(1)},15`,
                    ...segment.map(
                      (point) =>
                        `${xFor(point.index, points.length).toFixed(1)},${yFor(point.value).toFixed(1)}`,
                    ),
                    `${xFor(segment[segment.length - 1].index, points.length).toFixed(1)},15`,
                  ].join(" ")}
                  fill="var(--color-sage-deep)"
                  fillOpacity="0.18"
                />
                <polyline
                  points={segment
                    .map(
                      (point) =>
                        `${xFor(point.index, points.length).toFixed(1)},${yFor(point.value).toFixed(1)}`,
                    )
                    .join(" ")}
                  fill="none"
                  stroke="var(--color-sage-deep)"
                  strokeWidth="1.5"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            ) : (
              <circle
                key={`pt-${segment[0].index}`}
                cx={xFor(segment[0].index, points.length).toFixed(1)}
                cy={yFor(segment[0].value).toFixed(1)}
                r="1.5"
                fill="var(--color-sage-deep)"
              />
            ),
          )}
          {ticks.map((tick) => (
            <line
              key={`tick-${tick.ply}`}
              x1={tick.x.toFixed(1)}
              y1="0"
              x2={tick.x.toFixed(1)}
              y2="30"
              stroke={tick.stroke}
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <line
            x1={cursorX.toFixed(1)}
            y1="0"
            x2={cursorX.toFixed(1)}
            y2="30"
            stroke="var(--color-amber)"
            strokeWidth="1.5"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>
      <IconButton
        aria-label="Previous mistake"
        variant="secondary"
        disabled={prevDisabled}
        onClick={onPrevMistake}
      >
        <ChevronLeftIcon className="h-5 w-5" />
      </IconButton>
      <span className="shrink-0 self-center text-body font-semibold tabular-nums text-ink">
        {keyCount}
      </span>
    </div>
  );
}

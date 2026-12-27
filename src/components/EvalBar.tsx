import { useEffect, useState } from "react";
import { analyse, scoreToBarFraction } from "../lib/engineSession";

/** Plain-words label for White's share of the bar (0 = Black winning, 1 = White winning). */
export function evalBarLabel(fraction: number): string {
  if (fraction >= 0.9) return "White is winning";
  if (fraction >= 0.6) return "White is ahead";
  if (fraction <= 0.1) return "Black is winning";
  if (fraction <= 0.4) return "Black is ahead";
  return "About even";
}

export interface EvalBarProps {
  /** White's share, 0..1. `null` while the position is still being checked. */
  fraction: number | null;
}

/** A thin bar: light part is White's share, dark part is Black's. No numbers or engine wording. */
export function EvalBar({ fraction }: EvalBarProps) {
  const shown = fraction ?? 0.5;
  const label = fraction === null ? "Checking who is ahead" : evalBarLabel(shown);
  const percent = Math.round(shown * 100);
  return (
    <div data-eval-bar={fraction === null ? "loading" : "ready"} className="mt-1">
      <p className="text-sm leading-snug text-ink-soft">{label}</p>
      <div
        role="img"
        aria-label={label}
        className="mt-0.5 flex h-2.5 w-full overflow-hidden rounded-full border border-paper-deep bg-ink"
      >
        <div
          data-eval-white
          className="h-full bg-card motion-safe:transition-[width] motion-safe:duration-200"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

/** Checks the position with the on-device engine, then shows the bar. Shows nothing if the engine is unavailable. */
export function EvalBarLive({ fen }: { fen: string }) {
  const [fraction, setFraction] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setFraction(null);
    setFailed(false);
    analyse(fen, { movetimeMs: 400, signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setFraction(scoreToBarFraction(result.score));
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [fen]);

  if (failed) return null;
  return <EvalBar fraction={fraction} />;
}

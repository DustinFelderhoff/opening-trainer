import { useEffect, useRef, useState } from "react";
import {
  formatScore,
  scoreToBarFraction,
  type EngineScore,
} from "../lib/engineSession";
import { EVAL_MOVE_MS } from "../lib/playOnPrefs";

export type EvalBarOrientation = "white" | "black";

/** Debounce before asking the engine for a new position's evaluation. */
export const EVAL_DEBOUNCE_MS = 120;
const EVAL_CACHE_LIMIT = 200;

/** Plain-language label for the bar (White's point of view score). */
export function evalBarAriaLabel(score: EngineScore): string {
  if (score.type === "mate") {
    const moves = Number.isFinite(score.value) ? Math.abs(Math.trunc(score.value)) : 0;
    if (moves === 0) return "Evaluation: equal";
    return score.value > 0
      ? `White has mate in ${moves}`
      : `Black has mate in ${moves}`;
  }
  const text = formatScore(score);
  if (text === "0.0") return "Evaluation: equal";
  if (text.startsWith("-")) return `Evaluation: Black +${text.slice(1)}`;
  return `Evaluation: White ${text}`;
}

/** White's share of the bar as a rounded whole percentage (0..100). */
export function evalBarWhitePct(score: EngineScore): number {
  const fraction = scoreToBarFraction(score);
  return Math.max(0, Math.min(100, Math.round(fraction * 100)));
}

export interface EvalBarProps {
  /** Normalized score from White's point of view. */
  score: EngineScore;
  orientation: EvalBarOrientation;
  className?: string;
}

/**
 * Presentational evaluation bar. The reserved slot keeps the bar's height
 * constant; the white share starts on the left for White's orientation and on
 * the right for Black's.
 */
export function EvalBar({ score, orientation, className }: EvalBarProps) {
  const whitePct = evalBarWhitePct(score);
  const label = evalBarAriaLabel(score);
  const reversed = orientation === "black";
  return (
    <div
      data-eval-bar="ready"
      data-eval-white-pct={String(whitePct)}
      role="img"
      aria-label={label}
      className={`flex w-full items-center ${className ?? ""}`.trim()}
      style={{ height: "var(--board-bar-slot-h, 12px)" }}
    >
      <div
        aria-hidden="true"
        className={`relative flex w-full overflow-hidden rounded-full border border-ink-soft bg-paper-deep ${
          reversed ? "flex-row-reverse" : "flex-row"
        }`}
        style={{ height: "var(--eval-bar-h, 8px)" }}
      >
        <div
          data-eval-white
          className="h-full bg-ink motion-safe:transition-[width] motion-safe:duration-200"
          style={{ width: `${whitePct}%` }}
        />
        <div
          data-eval-black
          className="h-full min-w-0 flex-1 bg-card"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-amber-text"
        />
      </div>
    </div>
  );
}

function EvalBarReservedSlot({ className }: { className?: string }) {
  return (
    <div
      data-eval-bar="empty"
      aria-hidden="true"
      className={`flex w-full items-center ${className ?? ""}`.trim()}
      style={{ height: "var(--board-bar-slot-h, 12px)" }}
    />
  );
}

export interface EvalEngine {
  analyse(
    fen: string,
    options: { movetimeMs: number; signal?: AbortSignal },
  ): Promise<{ score: EngineScore }>;
  dispose(): void;
}

export type EvalBarStatus = "idle" | "loading" | "ready" | "failed";

export interface EvalBarSnapshot {
  status: EvalBarStatus;
  score: EngineScore | null;
}

export interface EvalBarInput {
  fen: string;
  active: boolean;
  enabled: boolean;
}

export interface EvalBarControllerOptions {
  loadEngine?: () => Promise<EvalEngine>;
  debounceMs?: number;
  movetimeMs?: number;
  cache?: Map<string, EngineScore>;
}

const defaultEvalCache = new Map<string, EngineScore>();

/** Test seam: forget cached FEN evaluations. */
export function clearEvalScoreCache(): void {
  defaultEvalCache.clear();
}

function isEngineScore(value: unknown): value is EngineScore {
  if (!value || typeof value !== "object") return false;
  const score = value as { type?: unknown; value?: unknown };
  return (
    (score.type === "cp" || score.type === "mate") &&
    typeof score.value === "number" &&
    Number.isFinite(score.value)
  );
}

function sameScore(a: EngineScore | null, b: EngineScore | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.type === b.type && a.value === b.value;
}

/**
 * Pure lifecycle controller behind `EvalBarLive`: debounces FEN changes,
 * caches scores per FEN, runs one search at a time (latest FEN wins), disposes
 * the engine when inactive/hidden/unmounted, and turns every failure into a
 * silent empty state.
 */
export class EvalBarController {
  private readonly loadEngine: () => Promise<EvalEngine>;
  private readonly debounceMs: number;
  private readonly movetimeMs: number;
  private readonly cache: Map<string, EngineScore>;
  private input: EvalBarInput = { fen: "", active: false, enabled: false };
  private hidden = false;
  private disposed = false;
  private generation = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private abort: AbortController | null = null;
  private engine: EvalEngine | null = null;
  private enginePromise: Promise<EvalEngine> | null = null;
  private snapshot: EvalBarSnapshot = { status: "idle", score: null };
  private readonly listeners = new Set<(snapshot: EvalBarSnapshot) => void>();

  constructor(options: EvalBarControllerOptions = {}) {
    this.loadEngine =
      options.loadEngine ??
      ((): Promise<EvalEngine> => import("../lib/engineSession"));
    this.debounceMs = options.debounceMs ?? EVAL_DEBOUNCE_MS;
    this.movetimeMs = options.movetimeMs ?? EVAL_MOVE_MS;
    this.cache = options.cache ?? defaultEvalCache;
  }

  getSnapshot(): EvalBarSnapshot {
    return this.snapshot;
  }

  subscribe(listener: (snapshot: EvalBarSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setInput(next: EvalBarInput): void {
    if (this.disposed) return;
    const prev = this.input;
    if (
      prev.fen === next.fen &&
      prev.active === next.active &&
      prev.enabled === next.enabled
    ) {
      return;
    }
    this.input = { fen: next.fen, active: next.active, enabled: next.enabled };
    // A hidden or inactive bar only needs to remember its latest input.
    if (!next.active || !next.enabled || this.hidden) {
      this.cancelPending();
      this.disposeEngine();
      this.publish({ status: "idle", score: null });
      return;
    }
    this.restart();
  }

  setHidden(hidden: boolean): void {
    if (this.disposed || this.hidden === hidden) return;
    this.hidden = hidden;
    if (hidden) {
      this.cancelPending();
      this.disposeEngine();
      this.publish({ status: "idle", score: null });
    } else if (this.input.active && this.input.enabled && this.input.fen) {
      this.restart();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelPending();
    this.disposeEngine();
    this.listeners.clear();
  }

  private restart(): void {
    this.cancelPending();
    const { fen, active, enabled } = this.input;
    if (!active || !enabled || this.hidden || !fen) {
      this.disposeEngine();
      this.publish({ status: "idle", score: null });
      return;
    }
    const cached = this.cache.get(fen);
    if (cached) {
      this.publish({ status: "ready", score: cached });
      return;
    }
    this.publish({ status: "loading", score: null });
    const generation = this.generation;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.run(generation, fen);
    }, this.debounceMs);
  }

  private cancelPending(): void {
    this.generation += 1;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const abort = this.abort;
    this.abort = null;
    if (abort) {
      try {
        abort.abort();
      } catch {
        // ignore
      }
    }
  }

  private ensureEngine(): Promise<EvalEngine> {
    if (this.engine) return Promise.resolve(this.engine);
    if (!this.enginePromise) {
      const promise = this.loadEngine().then((engine) => {
        if (this.disposed) {
          try {
            engine.dispose();
          } catch {
            // ignore
          }
          throw new Error("Engine disposed.");
        }
        this.engine = engine;
        return engine;
      });
      const clear = () => {
        if (this.enginePromise === promise) this.enginePromise = null;
      };
      promise.then(clear, clear);
      this.enginePromise = promise;
    }
    return this.enginePromise;
  }

  private disposeEngine(): void {
    const engine = this.engine;
    this.engine = null;
    this.enginePromise = null;
    if (engine) {
      try {
        engine.dispose();
      } catch {
        // ignore
      }
    }
  }

  private async run(generation: number, fen: string): Promise<void> {
    const abort = new AbortController();
    this.abort = abort;
    try {
      const engine = await this.ensureEngine();
      if (generation !== this.generation || abort.signal.aborted || this.disposed) {
        if (
          this.disposed ||
          !this.input.active ||
          !this.input.enabled ||
          this.hidden
        ) {
          this.disposeEngine();
        }
        return;
      }
      const result = await engine.analyse(fen, {
        movetimeMs: this.movetimeMs,
        signal: abort.signal,
      });
      if (generation !== this.generation || abort.signal.aborted || this.disposed) {
        return;
      }
      if (!result || !isEngineScore(result.score)) {
        throw new Error("Invalid engine score.");
      }
      this.remember(fen, result.score);
      if (this.abort === abort) this.abort = null;
      this.publish({ status: "ready", score: result.score });
    } catch {
      if (generation !== this.generation || abort.signal.aborted || this.disposed) {
        return;
      }
      if (this.abort === abort) this.abort = null;
      this.disposeEngine();
      this.publish({ status: "failed", score: null });
    }
  }

  private remember(fen: string, score: EngineScore): void {
    if (this.cache.has(fen)) this.cache.delete(fen);
    this.cache.set(fen, score);
    while (this.cache.size > EVAL_CACHE_LIMIT) {
      const oldest = this.cache.keys().next().value;
      if (typeof oldest !== "string") break;
      this.cache.delete(oldest);
    }
  }

  private publish(next: EvalBarSnapshot): void {
    if (
      this.snapshot.status === next.status &&
      sameScore(this.snapshot.score, next.score)
    ) {
      return;
    }
    this.snapshot = next;
    for (const listener of [...this.listeners]) {
      try {
        listener(next);
      } catch {
        // A broken listener never breaks the bar.
      }
    }
  }
}

export interface EvalBarLiveProps {
  fen: string;
  orientation?: EvalBarOrientation;
  active?: boolean;
  enabled?: boolean;
  className?: string;
}

/**
 * Live evaluation bar: only analyses while `enabled && active` and the page is
 * visible, debounces 120 ms, searches 300 ms, caches per FEN and silently
 * shows the empty reserved slot when the engine is unavailable.
 */
export function EvalBarLive({
  fen,
  orientation = "white",
  active = true,
  enabled = true,
  className,
}: EvalBarLiveProps) {
  const controllerRef = useRef<EvalBarController | null>(null);
  const inputRef = useRef<EvalBarInput>({
    fen,
    active: Boolean(active),
    enabled: Boolean(enabled),
  });
  inputRef.current = { fen, active: Boolean(active), enabled: Boolean(enabled) };
  const [snapshot, setSnapshot] = useState<EvalBarSnapshot>({
    status: "idle",
    score: null,
  });

  useEffect(() => {
    const controller = new EvalBarController();
    controllerRef.current = controller;
    const unsubscribe = controller.subscribe(setSnapshot);
    const onVisibility = () => {
      controller.setHidden(document.visibilityState === "hidden");
    };
    controller.setHidden(document.visibilityState === "hidden");
    controller.setInput(inputRef.current);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      unsubscribe();
      controller.dispose();
      if (controllerRef.current === controller) controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.setInput({
      fen,
      active: Boolean(active),
      enabled: Boolean(enabled),
    });
  }, [fen, active, enabled]);

  if (!enabled || !active) {
    return <EvalBarReservedSlot className={className} />;
  }
  if (snapshot.status === "ready" && snapshot.score) {
    return (
      <EvalBar
        score={snapshot.score}
        orientation={orientation}
        className={className}
      />
    );
  }
  return <EvalBarReservedSlot className={className} />;
}

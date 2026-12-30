import { todayISO } from "../srs";
import {
  makeEvent,
  POSITION_ATTEMPT,
  PUZZLE_ATTEMPT,
  type ActivityEvent,
  type PositionAttemptData,
  type PuzzleAttemptData,
} from "./model";
import { pruneEvents, recordEvents } from "./store";

/**
 * Best-effort recording. Nothing here may block, throw into, or slow the board: failures are
 * swallowed (events stay buffered for one more try on page hide, up to MAX_BUFFER).
 */
const MAX_BUFFER = 50;
let buffer: ActivityEvent[] = [];
let flushing: Promise<void> | null = null;
let prunedThisSession = false;
let listening = false;
const flushListeners = new Set<() => void>();

export function pendingEventCount(): number {
  return buffer.length;
}

/** Called after a batch of activity events has been stored (not on failures). */
export function onActivityFlushed(listener: () => void): () => void {
  flushListeners.add(listener);
  return () => {
    flushListeners.delete(listener);
  };
}

export function resetRecorderForTests(): void {
  buffer = [];
  flushing = null;
  prunedThisSession = false;
  flushListeners.clear();
}

function listenForPageHide(): void {
  if (listening || typeof document === "undefined") return;
  listening = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void flushActivity();
  });
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", () => void flushActivity());
  }
}

export async function flushActivity(): Promise<void> {
  if (flushing) return flushing;
  if (buffer.length === 0) return;
  const batch = buffer;
  buffer = [];
  const today = todayISO();
  flushing = (async () => {
    try {
      await recordEvents(batch, today);
      if (!prunedThisSession) {
        prunedThisSession = true;
        await pruneEvents(today);
      }
      for (const listener of [...flushListeners]) {
        try {
          listener();
        } catch {
          // A listener must never affect training or recording.
        }
      }
    } catch {
      // Keep the newest events for one more try; never surface an error to the board.
      buffer = [...batch, ...buffer].slice(-MAX_BUFFER);
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

/** One finished position: a pass, a miss (with the wrong move) or a hint. */
export function recordPositionAttempt(subject: string, data: PositionAttemptData): void {
  record(POSITION_ATTEMPT, subject, data as unknown as Record<string, unknown>);
}

/** One finished puzzle (solved or not, first try or not). */
export function recordPuzzleAttempt(puzzleId: string, data: PuzzleAttemptData): void {
  record(PUZZLE_ATTEMPT, puzzleId, data as unknown as Record<string, unknown>);
}

function record(kind: string, subject: string, data: Record<string, unknown>): void {
  try {
    const event = makeEvent(kind, subject, data, todayISO());
    if (!event) return;
    buffer.push(event);
    if (buffer.length > MAX_BUFFER) buffer = buffer.slice(-MAX_BUFFER);
    listenForPageHide();
    void flushActivity();
  } catch {
    // Recording must never affect training.
  }
}

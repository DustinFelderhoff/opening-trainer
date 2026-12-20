import { useEffect, useRef, useState } from "react";
import { ChessBoard } from "../components/ChessBoard";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PlayIcon,
} from "../components/Icons";
import { sideToMoveName } from "../lib/chessText";
import { fenAfterMoves, moveColorAt } from "../lib/drill";
import { formatMoveLabel, formatMoveSequence } from "../lib/moveText";
import type { OpeningLine } from "../lib/types";

interface LearnScreenProps {
  line: OpeningLine;
  onExit: () => void;
  onDrill: () => void;
  onLearned: (lineId: string) => void;
}

interface MoveCell {
  index: number;
  san: string;
  isUserMove: boolean;
}

interface MoveRow {
  number: number;
  white: MoveCell | null;
  black: MoveCell | null;
}

function buildRows(line: OpeningLine): MoveRow[] {
  const rows: MoveRow[] = [];
  for (let index = 0; index < line.moves.length; index += 2) {
    const white: MoveCell = {
      index,
      san: line.moves[index],
      isUserMove: moveColorAt(index) === line.color,
    };
    const blackIndex = index + 1;
    const black: MoveCell | null =
      blackIndex < line.moves.length
        ? {
            index: blackIndex,
            san: line.moves[blackIndex],
            isUserMove: moveColorAt(blackIndex) === line.color,
          }
        : null;
    rows.push({ number: index / 2 + 1, white, black });
  }
  return rows;
}

export function LearnScreen({ line, onExit, onDrill, onLearned }: LearnScreenProps) {
  const total = line.moves.length;
  const [step, setStep] = useState(0);
  const notifiedRef = useRef(false);
  const final = step >= total;

  useEffect(() => {
    if (final && !notifiedRef.current) {
      notifiedRef.current = true;
      onLearned(line.id);
    }
  }, [final, line.id, onLearned]);

  const rows = buildRows(line);
  const fen = fenAfterMoves(line.moves, step);
  const lastMoveLabel =
    step > 0 ? formatMoveLabel(step - 1, line.moves[step - 1]) : null;
  const nextMoveLabel = !final ? formatMoveLabel(step, line.moves[step]) : null;

  const statusMessage =
    step === 0
      ? "Starting position. Step through the line at your own pace."
      : final
        ? "That's the full line. Ready to try it from memory?"
        : `Just played ${lastMoveLabel}.`;

  const sideToMove = sideToMoveName(fen);
  const playedMoves =
    step > 0 ? formatMoveSequence(line.moves.slice(0, step)) : "none";
  const boardLabel = `Chessboard for ${line.name}. ${sideToMove} to move. ${
    lastMoveLabel ? `Last move ${lastMoveLabel}.` : "Starting position."
  }`;
  const boardDescription = `Learn mode. You play ${
    line.color === "white" ? "White" : "Black"
  }. Side to move: ${sideToMove}. Step ${step} of ${total}. Moves played: ${playedMoves}.`;

  return (
    <div className="space-y-4">
      <header>
        <button
          type="button"
          onClick={onExit}
          className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-xl px-2 pr-3 text-sm font-semibold text-ink-soft hover:text-ink"
        >
          <ChevronLeftIcon className="h-5 w-5" />
          Openings
        </button>
        <p className="mt-2 text-sm font-bold uppercase tracking-[0.18em] text-amber">
          Learn · {line.color === "white" ? "You play White" : "You play Black"}
        </p>
        <h1 className="mt-1 font-display text-2xl font-semibold leading-tight text-ink">
          {line.name}
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-soft">
          <span className="rounded-lg bg-sand px-2 py-1 font-bold tracking-wide text-ink-soft">
            {line.eco}
          </span>
          <span>{total} plies</span>
          <span aria-hidden="true">·</span>
          <span>
            Step {step} of {total}
          </span>
        </div>
      </header>

      <div className="-mx-4">
        <ChessBoard
          fen={fen}
          orientation={line.color}
          animatePosition
          ariaLabel={boardLabel}
          ariaDescription={boardDescription}
        />
      </div>

      <div
        className="rounded-2xl border border-paper-deep bg-card p-4 text-sm leading-relaxed text-ink-soft"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <div className="flex items-start gap-2.5">
          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-amber" aria-hidden="true" />
          <p>{statusMessage}</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={step === 0}
          onClick={() => setStep((current) => Math.max(0, current - 1))}
          className="flex min-h-13 items-center justify-center gap-1.5 rounded-2xl border border-paper-deep bg-card px-4 text-sm font-semibold text-ink transition-colors hover:bg-paper disabled:cursor-not-allowed disabled:opacity-45"
        >
          <ChevronLeftIcon className="h-5 w-5" />
          Back
        </button>
        <button
          type="button"
          disabled={final}
          onClick={() => setStep((current) => Math.min(total, current + 1))}
          className="flex min-h-13 items-center justify-center gap-1.5 rounded-2xl bg-pine px-4 text-sm font-semibold text-white transition-colors hover:bg-pine-light disabled:cursor-not-allowed disabled:opacity-45"
        >
          {nextMoveLabel ? `Next: ${nextMoveLabel}` : "Next"}
          <ChevronRightIcon className="h-5 w-5 shrink-0" />
        </button>
      </div>

      {final && (
        <button
          type="button"
          onClick={onDrill}
          className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-amber px-5 text-base font-semibold text-white shadow-sm transition-colors hover:bg-amber/90"
        >
          <PlayIcon className="h-5 w-5" />
          Drill this line
        </button>
      )}

      <section className="rounded-3xl border border-paper-deep bg-card p-4 shadow-sm">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-display text-lg font-semibold text-ink">Move list</h2>
          <p className="text-sm text-ink-soft">
            <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-amber align-middle" />
            your moves
          </p>
        </div>
        <p className="mt-1 text-sm text-ink-soft">
          Tap any move to jump to that position.
        </p>
        <div className="mt-3 rounded-2xl border border-paper-deep bg-paper/60">
          <ol className="divide-y divide-paper-deep/70">
            {rows.map((row) => (
              <li
                key={row.number}
                className="grid grid-cols-[2.25rem_1fr_1fr] items-center gap-1 px-2.5 py-1"
              >
                <span className="text-sm font-semibold tabular-nums text-ink-soft">
                  {row.number}.
                </span>
                {[row.white, row.black].map((cell, column) =>
                  cell ? (
                    <button
                      key={cell.index}
                      type="button"
                      onClick={() => setStep(cell.index + 1)}
                      aria-label={`Jump to move ${formatMoveLabel(cell.index, cell.san)}`}
                      className={`flex min-h-11 items-center rounded-lg px-2 text-left text-sm font-semibold tabular-nums transition-colors ${
                        cell.index === step - 1
                          ? "bg-amber-soft text-ink ring-1 ring-amber/50"
                          : cell.index < step
                            ? cell.isUserMove
                              ? "text-pine"
                              : "text-ink"
                            : "text-ink-soft hover:bg-card hover:text-ink"
                      }`}
                    >
                      {cell.san}
                      {cell.isUserMove && (
                        <span
                          className="ml-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  ) : (
                    <span key={`empty-${column}`} aria-hidden="true" />
                  ),
                )}
              </li>
            ))}
          </ol>
        </div>
      </section>
    </div>
  );
}

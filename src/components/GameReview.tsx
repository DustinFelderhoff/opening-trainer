import { useEffect, useMemo, useRef, useState } from "react";
import { ChessBoard, type BoardArrow } from "./ChessBoard";
import { Button, PlayerHeader } from "./ui";
import type {
  CoachEvalWhite,
  CoachGame,
  CoachGameReview,
  CoachGameReviewMove,
  CoachMoveClassification,
} from "../lib/coachPack";
import {
  classificationLabel,
  classificationMark,
  computeAccuracy,
  formatEvalText,
  replaySanPrefix,
} from "../lib/gameReviewFormat";

const EMPTY: CoachGameReviewMove[] = [];

function label(result: string): string {
  return result === "win" ? "Win" : result === "loss" ? "Loss" : "Draw";
}

function badgeClass(c: CoachMoveClassification): string {
  return c === "blunder"
    ? "border-brick/40 bg-brick-soft text-brick"
    : c === "mistake"
      ? "border-amber/40 bg-amber-soft text-amber"
      : c === "inaccuracy"
        ? "border-amber/25 bg-amber-soft/60 text-amber-soft"
        : "border-paper-deep bg-paper text-ink-soft";
}

function accuracyText(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? `${value.toFixed(1)}%` : "—";
}

function prefixAccuracy(review: CoachGameReview, played: CoachGameReviewMove[]) {
  if (played.length === review.moves.length) return review.accuracy;
  const user: number[] = [];
  const opponent: number[] = [];
  let previous: CoachEvalWhite | null = review.startEval ?? null;
  for (const move of played) {
    const after: CoachEvalWhite | null = move.evalAfter ?? null;
    if (previous && after) (move.byUser ? user : opponent).push(move.winPctLoss);
    previous = after;
  }
  return { user: computeAccuracy(user), opponent: computeAccuracy(opponent) };
}

export function GameReview({ game, onExit }: { game: CoachGame; onExit: () => void }) {
  const review = game.review ?? null;
  const storedMoves = review?.moves ?? EMPTY;
  const [index, setIndex] = useState(-1);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => setIndex(-1), [game.id]);

  const replay = useMemo(() => replaySanPrefix(storedMoves), [storedMoves]);

  const moves = replay.moves;
  const last = moves.length - 1;
  const current = Math.max(-1, Math.min(last, index));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setIndex((v) => Math.max(-1, Math.min(last, v) - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setIndex((v) => Math.min(last, Math.min(last, v) + 1));
      } else if (e.key === "Home") {
        e.preventDefault();
        setIndex(-1);
        if (listRef.current) listRef.current.scrollTop = 0;
      } else if (e.key === "End") {
        e.preventDefault();
        setIndex(last);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [last]);

  useEffect(() => {
    const box = listRef.current;
    if (!box) return;
    if (current < 0) {
      box.scrollTop = 0;
      return;
    }
    const active = box.querySelector<HTMLElement>('[aria-current="true"]');
    if (!active) return;
    const top = active.offsetTop;
    const bottom = top + active.offsetHeight;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
  }, [current]);

  const move = current >= 0 ? moves[current] ?? null : null;
  const evalNow = move ? move.evalAfter : review?.startEval ?? null;
  const evalKnown = evalNow !== null && evalNow !== undefined;
  const winPct = Math.max(
    0,
    Math.min(100, move ? move.winPctWhiteAfter : review?.startWinPctWhite ?? 50),
  );
  const evalText = formatEvalText(evalNow);
  const points = useMemo(() => {
    const values = [review?.startWinPctWhite ?? 50, ...moves.map((m) => m.winPctWhiteAfter)];
    return values
      .map((v, i) => {
        const x = values.length <= 1 ? 0 : (i / (values.length - 1)) * 100;
        return `${x.toFixed(1)},${(30 - (Math.max(0, Math.min(100, v)) / 100) * 30).toFixed(1)}`;
      })
      .join(" ");
  }, [review, moves]);
  const markerX = moves.length ? ((current + 1) / moves.length) * 100 : 0;

  if (!review) {
    return (
      <div className="player-screen">
        <PlayerHeader
          layout="compact"
          back={{ label: "Back", onClick: onExit }}
          title="Game review"
        />
        <p className="rounded-panel border border-paper-deep bg-card p-4 text-sm text-ink-soft">
          No review data is stored for this game. Run Get latest games to enable reviews.
        </p>
      </div>
    );
  }

  if (moves.length === 0) {
    return (
      <div className="player-screen">
        <PlayerHeader
          layout="compact"
          back={{ label: "Back", onClick: onExit }}
          title="Game review"
        />
        <p
          role="status"
          className="rounded-panel border border-paper-deep bg-card p-4 text-sm text-ink-soft"
        >
          Moves unavailable — this game&apos;s stored moves could not be replayed.
        </p>
      </div>
    );
  }

  const fen = replay.fens[Math.min(current + 1, replay.fens.length - 1)] ?? replay.fens[0];
  const arrows: BoardArrow[] =
    move && move.classification !== "ok" && move.bestMoveUci && move.bestMoveUci.length >= 4
      ? [{ from: move.bestMoveUci.slice(0, 2), to: move.bestMoveUci.slice(2, 4), kind: "warning" }]
      : [];
  const moveText = move
    ? `${Math.floor((move.ply + 1) / 2)}${move.ply % 2 === 1 ? "." : "..."} ${move.san}`
    : "Start position";
  const opening = game.opening.ecoName ?? game.opening.ecoCode ?? "Opening";
  const evalStatus = evalKnown ? `Evaluation ${evalText}.` : "Evaluation unavailable.";
  const status = move
    ? `${moveText}, ${move.byUser ? "your move" : "opponent move"}, ${classificationLabel(move.classification)}. ${evalStatus}`
    : `Start position. ${evalStatus}`;
  const accuracy = prefixAccuracy(review, moves);
  const counts = { inaccuracy: 0, mistake: 0, blunder: 0 };
  for (const entry of moves) {
    if (entry.byUser && entry.classification !== "ok") counts[entry.classification] += 1;
  }
  const nav = [
    ["First move", "|◀", -1, current <= -1],
    ["Previous move", "◀", current - 1, current <= -1],
    ["Next move", "▶", current + 1, current >= last],
    ["Last move", "▶|", last, current >= last],
  ] as const;

  return (
    <div className="player-screen">
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {status}
      </p>
      <PlayerHeader
        layout="compact"
        back={{ label: "Back", onClick: onExit }}
        title="Game review"
        meta={`vs ${game.opponent.username}${game.opponent.rating ? ` (${game.opponent.rating})` : ""} · ${label(game.result)}`}
      />

      <div className="puzzle-board-area -mx-4">
        <ChessBoard
          fen={fen}
          orientation={game.userColor}
          arrows={arrows}
          animatePosition
          ariaLabel={`Game review board, you played ${game.userColor}, ${moveText}.`}
          ariaDescription={`Game review. ${status}`}
        />
      </div>

      <div className="flex shrink-0 flex-col gap-0.5">
        <div
          ref={listRef}
          id="game-review-moves"
          className="review-moves relative rounded-xl bg-card ring-1 ring-paper-deep"
          role="list"
          aria-label="Moves"
        >
          {moves.map((entry, i) => {
            const active = current === i;
            const mark = classificationMark(entry.classification);
            return (
              <button
                key={i}
                type="button"
                role="listitem"
                onClick={() => {
                  setIndex(i);
                }}
                aria-current={active ? "true" : undefined}
                aria-label={`Move ${entry.ply}: ${entry.san}${entry.classification !== "ok" ? `, ${classificationLabel(entry.classification)}` : ""}`}
                className={`min-h-11 min-w-0 truncate rounded-control px-2 text-left text-sm font-semibold tabular-nums ${
                  active ? "bg-pine text-white" : "text-ink hover:bg-paper-deep"
                }`}
              >
                <span className="text-ink-soft">
                  {Math.floor((entry.ply + 1) / 2)}
                  {entry.ply % 2 === 1 ? "." : "..."}
                </span>{" "}
                {entry.san}
                {mark && (
                  <span className={active ? "ml-0.5 font-bold text-amber-soft" : "ml-0.5 font-bold text-amber"}>
                    {mark}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="grid min-w-0 flex-1 grid-cols-4 gap-1">
            {nav.map(([name, symbol, target, disabled]) => (
              <Button
                key={name}
                variant="secondary"
                size="sm"
                aria-label={name}
                disabled={disabled}
                onClick={() => setIndex(Math.max(-1, Math.min(last, target)))}
                className="px-1!"
              >
                {symbol}
              </Button>
            ))}
          </div>
          <div className="flex w-24 shrink-0 items-center gap-1.5">
            <div
              className="h-2 min-w-0 flex-1 overflow-hidden rounded-full border border-paper-deep bg-sand"
              role="img"
              aria-label={
                evalKnown
                  ? `White winning chances ${Math.round(winPct)} percent`
                  : "Evaluation unavailable"
              }
            >
              <div className="h-full bg-ink" style={{ width: `${winPct}%` }} />
            </div>
            <span className="shrink-0 text-sm font-bold tabular-nums text-ink">
              {evalText}
            </span>
          </div>
        </div>

        <div className="flex h-5 items-center gap-2">
          <div
            className="h-4 w-16 shrink-0 overflow-hidden rounded border border-paper-deep bg-card p-0.5"
            role="img"
            aria-label={
              current < 0
                ? "Evaluation graph, start position"
                : `Evaluation graph, after move ${current + 1} of ${moves.length}`
            }
          >
            <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="h-full w-full" aria-hidden="true">
              <line x1="0" y1="15" x2="100" y2="15" stroke="var(--color-paper-deep)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
              <polyline points={points} fill="none" stroke="var(--color-sage-deep)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
              <line x1={markerX} y1="0" x2={markerX} y2="30" stroke="var(--color-amber)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
            </svg>
          </div>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
            {moveText}
          </span>
          {move && (
            <span className={`shrink-0 rounded-lg border px-2 text-sm font-bold leading-none ${badgeClass(move.classification)}`}>
              {classificationLabel(move.classification)}
              {classificationMark(move.classification) ? ` ${classificationMark(move.classification)}` : ""}
            </span>
          )}
        </div>

        <div className="flex min-h-7 h-auto flex-col justify-center text-sm leading-none text-ink-soft">
          <div className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 font-semibold text-ink">
              You {accuracyText(accuracy.user)} · Opp {accuracyText(accuracy.opponent)}
            </span>
            <span className="min-w-0 flex-1 truncate" title={opening}>
              {opening}
            </span>
          </div>
          <span>
            {counts.inaccuracy} inacc · {counts.mistake} mis · {counts.blunder} blunder
          </span>
        </div>
      </div>
    </div>
  );
}

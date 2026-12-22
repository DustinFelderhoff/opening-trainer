import { useState, type ReactNode } from "react";
import { Chess } from "chess.js";
import {
  ChessBoard,
  type AttemptOutcome,
  type BoardArrow,
} from "../components/ChessBoard";
import { Button, PlayerHeader } from "../components/ui";
import type { CoachOpeningCard } from "../lib/coachPack";
import {
  evaluateOpeningCardMove,
  firstExistingLineId,
  moveGeometry,
  repertoireLineNameForCard,
} from "../lib/openingCard";

export interface OpeningCardPlayerProps {
  card: CoachOpeningCard;
  fromToday?: boolean;
  onAttempt: (card: CoachOpeningCard, passed: boolean, fromToday: boolean) => void;
  onShowLine: (lineId: string) => void;
  onExit: () => void;
  exitLabel?: string;
  onNext?: () => void;
  nextLabel?: string;
  sessionDone?: ReactNode;
  sessionInfo?: { index: number; total: number } | null;
}

interface CardResult {
  passed: boolean;
  playedSan: string | null;
  bookMoveSan: string;
  alternative: boolean;
}

export function OpeningCardPlayer({
  card,
  fromToday = false,
  onAttempt,
  onShowLine,
  onExit,
  exitLabel = "Back",
  onNext,
  nextLabel = "Next card",
  sessionDone,
  sessionInfo = null,
}: OpeningCardPlayerProps) {
  const [result, setResult] = useState<CardResult | null>(null);
  const [feedback, setFeedback] = useState("Find the repertoire move.");
  const [resultFen, setResultFen] = useState(card.fen);

  const side = card.sideToMove;
  const sideName = side === "white" ? "White" : "Black";
  const bookGeometry = moveGeometry(card.fen, card.bookMove);
  const arrows: BoardArrow[] =
    result && !result.passed && bookGeometry
      ? [{ from: bookGeometry.from, to: bookGeometry.to, kind: "warning" }]
      : [];

  const handleAttempt = (from: string, to: string): AttemptOutcome => {
    if (result) return "ignored";
    const evaluated = evaluateOpeningCardMove(card, from, to);
    if (evaluated.outcome === "illegal") {
      setFeedback(evaluated.message);
      return "ignored";
    }
    const bookMoveSan = evaluated.bookMoveSan ?? card.bookMove;
    if (evaluated.outcome === "wrong") {
      setFeedback(evaluated.message);
      setResult({
        passed: false,
        playedSan: evaluated.san,
        bookMoveSan,
        alternative: false,
      });
      onAttempt(card, false, fromToday);
      return "wrong";
    }
    // Correct: advance the board to the position after the user's move.
    try {
      const chess = new Chess(card.fen);
      chess.move(evaluated.san ?? bookMoveSan);
      setResultFen(chess.fen());
    } catch {
      setResultFen(card.fen);
    }
    setFeedback(evaluated.message);
    setResult({
      passed: true,
      playedSan: evaluated.san,
      bookMoveSan,
      alternative: evaluated.isAlternative,
    });
    onAttempt(card, true, fromToday);
    return "correct";
  };

  const lineId = firstExistingLineId(card);
  const lineName = repertoireLineNameForCard(card);

  return (
    <div className="space-y-4">
      <PlayerHeader
        layout="stacked"
        back={{ label: exitLabel, onClick: onExit }}
        right={
          sessionInfo ? (
            <span className="rounded-full bg-sand px-3 py-1 text-body font-semibold tabular-nums text-ink-soft">
              Card {sessionInfo.index + 1} of {sessionInfo.total}
            </span>
          ) : undefined
        }
        eyebrow="Opening card"
        title={card.title}
        meta={
          <>
            <p className="font-semibold text-ink">Find the repertoire move</p>
            <p className="mt-1">{sideName} to move</p>
          </>
        }
      />

      <div className="-mx-4">
        <ChessBoard
          fen={resultFen}
          orientation={side}
          interactiveColor={result ? undefined : side}
          arrows={arrows}
          animatePosition
          onAttempt={handleAttempt}
          ariaLabel={`Opening card: ${card.title}. You play ${sideName}.`}
          ariaDescription={`Opening card drill. You play ${sideName}. ${feedback}`}
        />
      </div>

      {result ? (
        <section
          className={`rounded-3xl border p-5 shadow-sm ${
            result.passed
              ? "border-sage-deep bg-sage/70"
              : "border-amber/25 bg-amber-soft/75"
          }`}
        >
          <h2 className="font-display text-2xl font-semibold leading-tight text-ink">
            {result.passed ? "Correct" : "Not the repertoire move"}
          </h2>
          <div className="mt-2 space-y-1 text-sm leading-relaxed text-ink-soft">
            {result.passed ? (
              <>
                {result.alternative && (
                  <p>
                    <strong className="text-ink">{result.playedSan}</strong> is an
                    alternative repertoire continuation.
                  </p>
                )}
                <p>
                  Book move: <strong className="text-ink">{result.bookMoveSan}</strong>
                  {lineName ? ` · ${lineName}` : ""}
                </p>
              </>
            ) : (
              <>
                <p>
                  The repertoire move here is{" "}
                  <strong className="text-ink">{result.bookMoveSan}</strong> (shown by
                  the arrow).
                </p>
                {result.playedSan && (
                  <p>
                    You played <strong className="text-ink">{result.playedSan}</strong>.
                  </p>
                )}
              </>
            )}
          </div>
          {sessionDone && (
            <p className="mt-3 text-sm font-semibold leading-snug text-ink-soft">
              {sessionDone}
            </p>
          )}
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {!result.passed && (
              <Button variant="primary" onClick={onExit}>
                {exitLabel}
              </Button>
            )}
            {!result.passed && lineId && (
              <Button variant="secondary" onClick={() => onShowLine(lineId)}>
                Show me this line
              </Button>
            )}
            {result.passed && onNext && (
              <Button variant="primary" onClick={onNext}>
                {nextLabel}
              </Button>
            )}
            {!result.passed && onNext && (
              <Button variant="secondary" onClick={onNext}>
                {nextLabel}
              </Button>
            )}
            {result.passed && (
              <Button variant="secondary" onClick={onExit}>
                {exitLabel}
              </Button>
            )}
          </div>
        </section>
      ) : (
        <div className="rounded-2xl border border-paper-deep bg-card p-4 text-sm leading-relaxed text-ink-soft">
          <p>{feedback}</p>
        </div>
      )}
    </div>
  );
}

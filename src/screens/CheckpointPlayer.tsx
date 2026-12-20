import { useState } from "react";
import { ChessBoard } from "../components/ChessBoard";
import type { CheckpointRecord } from "../lib/checkpointGate";

interface CheckpointPlayerProps {
  checkpoint: CheckpointRecord;
  firstTryState?: { firstTry: boolean; attempts: number } | null;
  onAttempt: (checkpointId: string, correct: boolean) => void;
  onExit: () => void;
}

export function CheckpointPlayer({
  checkpoint,
  firstTryState,
  onAttempt,
  onExit,
}: CheckpointPlayerProps) {
  const [selected, setSelected] = useState<string | null>(null);
  const [submissions, setSubmissions] = useState(0);

  const handleSelect = (option: string) => {
    setSelected(option);
    setSubmissions((n) => n + 1);
    onAttempt(checkpoint.id, option === checkpoint.answer);
  };

  const answered = selected !== null;
  const correct = selected === checkpoint.answer;
  const announcement = answered
    ? `${correct ? "Correct." : `Not quite. The answer is ${checkpoint.answer}.`} ${checkpoint.explanation}`
    : checkpoint.prompt;

  return (
    <div className="space-y-4">
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>
      <header>
        <button
          type="button"
          onClick={onExit}
          className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-xl px-2 pr-3 text-sm font-semibold text-ink-soft hover:text-ink"
        >
          ← Back to Today
        </button>
        <p className="mt-3 text-sm font-bold uppercase tracking-[0.18em] text-amber">
          Find the plan
        </p>
        <h1 className="mt-1 font-display text-2xl font-semibold leading-tight text-ink">
          {checkpoint.lineName}
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-soft">
          <span className="rounded-lg bg-sand px-2 py-1 font-bold tracking-wide text-ink-soft">
            {checkpoint.eco}
          </span>
          <span>
            {checkpoint.color === "white" ? "You play White" : "You play Black"}
          </span>
          {firstTryState && (
            <span>
              {firstTryState.firstTry
                ? "First try correct"
                : `Attempted (${firstTryState.attempts})`}
            </span>
          )}
        </div>
      </header>

      <div className="-mx-4">
        <ChessBoard
          fen={checkpoint.fen}
          orientation={checkpoint.color}
          markers={[]}
          arrows={[]}
          ariaLabel={`Find the plan checkpoint: ${checkpoint.lineName}, ${checkpoint.eco}, ${checkpoint.color} to move.`}
          ariaDescription={`${checkpoint.prompt} Options: ${checkpoint.options.join(", ")}.`}
        />
      </div>

      <section className="rounded-3xl border border-paper-deep bg-card p-4 shadow-sm">
        <p className="text-base leading-relaxed text-ink">{checkpoint.prompt}</p>
        <div className="mt-4 grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
          {checkpoint.options.map((option) => {
            const isAnswer = option === checkpoint.answer;
            const isSelected = option === selected;
            let tone =
              "border-paper-deep bg-paper text-ink hover:bg-paper-deep";
            if (answered && isAnswer) {
              tone = "border-sage-deep bg-sage text-pine";
            } else if (answered && isSelected && !isAnswer) {
              tone = "border-brick/40 bg-brick-soft text-brick";
            }
            return (
              <button
                key={option}
                type="button"
                onClick={() => handleSelect(option)}
                aria-pressed={isSelected}
                className={`min-h-12 rounded-2xl border px-4 text-base font-semibold transition-colors ${tone}`}
              >
                {option}
              </button>
            );
          })}
        </div>

        {answered && (
          <div
            className={`mt-4 rounded-2xl border p-4 text-sm leading-relaxed ${
              correct
                ? "border-sage-deep bg-sage/70 text-pine"
                : "border-brick/20 bg-brick-soft text-brick"
            }`}
          >
            <p className="font-semibold">{correct ? "Correct." : "Not quite."}</p>
            <p className="mt-1 text-ink">
              The answer is <strong className="font-bold">{checkpoint.answer}</strong>.
            </p>
            <p className="mt-2 text-ink">{checkpoint.explanation}</p>
            {submissions > 1 && (
              <p className="mt-2 text-ink-soft">
                First-try status is kept from the first submission.
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

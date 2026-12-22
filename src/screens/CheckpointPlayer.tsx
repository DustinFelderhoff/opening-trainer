import { useState } from "react";
import { ChessBoard } from "../components/ChessBoard";
import { Button, PlayerHeader, type ButtonVariant } from "../components/ui";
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
  const sideName = checkpoint.color === "white" ? "White" : "Black";
  const announcement = answered
    ? `${correct ? "Correct." : `Not quite. The answer is ${checkpoint.answer}.`} ${checkpoint.explanation}`
    : checkpoint.prompt;

  return (
    <div className="player-screen">
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>
      <PlayerHeader
        layout="compact"
        back={{ label: "Back to Today", onClick: onExit }}
        title={checkpoint.lineName}
        meta={`Find the plan · ${checkpoint.eco} · You play ${sideName}`}
        right={
          firstTryState ? (
            <span className="shrink-0 rounded-full bg-sand px-2.5 py-1 text-sm font-semibold tabular-nums text-ink-soft">
              {firstTryState.firstTry
                ? "First try correct"
                : `Attempted (${firstTryState.attempts})`}
            </span>
          ) : undefined
        }
      />

      <div className="puzzle-board-area -mx-4">
        <ChessBoard
          fen={checkpoint.fen}
          orientation={checkpoint.color}
          markers={[]}
          arrows={[]}
          ariaLabel={`Find the plan checkpoint: ${checkpoint.lineName}, ${checkpoint.eco}, ${checkpoint.color} to move.`}
          ariaDescription={`${checkpoint.prompt} Options: ${checkpoint.options.join(", ")}.`}
        />
      </div>

      <div className="player-slot player-slot--plan">
        <section className="flex min-h-0 flex-1 flex-col overflow-y-auto rounded-2xl border border-paper-deep bg-card p-3 shadow-sm">
          <p className="text-base leading-relaxed text-ink">{checkpoint.prompt}</p>
          <div className="mt-3 grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
            {checkpoint.options.map((option) => {
              const isAnswer = option === checkpoint.answer;
              const isSelected = option === selected;
              const variant: ButtonVariant = !answered
                ? "secondary"
                : isAnswer
                  ? "primary"
                  : isSelected
                    ? "danger-outline"
                    : "secondary";
              return (
                <Button
                  key={option}
                  variant={variant}
                  size="md"
                  aria-pressed={isSelected}
                  onClick={() => handleSelect(option)}
                >
                  {option}
                </Button>
              );
            })}
          </div>

          {answered && (
            <div
              className={`mt-3 rounded-2xl border p-3 text-sm leading-relaxed ${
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
    </div>
  );
}

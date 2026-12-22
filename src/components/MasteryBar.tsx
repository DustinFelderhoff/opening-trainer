interface MasteryBarProps {
  label: string;
  mastered: number;
  total: number;
}

/**
 * Slim mastership bar shared by the Openings group headers. Same role/aria
 * values as the Repertoire bars on Today.
 */
export function MasteryBar({ label, mastered, total }: MasteryBarProps) {
  // An empty group has no meaningful percentage; skip the bar rather than
  // reporting aria-valuemin=0 / aria-valuemax=0.
  if (total <= 0) {
    return null;
  }
  const percent = Math.round((mastered / total) * 100);
  return (
    <div
      className="h-2.5 overflow-hidden rounded-full bg-sand"
      role="progressbar"
      aria-label={`${label} mastery`}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={mastered}
    >
      <div
        className="h-full rounded-full bg-pine transition-[width]"
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

import { ProgressBar } from "./ui";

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
  if (total <= 0) return null;
  return (
    <ProgressBar
      label={`${label} mastery`}
      value={mastered}
      max={total}
      tone="success"
      size="sm"
    />
  );
}

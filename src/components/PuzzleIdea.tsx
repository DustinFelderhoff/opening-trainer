import { generatePuzzleIdea } from "../lib/puzzleIdea";

export interface PuzzleIdeaLineProps {
  fen: string;
  solverColor?: "white" | "black";
  solution: string[];
  enabled: boolean;
  /** False while the puzzle is not in its pre-move deciding state. */
  visible?: boolean;
}

export function PuzzleIdeaLine({
  fen,
  solverColor,
  solution,
  enabled,
  visible = true,
}: PuzzleIdeaLineProps) {
  if (!enabled || !visible) return null;
  const idea = generatePuzzleIdea({ fen, solverColor, solution });
  return (
    <p data-puzzle-idea="" className="text-body leading-snug text-ink-soft">
      {idea}
    </p>
  );
}

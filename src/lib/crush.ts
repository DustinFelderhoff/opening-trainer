import { Chess } from "chess.js";
import { CRUSH_PHASES, type CoachPuzzle, type CrushPhase } from "./coachPack";
import { phaseFor } from "./coach/util";

export function isCrushPhase(value: unknown): value is CrushPhase {
  return value === "opening" || value === "middlegame" || value === "endgame";
}

/**
 * Stored phase when present; older packs fall back to the same phaseFor
 * classifier used by buildCrushPuzzles (opening/middlegame/endgame).
 */
export function crushPhaseOfPuzzle(
  puzzle: Pick<CoachPuzzle, "phase" | "source" | "fen">,
): CrushPhase {
  if (isCrushPhase(puzzle?.phase)) return puzzle.phase;
  const n = Number(puzzle?.source?.moveNumber);
  const moveNumber = Number.isFinite(n) && n > 0 ? n : 1;
  try {
    if (typeof puzzle?.fen === "string" && puzzle.fen) {
      return phaseFor(moveNumber, new Chess(puzzle.fen));
    }
  } catch {
    // Fall through to the move-number approximation for invalid FENs.
  }
  return moveNumber <= 10 ? "opening" : "middlegame";
}

const PIECES: Record<string, string> = { N: "Knight", B: "Bishop", R: "Rook", Q: "Queen", K: "King" };

function moveLabel(san: string): string {
  const s = String(san || "");
  if (s.startsWith("O-O")) return "castling";
  const piece = PIECES[s[0]] ?? (/^[a-h]/.test(s) ? "Pawn" : "");
  if (!piece) return "move";
  const action = s.includes("x") ? "capture" : /[+#]/.test(s) ? "check" : "move";
  return `${piece} ${action}`.toLowerCase();
}

function motifLabel(tag: string): string {
  const words = tag.split(/[_-]+/).filter(Boolean);
  if (words.length === 0) return tag;
  return [words[0][0].toUpperCase() + words[0].slice(1), ...words.slice(1)].join(" ");
}

export interface CrushPattern {
  key: string;
  label: string;
  count: number;
}

/** Grouping key + label for one crush puzzle, derived only from stored data. */
export function crushPatternOfPuzzle(
  puzzle: Pick<CoachPuzzle, "motifTags" | "source">,
): CrushPattern {
  const tag = (puzzle?.motifTags ?? []).find((t) => typeof t === "string" && t.length > 0);
  if (tag) return { key: `m:${tag}`, label: motifLabel(tag), count: 1 };
  const cls = puzzle?.source?.classification;
  const severity = cls === "blunder" ? "Blunder" : cls === "mistake" ? "Mistake" : "Opponent mistake";
  const move = moveLabel(puzzle?.source?.playedSan ?? "");
  return { key: `${severity}:${move}`, label: `${severity}: ${move}`, count: 1 };
}

export interface CrushPatternGroup extends CrushPattern {
  games: number;
}

/** Groups puzzles by opponent mistake pattern, most common first. */
export function groupCrushPatterns(
  puzzles: ReadonlyArray<Pick<CoachPuzzle, "id" | "motifTags" | "source">>,
): CrushPatternGroup[] {
  const groups = new Map<string, CrushPatternGroup & { ids: Set<string> }>();
  for (const puzzle of puzzles) {
    const p = crushPatternOfPuzzle(puzzle);
    let g = groups.get(p.key);
    if (!g) {
      g = { ...p, count: 0, games: 0, ids: new Set() };
      groups.set(p.key, g);
    }
    g.count += 1;
    const id = puzzle.source?.gameUrl || puzzle.id;
    if (id) g.ids.add(id);
  }
  return [...groups.values()]
    .map(({ ids, ...g }) => ({ ...g, games: ids.size }))
    .sort((a, b) => b.count - a.count || b.games - a.games || a.label.localeCompare(b.label));
}

export interface CrushSection {
  phase: CrushPhase;
  title: string;
  count: number;
  gameCount: number;
  patterns: CrushPatternGroup[];
  puzzles: CoachPuzzle[];
}

export interface CrushNextLabelInput {
  hasNextInSection: boolean;
  hasNextSection: boolean;
}

/** Player next-button label when chaining a full section and then the next section. */
export function crushNextLabel({
  hasNextInSection,
  hasNextSection,
}: CrushNextLabelInput): string {
  if (hasNextInSection) return "Next puzzle";
  return hasNextSection ? "Next section" : "Another run";
}

/** Splits crush puzzles into opening / middlegame / endgame sections. */
export function buildCrushSections(puzzles: ReadonlyArray<CoachPuzzle>): CrushSection[] {
  return CRUSH_PHASES.map((phase) => {
    const inPhase = puzzles.filter((p) => crushPhaseOfPuzzle(p) === phase);
    const games = new Set<string>();
    for (const p of inPhase) {
      const id = p.source?.gameUrl || p.id;
      if (id) games.add(id);
    }
    return {
      phase,
      title: `Crush the ${phase}`,
      count: inPhase.length,
      gameCount: games.size,
      patterns: groupCrushPatterns(inPhase),
      puzzles: inPhase,
    };
  });
}

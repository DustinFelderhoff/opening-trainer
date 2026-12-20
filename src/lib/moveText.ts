import type { OpeningLine } from "./types";

/** Formats one SAN move as "3. Bf4" (White) or "3... Bg7" (Black). */
export function formatMoveLabel(index: number, san: string): string {
  const moveNumber = Math.floor(index / 2) + 1;
  return index % 2 === 0 ? `${moveNumber}. ${san}` : `${moveNumber}... ${san}`;
}

/**
 * Formats a SAN move sequence starting at `startIndex`, using standard
 * move-number notation at the start and for every White move.
 */
export function formatMoveSequence(moves: string[], startIndex = 0): string {
  const parts: string[] = [];
  for (let index = startIndex; index < moves.length; index += 1) {
    const moveNumber = Math.floor(index / 2) + 1;
    const san = moves[index];
    if (index % 2 === 0) {
      parts.push(`${moveNumber}. ${san}`);
    } else if (index === startIndex) {
      parts.push(`${moveNumber}... ${san}`);
    } else {
      parts.push(san);
    }
  }
  return parts.join(" ");
}

/**
 * Visible/accessible label for an opening line's name button. Same-name lines get
 * their distinguishing move suffix inside the label so each button is unique.
 */
export function lineButtonLabel(name: string, distinguishingMoves?: string): string {
  return distinguishingMoves ? `${name} — ${distinguishingMoves}` : name;
}

/**
 * For lines that share a name within the supplied set, returns the shortest
 * distinguishing SAN suffix for each line (or its full move list when the line
 * is a strict prefix of the others). Lines with unique names are omitted.
 */
export function distinguishingMovesByLine(
  lines: OpeningLine[],
): Record<string, string> {
  const byName = new Map<string, OpeningLine[]>();
  for (const line of lines) {
    const existing = byName.get(line.name);
    if (existing) {
      existing.push(line);
    } else {
      byName.set(line.name, [line]);
    }
  }

  const result: Record<string, string> = {};
  for (const group of byName.values()) {
    if (group.length < 2) {
      continue;
    }
    let commonPrefix = group[0].moves.length;
    for (let index = 1; index < group.length; index += 1) {
      const moves = group[index].moves;
      let matching = 0;
      const limit = Math.min(commonPrefix, moves.length);
      while (matching < limit && group[0].moves[matching] === moves[matching]) {
        matching += 1;
      }
      commonPrefix = matching;
    }
    for (const line of group) {
      const hasDistinguishingSuffix = line.moves.length > commonPrefix;
      result[line.id] = formatMoveSequence(
        line.moves,
        hasDistinguishingSuffix ? commonPrefix : 0,
      );
    }
  }
  return result;
}

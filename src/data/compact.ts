import type { OpeningLine, Repertoire } from "../lib/types";

/**
 * Compact on-disk repertoire format written by scripts/build-repertoire.mjs.
 * Opening rows are [name, eco, colorBit, groupIndex, moves] where colorBit is
 * 0 for White / 1 for Black and moves are SAN tokens joined by single spaces.
 */
export interface CompactRepertoire {
  source: string;
  generated: string;
  groups: string[];
  idFix: Record<string, string>;
  openings: [string, string, 0 | 1, number, string][];
}

function idSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Expands the compact repertoire into the runtime shape. Line ids are derived
 * in array order (with numeric suffixes on collisions) and then remapped by
 * idFix so every saved line id stays byte-identical.
 */
export function expandRepertoire(raw: CompactRepertoire): Repertoire {
  const usedIds = new Map<string, number>();
  return {
    source: raw.source,
    generated: raw.generated,
    openings: raw.openings.map(
      ([name, eco, colorBit, groupIndex, moves]): OpeningLine => {
        const base = `${eco.toLowerCase()}-${idSlug(name)}`;
        const count = (usedIds.get(base) ?? 0) + 1;
        usedIds.set(base, count);
        const derived = count === 1 ? base : `${base}-${count}`;
        const id = raw.idFix[derived] ?? derived;
        const group = raw.groups[groupIndex];
        return {
          id,
          name,
          eco,
          color: colorBit === 1 ? "black" : "white",
          ...(typeof group === "string" ? { group } : {}),
          moves: moves.split(" "),
        };
      },
    ),
  };
}

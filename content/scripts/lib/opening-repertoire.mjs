// Expands app/src/data/repertoire.json (compact tuple format written by
// scripts/build-repertoire.mjs) for content scripts that read line data.
import { readFile } from "node:fs/promises";

function idSlug(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function expandRepertoire(raw) {
  const rows = Array.isArray(raw?.openings) ? raw.openings : [];
  if (rows.length === 0 || !Array.isArray(rows[0])) return rows;
  const groups = Array.isArray(raw.groups) ? raw.groups : [];
  const idFix = raw.idFix ?? {};
  const used = new Map();
  return rows.map(([name, eco, colorBit, groupIndex, moves]) => {
    const base = `${String(eco).toLowerCase()}-${idSlug(name)}`;
    const count = (used.get(base) ?? 0) + 1;
    used.set(base, count);
    const derived = count === 1 ? base : `${base}-${count}`;
    const group = groups[groupIndex];
    return {
      id: idFix[derived] ?? derived,
      name,
      eco,
      color: colorBit === 1 ? "black" : "white",
      ...(typeof group === "string" ? { group } : {}),
      moves: String(moves).split(" "),
    };
  });
}

export async function readRepertoire(file) {
  return expandRepertoire(JSON.parse(await readFile(file, "utf8")));
}

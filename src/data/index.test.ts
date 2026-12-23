import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import raw from "./repertoire.json";
import { findLine, linesForGroup, repertoire } from "./index";
import type { CompactRepertoire } from "./compact";

// SHA-256 of JSON.stringify(expanded repertoire) at git 639921c (property order
// source, generated, openings[id, name, eco, color, group, moves]).
const EXPANDED_SHA256_639921C =
  "fafc5953bd71e48d4b20accb68c23c405ce16ed0784c5d3ac99f2140c8296861";

const idFix = {
  "b12-caro-kann-defense-mar-czy-variation":
    "b12-caro-kann-defense-maro-czy-variation",
  "b12-caro-kann-defense-mar-czy-variation-mar-czy-gambit":
    "b12-caro-kann-defense-maro-czy-variation-maro-czy-gambit",
  "b18-caro-kann-defense-classical-variation-mar-czy-attack":
    "b18-caro-kann-defense-classical-variation-maro-czy-attack",
};

describe("compact repertoire loader", () => {
  it("decodes to the exact expanded repertoire from git 639921c (172/172)", () => {
    expect(repertoire.openings).toHaveLength(172);
    expect(new Set(repertoire.openings.map((opening) => opening.id)).size).toBe(
      172,
    );
    const digest = createHash("sha256")
      .update(JSON.stringify(repertoire))
      .digest("hex");
    expect(digest).toBe(EXPANDED_SHA256_639921C);
  });

  it("keeps the compact schema and the 3 Maróczy id fixes", () => {
    const compact = raw as unknown as CompactRepertoire;
    expect(compact.groups).toEqual([
      "London System",
      "Italian Game",
      "Queen's Gambit",
      "Scandinavian Defense",
      "Caro-Kann Defense",
      "Sicilian Defense",
      "French Defense",
    ]);
    expect(compact.openings).toHaveLength(172);
    expect(compact.idFix).toEqual(idFix);
    for (const [derived, saved] of Object.entries(idFix)) {
      expect(saved).toContain("maro-czy");
      expect(derived).toContain("mar-czy");
      expect(findLine(saved)).toBeDefined();
    }
  });

  it("serves both colours and preserves findLine lookups", () => {
    expect(linesForGroup("white")).toHaveLength(38);
    expect(linesForGroup("black")).toHaveLength(134);
    const line = findLine("b12-caro-kann-defense-maro-czy-variation");
    expect(line).toEqual({
      id: "b12-caro-kann-defense-maro-czy-variation",
      name: "Caro-Kann Defense: Maróczy Variation",
      eco: "B12",
      color: "black",
      group: "Caro-Kann Defense",
      moves: expect.arrayContaining(["e4", "c6", "d4", "d5"]),
    });
  });
});

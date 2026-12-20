import { describe, expect, it } from "vitest";
import { repertoire } from "../data";
import {
  distinguishingMovesByLine,
  formatMoveLabel,
  formatMoveSequence,
  lineButtonLabel,
} from "./moveText";
import type { OpeningLine } from "./types";

function line(id: string, name: string, moves: string[]): OpeningLine {
  return { id, name, eco: "D02", color: "white", moves };
}

describe("move text helpers", () => {
  it("formats White and Black move labels", () => {
    expect(formatMoveLabel(0, "d4")).toBe("1. d4");
    expect(formatMoveLabel(1, "Nf6")).toBe("1... Nf6");
    expect(formatMoveLabel(4, "Bf4")).toBe("3. Bf4");
  });

  it("formats move sequences starting at any ply", () => {
    expect(formatMoveSequence(["d4", "Nf6", "Nf3", "g6", "Bf4"])).toBe(
      "1. d4 Nf6 2. Nf3 g6 3. Bf4",
    );
    expect(formatMoveSequence(["d4", "Nf6", "Nf3", "g6", "Bf4"], 3)).toBe(
      "2... g6 3. Bf4",
    );
    expect(formatMoveSequence(["d4", "Nf6", "Nf3", "g6", "Bf4"], 5)).toBe("");
  });
});

describe("distinguishingMovesByLine", () => {
  it("includes distinguishing moves in same-name line button labels", () => {
    expect(lineButtonLabel("London System")).toBe("London System");
    const lines = [
      line("a", "London System", ["d4", "Nf6", "Nf3", "g6", "Bf4"]),
      line("b", "London System", ["d4", "Nf6", "Nf3", "g6", "Bf4", "Bg7", "e3"]),
      line("c", "London System", [
        "d4",
        "Nf6",
        "Nf3",
        "g6",
        "Bf4",
        "Bg7",
        "e3",
        "d6",
      ]),
    ];
    const hints = distinguishingMovesByLine(lines);
    const labels = lines.map((opening) =>
      lineButtonLabel(opening.name, hints[opening.id]),
    );
    expect(labels.every((label) => label.startsWith("London System — "))).toBe(true);
    expect(new Set(labels).size).toBe(3);
  });

  it("keeps unique names unlabelled and gives duplicates unique suffixes", () => {
    const lines = [
      line("a", "London System", ["d4", "Nf6", "Nf3", "g6", "Bf4"]),
      line("b", "London System", ["d4", "Nf6", "Nf3", "g6", "Bf4", "Bg7", "e3"]),
      line("c", "London System", [
        "d4",
        "Nf6",
        "Nf3",
        "g6",
        "Bf4",
        "Bg7",
        "e3",
        "d6",
      ]),
      line("d", "Unique Opening", ["e4", "c6"]),
    ];
    const hints = distinguishingMovesByLine(lines);
    expect(hints.d).toBeUndefined();
    expect(hints.a).toBe("1. d4 Nf6 2. Nf3 g6 3. Bf4");
    expect(hints.b).toBe("3... Bg7 4. e3");
    expect(hints.c).toBe("3... Bg7 4. e3 d6");
    expect(new Set([hints.a, hints.b, hints.c]).size).toBe(3);
  });

  it("makes every same-name bundle in the bundled repertoire distinguishable", () => {
    const byColorAndName = new Map<string, OpeningLine[]>();
    for (const opening of repertoire.openings) {
      const key = `${opening.color}|${opening.name}`;
      const group = byColorAndName.get(key);
      if (group) {
        group.push(opening);
      } else {
        byColorAndName.set(key, [opening]);
      }
    }
    for (const group of byColorAndName.values()) {
      if (group.length < 2) {
        continue;
      }
      const hints = distinguishingMovesByLine(group);
      const values = group.map((opening) => hints[opening.id]);
      expect(values.every((value) => typeof value === "string" && value.length > 0)).toBe(
        true,
      );
      expect(new Set(values).size).toBe(group.length);
    }
  });
});

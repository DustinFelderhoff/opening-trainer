import { describe, expect, it } from "vitest";
import type { MainLinesContent } from "../lib/lessonContent";
import { emptyProgress, commitGrade } from "../lib/progress";
import { newCard } from "../lib/srs";
import type { OpeningLine, ProgressData } from "../lib/types";
import {
  filterOpeningFamilies,
  filterOpeningLines,
  openingFamilies,
  pickContinueLine,
  summarizeOpeningGroup,
  type OpeningFamily,
} from "./openingsGroups";

function line(partial: Partial<OpeningLine> & { id: string }): OpeningLine {
  return {
    name: partial.name ?? "London System",
    eco: partial.eco ?? "A48",
    color: partial.color ?? "white",
    moves: partial.moves ?? ["d4", "Nf6", "Nf3", "g6", "Bf4"],
    ...partial,
  };
}

const LINES: OpeningLine[] = [
  line({ id: "london-v1", name: "London System: Variant", eco: "D02" }),
  line({ id: "london-main", name: "London System", eco: "A48" }),
  line({ id: "london-v2", name: "London System: Be2", eco: "A48" }),
  line({ id: "qg-main", name: "Queen's Gambit Accepted", eco: "D23" }),
  line({ id: "caro-main", name: "Caro-Kann Defense", eco: "B18", color: "black" }),
  line({ id: "caro-v1", name: "Caro-Kann Defense: Advance", eco: "B12", color: "black" }),
  line({ id: "sicilian-main", name: "Sicilian Defense: Najdorf", eco: "B90", color: "black" }),
];

const MAIN_LINES: MainLinesContent = {
  openings: [
    {
      id: "london",
      name: "London System",
      color: "white",
      mainLineId: "london-main",
      lineIds: ["london-v1", "london-main", "london-v2", "missing"],
    },
    {
      id: "caro",
      name: "Caro-Kann Defense",
      color: "black",
      mainLineId: "caro-main",
      lineIds: ["caro-main", "caro-v1"],
    },
  ],
};

describe("summarizeOpeningGroup", () => {
  it("counts new lines on a fresh profile", () => {
    const lines = [line({ id: "a" }), line({ id: "b" })];
    expect(summarizeOpeningGroup(lines, emptyProgress())).toEqual({
      total: 2,
      mastered: 0,
      learning: 0,
      fresh: 2,
      percent: 0,
    });
  });

  it("separates learning and mastered lines and rounds the percentage", () => {
    let progress = emptyProgress();
    progress = commitGrade(progress, "a", true, "2026-12-21").progress;
    progress = commitGrade(progress, "b", false, "2026-12-21").progress;
    const summary = summarizeOpeningGroup(
      [line({ id: "a" }), line({ id: "b" }), line({ id: "c" })],
      progress,
    );
    expect(summary).toEqual({
      total: 3,
      mastered: 0,
      learning: 2,
      fresh: 1,
      percent: 0,
    });
  });

  it("handles an empty group without dividing by zero", () => {
    expect(summarizeOpeningGroup([], emptyProgress())).toEqual({
      total: 0,
      mastered: 0,
      learning: 0,
      fresh: 0,
      percent: 0,
    });
  });
});

describe("filterOpeningLines", () => {
  const lines = [
    line({ id: "a", name: "London System", eco: "A48" }),
    line({ id: "b", name: "Caro-Kann Defense: Panov Attack", eco: "B13" }),
  ];

  it("returns all lines for a blank query", () => {
    expect(filterOpeningLines(lines, "   ")).toEqual(lines);
  });

  it("matches by name case-insensitively", () => {
    expect(filterOpeningLines(lines, " london ").map((l) => l.id)).toEqual(["a"]);
  });

  it("matches by ECO code", () => {
    expect(filterOpeningLines(lines, "b13").map((l) => l.id)).toEqual(["b"]);
  });

  it("returns an empty list when nothing matches", () => {
    expect(filterOpeningLines(lines, "sicilian")).toEqual([]);
  });

  it("normalises punctuation and whitespace in line names and ECO codes", () => {
    expect(
      filterOpeningLines(
        [line({ id: "qg", name: "Queen's Gambit Accepted" })],
        "queens gambit",
      ).map((item) => item.id),
    ).toEqual(["qg"]);
    expect(
      filterOpeningLines([line({ id: "caro", eco: "B-13" })], " b13 ").map(
        (item) => item.id,
      ),
    ).toEqual(["caro"]);
  });
});

describe("openingFamilies", () => {
  it("builds families in main-lines order, pinning the main line first and dropping unknown ids", () => {
    const families = openingFamilies(LINES, MAIN_LINES);
    expect(families.map((family) => family.id)).toEqual([
      "london",
      "caro",
      "other-white",
      "other-black",
    ]);
    const london = families[0];
    expect(london.name).toBe("London System");
    expect(london.color).toBe("white");
    expect(london.mainLineId).toBe("london-main");
    expect(london.lines.map((item) => item.id)).toEqual([
      "london-main",
      "london-v1",
      "london-v2",
    ]);
    expect(families[1].lines.map((item) => item.id)).toEqual(["caro-main", "caro-v1"]);
  });

  it("appends unlisted lines to other-colour fallback families", () => {
    const families = openingFamilies(LINES, MAIN_LINES);
    const otherWhite = families.find((family) => family.id === "other-white");
    const otherBlack = families.find((family) => family.id === "other-black");
    expect(otherWhite).toMatchObject({
      name: "Other White openings",
      color: "white",
      mainLineId: "qg-main",
    });
    expect(otherWhite?.lines.map((item) => item.id)).toEqual(["qg-main"]);
    expect(otherBlack).toMatchObject({
      name: "Other Black openings",
      color: "black",
      mainLineId: "sicilian-main",
    });
    expect(otherBlack?.lines.map((item) => item.id)).toEqual(["sicilian-main"]);
  });

  it("skips families whose lineIds are all unknown and falls back to input order when no main lines exist", () => {
    const onlyUnknown: MainLinesContent = {
      openings: [
        {
          id: "ghost",
          name: "Ghost",
          color: "white",
          mainLineId: "ghost-main",
          lineIds: ["ghost-main"],
        },
      ],
    };
    expect(openingFamilies(LINES, onlyUnknown).map((family) => family.id)).toEqual([
      "other-white",
      "other-black",
    ]);
    const fallback = openingFamilies(LINES, { openings: [] });
    expect(fallback.map((family) => family.id)).toEqual(["other-white", "other-black"]);
    expect(fallback[0].mainLineId).toBe("london-v1");
    expect(openingFamilies([], MAIN_LINES)).toEqual([]);
  });
});

describe("filterOpeningFamilies", () => {
  const families = openingFamilies(LINES, MAIN_LINES);

  it("returns families unchanged for a blank query", () => {
    expect(filterOpeningFamilies(families, "   ")).toBe(families);
  });

  it("keeps matching families across both colours and drops empty ones", () => {
    const london = filterOpeningFamilies(families, "london");
    expect(london.map((family) => family.id)).toEqual(["london"]);
    expect(london[0].lines.map((item) => item.id)).toEqual([
      "london-main",
      "london-v1",
      "london-v2",
    ]);
    const eco = filterOpeningFamilies(families, "b18");
    expect(eco.map((family) => family.id)).toEqual(["caro"]);
    expect(eco[0].lines.map((item) => item.id)).toEqual(["caro-main"]);
  });

  it("matches variant names within a family", () => {
    const be2 = filterOpeningFamilies(families, "be2");
    expect(be2.map((family) => family.id)).toEqual(["london"]);
    expect(be2[0].lines.map((item) => item.id)).toEqual(["london-v2"]);
    expect(filterOpeningFamilies(families, "nonexistent")).toEqual([]);
  });

  it("keeps all family lines when the family name matches", () => {
    const other = filterOpeningFamilies(families, "other white");
    expect(other.map((family) => family.id)).toEqual(["other-white"]);
    expect(other[0].lines.map((item) => item.id)).toEqual(["qg-main"]);
  });

  it("normalises family-name matches with the same punctuation-insensitive helper as lines", () => {
    expect(
      filterOpeningFamilies(families, "carokann").map((family) => family.id),
    ).toEqual(["caro"]);
  });
});

describe("pickContinueLine", () => {
  const families = openingFamilies(LINES, MAIN_LINES);
  const london: OpeningFamily = families[0];
  const today = "2026-12-21";

  function withCards(cards: ProgressData["cards"]): ProgressData {
    return {
      ...emptyProgress(),
      cards,
      introduced: Object.fromEntries(Object.keys(cards).map((id) => [id, today])),
    };
  }

  it("picks the first line not yet introduced (main line first) on a fresh profile", () => {
    expect(pickContinueLine(london, emptyProgress(), today)?.id).toBe("london-main");
    const introducedMain = {
      ...emptyProgress(),
      introduced: { "london-main": today },
    };
    expect(pickContinueLine(london, introducedMain, today)?.id).toBe("london-v1");
  });

  it("prefers the earliest due line in the family over new lines", () => {
    const progress = withCards({
      "london-v1": { ...newCard("london-v1", "2026-12-19"), due: "2026-12-19" },
      "london-v2": { ...newCard("london-v2", "2026-12-20"), due: "2026-12-20" },
    });
    expect(pickContinueLine(london, progress, today)?.id).toBe("london-v1");
    // A due card from another family does not affect this family.
    const otherDue = withCards({
      "caro-main": { ...newCard("caro-main", "2026-12-18"), due: "2026-12-18" },
    });
    expect(pickContinueLine(london, otherDue, today)?.id).toBe("london-main");
  });

  it("moves to a learning line once all lines have cards, then to the main line", () => {
    const mastered = {
      ...newCard("london-main", "2026-12-01"),
      reps: 3,
      intervalDays: 30,
      due: "2026-12-31",
    };
    const learning = {
      ...newCard("london-v2", "2026-12-10"),
      reps: 1,
      intervalDays: 3,
      due: "2026-12-30",
    };
    const progress = withCards({
      "london-main": mastered,
      "london-v1": mastered,
      "london-v2": learning,
    });
    expect(pickContinueLine(london, progress, today)?.id).toBe("london-v2");
    expect(
      pickContinueLine(london, withCards({
        "london-main": mastered,
        "london-v1": mastered,
        "london-v2": mastered,
      }), today)?.id,
    ).toBe("london-main");
  });

  it("does not offer lines with saved cards and no introduced date as new", () => {
    const mastered = {
      ...newCard("london-main", "2026-12-01"),
      reps: 3,
      intervalDays: 30,
      due: "2026-12-31",
    };
    const learning = {
      ...newCard("london-v1", "2026-12-10"),
      reps: 1,
      intervalDays: 3,
      due: "2026-12-30",
    };
    const legacy: ProgressData = {
      ...emptyProgress(),
      cards: { "london-main": mastered, "london-v1": learning },
      introduced: {},
    };
    // london-v2 has no card yet, so it is the only genuinely new line.
    expect(pickContinueLine(london, legacy, today)?.id).toBe("london-v2");
    const allCards: ProgressData = {
      ...emptyProgress(),
      cards: {
        "london-main": mastered,
        "london-v1": learning,
        "london-v2": learning,
      },
      introduced: {},
    };
    // With no new line left, skip the mastered main line and prefer a learning line.
    expect(pickContinueLine(london, allCards, today)?.id).toBe("london-v1");
  });

  it("returns null for an empty family", () => {
    expect(
      pickContinueLine(
        { id: "empty", name: "Empty", color: "white", mainLineId: "", lines: [] },
        emptyProgress(),
        today,
      ),
    ).toBeNull();
  });
});

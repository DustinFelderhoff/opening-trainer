import { describe, expect, it } from "vitest";
import { repertoire as bundledRepertoire } from "../data";
import {
  CARO_KANN_LINE_IDS,
  GAMES_FOCUS_UNAVAILABLE_REASON,
  LONDON_LINE_IDS,
} from "../data/focusPaths";
import { mainLines } from "./lessonContent";
import type { CoachPack, CoachPuzzle } from "./coachPack";
import type { DecodedPuzzlePack } from "./codec";
import {
  buildFocusPaths,
  completeFocusNode,
  emptyFocusFlowState,
  focusLineIds,
  focusNodeUnitIndex,
  focusPathNodes,
  focusPathProgress,
  focusSetProgressFor,
  focusSubtitle,
  isNodeComplete,
  nextFocusNode,
  nextFocusNodeAfter,
  orderLinesForFocus,
  pickCurrentFocus,
  readFocusFlowState,
  saveFocusSetProgress,
  selectFocus,
  slicePuzzlesForUnit,
  type FocusPath,
} from "./focusFlow";
import { BAND_IDS } from "./rewards";
import type { Repertoire } from "./types";

// Keep bundled legacy London lines as non-London fixtures for generic path
// tests; the bundled data marks them London System and hides them from paths.
describe("buildFocusPaths from the opening trees", () => {
  const tree = {
    families: [
      { id: "g6", label: "...g6", firstMove: "g6", rootNode: "n3", teachingOrder: 3 },
      { id: "d5", label: "...d5", firstMove: "d5", rootNode: "n1", teachingOrder: 1 },
      { id: "nf6", label: "...Nf6", firstMove: "Nf6", rootNode: "n2", teachingOrder: 2 },
    ],
  };

  it("makes one opening unit per family in teaching order, then the puzzles unit", () => {
    const saved = bundledRepertoire.l;
    delete bundledRepertoire.l;
    const paths = buildFocusPaths({
      repertoire: bundledRepertoire,
      band: "1200" as never,
      trees: { london: tree },
    });
    bundledRepertoire.l = saved;
    const london = paths.find((entry) => entry.id === "london")!;
    expect(london.available).toBe(true);
    expect(london.units.map((unit) => unit.title)).toEqual([
      "Unit 1 · ...d5",
      "Unit 2 · ...Nf6",
      "Unit 3 · ...g6",
      "Unit 4 · Puzzles",
    ]);
    const nodes = london.units.flatMap((unit) => unit.nodes);
    expect(nodes.slice(0, 3).map((node) => [node.kind, node.openingId, node.positionId])).toEqual([
      ["opening", "london", "n1"],
      ["opening", "london", "n2"],
      ["opening", "london", "n3"],
    ]);
    expect(nodes[3]).toMatchObject({ id: "london:puzzles", kind: "puzzles" });
    // Caro-Kann has no tree loaded yet, so it stays unavailable instead of showing old lines.
    expect(paths.find((entry) => entry.id === "caro-kann")?.available).toBe(false);
  });
});

// The line-based path builder below is tested against the old line list (London retired only);
// the shipped app retires every family, which the first describe below covers.
bundledRepertoire.l = bundledRepertoire.openings
  .filter((line) => line.group === "London System")
  .map((line) => line.id);

const repertoire: Repertoire = {
  ...bundledRepertoire,
  l: [],
  openings: bundledRepertoire.openings.map((opening) =>
    opening.group === "London System"
      ? { ...opening, group: "London fixture" }
      : opening,
  ),
};

const knownLineIds = new Set(repertoire.openings.map((opening) => opening.id));
const LONDON_MAIN = "d02-queen-s-pawn-game-london-system-4";
const CARO_MAIN = "b18-caro-kann-defense-classical-variation";
const MAIN_LINES_FIXTURE = {
  openings: [
    {
      id: "london-system",
      name: "London System",
      color: "white" as const,
      mainLineId: LONDON_MAIN,
      lineIds: [
        LONDON_MAIN,
        ...LONDON_LINE_IDS.filter((id) => id !== LONDON_MAIN),
      ],
    },
    {
      id: "caro-kann-defense",
      name: "Caro-Kann Defense",
      color: "black" as const,
      mainLineId: CARO_MAIN,
      lineIds: [
        CARO_MAIN,
        ...CARO_KANN_LINE_IDS.filter((id) => id !== CARO_MAIN),
      ],
    },
  ],
};

function fakeCoachPuzzle(id: string, title: string, type: CoachPuzzle["type"]): CoachPuzzle {
  return { id, title, type } as CoachPuzzle;
}

function fakeCoachPack(puzzles: CoachPuzzle[], crushPuzzles: CoachPuzzle[]): CoachPack {
  return { puzzles, crushPuzzles } as unknown as CoachPack;
}

describe("buildFocusPaths with the line list retired (as shipped)", () => {
  it("marks the London and Caro-Kann paths unavailable and points to Today and Openings", () => {
    const saved = bundledRepertoire.l;
    delete bundledRepertoire.l;
    const paths = buildFocusPaths({ repertoire: bundledRepertoire, band: "1200" as never });
    bundledRepertoire.l = saved;
    for (const id of ["london", "caro-kann"] as const) {
      const path = paths.find((entry) => entry.id === id);
      expect(path?.available).toBe(false);
      expect(path?.unavailableReason).toContain("Today and Openings");
    }
  });
});



describe("buildFocusPaths", () => {
  const paths = buildFocusPaths({ repertoire, band: "1000-1199", coachPack: null });

  it("returns the four focuses in display order", () => {
    expect(paths.map((path) => path.id)).toEqual([
      "london",
      "caro-kann",
      "tactics",
      "games",
    ]);
  });

  it("hides bundled legacy London System lines from focus paths", () => {
    expect(focusLineIds(bundledRepertoire, "london")).toEqual([]);
    const paths = buildFocusPaths({
      repertoire: bundledRepertoire,
      band: "1000-1199",
      coachPack: null,
    });
    expect(paths[0].available).toBe(false);
    expect(paths[0].unavailableReason).toContain("London practice now lives");
    for (const node of focusPathNodes(paths[0])) {
      expect(node.lineId).toBeUndefined();
    }
  });

  it("uses tree-derived legacy ids to hide a custom line and keep others", () => {
    const custom: Repertoire = {
      ...bundledRepertoire,
      l: ["a46-indian-defense-london-system"],
      openings: bundledRepertoire.openings,
    };
    const ids = focusLineIds(custom, "london");
    expect(ids).not.toContain("a46-indian-defense-london-system");
    expect(ids).toContain("a48-london-system");
  });

  it("curated line ids all exist in the bundled repertoire", () => {
    expect(LONDON_LINE_IDS).toHaveLength(12);
    expect(CARO_KANN_LINE_IDS).toHaveLength(12);
    for (const id of [...LONDON_LINE_IDS, ...CARO_KANN_LINE_IDS]) {
      expect(knownLineIds.has(id)).toBe(true);
    }
  });

  it("builds one unit per line plus a trailing puzzles unit for London (22 lines)", () => {
    const london = paths[0];
    expect(london.available).toBe(true);
    expect(london.units).toHaveLength(23);
    expect(london.units[0].nodes.map((node) => node.kind)).toEqual([
      "learn",
      "drill",
    ]);
    expect(london.units[0].title).toBe(
      `Unit 1 · ${repertoire.openings.find((line) => line.id === LONDON_LINE_IDS[0])?.name}`,
    );
    expect(london.units[22].id).toBe("london:u23");
    expect(london.units[22].title).toBe("Unit 23 · Puzzles");
    expect(london.units[22].nodes).toHaveLength(1);
    expect(london.units[22].nodes[0]).toMatchObject({
      id: "london:puzzles",
      kind: "puzzles",
      puzzleFocus: "london",
      title: "Puzzles: London set",
    });
    const nodes = focusPathNodes(london);
    expect(nodes).toHaveLength(22 * 2 + 1);
    expect(new Set(nodes.map((node) => node.id)).size).toBe(nodes.length);
    for (const node of nodes) {
      if (node.kind === "learn" || node.kind === "drill") {
        expect(node.lineId).toBeDefined();
        expect(knownLineIds.has(node.lineId ?? "")).toBe(true);
        expect(node.title.startsWith(node.kind === "learn" ? "Learn: " : "Drill: ")).toBe(
          true,
        );
      }
    }
    const learnIds = nodes
      .filter((node) => node.kind === "learn")
      .map((node) => node.lineId);
    expect(learnIds).toHaveLength(22);
    expect(learnIds.slice(0, LONDON_LINE_IDS.length)).toEqual(LONDON_LINE_IDS);
    expect(learnIds).toEqual(focusLineIds(repertoire, "london"));
    expect(nodes.filter((node) => node.kind === "puzzles")).toHaveLength(1);
  });

  it("builds one unit per line plus a trailing puzzles unit for Caro-Kann (110 lines)", () => {
    const caro = paths[1];
    expect(caro.available).toBe(true);
    expect(caro.title).toBe("Caro-Kann Defense");
    expect(caro.units).toHaveLength(111);
    const nodes = focusPathNodes(caro);
    expect(nodes).toHaveLength(110 * 2 + 1);
    const learnIds = nodes
      .filter((node) => node.kind === "learn")
      .map((node) => node.lineId);
    expect(learnIds).toHaveLength(110);
    expect(learnIds.slice(0, CARO_KANN_LINE_IDS.length)).toEqual(CARO_KANN_LINE_IDS);
    expect(learnIds).toEqual(focusLineIds(repertoire, "caro-kann"));
    const puzzleNodes = nodes.filter((node) => node.kind === "puzzles");
    expect(puzzleNodes).toHaveLength(1);
    expect(puzzleNodes[0].id).toBe("caro-kann:puzzles");
    expect(puzzleNodes[0].title).toBe("Puzzles: Caro-Kann set");
  });

  it("puts the main line first when mainLines is supplied, with only its unit flagged", () => {
    const withMains = buildFocusPaths({
      repertoire,
      band: "1000-1199",
      mainLines: MAIN_LINES_FIXTURE,
    });
    const london = withMains[0];
    expect(focusLineIds(repertoire, "london", MAIN_LINES_FIXTURE)[0]).toBe(
      LONDON_MAIN,
    );
    expect(london.units[0].mainLine).toBe(true);
    expect(london.units[0].title).toBe(
      `Unit 1 · ${repertoire.openings.find((line) => line.id === LONDON_MAIN)?.name}`,
    );
    expect(london.units[0].nodes.map((node) => node.id)).toEqual([
      `london:u1:learn:${LONDON_MAIN}`,
      `london:u1:drill:${LONDON_MAIN}`,
    ]);
    expect(london.units.filter((unit) => unit.mainLine)).toHaveLength(1);
    const caro = withMains[1];
    expect(caro.units[0].mainLine).toBe(true);
    expect(caro.units[0].nodes[0].id).toBe(`caro-kann:u1:learn:${CARO_MAIN}`);
    expect(caro.units.filter((unit) => unit.mainLine)).toHaveLength(1);
    // The bundled curriculum main-lines content resolves the same main-first order.
    const built = buildFocusPaths({
      repertoire,
      band: "1000-1199",
      mainLines,
    });
    expect(built[0].units[0].mainLine).toBe(true);
    expect(built[0].units[0].nodes[0].id).toBe(`london:u1:learn:${LONDON_MAIN}`);
    expect(built[1].units[0].mainLine).toBe(true);
    expect(built[1].units[0].nodes[0].id).toBe(`caro-kann:u1:learn:${CARO_MAIN}`);
  });

  it("orders lines with the main line first excluding duplicates", () => {
    expect(orderLinesForFocus(["a", "b", "c"], "c")).toEqual(["c", "a", "b"]);
    expect(orderLinesForFocus(["a", "b", "c"], "b")).toEqual(["b", "a", "c"]);
    expect(orderLinesForFocus(["a", "b"], "missing")).toEqual(["a", "b"]);
    expect(orderLinesForFocus(["a", "b"], null)).toEqual(["a", "b"]);
  });

  it("covers every London and Caro-Kann repertoire line exactly once across the two paths", () => {
    const londonIds = focusLineIds(repertoire, "london");
    const caroIds = focusLineIds(repertoire, "caro-kann");
    expect(londonIds).toHaveLength(22);
    expect(caroIds).toHaveLength(110);
    const union = [...londonIds, ...caroIds];
    expect(new Set(union).size).toBe(132);
    for (const id of union) expect(knownLineIds.has(id)).toBe(true);
    for (const id of londonIds) expect(id.includes("london")).toBe(true);
    for (const id of caroIds) expect(id.includes("caro-kann")).toBe(true);
    // The expanded repertoire adds 7-opening lines beyond London/Caro.
    expect(repertoire.openings).toHaveLength(172);
  });

  it("keeps stable one-line node ids for the curated lines", () => {
    const london = paths[0];
    const caro = paths[1];
    const londonIds = new Set(focusPathNodes(london).map((node) => node.id));
    const caroIds = new Set(focusPathNodes(caro).map((node) => node.id));
    for (const [index, lineId] of LONDON_LINE_IDS.entries()) {
      const unit = index + 1;
      expect(londonIds.has(`london:u${unit}:learn:${lineId}`)).toBe(true);
      expect(londonIds.has(`london:u${unit}:drill:${lineId}`)).toBe(true);
    }
    for (const [index, lineId] of CARO_KANN_LINE_IDS.entries()) {
      const unit = index + 1;
      expect(caroIds.has(`caro-kann:u${unit}:learn:${lineId}`)).toBe(true);
      expect(caroIds.has(`caro-kann:u${unit}:drill:${lineId}`)).toBe(true);
    }
    expect(londonIds.has("london:puzzles")).toBe(true);
    expect(caroIds.has("caro-kann:puzzles")).toBe(true);
  });

  it("builds one continuous Tactics unit available in every band", () => {
    const tactics = paths[2];
    expect(tactics.available).toBe(true);
    expect(tactics.unavailableReason).toBeUndefined();
    expect(tactics.units).toHaveLength(1);
    expect(tactics.units[0].id).toBe("tactics:u1");
    expect(tactics.units[0].title).toBe("Unit 1 · Tactics basics");
    const nodes = focusPathNodes(tactics);
    expect(nodes).toHaveLength(1);
    expect(nodes[0]).toMatchObject({
      id: "tactics:u1:puzzles",
      kind: "puzzles",
      title: "Tactics set 1",
      puzzleFocus: "middlegame-tactics",
    });
    for (const band of BAND_IDS) {
      const bandPaths = buildFocusPaths({ repertoire, band, coachPack: null });
      expect(bandPaths[2].available).toBe(true);
      expect(bandPaths[2].unavailableReason).toBeUndefined();
      expect(bandPaths[2].units).toHaveLength(1);
    }
    expect(BAND_IDS).toContain("1600-1800");
  });

  it("marks Games unavailable without a coach pack or puzzles", () => {
    const games = paths[3];
    expect(games.available).toBe(false);
    expect(games.unavailableReason).toBe(GAMES_FOCUS_UNAVAILABLE_REASON);
    expect(games.units).toHaveLength(0);

    const emptyPackPaths = buildFocusPaths({
      repertoire,
      band: "1000-1199",
      coachPack: fakeCoachPack([], []),
    });
    expect(emptyPackPaths[3].available).toBe(false);
    expect(emptyPackPaths[3].unavailableReason).toBe(GAMES_FOCUS_UNAVAILABLE_REASON);
  });

  it("builds Games nodes from puzzles then crushPuzzles with titles and coachPuzzleId", () => {
    const pack = fakeCoachPack(
      [
        fakeCoachPuzzle("pz-1", "Missed a fork", "personal_puzzle"),
        fakeCoachPuzzle("pz-2", "Dropped a piece", "personal_puzzle"),
      ],
      [fakeCoachPuzzle("pz-3", "Punish the queen", "crush_puzzle")],
    );
    const games = buildFocusPaths({ repertoire, band: "1000-1199", coachPack: pack })[3];
    expect(games.available).toBe(true);
    expect(games.unavailableReason).toBeUndefined();
    expect(games.units).toHaveLength(1);
    const nodes = focusPathNodes(games);
    expect(nodes).toHaveLength(3);
    expect(nodes.map((node) => node.kind)).toEqual(["puzzle", "puzzle", "puzzle"]);
    expect(nodes.map((node) => node.coachPuzzleId)).toEqual(["pz-1", "pz-2", "pz-3"]);
    expect(nodes.map((node) => node.title)).toEqual([
      "Missed a fork",
      "Dropped a piece",
      "Punish the queen",
    ]);
  });

  it("defensively filters curated line ids missing from the repertoire", () => {
    const partial: Repertoire = {
      ...repertoire,
      openings: repertoire.openings.filter((opening) =>
        [LONDON_LINE_IDS[0], LONDON_LINE_IDS[2], LONDON_LINE_IDS[5], LONDON_LINE_IDS[7]].includes(
          opening.id,
        ),
      ),
    };
    const london = buildFocusPaths({ repertoire: partial, band: "1000-1199" })[0];
    expect(london.available).toBe(true);
    expect(london.units).toHaveLength(5);
    expect(focusPathNodes(london)).toHaveLength(4 * 2 + 1);
    expect(london.units[4].title).toBe("Unit 5 · Puzzles");

    const none: Repertoire = { ...repertoire, openings: [] };
    const missing = buildFocusPaths({ repertoire: none, band: "1000-1199" });
    expect(missing[0].available).toBe(false);
    expect(missing[0].units).toHaveLength(0);
    expect(missing[0].unavailableReason).toBeTruthy();
    expect(missing[1].available).toBe(false);
  });
});

describe("focus flow progress", () => {
  const paths = buildFocusPaths({ repertoire, band: "1000-1199", coachPack: null });
  const london = paths[0];

  it("starts empty and marks nodes complete with a timestamp", () => {
    const empty = emptyFocusFlowState();
    expect(empty).toEqual({ version: 1, lastFocus: null, focuses: {} });
    const first = focusPathNodes(london)[0];
    expect(isNodeComplete(empty, "london", first.id)).toBe(false);

    const state = completeFocusNode(empty, "london", first.id, "2026-12-20T10:00:00.000Z");
    expect(isNodeComplete(state, "london", first.id)).toBe(true);
    expect(state.focuses.london?.completed).toEqual([first.id]);
    expect(state.focuses.london?.updatedAt).toBe("2026-12-20T10:00:00.000Z");

    const again = completeFocusNode(state, "london", first.id, "2026-12-20T11:00:00.000Z");
    expect(again).toBe(state);
  });

  it("advances nextFocusNode in order and reports progress", () => {
    const nodes = focusPathNodes(london);
    const total = 45;
    let state = emptyFocusFlowState();
    expect(nextFocusNode(london, state)?.id).toBe(nodes[0].id);
    expect(focusPathProgress(london, state)).toEqual({ done: 0, total });

    state = completeFocusNode(state, "london", nodes[0].id);
    expect(nextFocusNode(london, state)?.id).toBe(nodes[1].id);
    expect(focusPathProgress(london, state)).toEqual({ done: 1, total });

    state = completeFocusNode(state, "london", nodes[1].id);
    expect(nextFocusNode(london, state)?.id).toBe(nodes[2].id);

    let all = emptyFocusFlowState();
    for (const node of nodes) all = completeFocusNode(all, "london", node.id);
    expect(nextFocusNode(london, all)).toBeNull();
    expect(focusPathProgress(london, all)).toEqual({ done: total, total });
  });

  it("ignores completed ids that are no longer part of the path", () => {
    const state = completeFocusNode(
      emptyFocusFlowState(),
      "london",
      "london:removed-node",
    );
    expect(focusPathProgress(london, state)).toEqual({ done: 0, total: 45 });
  });

  it("finds the next incomplete node after a node, wrapping, or null when done", () => {
    const nodes = focusPathNodes(london);
    let state = emptyFocusFlowState();
    expect(nextFocusNodeAfter(state, london, nodes[0].id)?.id).toBe(nodes[1].id);

    // Skip over already-complete nodes.
    state = completeFocusNode(state, "london", nodes[1].id);
    state = completeFocusNode(state, "london", nodes[2].id);
    expect(nextFocusNodeAfter(state, london, nodes[0].id)?.id).toBe(nodes[3].id);

    // From the last node, wrap to the first incomplete earlier node.
    expect(nextFocusNodeAfter(state, london, nodes[nodes.length - 1].id)?.id).toBe(
      nodes[0].id,
    );

    // Unknown node id starts scanning from the beginning.
    expect(nextFocusNodeAfter(state, london, "london:missing")?.id).toBe(nodes[0].id);

    let all = emptyFocusFlowState();
    for (const node of nodes) all = completeFocusNode(all, "london", node.id);
    expect(nextFocusNodeAfter(all, london, nodes[0].id)).toBeNull();
  });

  it("advances the single Tactics node via nextFocusNodeAfter", () => {
    const tactics = paths[2];
    const state = completeFocusNode(
      emptyFocusFlowState(),
      "tactics",
      "tactics:u1:puzzles",
    );
    expect(nextFocusNodeAfter(state, tactics, "tactics:u1:puzzles")).toBeNull();
  });

  it("selects and picks the current focus only when available", () => {
    const empty = emptyFocusFlowState();
    expect(pickCurrentFocus(empty, paths)).toBeNull();

    const selected = selectFocus(empty, "caro-kann");
    expect(selected.lastFocus).toBe("caro-kann");
    expect(selectFocus(selected, "caro-kann")).toBe(selected);
    expect(pickCurrentFocus(selected, paths)?.id).toBe("caro-kann");

    const gamesSelected = selectFocus(empty, "games");
    expect(pickCurrentFocus(gamesSelected, paths)).toBeNull();
  });

  it("returns null when the saved focus is unavailable", () => {
    const bandPaths = buildFocusPaths({ repertoire, band: "1600-1800", coachPack: null });
    // Tactics is available in every band now; Games stays unavailable without a coach pack.
    expect(pickCurrentFocus(selectFocus(emptyFocusFlowState(), "tactics"), bandPaths)?.id).toBe(
      "tactics",
    );
    const state = selectFocus(emptyFocusFlowState(), "games");
    expect(pickCurrentFocus(state, bandPaths)).toBeNull();
  });

  it("never reinterprets old per-unit puzzle completions or stale setProgress", () => {
    const london = paths[0];
    const caro = paths[1];
    const oldLondon = Array.from(
      { length: 8 },
      (_, index) => `london:u${index + 1}:puzzles`,
    );
    const oldCaro = Array.from(
      { length: 37 },
      (_, index) => `caro-kann:u${index + 1}:puzzles`,
    );
    const state = readFocusFlowState({
      version: 1,
      lastFocus: "london",
      focuses: {
        london: {
          completed: oldLondon,
          setProgress: {
            nodeId: "london:u1:puzzles",
            ids: ["p1", "p2", "p3", "p4", "p5"],
            index: 2,
          },
        },
        "caro-kann": {
          completed: oldCaro,
          setProgress: {
            nodeId: "caro-kann:u1:puzzles",
            ids: ["p1", "p2", "p3", "p4", "p5"],
            index: 2,
          },
        },
      },
    });
    expect(state.focuses.london?.completed).toHaveLength(8);
    expect(state.focuses["caro-kann"]?.completed).toHaveLength(37);
    // Old uK:puzzles completions are orphans: the new puzzles unit stays open.
    expect(isNodeComplete(state, "london", "london:puzzles")).toBe(false);
    expect(isNodeComplete(state, "caro-kann", "caro-kann:puzzles")).toBe(false);
    expect(focusPathProgress(london, state)).toEqual({ done: 0, total: 45 });
    expect(focusPathProgress(caro, state)).toEqual({ done: 0, total: 221 });
    expect(nextFocusNode(london, state)?.id).toBe("london:u1:learn:d02-queen-s-pawn-game-london-system");
    expect(
      focusSetProgressFor(state, "london", "london:puzzles"),
    ).toBeUndefined();
    expect(
      focusSetProgressFor(state, "caro-kann", "caro-kann:puzzles"),
    ).toBeUndefined();
    // A fresh setProgress for the new puzzles node still resumes.
    const current = saveFocusSetProgress(state, "london", {
      nodeId: "london:puzzles",
      ids: ["n1", "n2"],
      index: 1,
    });
    expect(focusSetProgressFor(current, "london", "london:puzzles")).toEqual({
      nodeId: "london:puzzles",
      ids: ["n1", "n2"],
      index: 1,
    });
  });

  it("loads saved progress with old tactics u2..u4 completions and keeps valid nodes", () => {
    const tactics = paths[2];
    const state = readFocusFlowState({
      version: 1,
      lastFocus: "tactics",
      focuses: {
        tactics: {
          completed: [
            "tactics:u1:puzzles",
            "tactics:u2:puzzles",
            "tactics:u3:puzzles",
            "tactics:u4:puzzles",
          ],
          updatedAt: "2026-12-20T10:00:00.000Z",
          setProgress: {
            nodeId: "tactics:u1:puzzles",
            ids: ["p1", "p2"],
            index: 1,
          },
        },
        london: {
          completed: [
            "london:u1:learn:" + LONDON_LINE_IDS[0],
            "london:u2:puzzles",
            "london:u4:puzzles",
          ],
          setProgress: {
            nodeId: "london:u4:puzzles",
            ids: ["p1"],
            index: 0,
          },
        },
      },
    });
    expect(state.focuses.tactics?.completed).toHaveLength(4);
    expect(state.focuses.tactics?.setProgress?.nodeId).toBe("tactics:u1:puzzles");
    expect(focusPathProgress(tactics, state)).toEqual({ done: 1, total: 1 });
    expect(isNodeComplete(state, "tactics", "tactics:u1:puzzles")).toBe(true);
    expect(nextFocusNode(tactics, state)).toBeNull();
    // Old London ids are tolerated; only the still-existing learn node counts.
    expect(focusPathProgress(london, state)).toEqual({ done: 1, total: 45 });
  });
});

describe("readFocusFlowState", () => {
  it("falls back to empty state for missing or invalid values", () => {
    expect(readFocusFlowState(undefined)).toEqual(emptyFocusFlowState());
    expect(readFocusFlowState(null)).toEqual(emptyFocusFlowState());
    expect(readFocusFlowState("nope")).toEqual(emptyFocusFlowState());
    expect(readFocusFlowState([])).toEqual(emptyFocusFlowState());
    expect(readFocusFlowState({ version: 2, lastFocus: "london", focuses: {} })).toEqual(
      emptyFocusFlowState(),
    );
  });

  it("validates and sanitises a stored state", () => {
    const parsed = readFocusFlowState({
      version: 1,
      lastFocus: "london",
      focuses: {
        london: {
          completed: ["a", "a", 4, "", "b"],
          updatedAt: "2026-12-20T10:00:00.000Z",
        },
        tactics: { completed: "not-an-array" },
        games: { completed: ["g1"] },
        bogus: { completed: ["x"] },
      },
    });
    expect(parsed.lastFocus).toBe("london");
    expect(parsed.focuses.london).toEqual({
      completed: ["a", "b"],
      updatedAt: "2026-12-20T10:00:00.000Z",
    });
    expect(parsed.focuses.games).toEqual({ completed: ["g1"] });
    expect(parsed.focuses.tactics).toBeUndefined();
    expect("bogus" in parsed.focuses).toBe(false);
  });

  it("normalises an invalid lastFocus to null", () => {
    const parsed = readFocusFlowState({
      version: 1,
      lastFocus: "unknown",
      focuses: {},
    });
    expect(parsed.lastFocus).toBeNull();
  });

  it("keeps a valid setProgress and drops invalid values", () => {
    const valid = readFocusFlowState({
      version: 1,
      lastFocus: "london",
      focuses: {
        london: {
          completed: [],
          setProgress: {
            nodeId: "london:u1:puzzles",
            ids: ["p1", "p2"],
            index: 1,
          },
        },
        tactics: {
          completed: [],
          setProgress: { nodeId: "tactics:u1:puzzles", ids: ["p1"], index: 2 },
        },
        "caro-kann": {
          completed: [],
          setProgress: { nodeId: "caro-kann:u1:puzzles", ids: [1], index: 0 },
        },
        games: {
          completed: [],
          setProgress: { nodeId: "", ids: ["p1"], index: 0 },
        },
      },
    });
    expect(valid.focuses.london?.setProgress).toEqual({
      nodeId: "london:u1:puzzles",
      ids: ["p1", "p2"],
      index: 1,
    });
    expect(valid.focuses.tactics?.setProgress).toBeUndefined();
    expect(valid.focuses["caro-kann"]?.setProgress).toBeUndefined();
    expect(valid.focuses.games?.setProgress).toBeUndefined();
  });

  it("clears setProgress when a node completes", () => {
    const state = saveFocusSetProgress(
      selectFocus(emptyFocusFlowState(), "london"),
      "london",
      { nodeId: "london:u1:puzzles", ids: ["p1", "p2"], index: 1 },
    );
    expect(state.focuses.london?.setProgress?.index).toBe(1);
    const completed = completeFocusNode(state, "london", "london:u1:puzzles");
    expect(completed.focuses.london?.completed).toContain("london:u1:puzzles");
    expect(completed.focuses.london?.setProgress).toBeUndefined();
  });
});

describe("focusSubtitle", () => {
  const paths = buildFocusPaths({ repertoire, band: "800-999", coachPack: null });
  const entry = (base: string, band: string, count: number) => ({
    key: `${base}:${band}`,
    base,
    band,
    count,
    rawBytes: 0,
    ratings: [800, 1800] as [number, number],
    motifs: {},
  });
  const corePack = {
    puzzles: [],
    manifest: [
      entry("london", "800-999", 9),
      entry("caro-kann", "800-999", 9),
      entry("middlegame-tactics", "800-999", 480),
      entry("london", "1600-1800", 9),
      entry("caro-kann", "1600-1800", 9),
      entry("middlegame-tactics", "1600-1800", 480),
    ],
  } as unknown as DecodedPuzzlePack;

  it("uses honest puzzle set sizes for each focus and band", () => {
    expect(focusSubtitle(paths[0], "800-999", corePack)).toBe(
      "White repertoire · lessons, drills and 5-puzzle sets",
    );
    expect(focusSubtitle(paths[1], "800-999", corePack)).toBe(
      "Black repertoire · lessons, drills and 5-puzzle sets",
    );
    expect(focusSubtitle(paths[2], "800-999", corePack)).toBe(
      "5-puzzle sets at your planned band",
    );
    expect(focusSubtitle(paths[2], "1600-1800", corePack)).toBe(
      "5-puzzle sets at your planned band",
    );
    expect(focusSubtitle(paths[0], "1600-1800", corePack)).toBe(
      "White repertoire · lessons, drills and 5-puzzle sets",
    );
    expect(focusSubtitle(paths[1], "1600-1800", corePack)).toBe(
      "Black repertoire · lessons, drills and 5-puzzle sets",
    );
  });

  it("uses a single size when the pool divides evenly, and generic copy without a pack", () => {
    const packed = {
      puzzles: [],
      manifest: [entry("london", "800-999", 8)],
    } as unknown as DecodedPuzzlePack;
    expect(focusSubtitle(paths[0], "800-999", packed)).toBe(
      "White repertoire · lessons, drills and 5-puzzle sets",
    );
    expect(focusSubtitle(paths[0], "800-999", null)).toBe(
      "White repertoire · lessons, drills and puzzle sets",
    );
    expect(focusSubtitle(paths[2], "800-999", null)).toBe(
      "5-puzzle sets at your planned band",
    );
  });

  it("keeps the fixed 5-puzzle wording for Tactics independent of pool or unit count", () => {
    const small = {
      puzzles: [],
      manifest: [entry("middlegame-tactics", "800-999", 3)],
    } as unknown as DecodedPuzzlePack;
    expect(focusSubtitle(paths[2], "800-999", small)).toBe(
      "5-puzzle sets at your planned band",
    );
    expect(focusSubtitle(paths[2], "1200-1399", null)).toBe(
      "5-puzzle sets at your planned band",
    );
  });

  it("uses pool-derived puzzle set label for opening paths", () => {
    const small = {
      puzzles: [],
      manifest: [entry("london", "800-999", 3)],
    } as unknown as DecodedPuzzlePack;
    expect(focusSubtitle(paths[0], "800-999", small)).toBe(
      "White repertoire · lessons, drills and 3-puzzle sets",
    );
  });
});

describe("slicePuzzlesForUnit", () => {
  interface Candidate {
    id: string;
    rating: number | null;
  }

  const pool: Candidate[] = [
    { id: "p7", rating: 1300 },
    { id: "p2", rating: 1000 },
    { id: "p9", rating: null },
    { id: "p1", rating: 1000 },
    { id: "p5", rating: 1200 },
    { id: "p3", rating: 1100 },
    { id: "p8", rating: 1400 },
    { id: "p4", rating: 1100 },
    { id: "p6", rating: 1200 },
    { id: "p10", rating: 1500 },
  ];

  it("parses the 1-based unit index from a node id", () => {
    expect(focusNodeUnitIndex("tactics:u2:puzzles")).toBe(2);
    expect(focusNodeUnitIndex("london:u4:puzzles")).toBe(4);
    expect(focusNodeUnitIndex("games:puzzle:pz-1")).toBeNull();
    expect(focusNodeUnitIndex("tactics:u0:puzzles")).toBeNull();
    expect(focusNodeUnitIndex("tactics:ux:puzzles")).toBeNull();
    expect(focusNodeUnitIndex("london:puzzles")).toBeNull();
  });

  it("sorts by rating then id and partitions deterministically across units", () => {
    const ordered = [
      "p1",
      "p2",
      "p3",
      "p4",
      "p5",
      "p6",
      "p7",
      "p8",
      "p10",
      "p9",
    ];
    const shuffled = [...pool].reverse();
    const seen: string[] = [];
    for (let unit = 1; unit <= 4; unit += 1) {
      const nodeId = `tactics:u${unit}:puzzles`;
      const slice = slicePuzzlesForUnit(pool, nodeId, 4);
      const sameSlice = slicePuzzlesForUnit(shuffled, nodeId, 4);
      expect(sameSlice.map((p) => p.id)).toEqual(slice.map((p) => p.id));
      expect(slice.length).toBeGreaterThan(0);
      seen.push(...slice.map((p) => p.id));
    }
    expect(seen).toEqual(ordered);
    expect(new Set(seen).size).toBe(pool.length);
    expect(slicePuzzlesForUnit(pool, "tactics:u1:puzzles", 4).map((p) => p.id)).toEqual([
      "p1",
      "p2",
    ]);
    expect(slicePuzzlesForUnit(pool, "tactics:u2:puzzles", 4).map((p) => p.id)).toEqual([
      "p3",
      "p4",
      "p5",
    ]);
    expect(slicePuzzlesForUnit(pool, "tactics:u3:puzzles", 4).map((p) => p.id)).toEqual([
      "p6",
      "p7",
    ]);
    expect(slicePuzzlesForUnit(pool, "tactics:u4:puzzles", 4).map((p) => p.id)).toEqual([
      "p8",
      "p10",
      "p9",
    ]);
  });

  it("falls back to the full sorted pool for empty slices and unknown nodes", () => {
    const two: Candidate[] = [
      { id: "b", rating: 1200 },
      { id: "a", rating: 900 },
    ];
    const allSorted = ["a", "b"];
    expect(slicePuzzlesForUnit(two, "tactics:u1:puzzles", 4).map((p) => p.id)).toEqual(
      allSorted,
    );
    expect(slicePuzzlesForUnit(two, "tactics:u2:puzzles", 4).map((p) => p.id)).toEqual([
      "a",
    ]);
    expect(slicePuzzlesForUnit(two, "tactics:u4:puzzles", 4).map((p) => p.id)).toEqual([
      "b",
    ]);
    expect(slicePuzzlesForUnit(two, "games:puzzle:pz-1", 4).map((p) => p.id)).toEqual(
      allSorted,
    );
    expect(slicePuzzlesForUnit([], "tactics:u1:puzzles", 4)).toEqual([]);
  });
});

describe("FocusPath typing sanity", () => {
  it("exposes units and nodes on built paths", () => {
    const paths: FocusPath[] = buildFocusPaths({
      repertoire,
      band: "1200-1399",
      coachPack: null,
    });
    expect(paths).toHaveLength(4);
    for (const path of paths) {
      expect(Array.isArray(path.units)).toBe(true);
      expect(typeof path.available).toBe("boolean");
    }
  });
});

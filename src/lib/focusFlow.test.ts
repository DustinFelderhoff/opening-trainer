import { describe, expect, it } from "vitest";
import { repertoire } from "../data";
import {
  CARO_KANN_LINE_IDS,
  GAMES_FOCUS_UNAVAILABLE_REASON,
  LONDON_LINE_IDS,
  TACTICS_AVAILABLE_BANDS,
} from "../data/focusPaths";
import type { CoachPack, CoachPuzzle } from "./coachPack";
import type { DecodedPuzzlePack } from "./codec";
import {
  buildFocusPaths,
  completeFocusNode,
  emptyFocusFlowState,
  focusNodeUnitIndex,
  focusPathNodes,
  focusPathProgress,
  focusSubtitle,
  isNodeComplete,
  nextFocusNode,
  pickCurrentFocus,
  readFocusFlowState,
  saveFocusSetProgress,
  selectFocus,
  slicePuzzlesForUnit,
  type FocusPath,
} from "./focusFlow";
import type { Repertoire } from "./types";

const knownLineIds = new Set(repertoire.openings.map((opening) => opening.id));

function fakeCoachPuzzle(id: string, title: string, type: CoachPuzzle["type"]): CoachPuzzle {
  return { id, title, type } as CoachPuzzle;
}

function fakeCoachPack(puzzles: CoachPuzzle[], crushPuzzles: CoachPuzzle[]): CoachPack {
  return { puzzles, crushPuzzles } as unknown as CoachPack;
}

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

  it("curated line ids all exist in the bundled repertoire", () => {
    expect(LONDON_LINE_IDS).toHaveLength(12);
    expect(CARO_KANN_LINE_IDS).toHaveLength(12);
    for (const id of [...LONDON_LINE_IDS, ...CARO_KANN_LINE_IDS]) {
      expect(knownLineIds.has(id)).toBe(true);
    }
  });

  it("builds 4 London units with 28 nodes and learn/drill/puzzles ordering", () => {
    const london = paths[0];
    expect(london.available).toBe(true);
    expect(london.units).toHaveLength(4);
    expect(london.units[0].title).toBe("Unit 1 · London basics");
    expect(london.units[0].nodes).toHaveLength(7);
    expect(london.units[0].nodes.map((node) => node.kind)).toEqual([
      "learn",
      "drill",
      "learn",
      "drill",
      "learn",
      "drill",
      "puzzles",
    ]);
    const nodes = focusPathNodes(london);
    expect(nodes).toHaveLength(28);
    expect(new Set(nodes.map((node) => node.id)).size).toBe(28);
    for (const node of nodes) {
      if (node.kind === "learn" || node.kind === "drill") {
        expect(node.lineId).toBeDefined();
        expect(knownLineIds.has(node.lineId ?? "")).toBe(true);
        expect(node.title.startsWith(node.kind === "learn" ? "Learn: " : "Drill: ")).toBe(
          true,
        );
      } else {
        expect(node.kind).toBe("puzzles");
        expect(node.puzzleFocus).toBe("london");
        expect(node.title).toBe("Puzzles: London set");
      }
    }
    const learnIds = nodes
      .filter((node) => node.kind === "learn")
      .map((node) => node.lineId);
    expect(learnIds).toEqual(LONDON_LINE_IDS);
  });

  it("builds 4 Caro-Kann units with 28 nodes", () => {
    const caro = paths[1];
    expect(caro.available).toBe(true);
    expect(caro.title).toBe("Caro-Kann Defense");
    expect(caro.units).toHaveLength(4);
    expect(caro.units[0].title).toBe("Unit 1 · Caro-Kann basics");
    const nodes = focusPathNodes(caro);
    expect(nodes).toHaveLength(28);
    const learnIds = nodes
      .filter((node) => node.kind === "learn")
      .map((node) => node.lineId);
    expect(learnIds).toEqual(CARO_KANN_LINE_IDS);
    const puzzleNodes = nodes.filter((node) => node.kind === "puzzles");
    expect(puzzleNodes).toHaveLength(4);
    for (const node of puzzleNodes) {
      expect(node.puzzleFocus).toBe("caro-kann");
      expect(node.title).toBe("Puzzles: Caro-Kann set");
    }
  });

  it("builds 4 Tactics units with one middlegame-tactics puzzle set each when the band has tactics", () => {
    const tactics = paths[2];
    expect(tactics.available).toBe(true);
    expect(tactics.unavailableReason).toBeUndefined();
    expect(tactics.units).toHaveLength(4);
    const nodes = focusPathNodes(tactics);
    expect(nodes).toHaveLength(4);
    expect(nodes.map((node) => node.title)).toEqual([
      "Tactics set 1",
      "Tactics set 2",
      "Tactics set 3",
      "Tactics set 4",
    ]);
    for (const node of nodes) {
      expect(node.kind).toBe("puzzles");
      expect(node.puzzleFocus).toBe("middlegame-tactics");
    }
  });

  it("marks Tactics unavailable on a band without tactics puzzles", () => {
    expect(TACTICS_AVAILABLE_BANDS).not.toContain("1600-1800");
    const bandPaths = buildFocusPaths({ repertoire, band: "1600-1800", coachPack: null });
    const tactics = bandPaths[2];
    expect(tactics.available).toBe(false);
    expect(tactics.unavailableReason).toContain("1600-1800");
    expect(tactics.units).toHaveLength(4);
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
    expect(london.units).toHaveLength(2);
    expect(focusPathNodes(london)).toHaveLength(7 + 3);
    expect(london.units[1].title).toBe("Unit 2 · London basics");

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
    let state = emptyFocusFlowState();
    expect(nextFocusNode(london, state)?.id).toBe(nodes[0].id);
    expect(focusPathProgress(london, state)).toEqual({ done: 0, total: 28 });

    state = completeFocusNode(state, "london", nodes[0].id);
    expect(nextFocusNode(london, state)?.id).toBe(nodes[1].id);
    expect(focusPathProgress(london, state)).toEqual({ done: 1, total: 28 });

    state = completeFocusNode(state, "london", nodes[1].id);
    expect(nextFocusNode(london, state)?.id).toBe(nodes[2].id);

    let all = emptyFocusFlowState();
    for (const node of nodes) all = completeFocusNode(all, "london", node.id);
    expect(nextFocusNode(london, all)).toBeNull();
    expect(focusPathProgress(london, all)).toEqual({ done: 28, total: 28 });
  });

  it("ignores completed ids that are no longer part of the path", () => {
    const state = completeFocusNode(
      emptyFocusFlowState(),
      "london",
      "london:removed-node",
    );
    expect(focusPathProgress(london, state)).toEqual({ done: 0, total: 28 });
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
    const state = selectFocus(emptyFocusFlowState(), "tactics");
    expect(pickCurrentFocus(state, bandPaths)).toBeNull();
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
    ],
  } as unknown as DecodedPuzzlePack;

  it("uses honest puzzle set sizes for each focus and band", () => {
    expect(focusSubtitle(paths[0], "800-999", corePack)).toBe(
      "White repertoire · lessons, drills and 2-3-puzzle sets",
    );
    expect(focusSubtitle(paths[1], "800-999", corePack)).toBe(
      "Black repertoire · lessons, drills and 2-3-puzzle sets",
    );
    expect(focusSubtitle(paths[2], "800-999", corePack)).toBe(
      "5-puzzle sets at your planned band",
    );
    expect(focusSubtitle(paths[2], "1600-1800", corePack)).toBe(
      "Puzzle sets at your planned band",
    );
    expect(focusSubtitle(paths[0], "1600-1800", corePack)).toBe(
      "White repertoire · lessons, drills and 2-3-puzzle sets",
    );
    expect(focusSubtitle(paths[1], "1600-1800", corePack)).toBe(
      "Black repertoire · lessons, drills and 2-3-puzzle sets",
    );
  });

  it("uses a single size when the pool divides evenly, and generic copy without a pack", () => {
    const packed = {
      puzzles: [],
      manifest: [entry("london", "800-999", 8)],
    } as unknown as DecodedPuzzlePack;
    expect(focusSubtitle(paths[0], "800-999", packed)).toBe(
      "White repertoire · lessons, drills and 2-puzzle sets",
    );
    expect(focusSubtitle(paths[0], "800-999", null)).toBe(
      "White repertoire · lessons, drills and puzzle sets",
    );
    expect(focusSubtitle(paths[2], "800-999", null)).toBe(
      "Puzzle sets at your planned band",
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

import { readFileSync } from "node:fs";
import { Chess } from "chess.js";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  parseLondonContent,
  type LondonContent,
} from "../lib/londonContent";
import { missMessage } from "../lib/londonTree";
import { OPENING_SPECS } from "../lib/openingSpec";
import { commitLondonNodeGrade, introduceLondonNode, isLondonNodeMastered, londonFamilyMastery, londonNodeStatus, londonPatternMastery, londonTreeMastery } from "../lib/londonSrs";
import { emptyProgress } from "../lib/progress";
import type { ProgressData } from "../lib/types";
import { newCard } from "../lib/srs";
import {
  LondonTrainerScreen,
  LondonTrainerView,
  applyTrainerAttempt,
  applyTrainerBack,
  applyTrainerCorrect,
  applyTrainerForward,
  applyTrainerHint,
  applyTrainerMiss,
  applyTrainerRetry,
  initialTrainerState,
  londonGradeTarget,
  openTrainerNode,
  type LondonTrainerViewProps,
  type TrainerState,
} from "./LondonTrainerScreen";

const { boardProps, uiButtons } = vi.hoisted(() => ({
  boardProps: { current: null as Record<string, unknown> | null },
  uiButtons: [] as Record<string, unknown>[],
}));

vi.mock("../components/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../components/ui")>();
  return {
    ...actual,
    Button: (props: Record<string, unknown>) => {
      uiButtons.push(props);
      return actual.Button(props as never);
    },
  };
});

vi.mock("../components/ChessBoard", () => ({
  ChessBoard: (props: Record<string, unknown>) => {
    boardProps.current = props;
    return null;
  },
}));

const content = parseLondonContent(
  JSON.parse(
    readFileSync(
      new URL("../../content/london/tree.json", import.meta.url),
      "utf8",
    ),
  ),
  JSON.parse(
    readFileSync(
      new URL("../../content/london/patterns.json", import.meta.url),
      "utf8",
    ),
  ),
)!;
const tree = content.tree;
const noop = () => {};
const leafNode = Object.values(tree.nodes).find((node) => node.terminal)!;
const leafId = leafNode.id;
const d5Child = tree.nodes["d5~Bf4"].replies[0].child;
const choiceNode = Object.values(tree.nodes).find(
  (node) => node.engine.londonChoice,
)!;
const exceptionNode = Object.values(tree.nodes).find(
  (node) => node.engine.exception,
)!;
const engineNode = Object.values(tree.nodes).find(
  (node) => node.chosenBy === "engine" && node.textSource === "engine",
)!;
let nf6Leaf = tree.nodes["nf6~Bf4"];
while (nf6Leaf.replies.length > 0) {
  nf6Leaf = tree.nodes[nf6Leaf.replies[0].child] ?? nf6Leaf;
  if (nf6Leaf.terminal) break;
}

function decoded(markup: string) {
  return markup
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ");
}

function headingOf(markup: string) {
  const start = markup.indexOf("data-coach-heading");
  const end = markup.indexOf("</p>", start);
  return markup.slice(start, end);
}

function renderView(
  state: TrainerState,
  contentOverride: LondonContent = content,
  overrides: Partial<LondonTrainerViewProps> = {},
) {
  boardProps.current = null;
  uiButtons.length = 0;
  return renderToStaticMarkup(
    <LondonTrainerView
      content={contentOverride}
      initialState={state}
      onExit={noop}
      {...overrides}
    />,
  );
}

function actionButtons(markup: string) {
  const actionsStart = markup.indexOf("data-practice-actions");
  if (actionsStart < 0) return [];
  return [...markup.slice(actionsStart).matchAll(/<button[^>]*>.*?<\/button>/g)].map(
    (match) => {
      const html = match[0];
      const text = html.replace(/<[^>]*>/g, "").replace(/&#x27;/g, "'");
      return { html, text, disabled: /disabled=""/.test(html) };
    },
  );
}

describe("London trainer state transitions", () => {
  it("starts at the root node in walkthrough", () => {
    const state = initialTrainerState(tree);
    expect(state.nodeId).toBe("root");
    expect(state.mode).toBe("walkthrough");
    expect(state.explain).toBe(true);
    expect(state.visited).toEqual(["root"]);
    expect(initialTrainerState(tree, "d5~Bf4").nodeId).toBe("d5~Bf4");
    expect(initialTrainerState(tree, "missing").nodeId).toBe("root");
  });

  it("opens unseen nodes as walkthrough and seen nodes as recall", () => {
    const state = initialTrainerState(tree, "d5~Bf4");
    const child = openTrainerNode(tree, state, d5Child);
    expect(child.mode).toBe("walkthrough");
    expect(child.visited).toEqual(["d5~Bf4", d5Child]);
    expect(child.explain).toBe(true);
    const again = openTrainerNode(tree, child, "d5~Bf4");
    expect(again.mode).toBe("recall");
    expect(again.visited).toEqual(["d5~Bf4", d5Child]);
    expect(openTrainerNode(tree, state, "missing")).toBe(state);
  });

  it("auto-plays the main reply to the child and stops at leaf", () => {
    const state = { ...initialTrainerState(tree, "d5~Bf4"), mode: "recall" as const };
    const next = applyTrainerCorrect(tree, state);
    expect(next.nodeId).toBe(d5Child);
    expect(next.mode).toBe("walkthrough");
    expect(next.missPlayed).toBeNull();

    const leaf = applyTrainerCorrect(tree, {
      ...initialTrainerState(tree, leafId),
      mode: "recall",
    });
    expect(leaf.nodeId).toBe(leafId);
    expect(leaf.mode).toBe("leaf");
    expect(leaf.finalFen).toContain(" b ");
    expect(leaf.finalFen).not.toBe(tree.nodes[leafId].fen);
  });

  it("handles miss, hint, retry and browse bounds", () => {
    const base = { ...initialTrainerState(tree, "d5~Bf4"), mode: "recall" as const };
    const missed = applyTrainerMiss(base, "Bf4");
    expect(missed.mode).toBe("miss");
    expect(missed.missPlayed).toBe("Bf4");
    const hinted = applyTrainerHint(base);
    expect(hinted.hintShown).toBe(true);
    expect(hinted.hintUsed).toBe(true);
    const retried = applyTrainerRetry(missed);
    expect(retried.mode).toBe("recall");
    expect(retried.hintUsed).toBe(false);
    expect(retried.missPlayed).toBeNull();

    const back1 = applyTrainerBack(base, tree);
    expect(back1.browsePly).toBe(1);
    const back0 = applyTrainerBack(back1, tree);
    expect(back0.browsePly).toBe(0);
    expect(applyTrainerBack(back0, tree).browsePly).toBe(0);
    const forward = applyTrainerForward(back0, tree);
    expect(forward.browsePly).toBe(1);
    expect(applyTrainerForward(forward, tree).browsePly).toBeNull();
    expect(applyTrainerForward(base, tree).browsePly).toBeNull();
    expect(applyTrainerBack({ ...base, nodeId: "root" }, tree).browsePly).toBeNull();
    expect(applyTrainerBack({ ...base, mode: "leaf" }, tree).browsePly).toBeNull();
  });

  it("marks failed on hint/miss for the rest of the node visit", () => {
    const base = { ...initialTrainerState(tree, "d5~Bf4"), mode: "recall" as const };
    const missed = applyTrainerMiss(base, "Bf4");
    expect(missed.failed).toBe(true);
    expect(missed.failed).toBe(true);
    const retried = applyTrainerRetry(missed);
    expect(retried.failed).toBe(true);
    const hinted = applyTrainerHint(base);
    expect(hinted.failed).toBe(true);
    expect(hinted.graded).toBe(true);
    const child = applyTrainerCorrect(tree, retried);
    expect(child.failed).toBe(false);
  });

  it("accepts walkthrough and recall moves while browsing and other modes ignore them", () => {
    const node = tree.nodes["d5~Bf4"];
    const from = node.correctUci.slice(0, 2);
    const to = node.correctUci.slice(2, 4);
    const walkthrough = initialTrainerState(tree, "d5~Bf4");

    const walked = applyTrainerAttempt(tree, walkthrough, from, to);
    expect(walked.outcome).toBe("correct");
    expect(walked.introduce).toBe(true);
    expect(walked.grade).toBe(true);
    expect(walked.next.nodeId).toBe(d5Child);
    expect(walked.next.mode).toBe("walkthrough");
    expect(walked.next.visited).toEqual(["d5~Bf4", d5Child]);

    const visitedChild = { ...walkthrough, visited: [walkthrough.nodeId, d5Child] };
    const revisit = applyTrainerAttempt(tree, visitedChild, from, to);
    expect(revisit.next.nodeId).toBe(d5Child);
    expect(revisit.next.mode).toBe("recall");
    expect(revisit.introduce).toBe(true);

    const recall = { ...walkthrough, mode: "recall" as const };
    const recalled = applyTrainerAttempt(tree, recall, from, to);
    expect(recalled.outcome).toBe("correct");
    expect(recalled.introduce).toBe(false);
    expect(recalled.grade).toBe(true);

    const alt = node.alternatives[0];
    const wrong = applyTrainerAttempt(
      tree,
      walkthrough,
      alt.uci.slice(0, 2),
      alt.uci.slice(2, 4),
    );
    expect(wrong.outcome).toBe("wrong");
    expect(wrong.introduce).toBe(false);
    expect(wrong.grade).toBe(false);
    expect(wrong.next.mode).toBe("miss");
    expect(wrong.next.missPlayed).toBe(alt.san);
    expect(wrong.next.failed).toBe(true);

    const browsing = { ...walkthrough, browsePly: 1 };
    const browsingAttempt = applyTrainerAttempt(tree, browsing, from, to);
    expect(browsingAttempt.outcome).toBe("ignored");
    expect(browsingAttempt.next).toBe(browsing);
    expect(browsingAttempt.introduce).toBe(false);
    expect(browsingAttempt.grade).toBeNull();

    const missState = applyTrainerMiss(recall, alt.san);
    const missAttempt = applyTrainerAttempt(tree, missState, from, to);
    // A miss no longer blocks the board: the right move goes through, still graded as failed.
    expect(missAttempt.outcome).toBe("correct");
    expect(missAttempt.grade).toBe(false);
    const leafLeftAfter = applyTrainerAttempt(tree, { ...missState, mode: "leaf" }, from, to);
    expect(leafLeftAfter.outcome).toBe("ignored");

    const illegal = applyTrainerAttempt(tree, walkthrough, "e7", "e5");
    expect(illegal.outcome).toBe("ignored");
    expect(illegal.next).toBe(walkthrough);
    expect(illegal.grade).toBeNull();

    const leafAttempt = applyTrainerAttempt(
      tree,
      initialTrainerState(tree, leafId),
      tree.nodes[leafId].correctUci.slice(0, 2),
      tree.nodes[leafId].correctUci.slice(2, 4),
    );
    expect(leafAttempt.outcome).toBe("correct");
    expect(leafAttempt.introduce).toBe(true);
    expect(leafAttempt.grade).toBe(true);
    expect(leafAttempt.next.mode).toBe("leaf");
    expect(leafAttempt.next.nodeId).toBe(leafId);

    const afterHint = applyTrainerAttempt(
      tree,
      applyTrainerHint(recall),
      from,
      to,
    );
    expect(afterHint.outcome).toBe("correct");
    expect(afterHint.grade).toBe(false);
  });

  it("opens known nodes from progress as recall and new nodes as walkthrough", () => {
    const progress: ProgressData = {
      cards: {
        "london:root": newCard("london:root", "2026-12-23"),
      },
      reviews: [],
      streak: { current: 0, longest: 0, lastReviewDate: null },
      introduced: {},
    };
    expect(initialTrainerState(tree, "root", progress).mode).toBe("recall");
    expect(initialTrainerState(tree, "d5~Bf4", progress).mode).toBe(
      "walkthrough",
    );
    const state = initialTrainerState(tree, "d5~Bf4", progress);
    expect(openTrainerNode(tree, state, "root", progress).mode).toBe("recall");
    expect(openTrainerNode(tree, state, d5Child, progress).mode).toBe(
      "walkthrough",
    );
  });
});

describe("LondonTrainerView", () => {
  it("renders the walkthrough shell with why, Explain toggle, interactive board and Back/Forward", () => {
    const d5 = tree.nodes["d5~Bf4"];
    const from = d5.correctUci.slice(0, 2);
    const to = d5.correctUci.slice(2, 4);
    const out = renderView(initialTrainerState(tree, "d5~Bf4"));
    const text = decoded(out);
    expect(out).toContain("player-screen");
    expect(out.match(/role="progressbar"/g)).toHaveLength(1);
    expect(out.match(/role="status"/g)).toHaveLength(1);
    expect(out.match(/<h1/g)).toHaveLength(1);
    expect(out.match(/data-status-line=/g)).toHaveLength(1);
    expect(out.match(/h-28/g)).toHaveLength(2);
    expect(out).not.toContain("h-20");
    expect(out).toContain("Black played d5");
    expect(text).toContain(d5.why);
    expect(text).not.toContain("Pattern:");
    expect(text).not.toContain(`Play ${d5.correct} (${from} → ${to}).`);
    expect(out).toContain('role="switch"');
    expect(out).toContain('aria-checked="true"');
    expect(out).not.toContain("Try it");
    expect(actionButtons(out).map((button) => button.text)).toEqual([
      "Back",
      "Forward",
    ]);
    expect(actionButtons(out)[0].disabled).toBe(false);
    expect(actionButtons(out)[1].disabled).toBe(true);
    expect(boardProps.current?.interactiveColor).toBe("white");
    expect(boardProps.current?.fen).toBe(d5.fen);
    expect(boardProps.current?.markers).toEqual([
      { square: from, kind: "danger" },
      { square: to, kind: "target" },
    ]);
    expect(boardProps.current?.arrows).toEqual([
      { from, to, kind: "warning" },
    ]);
    const description = String(boardProps.current?.ariaDescription);
    expect(description).toContain("Interactive.");
    expect(description).toContain(
      `Best move ${d5.correct} from ${from} to ${to}.`,
    );
    expect(out).not.toContain("Computer says");
  });

  it("uses the root heading and switches between why and prompt with Explain", () => {
    const root = initialTrainerState(tree, "root");
    const rootNode = tree.nodes.root;
    const out = renderView(root);
    expect(out).toContain("White to move");
    expect(decoded(out)).toContain(rootNode.why);
    expect(decoded(out)).not.toContain(rootNode.prompt);
    expect(actionButtons(out).map((button) => button.text)).toEqual([
      "Back",
      "Forward",
    ]);
    expect(actionButtons(out)[0].disabled).toBe(true);
    expect(actionButtons(out)[1].disabled).toBe(true);
    expect(boardProps.current?.markers).toEqual([
      { square: "d2", kind: "danger" },
      { square: "d4", kind: "target" },
    ]);

    const off = renderView({ ...root, explain: false });
    expect(off).toContain('aria-checked="false"');
    expect(decoded(off)).not.toContain(rootNode.why);
    expect(decoded(off)).toContain(rootNode.prompt);
    expect(boardProps.current?.interactiveColor).toBe("white");
  });

  it("keeps the tall bubble and the board row single-child in every London state", () => {
    const d5 = tree.nodes["d5~Bf4"];
    const states: TrainerState[] = [
      initialTrainerState(tree, "d5~Bf4"),
      { ...initialTrainerState(tree, "d5~Bf4"), mode: "recall" },
      { ...initialTrainerState(tree, "d5~Bf4"), mode: "recall", hintShown: true, hintUsed: true },
      applyTrainerMiss(initialTrainerState(tree, "d5~Bf4"), d5.alternatives[0].san),
      { ...initialTrainerState(tree, "d5~Bf4"), mode: "recall", browsePly: 1 },
      applyTrainerCorrect(tree, {
        ...initialTrainerState(tree, nf6Leaf.id),
        mode: "recall",
      }),
      {
        ...initialTrainerState(tree, "nf6~Bf4"),
        mode: "recall",
        side: {
          kind: "lesson",
          id: tree.sideLessons![0].id,
          done: false,
          missed: null,
        },
      },
    ];
    for (const state of states) {
      const out = renderView(state);
      expect(out.match(/h-28/g), state.mode).toHaveLength(2);
      expect(out, state.mode).not.toContain("h-20");
      expect(out, state.mode).toContain(
        '<div class="puzzle-board-area"></div>',
      );
    }
  });

  it("renders recall with interactive board, prompt only and Hint/Back/Forward", () => {
    const out = renderView({
      ...initialTrainerState(tree, "d5~Bf4"),
      mode: "recall",
    });
    const text = decoded(out);
    expect(out).toContain("Black played d5");
    expect(text).toContain(tree.nodes["d5~Bf4"].prompt);
    expect(text).not.toContain(tree.nodes["d5~Bf4"].why);
    expect(actionButtons(out).map((button) => button.text)).toEqual([
      "Hint",
      "Back",
      "Forward",
    ]);
    expect(actionButtons(out)[0].disabled).toBe(false);
    expect(actionButtons(out)[1].disabled).toBe(false);
    expect(actionButtons(out)[2].disabled).toBe(true);
    expect(out).not.toContain('role="switch"');
    expect(boardProps.current?.interactiveColor).toBe("white");
    expect(boardProps.current?.markers).toEqual([]);
    expect(boardProps.current?.arrows).toEqual([]);
  });

  it("shows the hint move and markers without auto-playing", () => {
    const d5 = tree.nodes["d5~Bf4"];
    const from = d5.correctUci.slice(0, 2);
    const to = d5.correctUci.slice(2, 4);
    const out = renderView({
      ...initialTrainerState(tree, "d5~Bf4"),
      mode: "recall",
      hintShown: true,
      hintUsed: true,
    });
    expect(out).toContain('data-coach-bubble="warning"');
    expect(out).toContain('data-status-line="warning"');
    expect(decoded(out)).toContain(`Play ${d5.correct} (${from} → ${to})`);
    expect(decoded(out)).not.toContain(d5.why);
    expect(actionButtons(out)[0].disabled).toBe(true);
    expect(boardProps.current?.interactiveColor).toBe("white");
    expect(boardProps.current?.markers).toEqual([
      { square: from, kind: "danger" },
      { square: to, kind: "target" },
    ]);
  });

  it("renders the miss eval from stored numbers with retry from the same node", () => {
    const node = tree.nodes["d5~Bf4"];
    const alt = node.alternatives[0];
    const missed = applyTrainerMiss(
      { ...initialTrainerState(tree, "d5~Bf4"), mode: "recall" },
      alt.san,
    );
    const out = renderView(missed);
    const text = decoded(out);
    expect(out).toContain(`Miss — ${alt.san}`);
    expect(out).toContain('data-coach-bubble="warning"');
    expect(text).toContain(missMessage(node, alt.san));
    expect(text.length).toBeGreaterThan(0);
    expect(text).not.toContain("Stockfish");
    expect(text).not.toMatch(/centipawn|\bengine\b|\[CONFIRM\]|[+−]\d+\.\d+/i);
    if (node.engine.label) {
      expect(String(boardProps.current?.ariaDescription)).toContain(
        node.engine.label,
      );
      expect(text).not.toContain(node.engine.label);
    }
    expect(actionButtons(out).map((button) => button.text)).toEqual([
      "Back",
      "Forward",
    ]);
    expect(out).not.toContain("Try again");
    expect(boardProps.current?.interactiveColor).toBe("white");
    expect(boardProps.current?.fen).toBe(node.fen);
    expect(boardProps.current?.markers).toContainEqual({
      square: node.correctUci.slice(0, 2),
      kind: "danger",
    });
  });

  it("renders leaf Branch complete with plan text and side offers inside the bubble", () => {
    const state = applyTrainerCorrect(tree, {
      ...initialTrainerState(tree, nf6Leaf.id),
      mode: "recall",
    });
    const out = renderView(state);
    const text = decoded(out);
    expect(out).toContain("Branch complete");
    expect(out).toContain('data-coach-bubble="success"');
    expect(out).toContain('data-status-line="success"');
    expect(out).toContain(`data-middlegame-plan="${nf6Leaf.middlegamePlan}"`);
    const plan = tree.middlegameEntry!.plans!.find(
      (item) => item.id === nf6Leaf.middlegamePlan,
    )!;
    expect(text).toContain(`Middlegame plan: ${plan.name}.`);
    expect(text).not.toContain("Line complete. Next position is ready.");
    expect(text).toContain(plan.structure);
    expect(text).toContain(plan.pieceTargets);
    expect(text).toContain(plan.pawnBreaks);
    expect(text).toContain(plan.blackCounterplay);
    const coachStart = out.indexOf('aria-label="Coach"');
    const coachEnd = out.indexOf("data-practice-meter");
    const planIndex = out.indexOf("data-middlegame-plan");
    const sideIndex = out.indexOf("data-side-options");
    expect(planIndex).toBeGreaterThan(coachStart);
    expect(planIndex).toBeLessThan(coachEnd);
    expect(sideIndex).toBeGreaterThan(coachStart);
    expect(sideIndex).toBeLessThan(coachEnd);
    const sideMarkup = out.slice(sideIndex, coachEnd);
    expect(sideMarkup).toContain("min-h-11");
    expect(sideMarkup).toContain("w-full");
    expect(out).toContain("Another way players handle this");
    expect(out).toContain("Jobava London");
    expect(text).toContain("2.Nc3");
    expect(actionButtons(out).map((button) => button.text)).toEqual([
      "Next position",
      "Next family",
    ]);
    expect(boardProps.current?.interactiveColor).toBeUndefined();
    expect(boardProps.current?.fen).toBe(state.finalFen);
    expect(out).not.toContain('role="switch"');
    expect(out).toContain('<div class="puzzle-board-area"></div>');
  });

  it("browses the node path read-only with Reviewing/Starting position", () => {
    const browsing = renderView({
      ...initialTrainerState(tree, "d5~Bf4"),
      mode: "recall",
      browsePly: 1,
    });
    expect(decoded(browsing)).toContain("Reviewing 1. d4.");
    expect(browsing).toContain('data-coach-bubble="muted"');
    expect(boardProps.current?.interactiveColor).toBeUndefined();
    expect(boardProps.current?.fen).toContain(
      "rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR",
    );
    expect(boardProps.current?.markers).toEqual([]);
    expect(actionButtons(browsing)[0].disabled).toBe(true);
    expect(actionButtons(browsing)[1].disabled).toBe(false);
    expect(actionButtons(browsing)[2].disabled).toBe(false);

    const start = renderView({
      ...initialTrainerState(tree, "d5~Bf4"),
      mode: "recall",
      browsePly: 0,
    });
    expect(decoded(start)).toContain("Starting position.");
    expect(actionButtons(start)[1].disabled).toBe(true);
    expect(actionButtons(start)[2].disabled).toBe(false);

    const walkBrowse = renderView({
      ...initialTrainerState(tree, "d5~Bf4"),
      browsePly: 1,
    });
    expect(decoded(walkBrowse)).toContain("Reviewing 1. d4.");
    expect(boardProps.current?.interactiveColor).toBeUndefined();
    expect(boardProps.current?.markers).toEqual([]);
    expect(actionButtons(walkBrowse).map((button) => button.text)).toEqual([
      "Back",
      "Forward",
    ]);
    expect(actionButtons(walkBrowse)[0].disabled).toBe(false);
    expect(actionButtons(walkBrowse)[1].disabled).toBe(false);
  });

  it("shows Computer says only when chosenBy and textSource are both engine", () => {
    const engineId = engineNode.id;
    const node = engineNode;
    const out = renderView(initialTrainerState(tree, engineId));
    expect(headingOf(out)).toContain("Computer says");
    expect(headingOf(out)).not.toContain("Engine says");
    expect(headingOf(out)).toContain("ml-auto min-w-0 max-w-[45%] shrink");
    expect(out).toContain("bg-amber text-white");
    expect(boardProps.current?.interactiveColor).toBe("white");

    const authored = structuredClone(content);
    authored.tree.nodes[engineId] = { ...node, textSource: "authored" };
    const authoredOut = renderView(
      initialTrainerState(authored.tree, engineId),
      authored,
    );
    expect(headingOf(authoredOut)).not.toContain("Computer says");
    expect(headingOf(authoredOut)).not.toContain("ml-auto");

    const book = structuredClone(content);
    book.tree.nodes[engineId] = {
      ...node,
      textSource: "engine",
      chosenBy: "london-book",
    };
    const bookOut = renderView(initialTrainerState(book.tree, engineId), book);
    expect(headingOf(bookOut)).not.toContain("Computer says");
    expect(headingOf(bookOut)).not.toContain("ml-auto");
  });

  it("shows short London choice (warn) and exception (alert) badges and keeps labels in ariaDescription", () => {
    const choiceOut = renderView(initialTrainerState(tree, choiceNode.id));
    const choiceHeading = headingOf(choiceOut);
    expect(choiceHeading).toContain("London choice");
    expect(choiceHeading).toContain("bg-amber-soft text-amber-text");
    expect(choiceHeading).not.toContain("Computer says");
    expect(decoded(choiceOut)).toContain(choiceNode.why);
    expect(decoded(choiceOut)).not.toContain(choiceNode.engine.label!);
    expect(String(boardProps.current?.ariaDescription)).toContain(
      `Best: ${choiceNode.engine.label!}`,
    );
    expect(String(boardProps.current?.ariaDescription)).not.toMatch(
      /Engine:/i,
    );

    const exceptionOut = renderView(
      { ...initialTrainerState(tree, exceptionNode.id), explain: false },
    );
    const exceptionHeading = headingOf(exceptionOut);
    expect(exceptionHeading).toContain("Exception");
    expect(exceptionHeading).toContain("bg-brick-soft text-brick-text");
    expect(exceptionHeading).not.toContain("[CONFIRM]");
    expect(decoded(exceptionOut)).toContain(exceptionNode.engine.londonMove!);
    expect(decoded(exceptionOut)).toContain(exceptionNode.why);
    expect(decoded(exceptionOut)).not.toContain(exceptionNode.engine.label!);
    expect(String(boardProps.current?.ariaDescription)).toContain(
      `Best: ${exceptionNode.engine.label!}`,
    );
    expect(String(boardProps.current?.ariaDescription)).not.toMatch(
      /Engine:/i,
    );

    const lesson = tree.sideLessons![0];
    const lessonState: TrainerState = {
      ...initialTrainerState(tree, "nf6~Bf4"),
      mode: "recall",
      side: { kind: "lesson", id: lesson.id, done: false, missed: null },
    };
    const onGrade = vi.fn();
    renderView(lessonState, content, { onGrade });
    expect(boardProps.current?.fen).toBe(lesson.sharedPosition);
    const attempt = boardProps.current?.onAttempt as (
      from: string,
      to: string,
    ) => string;
    const altUci = lesson.alternativeUci!;
    expect(attempt(altUci.slice(0, 2), altUci.slice(2, 4))).toBe("correct");
    expect(onGrade).toHaveBeenCalledWith(`side:${lesson.id}`, true);
    const doneMarkup = renderView(
      { ...lessonState, side: { kind: "lesson", id: lesson.id, done: true, missed: null } },
    );
    const doneText = decoded(doneMarkup);
    expect(doneText).toContain(lesson.why!);
    const sideTail = `After ${lesson.alternativeMove}: ${lesson.tailAfterAlternative!.join(" ")}`;
    if (`${lesson.why!.trim()} ${sideTail}`.length <= 110) {
      expect(doneText).toContain(sideTail);
    } else {
      expect(doneText).not.toContain(sideTail);
    }

    const confirmContent = structuredClone(content);
    confirmContent.tree.sideLessons![0].engine = {
      ...(confirmContent.tree.sideLessons![0].engine ?? {}),
      label: "[CONFIRM] London exception (engine prefers a long alternative)",
    };
    const confirmOut = renderView(lessonState, confirmContent);
    const confirmHeading = headingOf(confirmOut);
    expect(confirmHeading).toContain("Exception");
    expect(confirmHeading).toContain("bg-brick-soft text-brick-text");
    expect(confirmHeading).not.toContain("[CONFIRM]");
    expect(decoded(confirmOut)).not.toContain("[CONFIRM]");
    expect(String(boardProps.current?.ariaDescription)).toContain(
      "[CONFIRM] London exception",
    );
    expect(String(boardProps.current?.ariaDescription)).not.toMatch(
      /Engine:/i,
    );

    onGrade.mockClear();
    renderView(
      { ...initialTrainerState(tree, "nf6~Bf4"), mode: "recall" },
      content,
      { onGrade },
    );
    const mainAttempt = boardProps.current?.onAttempt as (
      from: string,
      to: string,
    ) => string;
    expect(mainAttempt(altUci.slice(0, 2), altUci.slice(2, 4))).toBe("wrong");
    expect(onGrade).toHaveBeenCalledWith("nf6~Bf4", false, expect.anything());

    const family = tree.sideFamilies![0];
    const rootSide = family.nodes[family.rootSideNode];
    onGrade.mockClear();
    renderView(
      {
        ...initialTrainerState(tree, "nf6~Bf4"),
        mode: "recall",
        side: {
          kind: "family",
          familyId: family.id,
          nodeId: family.rootSideNode,
          done: false,
          missed: null,
        },
      },
      content,
      { onGrade },
    );
    expect(boardProps.current?.fen).toBe(rootSide.fen);
    const familyAttempt = boardProps.current?.onAttempt as (
      from: string,
      to: string,
    ) => string;
    expect(
      familyAttempt(
        rootSide.correctUci!.slice(0, 2),
        rootSide.correctUci!.slice(2, 4),
      ),
    ).toBe("correct");
    expect(onGrade).toHaveBeenCalledWith(
      `side:${family.id}:${family.rootSideNode}`,
      true,
    );
  });

  it("renders the offline/loading shell before content resolves", () => {
    const out = renderToStaticMarkup(<LondonTrainerScreen onExit={noop} />);
    expect(out).toContain("London System");
    expect(out).toContain("Loading London…");
  });

  it("records introduction on the first walkthrough move and grades a miss/hint once, leaving retry ungraded", () => {
    const onIntroduce = vi.fn();
    const walkGrade = vi.fn();
    renderView(initialTrainerState(tree, "root"), content, {
      onIntroduce,
      onGrade: walkGrade,
    });
    const wrongWalk = boardProps.current?.onAttempt as (
      from: string,
      to: string,
    ) => string;
    expect(wrongWalk("e2", "e4")).toBe("wrong");
    expect(onIntroduce).not.toHaveBeenCalled();
    expect(walkGrade).toHaveBeenCalledTimes(1);
    expect(walkGrade).toHaveBeenCalledWith("root", false, expect.anything());

    walkGrade.mockClear();
    renderView(initialTrainerState(tree, "root"), content, {
      onIntroduce,
      onGrade: walkGrade,
    });
    const correctWalk = boardProps.current?.onAttempt as (
      from: string,
      to: string,
    ) => string;
    expect(correctWalk("d2", "d4")).toBe("correct");
    expect(correctWalk("d2", "d4")).toBe("correct");
    expect(onIntroduce).toHaveBeenCalledTimes(1);
    expect(onIntroduce).toHaveBeenCalledWith("root");
    expect(walkGrade).toHaveBeenCalledTimes(1);
    expect(walkGrade).toHaveBeenCalledWith("root", true);

    const onGrade = vi.fn();
    renderView(
      { ...initialTrainerState(tree, "root"), mode: "recall" },
      content,
      { onGrade },
    );
    const attempt = boardProps.current?.onAttempt as (
      from: string,
      to: string,
    ) => string;
    expect(attempt("e2", "e4")).toBe("wrong");
    expect(onGrade).toHaveBeenCalledTimes(1);
    expect(onGrade).toHaveBeenCalledWith("root", false, expect.anything());

    onGrade.mockClear();
    const missed = applyTrainerMiss(
      { ...initialTrainerState(tree, "root"), mode: "recall" },
      "e4",
    );
    renderView(applyTrainerRetry(missed), content, { onGrade });
    const retry = boardProps.current?.onAttempt as (
      from: string,
      to: string,
    ) => string;
    expect(retry("d2", "d4")).toBe("correct");
    expect(onGrade).not.toHaveBeenCalled();

    onGrade.mockClear();
    renderView(
      { ...initialTrainerState(tree, "root"), mode: "recall", failed: false },
      content,
      { onGrade },
    );
    const clean = boardProps.current?.onAttempt as (
      from: string,
      to: string,
    ) => string;
    expect(clean("d2", "d4")).toBe("correct");
    expect(onGrade).toHaveBeenCalledTimes(1);
    expect(onGrade).toHaveBeenCalledWith("root", true);

    onGrade.mockClear();
    renderView(
      {
        ...initialTrainerState(tree, "root"),
        mode: "recall",
        failed: false,
      },
      content,
      { onGrade },
    );
    const hintButton = uiButtons.find((button) => button.children === "Hint");
    expect(hintButton).toBeTruthy();
    (hintButton!.onClick as () => void)();
    expect(onGrade).toHaveBeenCalledTimes(1);
    expect(onGrade).toHaveBeenCalledWith("root", false, expect.anything());
    onGrade.mockClear();
    renderView(
      applyTrainerHint({
        ...initialTrainerState(tree, "root"),
        mode: "recall",
      }),
      content,
      { onGrade },
    );
    const hinted = boardProps.current?.onAttempt as (
      from: string,
      to: string,
    ) => string;
    expect(hinted("d2", "d4")).toBe("correct");
    expect(onGrade).not.toHaveBeenCalled();

    let progress = introduceLondonNode(emptyProgress(), "root", "2026-12-23");
    const gradeOnce = (nodeId: string, passed: boolean) => {
      progress = commitLondonNodeGrade(
        progress,
        nodeId,
        passed,
        true,
        "2026-12-23",
        "2026-12-23T12:00:00.000Z",
        { white: ["root"], black: [] },
      ).progress;
    };
    renderView(
      { ...initialTrainerState(tree, "root"), mode: "recall" },
      content,
      { onGrade: gradeOnce },
    );
    const missAttempt = boardProps.current?.onAttempt as (
      from: string,
      to: string,
    ) => string;
    expect(missAttempt("e2", "e4")).toBe("wrong");
    expect(progress.reviews).toHaveLength(1);
    expect(progress.reviews[0]).toMatchObject({
      lineId: "london:root",
      passed: false,
      mode: "session",
    });
    expect(progress.cards["london:root"].lapses).toBe(1);
    expect(progress.cards["london:root"].due).toBe("2026-12-23");
    renderView(applyTrainerRetry(applyTrainerMiss({
      ...initialTrainerState(tree, "root"),
      mode: "recall",
    }, "e4")), content, { onGrade: gradeOnce });
    const retryAttempt = boardProps.current?.onAttempt as (
      from: string,
      to: string,
    ) => string;
    expect(retryAttempt("d2", "d4")).toBe("correct");
    expect(progress.reviews).toHaveLength(1);
    expect(progress.reviews[0].passed).toBe(false);

    progress = introduceLondonNode(emptyProgress(), "root", "2026-12-23");
    renderView(
      { ...initialTrainerState(tree, "root"), mode: "recall" },
      content,
      { onGrade: gradeOnce },
    );
    const hintThenExit = uiButtons.find(
      (button) => button.children === "Hint",
    );
    expect(hintThenExit).toBeTruthy();
    (hintThenExit!.onClick as () => void)();
    expect(progress.reviews).toHaveLength(1);
    expect(progress.reviews[0]).toMatchObject({
      lineId: "london:root",
      passed: false,
      mode: "session",
    });
    expect(progress.cards["london:root"].lapses).toBe(1);
  });

  it("grades a double-tapped Hint fail exactly once", () => {
    const onGrade = vi.fn();
    renderView(
      { ...initialTrainerState(tree, "root"), mode: "recall" },
      content,
      { onGrade },
    );
    const hintButton = uiButtons.find((button) => button.children === "Hint");
    expect(hintButton).toBeTruthy();
    const click = hintButton!.onClick as () => void;
    click();
    click();
    expect(onGrade).toHaveBeenCalledTimes(1);
    expect(onGrade).toHaveBeenCalledWith("root", false, expect.anything());

    let progress = introduceLondonNode(emptyProgress(), "root", "2026-12-23");
    renderView(
      { ...initialTrainerState(tree, "root"), mode: "recall" },
      content,
      {
        onGrade: (nodeId, passed) => {
          progress = commitLondonNodeGrade(
            progress,
            nodeId,
            passed,
            true,
            "2026-12-23",
            "2026-12-23T12:00:00.000Z",
            { white: ["root"], black: [] },
          ).progress;
        },
      },
    );
    const hintTwice = uiButtons.find((button) => button.children === "Hint")!
      .onClick as () => void;
    hintTwice();
    hintTwice();
    expect(progress.reviews).toHaveLength(1);
    expect(progress.cards["london:root"].lapses).toBe(1);
  });

  it("opens the next node or leaf in the same shell after a correct walkthrough move", () => {
    const d5 = tree.nodes["d5~Bf4"];
    const from = d5.correctUci.slice(0, 2);
    const to = d5.correctUci.slice(2, 4);
    const onIntroduce = vi.fn();
    const onGrade = vi.fn();
    renderView(initialTrainerState(tree, "d5~Bf4"), content, {
      onIntroduce,
      onGrade,
    });
    const attempt = boardProps.current?.onAttempt as (
      f: string,
      t: string,
    ) => string;
    expect(attempt(from, to)).toBe("correct");
    expect(onIntroduce).toHaveBeenCalledTimes(1);
    expect(onIntroduce).toHaveBeenCalledWith("d5~Bf4");
    expect(onGrade).toHaveBeenCalledTimes(1);
    expect(onGrade).toHaveBeenCalledWith("d5~Bf4", true);

    const next = applyTrainerAttempt(
      tree,
      initialTrainerState(tree, "d5~Bf4"),
      from,
      to,
    );
    expect(next.next.nodeId).toBe(d5Child);
    expect(next.next.mode).toBe("walkthrough");
    const nextOut = renderView(next.next);
    const child = tree.nodes[d5Child];
    expect(nextOut).toContain(
      child.lastBlackMove
        ? `Black played ${child.lastBlackMove}`
        : "White to move",
    );
    expect(nextOut.match(/<h1/g)).toHaveLength(1);
    expect(nextOut.match(/role="progressbar"/g)).toHaveLength(1);
    expect(boardProps.current?.fen).toBe(child.fen);
    expect(boardProps.current?.interactiveColor).toBe("white");

    const leafStart = initialTrainerState(tree, leafId);
    const leafFrom = tree.nodes[leafId].correctUci.slice(0, 2);
    const leafTo = tree.nodes[leafId].correctUci.slice(2, 4);
    const leafGrade = vi.fn();
    renderView(leafStart, content, { onGrade: leafGrade });
    const leafAttempt = boardProps.current?.onAttempt as (
      f: string,
      t: string,
    ) => string;
    expect(leafAttempt(leafFrom, leafTo)).toBe("correct");
    expect(leafGrade).toHaveBeenCalledWith(leafId, true);
    const afterLeaf = applyTrainerAttempt(tree, leafStart, leafFrom, leafTo);
    expect(afterLeaf.next.mode).toBe("leaf");
    expect(afterLeaf.next.nodeId).toBe(leafId);
    const leafOut = renderView(afterLeaf.next);
    expect(leafOut).toContain("Branch complete");
    expect(actionButtons(leafOut).map((button) => button.text)).toEqual([
      "Next position",
      "Next family",
    ]);
  });

  it("after a miss the board stays live: the right move is accepted at once, no Try again", () => {
    const d5 = tree.nodes["d5~Bf4"];
    const alt = d5.alternatives[0];
    const missed = applyTrainerAttempt(
      tree,
      initialTrainerState(tree, "d5~Bf4"),
      alt.uci.slice(0, 2),
      alt.uci.slice(2, 4),
    ).next;
    expect(missed.mode).toBe("miss");
    const onGrade = vi.fn();
    renderView(missed, content, { onGrade });
    const attempt = boardProps.current?.onAttempt as (f: string, t: string) => string;
    // A second wrong move stays a miss and is not graded again.
    expect(attempt(alt.uci.slice(0, 2), alt.uci.slice(2, 4))).toBe("wrong");
    // The correct move is accepted straight away.
    const right = applyTrainerAttempt(
      tree,
      missed,
      d5.correctUci.slice(0, 2),
      d5.correctUci.slice(2, 4),
    );
    expect(right.outcome).toBe("correct");
    expect(right.next.mode).not.toBe("miss");
    expect(right.grade).toBe(false);
    expect(onGrade).not.toHaveBeenCalledWith("d5~Bf4", true);
  });

  it("turns a wrong walkthrough move into a miss shown with Back and Forward", () => {
    const d5 = tree.nodes["d5~Bf4"];
    const alt = d5.alternatives[0];
    const onGrade = vi.fn();
    const onIntroduce = vi.fn();
    renderView(initialTrainerState(tree, "d5~Bf4"), content, {
      onGrade,
      onIntroduce,
    });
    const attempt = boardProps.current?.onAttempt as (
      f: string,
      t: string,
    ) => string;
    expect(attempt(alt.uci.slice(0, 2), alt.uci.slice(2, 4))).toBe("wrong");
    expect(onGrade).toHaveBeenCalledTimes(1);
    expect(onGrade).toHaveBeenCalledWith("d5~Bf4", false, expect.anything());
    expect(onIntroduce).not.toHaveBeenCalled();

    const missed = applyTrainerAttempt(
      tree,
      initialTrainerState(tree, "d5~Bf4"),
      alt.uci.slice(0, 2),
      alt.uci.slice(2, 4),
    );
    const missOut = renderView(missed.next);
    expect(missOut).toContain(`Miss — ${alt.san}`);
    expect(actionButtons(missOut).map((button) => button.text)).toEqual([
      "Back",
      "Forward",
    ]);
    expect(boardProps.current?.interactiveColor).toBe("white");

    const retryOut = renderView(applyTrainerRetry(missed.next));
    expect(actionButtons(retryOut).map((button) => button.text)).toEqual([
      "Hint",
      "Back",
      "Forward",
    ]);
    expect(boardProps.current?.interactiveColor).toBe("white");
  });

  it("treats an old mastered card on a moved-move id as not mastered and grades the new move", () => {
    const progress = emptyProgress();
    progress.cards["london:d5"] = {
      ...newCard("london:d5", "2026-12-23"),
      intervalDays: 40,
      reps: 8,
      due: "2027-01-30",
    };
    expect(tree.nodes.d5).toBeUndefined();
    expect(isLondonNodeMastered(progress, "d5~Bf4")).toBe(false);
    expect(londonNodeStatus(progress, "d5~Bf4")).toBe("new");
    expect(londonTreeMastery(progress, tree).mastered).toBe(0);
    expect(initialTrainerState(tree, "d5", progress).nodeId).toBe("root");
    const node = tree.nodes["d5~Bf4"];
    const onGrade = vi.fn();
    renderView(
      { ...initialTrainerState(tree, "d5~Bf4", progress), mode: "recall" },
      content,
      { onGrade },
    );
    const attempt = boardProps.current?.onAttempt as (
      from: string,
      to: string,
    ) => string;
    const oldMove = node.alternatives[0].uci;
    expect(attempt(oldMove.slice(0, 2), oldMove.slice(2, 4))).toBe("wrong");
    expect(onGrade).toHaveBeenLastCalledWith("d5~Bf4", false, expect.anything());
    onGrade.mockClear();
    renderView(
      { ...initialTrainerState(tree, "d5~Bf4", progress), mode: "recall" },
      content,
      { onGrade },
    );
    const correct = node.correctUci;
    const retry = boardProps.current?.onAttempt as (
      from: string,
      to: string,
    ) => string;
    expect(retry(correct.slice(0, 2), correct.slice(2, 4))).toBe("correct");
    expect(onGrade).toHaveBeenCalledWith("d5~Bf4", true);
  });

  it("accepts every side-lesson alternative only inside its side drill, never at main recall", () => {
    for (const lesson of tree.sideLessons ?? []) {
      const attach = tree.nodes[lesson.attachNode];
      expect(attach, lesson.id).toBeTruthy();
      const alt = lesson.alternativeUci!;
      const mainGrade = vi.fn();
      renderView(
        { ...initialTrainerState(tree, lesson.attachNode), mode: "recall" },
        content,
        { onGrade: mainGrade },
      );
      const mainAttempt = boardProps.current?.onAttempt as (
        from: string,
        to: string,
      ) => string;
      expect(
        mainAttempt(alt.slice(0, 2), alt.slice(2, 4)),
        `${lesson.id} main`,
      ).toBe("wrong");
      expect(mainGrade).toHaveBeenCalledWith(lesson.attachNode, false, expect.anything());

      const sideGrade = vi.fn();
      renderView(
        {
          ...initialTrainerState(tree, lesson.attachNode),
          mode: "recall",
          side: { kind: "lesson", id: lesson.id, done: false, missed: null },
        },
        content,
        { onGrade: sideGrade },
      );
      expect(boardProps.current?.fen).toBe(lesson.sharedPosition);
      const sideAttempt = boardProps.current?.onAttempt as (
        from: string,
        to: string,
      ) => string;
      expect(
        sideAttempt(alt.slice(0, 2), alt.slice(2, 4)),
        `${lesson.id} side`,
      ).toBe("correct");
      expect(sideGrade).toHaveBeenCalledWith(`side:${lesson.id}`, true);
    }
  });

  it("rejects the Jobava entry Nc3 at main nf6 recall and keeps side grading out of main rewards", () => {
    const mainGrade = vi.fn();
    renderView(
      { ...initialTrainerState(tree, "nf6~Bf4"), mode: "recall" },
      content,
      { onGrade: mainGrade },
    );
    const mainAttempt = boardProps.current?.onAttempt as (
      from: string,
      to: string,
    ) => string;
    expect(mainAttempt("b1", "c3")).toBe("wrong");
    expect(mainGrade).toHaveBeenCalledWith("nf6~Bf4", false, expect.anything());

    expect(londonGradeTarget("side:side-365-setup-order-alt", true, true)).toEqual({
      lineId: "london:side:side-365-setup-order-alt",
      passed: true,
      mode: "practice",
      advance: false,
    });
    expect(londonGradeTarget("root", true, true)).toEqual({
      lineId: "london:root",
      passed: true,
      mode: "session",
      advance: true,
    });
    expect(londonGradeTarget("root", true, false)).toEqual({
      lineId: "london:root",
      passed: true,
      mode: "practice",
      advance: true,
    });
    expect(londonGradeTarget("root", true)).toEqual({
      lineId: "london:root",
      passed: true,
      mode: "practice",
      advance: true,
    });
    expect(londonGradeTarget("root", false, true)).toEqual({
      lineId: "london:root",
      passed: false,
      mode: "session",
      advance: true,
    });

    const lesson = tree.sideLessons![0];
    const attachId = lesson.attachNode;
    const progress = emptyProgress();
    progress.cards[`london:${attachId}`] = {
      ...newCard(`london:${attachId}`, "2026-12-23"),
      intervalDays: 25,
      reps: 4,
    };
    const mainCard = progress.cards[`london:${attachId}`];
    const rewards = progress.rewards;
    const result = commitLondonNodeGrade(
      progress,
      `side:${lesson.id}`,
      true,
      false,
      "2026-12-23",
      "2026-12-23T12:00:00.000Z",
    );
    expect(result.progress.cards[`london:${attachId}`]).toBe(mainCard);
    expect(result.progress.cards[`london:side:${lesson.id}`]).toBeTruthy();
    expect(
      result.progress.reviews.some((review) => review.lineId === `london:${attachId}`),
    ).toBe(false);
    expect(
      result.progress.reviews.some(
        (review) => review.lineId === `london:side:${lesson.id}`,
      ),
    ).toBe(true);
    expect(result.progress.rewards).toBe(rewards);
    expect(londonTreeMastery(result.progress, tree)).toEqual(
      londonTreeMastery(progress, tree),
    );
    const family = tree.families.find((item) => item.id === tree.nodes[attachId].family)!;
    expect(londonFamilyMastery(result.progress, family)).toEqual(
      londonFamilyMastery(progress, family),
    );
    const pattern = content.patterns.patterns.find(
      (item) => item.id === tree.nodes[attachId].pattern,
    )!;
    expect(londonPatternMastery(result.progress, pattern)).toEqual(
      londonPatternMastery(progress, pattern),
    );
  });

  it("guards an unknown leaf plan id and keeps Next position/family on the board", () => {
    const broken = structuredClone(content);
    broken.tree.nodes[nf6Leaf.id].middlegamePlan = "missing-plan";
    const state = applyTrainerCorrect(broken.tree, {
      ...initialTrainerState(broken.tree, nf6Leaf.id),
      mode: "recall",
    });
    const out = renderView(state, broken);
    expect(out).not.toContain("data-middlegame-plan=");
    expect(decoded(out)).toContain("Line complete. Next position is ready.");
    expect(actionButtons(out).map((button) => button.text)).toEqual([
      "Next position",
      "Next family",
    ]);
    expect(out).toContain('data-side-options');
    expect(out).toContain('<div class="puzzle-board-area"></div>');
  });

  it("shows no deviation badge on a normal <=15cp node", () => {
    const normal = Object.values(tree.nodes).find(
      (node) => !node.engine.label && !node.engine.exception && !node.engine.londonChoice,
    )!;
    const out = renderView(initialTrainerState(tree, normal.id));
    expect(out).not.toContain("bg-amber-soft text-amber-text");
    expect(out).not.toContain("bg-brick-soft text-brick-text");
  });

  const openingTree = (folder: string) => {
    const read = (name: string) =>
      JSON.parse(
        readFileSync(
          new URL(`../../content/${folder}/${name}.json`, import.meta.url),
          "utf8",
        ),
      );
    return parseLondonContent(read("tree"), read("patterns"))!.tree;
  };

  it("continues into an alternate subtree and ends only at its leaf", () => {
    let found: { tree: typeof tree; parentId: string; san: string; childId: string } | null =
      null;
    for (const spec of OPENING_SPECS) {
      const candidate = openingTree(spec.contentFolder);
      for (const node of Object.values(candidate.nodes)) {
        for (const branch of node.alternateBranches ?? []) {
          const child = branch.replies[0] && candidate.nodes[branch.replies[0].child];
          if (child && child.alt && child.replies.length === 0) {
            found = { tree: candidate, parentId: node.id, san: branch.san, childId: child.id };
            break;
          }
        }
        if (found) break;
      }
      if (found) break;
    }
    expect(found).not.toBeNull();
    const { tree: opening, parentId, san, childId } = found!;
    const parent = opening.nodes[parentId];
    const move = new Chess(parent.fen).move(san);
    const result = applyTrainerAttempt(
      opening,
      initialTrainerState(opening, parentId),
      move.from,
      move.to,
    );
    expect(result.outcome).toBe("correct");
    expect(result.next.nodeId).toBe(childId);
    expect(result.next.mode).not.toBe("leaf");
    expect(result.next.altPlayed).toBeUndefined();
    const child = opening.nodes[childId];
    const follow = new Chess(child.fen).move(child.correct);
    const ended = applyTrainerAttempt(opening, result.next, follow.from, follow.to);
    expect(ended.outcome).toBe("correct");
    expect(ended.next.mode).toBe("leaf");
  });

  it("ends in place on an alternative with no expanded subtree", () => {
    let found: { tree: typeof tree; nodeId: string; san: string } | null = null;
    for (const spec of OPENING_SPECS) {
      const candidate = openingTree(spec.contentFolder);
      for (const node of Object.values(candidate.nodes)) {
        const expanded = new Set(
          (node.alternateBranches ?? []).map((branch) => branch.san),
        );
        const plain = (node.lineAlternatives ?? []).find((item) => !expanded.has(item));
        if (plain) {
          found = { tree: candidate, nodeId: node.id, san: plain };
          break;
        }
      }
      if (found) break;
    }
    expect(found).not.toBeNull();
    const { tree: opening, nodeId, san } = found!;
    const node = opening.nodes[nodeId];
    const move = new Chess(node.fen).move(san);
    const result = applyTrainerAttempt(
      opening,
      initialTrainerState(opening, nodeId),
      move.from,
      move.to,
    );
    expect(result.outcome).toBe("correct");
    expect(result.next.nodeId).toBe(nodeId);
    expect(result.next.mode).toBe("leaf");
    expect(result.next.altPlayed).toBe(san);
  });
});

import { useEffect, useRef, useState } from "react";
import { ChessBoard, type AttemptOutcome } from "../components/ChessBoard";
import { HintIcon } from "../components/Icons";
import {
  Button,
  Pill,
  PracticeShell,
  ScreenHeader,
  type CoachBubbleProps,
  type PillTone,
} from "../components/ui";
import { branchCopy } from "../copy/branchDrill";
import {
  branchScenarios,
  branchSummary,
  pickNextScenario,
  scenarioStatus,
  type BranchStatus,
  runAttempt,
  runHint,
  runNode,
  runReply,
  scenarioById,
  startRun,
  type BranchRun,
} from "../lib/branchDrill";
import type { LondonContent } from "../lib/londonContent";
import { londonCardId } from "../lib/londonSrs";
import { correctMove, missMessage, patternForNode } from "../lib/londonTree";
import { MASTERED_INTERVAL_DAYS, todayISO } from "../lib/srs";
import type { ProgressData } from "../lib/types";

const REPLY_DELAY_MS = 450;

const STATUS_TONE: Record<BranchStatus, PillTone> = {
  new: "neutral",
  missed: "danger",
  due: "warning",
  learning: "accent",
  mastered: "success",
};

export interface BranchDrillViewProps {
  content: LondonContent;
  progress?: ProgressData;
  /** Scenario id to start with; defaults to the picker's first choice. */
  scenarioId?: string;
  /** Test seam: start from an existing run state. */
  initialRun?: BranchRun;
  /** Test seam: open the reply list first. */
  initialList?: boolean;
  onIntroduce?: (nodeId: string) => void;
  onGrade?: (nodeId: string, passed: boolean) => void;
  onExit: () => void;
}

function known(nodeId: string, progress?: ProgressData): boolean {
  const id = londonCardId(nodeId);
  return Boolean(progress?.cards?.[id] || progress?.introduced?.[id]);
}

/** Reply drill: answer Black's reply, then their next reply, then stop after move 3. */
export function BranchDrillView({
  content,
  progress,
  scenarioId,
  initialRun,
  initialList = false,
  onIntroduce,
  onGrade,
  onExit,
}: BranchDrillViewProps) {
  const { tree, patterns } = content;
  const all = branchScenarios(tree);
  const [listOpen, setListOpen] = useState(initialList);
  const [run, setRun] = useState<BranchRun | null>(() => {
    if (initialRun) return initialRun;
    const first =
      (scenarioId ? scenarioById(tree, scenarioId) : null) ??
      pickNextScenario(tree, progress ?? ({} as ProgressData), todayISO(), MASTERED_INTERVAL_DAYS);
    return first ? startRun(tree, first) : null;
  });
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const introduced = useRef(new Set<string>());

  useEffect(() => {
    if (run?.phase !== "reply") return;
    const scenario = scenarioById(tree, run.scenarioId);
    if (!scenario) return;
    const timer = window.setTimeout(
      () => setRun((current) => (current ? runReply(tree, scenario, current) : current)),
      REPLY_DELAY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [run?.phase, run?.scenarioId, tree]);

  const scenario = run ? scenarioById(tree, run.scenarioId) : null;
  if (!run || !scenario) {
    return (
      <PracticeShell
        back={{ label: branchCopy.back, onClick: onExit }}
        title={branchCopy.title}
        coach={{ heading: branchCopy.title, tone: "muted", children: branchCopy.empty }}
        meter={{ value: 0, max: 1, label: branchCopy.empty }}
        actions={null}
      >
        <div />
      </PracticeShell>
    );
  }

  const node = runNode(tree, scenario, run);
  const newNode = !known(node.id, progress) && !introduced.current.has(node.id);
  const index = Math.max(0, all.findIndex((item) => item.id === scenario.id));

  const startScenario = (id: string | null | undefined) => {
    const next = id ? scenarioById(tree, id) : null;
    if (next) setRun(startRun(tree, next));
    setListOpen(false);
  };

  if (listOpen) {
    const state = progress ?? ({} as ProgressData);
    const today = todayISO();
    const summary = branchSummary(tree, state, today, MASTERED_INTERVAL_DAYS);
    return (
      <div className="space-y-3 pb-20">
        <ScreenHeader
          title={branchCopy.listTitle}
          subtitle={branchCopy.summary(
            summary.mastered,
            summary.due,
            summary.fresh,
            summary.total,
          )}
          back={{ label: branchCopy.listBack, onClick: () => setListOpen(false) }}
        />
        <ul className="space-y-2">
          {all.map((item) => {
            const status = scenarioStatus(state, item, today, MASTERED_INTERVAL_DAYS);
            return (
              <li key={item.id} data-branch-scenario={item.id}>
                <Button
                  variant="secondary"
                  block
                  className="justify-between gap-3 text-left"
                  onClick={() => startScenario(item.id)}
                >
                  <span className="min-w-0 flex-1 truncate">
                    {branchCopy.scenarioName(item.firstReply, item.secondReply)}
                  </span>
                  <Pill tone={STATUS_TONE[status]}>{branchCopy.status[status]}</Pill>
                </Button>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }
  const handleNext = () =>
    startScenario(
      pickNextScenario(
        tree,
        progressRef.current ?? ({} as ProgressData),
        todayISO(),
        MASTERED_INTERVAL_DAYS,
        scenario.id,
      )?.id,
    );

  const handleAttempt = (from: string, to: string): AttemptOutcome => {
    const result = runAttempt(tree, scenario, run, from, to);
    if (result.outcome === "ignored") return "ignored";
    if (result.outcome === "correct" && newNode) {
      introduced.current.add(node.id);
      onIntroduce?.(node.id);
    }
    if (result.grade !== null) onGrade?.(node.id, result.grade);
    setRun(result.run);
    return result.outcome;
  };

  const handleHint = () => {
    const result = runHint(run);
    if (result.grade !== null) onGrade?.(node.id, result.grade);
    setRun(result.run);
  };

  const move = correctMove(node);
  const guide =
    run.phase === "move" && (newNode || run.hinted) || run.phase === "miss"
      ? {
          markers: [
            { square: move.from, kind: "danger" as const },
            { square: move.to, kind: "target" as const },
          ],
          arrows: [{ from: move.from, to: move.to, kind: "warning" as const }],
        }
      : { markers: [], arrows: [] };

  const blackSan = run.step === 0 ? scenario.firstReply : (scenario.secondReply ?? "");
  const pattern = patternForNode(patterns, node);
  let coach: CoachBubbleProps;
  if (run.phase === "done") {
    coach = {
      heading: pattern?.name ?? branchCopy.title,
      tone: "success",
      tall: true,
      children: pattern?.response ?? branchCopy.doneFallback,
      note: pattern?.cue ? { text: pattern.cue, tone: "muted" } : undefined,
    };
  } else if (run.phase === "reply") {
    coach = {
      heading: branchCopy.title,
      tone: "muted",
      tall: true,
      children: branchCopy.replying,
    };
  } else if (run.phase === "miss") {
    coach = {
      heading: branchCopy.blackPlayed(blackSan),
      tone: "warning",
      tall: true,
      children: missMessage(node, run.missPlayed),
    };
  } else {
    coach = {
      heading: branchCopy.blackPlayed(blackSan),
      tone: "muted",
      tall: true,
      children: newNode ? node.why : node.prompt || branchCopy.yourMove,
    };
  }

  const live = run.phase === "move" || run.phase === "miss";
  const actions =
    run.phase === "done" ? (
      <>
        <Button
          variant="secondary"
          size="md"
          block
          className="px-2!"
          onClick={() => startScenario(scenario.id)}
        >
          {branchCopy.again}
        </Button>
        <Button
          variant="primary"
          size="md"
          block
          className="px-2!"
          onClick={handleNext}
        >
          {branchCopy.next}
        </Button>
        <Button
          variant="secondary"
          size="md"
          block
          className="px-2!"
          onClick={() => setListOpen(true)}
        >
          {branchCopy.pick}
        </Button>
      </>
    ) : (
      <>
        <Button
          variant="secondary"
          size="sm"
          stacked
          block
          icon={<HintIcon className="h-5 w-5" />}
          disabled={run.phase !== "move" || run.hinted}
          onClick={handleHint}
        >
          {branchCopy.hint}
        </Button>
        <Button variant="secondary" size="sm" stacked block onClick={handleNext}>
          {branchCopy.skip}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          stacked
          block
          onClick={() => setListOpen(true)}
        >
          {branchCopy.pick}
        </Button>
      </>
    );

  return (
    <div className="player-screen">
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {typeof coach.children === "string" ? coach.children : ""}
      </p>
      <PracticeShell
        back={{ label: branchCopy.back, onClick: onExit }}
        title={branchCopy.title}
        coach={coach}
        meter={{
          value: index + 1,
          max: Math.max(1, all.length),
          label: branchCopy.progress(index + 1, all.length),
          count: branchCopy.count(index + 1, all.length),
        }}
        actionColumns={3}
        actions={actions}
      >
        <ChessBoard
          fen={run.fen}
          orientation="white"
          interactiveColor={live ? "white" : undefined}
          markers={guide.markers}
          arrows={guide.arrows}
          onAttempt={handleAttempt}
          ariaLabel={branchCopy.boardLabel(blackSan)}
        />
      </PracticeShell>
    </div>
  );
}

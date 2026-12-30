import { useEffect, useRef, useState } from "react";
import { ChessBoard, type AttemptOutcome } from "../components/ChessBoard";
import { HintIcon } from "../components/Icons";
import {
  Button,
  Eyebrow,
  IconButton,
  Pill,
  PracticeShell,
  ScreenHeader,
  SegmentedControl,
  type CoachBubbleProps,
  type PillTone,
} from "../components/ui";
import { branchCopy, sideCopy } from "../copy/branchDrill";
import {
  BRANCH_DEPTHS,
  DEFAULT_BRANCH_DEPTH,
  branchScenarios,
  branchSummary,
  isFromYourGames,
  orderedScenarios,
  pickNextScenario,
  runAttempt,
  runGuide,
  runHint,
  runNode,
  runReply,
  runWithDepth,
  scenarioById,
  scenarioStatus,
  startRun,
  type BranchRun,
  type BranchStatus,
  type OwnCounts,
} from "../lib/branchDrill";
import {
  ENGINE_BOARD_TIMEOUT_MS,
  ENGINE_ELOS,
  engineAdvance,
  loadEngineApi,
  type EngineApi,
} from "../lib/branchEngine";
import { withTimeout } from "../lib/moveTimeout";
import {
  isMistakeId,
  loadMistakes,
  mistakeById,
  mistakeRun,
  type MistakeScenario,
} from "../lib/branchMistakes";
import { loadOwnCounts } from "../lib/branchOwn";
import {
  normalizeOpponent,
  readBranchDepth,
  readBranchOpponent,
  writeBranchDepth,
  writeBranchOpponent,
  type BranchOpponent,
} from "../lib/branchPrefs";
import {
  isMaiaDownloaded,
  readPlayOnDifficulty,
  type PlayOnDifficulty,
} from "../lib/playOnPrefs";
import type { LondonContent } from "../lib/londonContent";
import { LONDON_SPEC, cardIdFor, type OpeningSpec } from "../lib/openingSpec";
import { missMessage, patternForNode } from "../lib/londonTree";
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

interface Prefs {
  depth: number;
  own: OwnCounts;
  opponent: BranchOpponent;
  mistakes: MistakeScenario[];
  playOnDifficulty: PlayOnDifficulty;
  humanReady: boolean;
}

/** Punish lines as one bubble text: all of them when they fit, else the most useful. */
function punishText(lines: string[]): string {
  const all = lines.join(" ");
  if (all.length <= 120) return all;
  const rest = lines.slice(1).join(" ");
  return rest.length <= 120 ? rest : (lines[lines.length - 1] ?? "");
}

/** How long the learner can read what they just won before the opponent replies. */
const PUNISH_READ_MS = 2600;

export interface BranchDrillViewProps {
  content: LondonContent;
  /** Which opening and side this drill is for. Defaults to London (White). */
  spec?: OpeningSpec;
  progress?: ProgressData;
  /** Scenario id to start with; defaults to the picker's first choice. */
  scenarioId?: string;
  /** Test seams: start from a given run, depth, game counts or the reply list. */
  initialRun?: BranchRun;
  initialDepth?: number;
  initialOwn?: OwnCounts;
  initialOpponent?: BranchOpponent;
  initialMistakes?: MistakeScenario[];
  initialList?: boolean;
  onIntroduce?: (nodeId: string) => void;
  onGrade?: (nodeId: string, passed: boolean) => void;
  onExit: () => void;
}

function known(nodeId: string, progress: ProgressData | undefined, spec: OpeningSpec): boolean {
  const id = cardIdFor(spec, nodeId);
  return Boolean(progress?.cards?.[id] || progress?.introduced?.[id]);
}

/** Reply drill: answer Black's replies up to a chosen move, then keep going against the engine. */
export function BranchDrillView({
  content,
  spec = LONDON_SPEC,
  progress,
  scenarioId,
  initialRun,
  initialDepth,
  initialOwn,
  initialOpponent,
  initialMistakes,
  initialList = false,
  onIntroduce,
  onGrade,
  onExit,
}: BranchDrillViewProps) {
  const { tree, patterns } = content;
  const text = sideCopy(spec);
  const seed: Prefs | null =
    initialRun || initialDepth !== undefined || initialOwn
      ? {
          depth: initialDepth ?? initialRun?.depth ?? DEFAULT_BRANCH_DEPTH,
          own: initialOwn ?? {},
          opponent: initialOpponent ?? "club",
          mistakes: initialMistakes ?? [],
          playOnDifficulty: "easy",
          humanReady: false,
        }
      : null;
  const [prefs, setPrefs] = useState<Prefs | null>(seed);
  const [listOpen, setListOpen] = useState(initialList);
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const opponentRef = useRef<BranchOpponent>(prefs?.opponent ?? "club");
  opponentRef.current = prefs?.opponent ?? opponentRef.current;
  const playOnRef = useRef<{
    difficulty: PlayOnDifficulty;
    humanReady: boolean;
  }>({
    difficulty: prefs?.playOnDifficulty ?? "easy",
    humanReady: prefs?.humanReady ?? false,
  });
  playOnRef.current = {
    difficulty: prefs?.playOnDifficulty ?? playOnRef.current.difficulty,
    humanReady: prefs?.humanReady ?? playOnRef.current.humanReady,
  };
  const introduced = useRef(new Set<string>());
  const engineRef = useRef<EngineApi | null>(null);

  const firstRun = (p: Prefs): BranchRun | null => {
    const scenario =
      (scenarioId ? scenarioById(tree, scenarioId, p.depth) : null) ??
      pickNextScenario(tree, progress ?? ({} as ProgressData), todayISO(), MASTERED_INTERVAL_DAYS, {
        depth: p.depth,
        own: p.own,
        spec,
      });
    return scenario ? startRun(tree, scenario, p.depth) : null;
  };
  const [run, setRun] = useState<BranchRun | null>(
    () => initialRun ?? (seed ? firstRun(seed) : null),
  );

  useEffect(() => {
    if (prefs) return;
    let alive = true;
    Promise.all([
      readBranchDepth(),
      loadOwnCounts(tree, spec),
      readBranchOpponent(),
      loadMistakes(tree, spec),
      readPlayOnDifficulty(),
      isMaiaDownloaded(),
    ])
      .then(
        ([depth, own, opponent, mistakes, playOnDifficulty, humanReady]) =>
          alive &&
          setPrefs({
            depth,
            own,
            opponent,
            mistakes,
            playOnDifficulty,
            humanReady,
          }),
      )
      .catch(
        () =>
          alive &&
          setPrefs({
            depth: DEFAULT_BRANCH_DEPTH,
            own: {},
            opponent: "club",
            mistakes: [],
            playOnDifficulty: "easy",
            humanReady: false,
          }),
      );
    return () => {
      alive = false;
    };
  }, [prefs, tree, spec]);

  useEffect(() => {
    if (prefs && !run) setRun(firstRun(prefs));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs]);

  // Lines played this session, so Next spreads across different replies.
  const recentRef = useRef<string[]>([]);
  useEffect(() => {
    const id = run?.scenarioId;
    if (!id || recentRef.current[recentRef.current.length - 1] === id) return;
    recentRef.current = [...recentRef.current, id].slice(-300);
  }, [run?.scenarioId]);

  // Book replies: the opponent answers one ply at a time.
  useEffect(() => {
    if (!run || run.phase !== "reply" || run.engine) return;
    const scenario = scenarioById(tree, run.scenarioId, run.depth);
    if (!scenario) return;
    const timer = window.setTimeout(
      () => setRun((current) => (current ? runReply(tree, scenario, current) : current)),
      REPLY_DELAY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [run?.phase, run?.scenarioId, run?.engine, tree]);

  // Past the book: the engine replies as the opponent, then lists the good moves.
  useEffect(() => {
    if (!run || !run.engine || (run.phase !== "reply" && run.phase !== "think")) return;
    const controller = new AbortController();
    const started = run;
    // After a punishing move, leave time to read what it won before Black replies.
    const wait = started.phase === "reply" && started.punish ? PUNISH_READ_MS : 0;
    const elo = ENGINE_ELOS[normalizeOpponent(opponentRef.current)];
    void (async () => {
      try {
        if (wait > 0) {
          await new Promise<void>((resolve) => {
            const timer = window.setTimeout(resolve, wait);
            controller.signal.addEventListener("abort", () => window.clearTimeout(timer), {
              once: true,
            });
          });
          if (controller.signal.aborted) return;
        }
        await withTimeout(
          async (signal) => {
            engineRef.current ??= await loadEngineApi();
            const next = await engineAdvance(
              started,
              engineRef.current,
              signal,
              elo,
              playOnRef.current,
            );
            if (signal?.aborted) return;
            setRun((current) =>
              current && current.fen === started.fen && current.phase === started.phase
                ? next
                : current,
            );
          },
          ENGINE_BOARD_TIMEOUT_MS,
          controller.signal,
        );
      } catch {
        if (!controller.signal.aborted) {
          setRun((current) =>
            current && current.fen === started.fen
              ? { ...current, phase: "done", engineError: true }
              : current,
          );
        }
      }
    })();
    return () => controller.abort();
  }, [run?.phase, run?.engine, run?.fen]);

  useEffect(
    () => () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    },
    [],
  );

  if (!prefs || !run) {
    return (
      <PracticeShell
        back={{ label: branchCopy.back, onClick: onExit }}
        title={branchCopy.title}
        coach={{
          heading: branchCopy.title,
          tone: "muted",
          children: prefs ? branchCopy.empty : branchCopy.loading,
        }}
        meter={{ value: 0, max: 1, label: branchCopy.title }}
        actions={null}
      >
        <div />
      </PracticeShell>
    );
  }

  const depth = prefs.depth;
  const onMistake = isMistakeId(run.scenarioId);
  // A mistake run has no tree path; an empty one lets the shared engine code run.
  const scenario = onMistake
    ? { id: run.scenarioId, nodes: [], replies: [], familyId: null }
    : scenarioById(tree, run.scenarioId, run.depth);
  const all = branchScenarios(tree, depth);
  const today = todayISO();
  const state = progress ?? ({} as ProgressData);

  const startScenario = (id: string | null | undefined) => {
    if (id && isMistakeId(id)) {
      const mistake = mistakeById(prefs.mistakes, id);
      if (mistake) setRun(mistakeRun(mistake, depth));
    } else {
      const next = id ? scenarioById(tree, id, depth) : null;
      if (next) setRun(startRun(tree, next, depth));
    }
    setListOpen(false);
  };
  const handleNext = () => {
    if (onMistake && prefs.mistakes.length > 0) {
      const at = prefs.mistakes.findIndex((item) => item.id === run.scenarioId);
      startScenario(prefs.mistakes[(at + 1) % prefs.mistakes.length].id);
      return;
    }
    startScenario(
      pickNextScenario(tree, progressRef.current ?? ({} as ProgressData), todayISO(), MASTERED_INTERVAL_DAYS, {
        excludeId: run.scenarioId,
        depth,
        own: prefs.own,
        recent: recentRef.current,
        spec,
      })?.id,
    );
  };
  const changeDepth = (step: number) => {
    const index = BRANCH_DEPTHS.indexOf(depth as (typeof BRANCH_DEPTHS)[number]);
    const next = BRANCH_DEPTHS[Math.max(0, Math.min(BRANCH_DEPTHS.length - 1, index + step))];
    if (next === depth) return;
    setPrefs({ ...prefs, depth: next });
    // The line in progress takes the new depth too (and carries on if it had ended).
    setRun((current) => (current ? runWithDepth(tree, current, next) : current));
    void writeBranchDepth(next).catch(() => undefined);
  };

  if (listOpen) {
    const summary = branchSummary(tree, state, today, MASTERED_INTERVAL_DAYS, depth, spec);
    const ordered = orderedScenarios(
      tree,
      state,
      today,
      MASTERED_INTERVAL_DAYS,
      depth,
      prefs.own,
      spec,
    );
    const mine = ordered.filter((item) => isFromYourGames(item, prefs.own));
    const book = ordered.filter((item) => !isFromYourGames(item, prefs.own));
    const row = (item: (typeof ordered)[number]) => {
      const status = scenarioStatus(state, item, today, MASTERED_INTERVAL_DAYS, spec);
      const games = prefs.own[item.nodes[0]] ?? 0;
      return (
        <li key={item.id} data-branch-scenario={item.id}>
          <Button
            variant="secondary"
            block
            className="justify-between gap-3 text-left"
            onClick={() => startScenario(item.id)}
          >
            <span className="min-w-0 flex-1 truncate">
              {text.scenarioName(item.replies)}
            </span>
            {games > 0 ? <Pill tone="neutral">{branchCopy.games(games)}</Pill> : null}
            <Pill tone={STATUS_TONE[status]}>{branchCopy.status[status]}</Pill>
          </Button>
        </li>
      );
    };
    return (
      <div className="space-y-3 pb-20">
        <ScreenHeader
          title={branchCopy.listTitle}
          subtitle={branchCopy.summary(summary.mastered, summary.due, summary.fresh, summary.total)}
          back={{ label: branchCopy.listBack, onClick: () => setListOpen(false) }}
        />
        <section>
          <Eyebrow tone="accent">{branchCopy.opponentGroup}</Eyebrow>
          <div className="mt-2">
            <SegmentedControl
              label={branchCopy.opponentGroup}
              value={prefs.opponent}
              onChange={(id) => {
                const next = normalizeOpponent(id);
                setPrefs({ ...prefs, opponent: next });
                void writeBranchOpponent(next).catch(() => undefined);
              }}
              options={[
                { id: "club", label: branchCopy.opponentClub },
                { id: "weaker", label: branchCopy.opponentWeaker },
              ]}
            />
          </div>
        </section>
        {(["game", "book"] as const).map((kind) => {
          const group = prefs.mistakes.filter((mistake) => mistake.kind === kind);
          return group.length > 0 ? (
            <section key={kind} data-branch-mistakes={kind}>
              <Eyebrow tone="accent">
                {kind === "game" ? branchCopy.sectionMistakes : branchCopy.sectionCommon}
              </Eyebrow>
              <ul className="mt-2 space-y-2">
                {group.map((mistake) => (
                  <li key={mistake.id} data-branch-mistake={mistake.id}>
                    <Button
                      variant="secondary"
                      block
                      className="justify-between gap-3 text-left"
                      onClick={() => startScenario(mistake.id)}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {text.mistakeName(mistake.moveNumber, mistake.opponentSan)}
                      </span>
                      <Pill tone="warning">{branchCopy.mistakeChip}</Pill>
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null;
        })}
        {mine.length > 0 ? (
          <section>
            <Eyebrow tone="accent">{branchCopy.sectionMine}</Eyebrow>
            <ul className="mt-2 space-y-2">{mine.map(row)}</ul>
          </section>
        ) : null}
        <section>
          {mine.length > 0 ? <Eyebrow tone="accent">{branchCopy.sectionBook}</Eyebrow> : null}
          <ul className="mt-2 space-y-2">{book.map(row)}</ul>
        </section>
      </div>
    );
  }

  if (!scenario) return null;

  const node = runNode(tree, scenario, run);
  const newNode =
    Boolean(node) && !known(node!.id, progress, spec) && !introduced.current.has(node!.id);
  const index = Math.max(0, all.findIndex((item) => item.id === scenario.id));

  const handleAttempt = (from: string, to: string): AttemptOutcome => {
    const result = runAttempt(tree, scenario, run, from, to);
    if (result.outcome === "ignored") return "ignored";
    if (node) {
      if (result.outcome === "correct" && newNode) {
        introduced.current.add(node.id);
        onIntroduce?.(node.id);
      }
      if (result.grade !== null) onGrade?.(node.id, result.grade);
    }
    setRun(result.run);
    return result.outcome;
  };

  const handleHint = () => {
    const result = runHint(run);
    if (node && result.grade !== null) onGrade?.(node.id, result.grade);
    setRun(result.run);
  };

  const guideMove = runGuide(tree, scenario, run);
  const showGuide =
    run.phase === "miss" || (run.phase === "move" && (run.hinted || (newNode && !run.engine)));
  const guide =
    showGuide && guideMove
      ? {
          markers: [
            { square: guideMove.from, kind: "danger" as const },
            { square: guideMove.to, kind: "target" as const },
          ],
          arrows: [{ from: guideMove.from, to: guideMove.to, kind: "warning" as const }],
        }
      : { markers: [], arrows: [] };

  const blackSan = run.engine
    ? (run.lastMove?.san ?? "")
    : (scenario.replies[Math.min(run.step, scenario.replies.length - 1)] ?? "");
  const endNode = tree.nodes[scenario.nodes[scenario.nodes.length - 1]];
  const patternSource = node ?? endNode;
  const pattern = patternSource ? patternForNode(patterns, patternSource) : null;
  const offBook = run.engine ? <Pill tone="neutral">{branchCopy.offBook}</Pill> : undefined;
  let coach: CoachBubbleProps;
  const punished = run.punish && run.punish.length > 0 ? punishText(run.punish) : null;
  if (run.phase === "done") {
    coach = run.engineError
      ? { heading: branchCopy.title, tone: "warning", tall: true, children: branchCopy.engineFailed }
      : punished
        ? {
            heading: branchCopy.punishHeading,
            tone: "success",
            tall: true,
            badge: offBook,
            children: punished,
          }
        : {
            heading: pattern?.name ?? branchCopy.title,
            tone: "success",
            tall: true,
            children: pattern?.response ?? branchCopy.doneFallback,
            note: pattern?.cue ? { text: pattern.cue, tone: "muted" } : undefined,
          };
  } else if (run.phase === "reply" || run.phase === "think") {
    coach = punished
      ? {
          heading: branchCopy.punishHeading,
          tone: "success",
          tall: true,
          badge: offBook,
          children: punished,
        }
      : {
          heading: branchCopy.title,
          tone: "muted",
          tall: true,
          badge: offBook,
          children: run.phase === "think" ? branchCopy.thinking : text.replying,
        };
  } else if (run.phase === "move" && run.engine && run.slip) {
    coach = {
      heading: text.slipHeading,
      tone: "warning",
      tall: true,
      badge: offBook,
      children: run.slip.idea,
    };
  } else if (run.phase === "miss") {
    coach = {
      heading: text.opponentPlayed(blackSan),
      tone: "warning",
      tall: true,
      badge: offBook,
      children: node
        ? missMessage(node, run.missPlayed)
        : branchCopy.offBookMiss(guideMove?.san ?? ""),
    };
  } else {
    coach = {
      heading: text.opponentPlayed(blackSan),
      tone: "muted",
      tall: true,
      badge: offBook,
      children: node
        ? newNode
          ? node.why
          : node.prompt || text.yourMove
        : text.offBookMove,
    };
  }

  const live = run.phase === "move" || run.phase === "miss";
  const actions =
    run.phase === "done" ? (
      <>
        <Button variant="secondary" size="md" block className="px-2!" onClick={() => startScenario(scenario.id)}>
          {branchCopy.again}
        </Button>
        <Button variant="primary" size="md" block className="px-2!" onClick={handleNext}>
          {branchCopy.next}
        </Button>
        <Button variant="secondary" size="md" block className="px-2!" onClick={() => setListOpen(true)}>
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
        <Button variant="secondary" size="sm" stacked block onClick={() => setListOpen(true)}>
          {branchCopy.pick}
        </Button>
      </>
    );

  const depthIndex = BRANCH_DEPTHS.indexOf(depth as (typeof BRANCH_DEPTHS)[number]);
  const stepper = (
    <div role="group" aria-label={branchCopy.depthGroup} className="flex shrink-0 items-center">
      <IconButton
        variant="secondary"
        aria-label={branchCopy.fewerMoves}
        disabled={depthIndex <= 0}
        onClick={() => changeDepth(-1)}
      >
        −
      </IconButton>
      <span className="min-w-[5.5rem] text-center text-sm font-semibold leading-tight text-ink">
        {branchCopy.depthLabel(depth)}
      </span>
      <IconButton
        variant="secondary"
        aria-label={branchCopy.moreMoves}
        disabled={depthIndex >= BRANCH_DEPTHS.length - 1}
        onClick={() => changeDepth(1)}
      >
        +
      </IconButton>
    </div>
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
        meter={
          onMistake
            ? {
                value: 1,
                max: 1,
                label: branchCopy.mistakeLabel,
                count: branchCopy.mistakeCount,
                trailing: stepper,
              }
            : {
                value: index + 1,
                max: Math.max(1, all.length),
                label: branchCopy.progress(index + 1, all.length),
                count: branchCopy.count(index + 1, all.length),
                trailing: stepper,
              }
        }
        actionColumns={3}
        actions={actions}
      >
        <ChessBoard
          fen={run.fen}
          orientation={spec.side}
          interactiveColor={live ? spec.side : undefined}
          markers={guide.markers}
          arrows={guide.arrows}
          onAttempt={handleAttempt}
          ariaLabel={text.boardLabel(blackSan)}
        />
      </PracticeShell>
    </div>
  );
}

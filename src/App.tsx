import { useEffect, useRef, useState, type ReactNode } from "react";
import { BottomTabs, type Tab } from "./components/BottomTabs";
import { findLine, repertoire } from "./data";
import {
  buildTodayQueue,
  commitGrade,
  emptyProgress,
  markLineLearned,
} from "./lib/progress";
import { todayISO } from "./lib/srs";
import { clearProgress, loadProgress, saveProgress } from "./lib/storage";
import type { Color, ProgressData } from "./lib/types";
import { DrillScreen } from "./screens/DrillScreen";
import { LearnScreen } from "./screens/LearnScreen";
import { OpeningsScreen } from "./screens/OpeningsScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { TodayScreen, type SessionSummary } from "./screens/TodayScreen";

type View =
  | { kind: "tabs"; tab: Tab }
  | { kind: "learn"; lineId: string; returnTab: Tab }
  | { kind: "drill"; lineId: string; returnTab: Tab };

interface ReviewSession {
  queue: string[];
  index: number;
  passed: number;
  failed: number;
}

const STORAGE_FALLBACK_MESSAGE =
  "Local storage is unavailable, so progress will only last for this tab.";

export default function App() {
  const [progress, setProgress] = useState<ProgressData | null>(null);
  const progressRef = useRef<ProgressData | null>(null);
  const [view, setView] = useState<View>({ kind: "tabs", tab: "today" });
  const [session, setSession] = useState<ReviewSession | null>(null);
  const [expandedGroups, setExpandedGroups] = useState<Record<Color, boolean>>({
    white: true,
    black: false,
  });
  const [lastSummary, setLastSummary] = useState<SessionSummary | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadProgress()
      .then((data) => {
        if (cancelled) {
          return;
        }
        progressRef.current = data;
        setProgress(data);
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        const fallback = emptyProgress();
        progressRef.current = fallback;
        setProgress(fallback);
        setStorageError(
          error instanceof Error && error.message
            ? `Local storage could not be opened (${error.message}). ${STORAGE_FALLBACK_MESSAGE}`
            : STORAGE_FALLBACK_MESSAGE,
        );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [view]);

  const persist = (next: ProgressData) => {
    void saveProgress(next).catch(() => {
      setStorageError(
        "Could not save progress on this device. Export a backup from Settings before closing the app.",
      );
    });
  };

  const updateProgress = (
    updater: (current: ProgressData) => ProgressData,
  ): ProgressData | null => {
    const current = progressRef.current;
    if (!current) {
      return null;
    }
    const next = updater(current);
    if (next === current) {
      return current;
    }
    progressRef.current = next;
    setProgress(next);
    persist(next);
    return next;
  };

  const handleStartReview = () => {
    const current = progressRef.current;
    if (!current) {
      return;
    }
    const queue = buildTodayQueue(repertoire, current, todayISO());
    const firstLineId = queue[0];
    if (!firstLineId) {
      return;
    }
    setSession({ queue, index: 0, passed: 0, failed: 0 });
    setView({ kind: "drill", lineId: firstLineId, returnTab: "today" });
  };

  const handleLearn = (lineId: string) => {
    setView({ kind: "learn", lineId, returnTab: "openings" });
  };

  const handleDrillFromOpenings = (lineId: string) => {
    setSession(null);
    setView({ kind: "drill", lineId, returnTab: "openings" });
  };

  const handleLearned = (lineId: string) => {
    updateProgress((current) => markLineLearned(current, lineId, todayISO()));
  };

  const handleGrade = (passed: boolean) => {
    if (view.kind !== "drill") {
      return;
    }
    const lineId = view.lineId;
    const inSession = session !== null;
    updateProgress(
      (current) =>
        commitGrade(
          current,
          lineId,
          passed,
          todayISO(),
          inSession ? "session" : "practice",
        ).progress,
    );
    if (inSession) {
      setSession((previous) =>
        previous
          ? {
              ...previous,
              passed: previous.passed + (passed ? 1 : 0),
              failed: previous.failed + (passed ? 0 : 1),
            }
          : previous,
      );
    }
  };

  const handleContinueSession = () => {
    if (!session) {
      return;
    }
    const nextIndex = session.index + 1;
    const nextLineId = session.queue[nextIndex];
    if (nextLineId) {
      setSession({ ...session, index: nextIndex });
      setView({ kind: "drill", lineId: nextLineId, returnTab: "today" });
      return;
    }
    setLastSummary({
      total: session.queue.length,
      passed: session.passed,
      failed: session.failed,
    });
    setSession(null);
    setView({ kind: "tabs", tab: "today" });
  };

  const handleLearnExit = () => {
    if (view.kind === "learn") {
      setView({ kind: "tabs", tab: view.returnTab });
    } else {
      setView({ kind: "tabs", tab: "openings" });
    }
  };

  const handleLearnDrill = () => {
    if (view.kind !== "learn") {
      return;
    }
    setSession(null);
    setView({ kind: "drill", lineId: view.lineId, returnTab: view.returnTab });
  };

  const handleDrillExit = () => {
    if (session) {
      // Leaving a review session ends it; lines already graded stay saved.
      setSession(null);
      setView({ kind: "tabs", tab: "today" });
      return;
    }
    if (view.kind === "drill") {
      setView({ kind: "tabs", tab: view.returnTab });
    } else {
      setView({ kind: "tabs", tab: "openings" });
    }
  };

  const handleDrillDone = () => {
    setSession(null);
    if (view.kind === "drill") {
      setView({ kind: "tabs", tab: view.returnTab });
    } else {
      setView({ kind: "tabs", tab: "openings" });
    }
  };

  const handleToggleGroup = (color: Color) => {
    setExpandedGroups((previous) => ({ ...previous, [color]: !previous[color] }));
  };

  const handleReplaceProgress = async (data: ProgressData) => {
    await saveProgress(data);
    progressRef.current = data;
    setProgress(data);
    setSession(null);
    setLastSummary(null);
    setStorageError(null);
    setView({ kind: "tabs", tab: "today" });
  };

  const handleResetProgress = async () => {
    await clearProgress();
    const fresh = emptyProgress();
    progressRef.current = fresh;
    setProgress(fresh);
    setSession(null);
    setLastSummary(null);
    setStorageError(null);
    setView({ kind: "tabs", tab: "today" });
  };

  if (!progress) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-paper px-6">
        <div className="text-center">
          <p className="text-sm font-bold uppercase tracking-[0.2em] text-amber">
            Opening Trainer
          </p>
          <p className="mt-3 font-display text-2xl font-semibold text-ink">
            Loading your repertoire…
          </p>
        </div>
      </div>
    );
  }

  const now = todayISO();
  let content: ReactNode;

  if (view.kind === "tabs") {
    if (view.tab === "today") {
      content = (
        <TodayScreen
          progress={progress}
          repertoire={repertoire}
          today={now}
          lastSummary={lastSummary}
          onStartReview={handleStartReview}
        />
      );
    } else if (view.tab === "openings") {
      content = (
        <OpeningsScreen
          progress={progress}
          expanded={expandedGroups}
          onToggleGroup={handleToggleGroup}
          onLearn={handleLearn}
          onDrill={handleDrillFromOpenings}
        />
      );
    } else {
      content = (
        <SettingsScreen
          progress={progress}
          onReplaceProgress={handleReplaceProgress}
          onResetProgress={handleResetProgress}
        />
      );
    }
  } else {
    const line = findLine(view.lineId);
    if (!line) {
      content = (
        <div className="rounded-3xl border border-paper-deep bg-card p-6 text-center shadow-sm">
          <h1 className="font-display text-2xl font-semibold text-ink">Line not found</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">
            That line is not part of the bundled repertoire.
          </p>
          <button
            type="button"
            onClick={() => setView({ kind: "tabs", tab: "openings" })}
            className="mt-4 min-h-12 rounded-2xl bg-pine px-5 text-sm font-semibold text-white"
          >
            Back to Openings
          </button>
        </div>
      );
    } else if (view.kind === "learn") {
      content = (
        <LearnScreen
          key={line.id}
          line={line}
          onExit={handleLearnExit}
          onDrill={handleLearnDrill}
          onLearned={handleLearned}
        />
      );
    } else {
      content = (
        <DrillScreen
          key={`${line.id}-${session ? session.index : "solo"}`}
          line={line}
          session={
            session ? { index: session.index, total: session.queue.length } : null
          }
          onExit={handleDrillExit}
          onGrade={handleGrade}
          onContinue={handleContinueSession}
          onDone={handleDrillDone}
        />
      );
    }
  }

  const activeTab: Tab = view.kind === "tabs" ? view.tab : view.returnTab;

  const handleTabChange = (tab: Tab) => {
    setSession(null);
    setView({ kind: "tabs", tab });
  };

  return (
    <div className="min-h-dvh bg-paper">
      <main
        className="pt-safe mx-auto min-h-dvh w-full max-w-xl px-4"
        style={{ paddingBottom: "calc(var(--tabbar-height, 5rem) + 1.5rem)" }}
      >
        {storageError && (
          <div
            role="alert"
            className="mb-4 rounded-2xl border border-amber/25 bg-amber-soft px-4 py-3 text-sm leading-relaxed text-ink"
          >
            {storageError}
          </div>
        )}
        {content}
      </main>
      <BottomTabs active={activeTab} onChange={handleTabChange} />
    </div>
  );
}

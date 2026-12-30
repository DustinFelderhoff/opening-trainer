import { lazy, Suspense, useEffect, useRef, useState, type ChangeEvent } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { AppVersionSection } from "../components/AppVersionSection";
import { ExplainSettings } from "../components/ExplainSettings";
import { PlayOnSettings } from "../components/PlayOnSettings";
import { maiaCredits } from "../copy/maia";

// One quiet storage line; loaded on demand so it adds nothing to the main bundle.
const StorageUsage = lazy(() =>
  import("../components/StorageUsage").then((module) => ({ default: module.StorageUsage })),
);
import { Card } from "../components/Card";
import { UsernameField } from "../components/UsernameField";
import {
  DownloadIcon,
  TrashIcon,
  UploadIcon,
} from "../components/Icons";
import { importedActivity, progressSummary, readProgressFile } from "../lib/storage";
import {
  coachPackStatusLine,
  type CoachPack,
} from "../lib/coachPack";
import { ensurePersisted, type PersistenceInfo } from "../lib/persist";
import { normalizeChesscomUsername, normalizeStoredChesscomUsername } from "../lib/profile";
import { coachOutcomeTone, type CoachOutcome } from "../lib/coachErrors";
import { NEW_LINES_CHOICES, plural } from "../lib/progress";
import {
  BADGE_DEFINITIONS,
  PRACTICEXP,
  emptyRewards,
  levelProgress,
  tierForLevel,
  xpForLevel,
} from "../lib/rewards";
import { xpCopy } from "../copy/xp";
import { xpSettingsCopy } from "../copy/xpSettings";
import { todayISO } from "../lib/srs";
import { activeStreak, emptyStreakMeta } from "../lib/streak";
import type { ProgressData } from "../lib/types";
import {
  Alert,
  Button,
  Eyebrow,
  ProgressBar,
  ScreenHeader,
  SegmentedControl,
  StickyNext,
} from "../components/ui";

export interface CoachRunViewLike {
  running: boolean;
  text: string;
  percent: number;
  result: string | null;
  error: string | null;
  kind?: CoachOutcome | null;
}

interface SettingsScreenProps {
  progress: ProgressData;
  coachPack: CoachPack | null;
  coachRun: CoachRunViewLike;
  onAnalyseGames: () => void;
  onCancelAnalysis: () => void;
  onImportCoachPack: (pack: CoachPack) => Promise<void>;
  onDecodeCoachPackFile: (
    bytes: Uint8Array,
  ) => Promise<{ ok: true; pack: CoachPack } | { ok: false; message: string }>;
  onReplaceProgress: (data: ProgressData) => Promise<void>;
  onResetProgress: () => Promise<void>;
  onSaveUsername: (username: string | null) => Promise<void>;
  onOpenToday?: () => void;
  onOpenCrush?: () => void;
  newLinesPerDay: number;
  onNewLinesPerDayChange: (limit: number) => void;
  onDone: () => void;
}

const ABOUT_LINK_CLASS =
  "inline-flex min-h-11 items-center text-[15px] font-semibold text-pine underline decoration-sage-deep underline-offset-2";

function packCounts(pack: CoachPack): string {
  return `${plural(pack.source.gamesAnalysed, "game", "games")}, ${plural(
    pack.puzzles.length,
    "puzzle",
    "puzzles",
  )}, ${plural(
    pack.crushPuzzles?.length ?? 0,
    "crush puzzle",
    "crush puzzles",
  )}, ${plural(pack.openingCards.length, "opening card", "opening cards")}`;
}

interface Notice {
  id: number;
  kind: "ok" | "error";
  text: string;
}

export function SettingsScreen({
  progress,
  coachPack,
  coachRun,
  onAnalyseGames,
  onCancelAnalysis,
  onImportCoachPack,
  onDecodeCoachPackFile,
  onReplaceProgress,
  onResetProgress,
  onSaveUsername,
  onOpenToday,
  onOpenCrush,
  newLinesPerDay,
  onNewLinesPerDayChange,
  onDone,
}: SettingsScreenProps) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [packNotice, setPackNotice] = useState<string | null>(null);
  const [pendingPack, setPendingPack] = useState<CoachPack | null>(null);
  const noticeIdRef = useRef(0);
  const showNotice = (kind: Notice["kind"], text: string) => {
    noticeIdRef.current += 1;
    setNotice({ id: noticeIdRef.current, kind, text });
  };
  const [pendingImport, setPendingImport] = useState<ProgressData | null>(null);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const packInputRef = useRef<HTMLInputElement | null>(null);
  const [persistence, setPersistence] = useState<PersistenceInfo | null>(null);
  const [username, setUsername] = useState(progress.profile?.username ?? "");
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [usernameBusy, setUsernameBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void ensurePersisted().then((info) => {
      if (active) setPersistence(info);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setUsername(progress.profile?.username ?? "");
  }, [progress.profile?.username]);

  const cardCount = Object.keys(progress.cards).length;
  const activeStreakDays = activeStreak(
    progress.streak,
    progress.streakMeta ?? emptyStreakMeta(),
    todayISO(),
  );
  const currentSummary = progressSummary(progress);
  const importedSummary = pendingImport ? progressSummary(pendingImport) : null;
  const effectiveUsername =
    progress.profile?.username ?? normalizeStoredChesscomUsername(coachPack?.username);
  const rewards = progress.rewards ?? emptyRewards();
  const level = levelProgress(rewards.xp);
  const nextLevelXp = xpForLevel(level.level + 1);
  const tierName = tierForLevel(level.level).name;
  const bestRetention = Math.max(
    0,
    ...Object.values(rewards.bestInterval),
  );
  const sourceRows: Array<{ label: string; value: number }> = [
    { label: xpSettingsCopy.sourcePositions, value: rewards.xpBySource.position },
    { label: xpSettingsCopy.sourceAccuracy, value: rewards.xpBySource.accuracy },
    { label: xpSettingsCopy.sourceMilestones, value: rewards.xpBySource.milestone },
    { label: xpSettingsCopy.sourceDailyGoal, value: rewards.xpBySource.dailyGoal },
    { label: xpSettingsCopy.sourceReviews, value: rewards.xpBySource.review },
    { label: xpSettingsCopy.sourceMastery, value: rewards.xpBySource.mastery },
    { label: xpSettingsCopy.sourcePuzzles, value: rewards.xpBySource.puzzle },
    { label: xpSettingsCopy.sourceStreak, value: rewards.xpBySource.streak },
    { label: xpSettingsCopy.sourcePotd, value: rewards.xpBySource.potd },
  ];

  const handleSaveUsername = async () => {
    const raw = username.trim();
    if (raw === "") {
      setUsernameError(null);
      setUsernameBusy(true);
      try {
        await onSaveUsername(null);
        setUsername("");
        showNotice("ok", "Chess.com username cleared.");
      } catch {
        showNotice("error", "Could not save the Chess.com username on this device.");
      } finally {
        setUsernameBusy(false);
      }
      return;
    }
    const normalized = normalizeChesscomUsername(raw);
    if (!normalized) {
      setUsernameError("Use 3–25 letters, digits, underscores or hyphens.");
      return;
    }
    setUsernameError(null);
    setUsernameBusy(true);
    try {
      await onSaveUsername(normalized);
      setUsername(normalized);
      showNotice("ok", "Chess.com username saved.");
    } catch {
      showNotice("error", "Could not save the Chess.com username on this device.");
    } finally {
      setUsernameBusy(false);
    }
  };

  const handleExport = async () => {
    try {
      // Activity (weak-spot counters, daily summaries, milestones) rides along when it can be read.
      const activity = await import("../lib/activity/transfer")
        .then((module) => module.exportActivity())
        .catch(() => undefined);
      // Read the saved snapshot (and wait for any in-flight save): the Export
      // button can be tapped before the app's async progress load has settled.
      const { exportProgressJSON } = await import("../lib/progressExport");
      const json = await exportProgressJSON(new Date(), activity, __APP_VERSION__);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `opening-trainer-progress-${todayISO()}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showNotice("ok", "Progress exported. Keep the JSON file somewhere safe.");
    } catch {
      showNotice("error", "Could not export progress in this browser.");
    }
  };

  const commitCoachPackImport = async (pack: CoachPack) => {
    try {
      await onImportCoachPack(pack);
      setPackNotice(`Coach pack imported: ${packCounts(pack)}.`);
    } catch {
      showNotice(
        "error",
        "Import failed: could not save the coach pack on this device. Your progress was not changed.",
      );
    }
  };

  const handleCoachPackFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) {
      input.value = "";
      return;
    }
    const pending = file.arrayBuffer();
    input.value = "";
    let bytes: Uint8Array;
    let decoded: { ok: true; pack: CoachPack } | { ok: false; message: string };
    try {
      bytes = new Uint8Array(await pending);
      decoded = await onDecodeCoachPackFile(bytes);
    } catch {
      showNotice(
        "error",
        "Import failed: that coach pack file could not be read. Your progress was not changed.",
      );
      return;
    }
    if (!decoded.ok) {
      showNotice("error", decoded.message);
      return;
    }
    setPackNotice(null);
    if (coachPack) {
      setPendingPack(decoded.pack);
      return;
    }
    await commitCoachPackImport(decoded.pack);
  };

  const handleExportCoachPack = () => {
    if (!coachPack) return;
    try {
      const json = JSON.stringify(coachPack, null, 2);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "coach-pack.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showNotice(
        "ok",
        "Coach pack exported. It contains your personal games analysis — keep the file private.",
      );
    } catch {
      showNotice("error", "Could not export the coach pack in this browser.");
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) {
      input.value = "";
      return;
    }
    // Start reading before clearing the input so the same file can be picked
    // again immediately, while the File remains readable on Android Chrome.
    const pendingResult = readProgressFile(file);
    input.value = "";
    const result = await pendingResult;
    if (result.ok) {
      setPendingImport(result.data);
      setNotice(null);
    } else {
      setPendingImport(null);
      showNotice("error", result.message);
    }
  };

  const confirmImport = async () => {
    if (!pendingImport) {
      return;
    }
    setBusy(true);
    try {
      await onReplaceProgress(pendingImport);
      // Activity from the same file; failing here must not undo the progress import.
      const activity = importedActivity.get(pendingImport);
      if (activity) {
        await import("../lib/activity/transfer")
          .then((module) => module.importActivity(activity))
          .catch(() => undefined);
      }
      setPendingImport(null);
    } catch {
      showNotice(
        "error",
        "Import failed: could not save the imported progress on this device. Your progress was not changed. Nothing was overwritten on disk.",
      );
    } finally {
      setBusy(false);
    }
  };

  const confirmReset = async () => {
    setBusy(true);
    try {
      await onResetProgress();
      setResetDialogOpen(false);
    } catch {
      showNotice(
        "error",
        "Could not clear saved progress on this device. Close other tabs and try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 pb-20">
      <ScreenHeader
        eyebrow="App"
        title="Settings"
        subtitle="Back up your progress, move it between phone and PC, or start fresh."
      />

      {notice && (
        <Alert key={notice.id} tone={notice.kind === "ok" ? "success" : "danger"}>
          {notice.text}
        </Alert>
      )}

      <Card padding="sm">
        <h2 className="font-display text-xl font-semibold text-ink">Progress backup</h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          Export a JSON file from one device and import it on another. The file is only
          created or read on this device; nothing is uploaded. Your personal coach pack
          (games, puzzles, opening cards) is not in this file — export it with Export
          coach pack in Personal coach.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-2 min-[300px]:grid-cols-3">
          <div className="rounded-2xl bg-paper px-3 py-2.5 text-center">
            <p className="font-display text-2xl font-semibold leading-none tabular-nums text-ink">
              {cardCount}
            </p>
            <p className="mt-1 text-sm font-medium text-ink-soft">cards</p>
          </div>
          <div className="rounded-2xl bg-paper px-3 py-2.5 text-center">
            <p className="font-display text-2xl font-semibold leading-none tabular-nums text-ink">
              {progress.reviews.length}
            </p>
            <p className="mt-1 text-sm font-medium text-ink-soft">reviews</p>
          </div>
          <div className="rounded-2xl bg-paper px-3 py-2.5 text-center">
            <p className="font-display text-2xl font-semibold leading-none tabular-nums text-ink">
              {activeStreakDays}
            </p>
            <p className="mt-1 text-sm font-medium text-ink-soft">day streak</p>
          </div>
        </div>

        <p
          className="mt-3 rounded-xl bg-paper px-3 py-2 text-sm leading-relaxed text-ink-soft"
          role="status"
          aria-live="polite"
        >
          {persistence === null
            ? "Checking saved-progress storage protection…"
            : !persistence.supported
              ? "Saved progress storage: persistence status is not available in this browser."
              : persistence.persisted
                ? "Saved progress storage: Persisted — protected from automatic cleanup."
                : "Saved progress storage: Not persisted — export a backup regularly."}
        </p>
        <Suspense fallback={null}>
          <StorageUsage />
        </Suspense>

        <div className="mt-4 space-y-2">
          <Button
            variant="secondary"
            block
            icon={<DownloadIcon className="h-5 w-5" />}
            onClick={handleExport}
          >
            Export progress
          </Button>
          <Button
            variant="secondary"
            block
            icon={<UploadIcon className="h-5 w-5" />}
            onClick={() => fileInputRef.current?.click()}
          >
            Import progress JSON
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            tabIndex={-1}
            aria-label="Choose a progress JSON file to import"
            onChange={(event) => {
              void handleFileChange(event);
            }}
          />
        </div>
      </Card>

      <Card padding="sm">
        <h2 className="font-display text-xl font-semibold text-ink">
          Chess.com profile
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          Your username is saved only on this device with your progress and is used
          only to download that user&apos;s public games from Chess.com.
        </p>
        <UsernameField
          value={username}
          onChange={(next) => {
            setUsername(next);
            if (usernameError) setUsernameError(null);
          }}
          onSave={handleSaveUsername}
          busy={usernameBusy}
          error={usernameError}
          className="mt-4"
        />
        {progress.profile?.chesscom && (
          <p className="mt-3 text-sm leading-relaxed text-ink-soft">
            Chess.com snapshot: tactics high{" "}
            {progress.profile.chesscom.tacticsHigh ?? "—"} → starting band{" "}
            {progress.profile.chesscom.startingBand}.
          </p>
        )}
      </Card>

      <section
        id="personal-coach"
        className="rounded-3xl border border-paper-deep bg-card p-5 shadow-sm"
      >
        <h2 className="font-display text-xl font-semibold text-ink">Personal coach</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Analyse your latest 50 public Chess.com games as White and latest 50 as Black (up
          to 100 games) on this device. Everything stays in this browser.
        </p>
        <Button
          variant="secondary"
          block
          disabled={coachRun.running || !effectiveUsername}
          onClick={onAnalyseGames}
          className="mt-4"
        >
          {coachRun.running ? "Analysing…" : "Analyse latest 50 White + 50 Black games"}
        </Button>
        {!effectiveUsername && (
          <p className="mt-2 rounded-xl bg-paper px-3 py-2 text-sm leading-relaxed text-ink-soft">
            Enter and save a Chess.com username above first.
          </p>
        )}

        {coachRun.running && (
          <Alert
            tone="info"
            className="mt-3"
            action={
              <Button variant="secondary" size="sm" onClick={onCancelAnalysis}>
                Cancel
              </Button>
            }
          >
            <span className="font-semibold">
              {coachRun.text} ({Math.round(coachRun.percent)}%)
            </span>
          </Alert>
        )}

        {!coachRun.running && (coachRun.error || coachRun.result) && (
          <Alert
            tone={coachOutcomeTone(coachRun.kind, coachRun.error)}
            className="mt-3"
          >
            {coachRun.error ?? coachRun.result}
          </Alert>
        )}

        {packNotice && (
          <Alert
            tone="success"
            className="mt-3"
            action={
              <>
                {onOpenToday && (
                  <Button variant="secondary" size="sm" onClick={onOpenToday}>
                    See your games
                  </Button>
                )}
                {onOpenCrush && (
                  <Button variant="secondary" size="sm" onClick={onOpenCrush}>
                    Practise crush
                  </Button>
                )}
              </>
            }
          >
            {packNotice}
          </Alert>
        )}

        {coachPack && (
          <p
            className="mt-3 rounded-xl bg-paper px-3 py-2 text-sm leading-relaxed text-ink-soft"
            role="status"
          >
            {coachPackStatusLine(coachPack)}
          </p>
        )}

        <div className="mt-4 space-y-2">
          <Button
            variant="secondary"
            block
            disabled={coachRun.running}
            icon={<UploadIcon className="h-5 w-5" />}
            onClick={() => packInputRef.current?.click()}
          >
            Import coach pack
          </Button>
          <input
            ref={packInputRef}
            type="file"
            accept="application/json,.json,.lcj,application/octet-stream"
            className="sr-only"
            tabIndex={-1}
            aria-label="Choose a coach pack file to import"
            onChange={(event) => {
              void handleCoachPackFileChange(event);
            }}
          />
          {coachPack && (
            <Button
              variant="secondary"
              block
              icon={<DownloadIcon className="h-5 w-5" />}
              onClick={handleExportCoachPack}
            >
              Export coach pack
            </Button>
          )}
        </div>
      </section>

      <ExplainSettings />

      <PlayOnSettings />

      <section
        id="rewards"
        className="rounded-3xl border border-paper-deep bg-card p-5 shadow-sm"
      >
        <h2 className="font-display text-xl font-semibold text-ink">Rewards</h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          {xpSettingsCopy.settingsNote}
        </p>
        <div className="mt-3 rounded-2xl bg-paper p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-display text-2xl font-semibold text-ink">
              {xpCopy.tierLevel(tierName, level.level)}
            </p>
            <p className="text-sm font-semibold text-ink-soft">
              {rewards.xp} XP total
            </p>
          </div>
          <ProgressBar
            value={Math.round(level.fraction * 100)}
            max={100}
            label={xpCopy.tierProgressLabel(level.level + 1)}
            className="mt-2"
          />
          <p className="mt-2 text-sm text-ink-soft">
            {xpCopy.toNextLevel(nextLevelXp - rewards.xp, level.level + 1)}
            {bestRetention > 0
              ? ` · Best retention ${bestRetention} ${bestRetention === 1 ? "day" : "days"}`
              : ""}
          </p>
          <p className="mt-1 text-sm text-ink-soft">
            {xpSettingsCopy.dailyGoal(PRACTICEXP.dailyGoal.positions)}
          </p>
          <p className="text-sm text-ink-soft">{xpSettingsCopy.dailyGoalNote}</p>
        </div>

        <Eyebrow as="p" className="mt-4">
          {xpSettingsCopy.xpBySourceHeading}
        </Eyebrow>
        <dl className="mt-2 grid grid-cols-1 gap-2 min-[300px]:grid-cols-2">
          {sourceRows.map((row) => (
            <div
              key={row.label}
              className="flex items-baseline justify-between gap-2 rounded-xl bg-paper px-3 py-2 text-sm"
            >
              <dt className="text-ink-soft">{row.label}</dt>
              <dd className="font-semibold tabular-nums text-ink">{row.value}</dd>
            </div>
          ))}
        </dl>

        <h2 className="mt-5 font-display text-xl font-semibold text-ink">
          New lines per day
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          A default, not a cap — you can always learn more in place.
        </p>
        <SegmentedControl
          label="New lines per day"
          value={String(newLinesPerDay)}
          onChange={(id) => onNewLinesPerDayChange(Number(id))}
          options={NEW_LINES_CHOICES.map((n) => ({
            id: String(n),
            label: String(n),
          }))}
        />

        <Eyebrow as="p" className="mt-5">
          Badges
        </Eyebrow>
        <ul className="mt-2 space-y-2">
          {BADGE_DEFINITIONS.map((badge) => {
            const earnedDate = rewards.badges[badge.id];
            return (
              <li
                key={badge.id}
                className={`rounded-2xl border px-3 py-2.5 text-sm leading-snug ${
                  earnedDate
                    ? "border-sage-deep bg-sage/70 text-pine"
                    : "border-paper-deep bg-paper text-ink-soft"
                }`}
              >
                <p className="font-semibold text-ink">
                  {badge.name}{" "}
                  <span className="font-normal text-ink-soft">
                    {earnedDate ? `· Earned ${earnedDate}` : "· Locked"}
                  </span>
                </p>
                <p className="mt-0.5">{badge.condition}</p>
              </li>
            );
          })}
        </ul>
      </section>

      <Card padding="sm" className="border-brick/15!">
        <h2 className="font-display text-xl font-semibold text-ink">Reset progress</h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          Deletes every card, review log entry, streak, reward, saved Chess.com
          username and personal analysis (including your personal puzzles, opening
          cards and saved plan) stored on this device. Export a backup first if you
          might want it back.
        </p>
        <Button
          variant="danger-outline"
          block
          icon={<TrashIcon className="h-5 w-5" />}
          className="mt-4"
          onClick={() => setResetDialogOpen(true)}
        >
          Reset progress
        </Button>
      </Card>

      <AppVersionSection />

      <Card padding="sm">
        <h2 className="font-display text-xl font-semibold text-ink">About &amp; credits</h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          Opening Trainer is an original, free study tool. Its interface, training flow
          and code are original, and it is not affiliated with or endorsed by any
          commercial chess training app. It is built on these openly licensed pieces:
        </p>

        <ul className="mt-4 space-y-4 text-sm leading-relaxed text-ink-soft">
          <li>
            <p className="font-semibold text-ink">Opening repertoire data</p>
            <a
              href="https://github.com/lichess-org/chess-openings"
              target="_blank"
              rel="noreferrer"
              className={ABOUT_LINK_CLASS}
            >
              lichess-org/chess-openings
            </a>
            <p>
              CC0 1.0 Public Domain Dedication. Named openings and their SAN move lists
              are bundled offline and validated with chess.js.
            </p>
          </li>
          <li>
            <p className="font-semibold text-ink">chess.js</p>
            <a
              href="https://github.com/jhlywa/chess.js"
              target="_blank"
              rel="noreferrer"
              className={ABOUT_LINK_CLASS}
            >
              chess.js
            </a>
            <p>BSD-2-Clause licence. Move legality, SAN, PGN and FEN handling.</p>
          </li>
          <li>
            <p className="font-semibold text-ink">{xpSettingsCopy.creditTitle}</p>
            <a
              href="https://github.com/rooster117/PracticeXP"
              target="_blank"
              rel="noreferrer"
              className={ABOUT_LINK_CLASS}
            >
              {xpSettingsCopy.creditLinkLabel}
            </a>
            <p>{xpSettingsCopy.creditBody}</p>
          </li>
          <li>
            <p className="font-semibold text-ink">cm-chessboard</p>
            <a
              href="https://github.com/shaack/cm-chessboard"
              target="_blank"
              rel="noreferrer"
              className={ABOUT_LINK_CLASS}
            >
              cm-chessboard
            </a>
            <p>
              MIT licence for the code, by Stefan Haack. Board rendering, drag/tap
              input, markers and arrows.
            </p>
          </li>
          <li>
            <p className="font-semibold text-ink">Wikimedia chess pieces</p>
            <p className="mt-0.5">
              Standard chess piece sprite from Wikimedia Commons by Cburnett and
              Rfc1394, adapted for cm-chessboard by Stefan Haack — CC BY-SA 3.0. The
              bundled file is{" "}
              <code className="break-words rounded bg-paper px-1 py-0.5 text-sm text-ink">
                assets/pieces/chessboard-sprite.svg
              </code>
              . The non-commercial “staunty” piece set is not used.
            </p>
          </li>
          <li>
            <p className="font-semibold text-ink">Stockfish 17.1 lite-single</p>
            <p className="mt-0.5">
              GPL-3.0 licence, by T. Romstad, M. Costalba, J. Kiiski, G. Linscott
              and contributors. Used on-device via WebAssembly to verify the
              Find-the-plan checkpoint options; loaded lazily and never bundled
              into the initial app download.
            </p>
          </li>
          <li>
            <p className="font-semibold text-ink">{maiaCredits.maia2Title}</p>
            <a
              href="https://github.com/CSSLab/maia2"
              target="_blank"
              rel="noreferrer"
              className={ABOUT_LINK_CLASS}
            >
              CSSLab/maia2
            </a>
            {maiaCredits.maia2Lines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </li>
          <li>
            <p className="font-semibold text-ink">{maiaCredits.portTitle}</p>
            <a
              href="https://github.com/IndieFoundry/maia2-onnx"
              target="_blank"
              rel="noreferrer"
              className={ABOUT_LINK_CLASS}
            >
              IndieFoundry/maia2-onnx
            </a>
            {maiaCredits.portLines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </li>
          <li>
            <p className="font-semibold text-ink">{maiaCredits.ortTitle}</p>
            <a
              href="https://github.com/microsoft/onnxruntime"
              target="_blank"
              rel="noreferrer"
              className={ABOUT_LINK_CLASS}
            >
              microsoft/onnxruntime
            </a>
            {maiaCredits.ortLines.map((line) => (
              <p key={line}>{line}</p>
            ))}
            <p>
              The Maia-2 and maia2-onnx MIT notices are shipped in{" "}
              <code className="break-words rounded bg-paper px-1 py-0.5 text-sm text-ink">
                maia/NOTICE
              </code>
              .
            </p>
          </li>
          <li>
            <p className="font-semibold text-ink">App libraries</p>
            <p className="mt-0.5">
              React (MIT), Vite (MIT), Tailwind CSS (MIT), idb (ISC), and vite-plugin-pwa
              with Workbox (MIT). The app icon is original artwork generated for this
              project.
            </p>
          </li>
        </ul>
      </Card>

      <StickyNext label="Settings next step">
        <Button variant="primary" block onClick={onDone}>
          Done
        </Button>
      </StickyNext>

      <ConfirmDialog
        open={pendingImport !== null}
        title="Replace progress on this device?"
        body={
          pendingImport && importedSummary
            ? `The selected file contains ${plural(
                importedSummary.cards,
                "card",
                "cards",
              )} and ${plural(
                importedSummary.reviews,
                "review",
                "reviews",
              )} (last activity ${
                importedSummary.lastActivity ?? "none"
              }). Current progress has ${plural(
                currentSummary.cards,
                "card",
                "cards",
              )} and ${plural(
                currentSummary.reviews,
                "review",
                "reviews",
              )} (last activity ${
                currentSummary.lastActivity ?? "none"
              }). Importing replaces the cards, review log, streak, rewards and introduction dates, and replaces your saved Chess.com username if the file contains a profile. Your personal coach pack is not in this file.`
            : ""
        }
        confirmLabel="Import progress"
        busy={busy}
        onConfirm={() => {
          void confirmImport();
        }}
        onCancel={() => {
          if (!busy) {
            setPendingImport(null);
          }
        }}
      />

      <ConfirmDialog
        open={pendingPack !== null}
        title="Replace your saved coach pack?"
        body={
          pendingPack && coachPack
            ? `Your saved pack has ${packCounts(coachPack)}. The new file has ${packCounts(pendingPack)}. Replacing overwrites it; your progress is not changed.`
            : ""
        }
        confirmLabel="Replace coach pack"
        busy={busy}
        onConfirm={() => {
          if (!pendingPack) return;
          const pack = pendingPack;
          setBusy(true);
          void commitCoachPackImport(pack).finally(() => {
            setBusy(false);
            setPendingPack(null);
          });
        }}
        onCancel={() => {
          if (!busy) {
            setPendingPack(null);
          }
        }}
      />

      <ConfirmDialog
        open={resetDialogOpen}
        title="Reset all progress?"
        body="This permanently deletes every card, review log entry, streak, reward, saved Chess.com username, personal analysis, saved coach pack and introduction date on this device. This cannot be undone."
        confirmLabel="Reset progress"
        tone="danger"
        busy={busy}
        onConfirm={() => {
          void confirmReset();
        }}
        onCancel={() => {
          if (!busy) {
            setResetDialogOpen(false);
          }
        }}
      />
    </div>
  );
}

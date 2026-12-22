import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import {
  DownloadIcon,
  TrashIcon,
  UploadIcon,
} from "../components/Icons";
import { exportJSON, progressSummary, readProgressFile } from "../lib/storage";
import {
  coachPackStatusLine,
  type CoachPack,
} from "../lib/coachPack";
import { ensurePersisted, type PersistenceInfo } from "../lib/persist";
import { normalizeChesscomUsername } from "../lib/profile";
import {
  BADGE_DEFINITIONS,
  emptyRewards,
  levelProgress,
  xpForLevel,
} from "../lib/rewards";
import { todayISO } from "../lib/srs";
import { activeStreak, emptyStreakMeta } from "../lib/streak";
import type { ProgressData } from "../lib/types";

export interface CoachRunViewLike {
  running: boolean;
  text: string;
  percent: number;
  result: string | null;
  error: string | null;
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
}: SettingsScreenProps) {
  const [notice, setNotice] = useState<Notice | null>(null);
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
  const noticeRef = useRef<HTMLDivElement | null>(null);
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

  useEffect(() => {
    if (notice && noticeRef.current) {
      noticeRef.current.scrollIntoView({ block: "nearest" });
    }
  }, [notice]);

  const cardCount = Object.keys(progress.cards).length;
  const activeStreakDays = activeStreak(
    progress.streak,
    progress.streakMeta ?? emptyStreakMeta(),
    todayISO(),
  );
  const currentSummary = progressSummary(progress);
  const importedSummary = pendingImport ? progressSummary(pendingImport) : null;
  const rewards = progress.rewards ?? emptyRewards();
  const level = levelProgress(rewards.xp);
  const nextLevelXp = xpForLevel(level.level + 1);
  const bestRetention = Math.max(
    0,
    ...Object.values(rewards.bestInterval),
  );
  const sourceRows: Array<{ label: string; value: number }> = [
    { label: "Reviews", value: rewards.xpBySource.review },
    { label: "Mastery", value: rewards.xpBySource.mastery },
    { label: "Puzzles", value: rewards.xpBySource.puzzle },
    { label: "Streak", value: rewards.xpBySource.streak },
    { label: "Puzzle of the day", value: rewards.xpBySource.potd },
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
      setUsernameError("Use 2–30 letters, digits, underscores or hyphens.");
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

  const handleExport = () => {
    try {
      const json = exportJSON(progress);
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
    const pack = decoded.pack;
    try {
      await onImportCoachPack(pack);
      showNotice(
        "ok",
        `Coach pack imported: ${pack.source.gamesAnalysed} games, ${pack.puzzles.length} puzzles, ${pack.openingCards.length} opening cards.`,
      );
    } catch {
      showNotice(
        "error",
        "Import failed: could not save the coach pack on this device. Your progress was not changed.",
      );
    }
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
      const summary = `Progress imported: ${Object.keys(pendingImport.cards).length} cards, ${
        pendingImport.reviews.length
      } reviews, ${pendingImport.streak.current}-day streak.`;
      await onReplaceProgress(pendingImport);
      setPendingImport(null);
      showNotice("ok", summary);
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
      showNotice("ok", "Progress reset on this device.");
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
    <div className="space-y-5">
      <header>
        <p className="text-sm font-bold uppercase tracking-[0.2em] text-amber">App</p>
        <h1 className="mt-1 font-display text-3xl font-semibold leading-tight text-ink">
          Settings
        </h1>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          Back up your progress, move it between phone and PC, or start fresh.
        </p>
      </header>

      {notice && (
        <div
          key={notice.id}
          ref={noticeRef}
          role={notice.kind === "error" ? "alert" : "status"}
          aria-live={notice.kind === "error" ? "assertive" : "polite"}
          aria-atomic="true"
          className={`scroll-mb-28 rounded-2xl border px-4 py-3 text-sm leading-relaxed ${
            notice.kind === "ok"
              ? "border-sage-deep bg-sage/70 text-pine"
              : "border-brick/20 bg-brick-soft text-brick"
          }`}
        >
          {notice.text}
        </div>
      )}

      <section className="rounded-3xl border border-paper-deep bg-card p-5 shadow-sm">
        <h2 className="font-display text-xl font-semibold text-ink">Progress backup</h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          Export a JSON file from one device and import it on another. The file is only
          created or read on this device; nothing is uploaded.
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

        <div className="mt-4 space-y-2">
          <button
            type="button"
            onClick={handleExport}
            className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-pine px-4 text-[15px] font-semibold text-white transition-colors hover:bg-pine-light"
          >
            <DownloadIcon className="h-5 w-5" />
            Export progress
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-paper-deep bg-paper px-4 text-[15px] font-semibold text-ink transition-colors hover:bg-paper-deep"
          >
            <UploadIcon className="h-5 w-5" />
            Import progress JSON
          </button>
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
      </section>

      <section className="rounded-3xl border border-paper-deep bg-card p-5 shadow-sm">
        <h2 className="font-display text-xl font-semibold text-ink">
          Chess.com profile
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          Your username is saved only on this device with your progress and is used
          only to download that user&apos;s public games from Chess.com.
        </p>
        <div className="mt-4 flex flex-col gap-2 min-[360px]:flex-row">
          <label className="min-w-0 flex-1">
            <span className="sr-only">Chess.com username</span>
            <input
              type="text"
              value={username}
              onChange={(event) => {
                setUsername(event.target.value);
                if (usernameError) setUsernameError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void handleSaveUsername();
                }
              }}
              aria-label="Chess.com username"
              aria-invalid={usernameError ? true : undefined}
              aria-describedby={usernameError ? "chesscom-username-error" : undefined}
              placeholder="Chess.com username"
              className="min-h-12 w-full rounded-2xl border border-paper-deep bg-paper px-4 text-[15px] text-ink focus:border-amber"
            />
          </label>
          <button
            type="button"
            disabled={usernameBusy}
            onClick={() => void handleSaveUsername()}
            className="min-h-12 rounded-2xl bg-pine px-5 text-sm font-semibold text-white transition-colors hover:bg-pine-light disabled:opacity-50"
          >
            {usernameBusy ? "Saving…" : "Save username"}
          </button>
        </div>
        {usernameError && (
          <p
            id="chesscom-username-error"
            role="alert"
            className="mt-2 rounded-xl border border-brick/20 bg-brick-soft px-3 py-2 text-sm text-brick"
          >
            {usernameError}
          </p>
        )}
        {progress.profile?.chesscom && (
          <p className="mt-3 text-sm leading-relaxed text-ink-soft">
            Chess.com snapshot: tactics high{" "}
            {progress.profile.chesscom.tacticsHigh ?? "—"} → starting band{" "}
            {progress.profile.chesscom.startingBand}.
          </p>
        )}
      </section>

      <section
        id="personal-coach"
        className="rounded-3xl border border-paper-deep bg-card p-5 shadow-sm"
      >
        <h2 className="font-display text-xl font-semibold text-ink">Personal coach</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Analyse your latest 50 public Chess.com games as White and latest 50 as Black (up
          to 100 games) on this device. Everything stays in this browser.
        </p>
        <button
          type="button"
          disabled={coachRun.running || !progress.profile?.username}
          onClick={onAnalyseGames}
          className="mt-4 min-h-14 w-full rounded-2xl bg-pine px-4 text-[15px] font-semibold text-white transition-colors hover:bg-pine-light disabled:opacity-50"
        >
          {coachRun.running ? "Analysing…" : "Analyse latest 50 White + 50 Black games"}
        </button>
        {!progress.profile?.username && (
          <p className="mt-2 rounded-xl bg-paper px-3 py-2 text-sm leading-relaxed text-ink-soft">
            Enter and save a Chess.com username above first.
          </p>
        )}

        {coachRun.running && (
          <div
            role="status"
            aria-live="polite"
            className="mt-3 rounded-2xl border border-paper-deep bg-paper p-4 text-sm leading-relaxed text-ink"
          >
            <p className="font-semibold">
              {coachRun.text} ({Math.round(coachRun.percent)}%)
            </p>
            <button
              type="button"
              onClick={onCancelAnalysis}
              className="mt-2 min-h-11 rounded-xl border border-paper-deep bg-card px-4 text-sm font-semibold text-ink"
            >
              Cancel
            </button>
          </div>
        )}

        {!coachRun.running && (coachRun.error || coachRun.result) && (
          <p
            role={coachRun.error ? "alert" : "status"}
            aria-live={coachRun.error ? "assertive" : "polite"}
            className={`mt-3 rounded-2xl border px-4 py-3 text-sm leading-relaxed ${
              coachRun.error
                ? "border-brick/20 bg-brick-soft text-brick"
                : "border-sage-deep bg-sage/70 text-pine"
            }`}
          >
            {coachRun.error ?? coachRun.result}
          </p>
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
          <button
            type="button"
            disabled={coachRun.running}
            onClick={() => packInputRef.current?.click()}
            className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-paper-deep bg-paper px-4 text-[15px] font-semibold text-ink transition-colors hover:bg-paper-deep disabled:opacity-50"
          >
            <UploadIcon className="h-5 w-5" />
            Import coach pack
          </button>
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
            <button
              type="button"
              onClick={handleExportCoachPack}
              className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-paper-deep bg-paper px-4 text-[15px] font-semibold text-ink transition-colors hover:bg-paper-deep"
            >
              <DownloadIcon className="h-5 w-5" />
              Export coach pack
            </button>
          )}
        </div>
      </section>

      <section
        id="rewards"
        className="rounded-3xl border border-paper-deep bg-card p-5 shadow-sm"
      >
        <h2 className="font-display text-xl font-semibold text-ink">Rewards</h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          Training progress only — levels and badges are not a chess rating.
        </p>
        <div className="mt-3 rounded-2xl bg-paper p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-display text-2xl font-semibold text-ink">
              Level {level.level}
            </p>
            <p className="text-sm font-semibold text-ink-soft">
              {rewards.xp} XP total
            </p>
          </div>
          <div
            role="progressbar"
            aria-label={`Progress to level ${level.level + 1}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(level.fraction * 100)}
            className="mt-2 h-3 overflow-hidden rounded-full bg-sand"
          >
            <div
              className="h-full rounded-full bg-amber"
              style={{ width: `${Math.round(level.fraction * 100)}%` }}
            />
          </div>
          <p className="mt-2 text-sm text-ink-soft">
            {nextLevelXp - rewards.xp} XP to level {level.level + 1}
            {bestRetention > 0
              ? ` · Best retention ${bestRetention} ${bestRetention === 1 ? "day" : "days"}`
              : ""}
          </p>
        </div>

        <h3 className="mt-4 text-sm font-bold uppercase tracking-[0.14em] text-ink-soft">
          XP by source
        </h3>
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

        <h3 className="mt-5 text-sm font-bold uppercase tracking-[0.14em] text-ink-soft">
          Badges
        </h3>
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

      <section className="rounded-3xl border border-brick/15 bg-card p-5 shadow-sm">
        <h2 className="font-display text-xl font-semibold text-ink">Reset progress</h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          Deletes every card, review log entry, streak, reward, saved Chess.com
          username and personal analysis (including your personal puzzles, opening
          cards and saved plan) stored on this device. Export a backup first if you
          might want it back.
        </p>
        <button
          type="button"
          onClick={() => setResetDialogOpen(true)}
          className="mt-4 flex min-h-13 w-full items-center justify-center gap-2 rounded-2xl border border-brick/30 bg-brick-soft px-4 text-[15px] font-semibold text-brick transition-colors hover:bg-brick/10"
        >
          <TrashIcon className="h-5 w-5" />
          Reset progress
        </button>
      </section>

      <section className="rounded-3xl border border-paper-deep bg-card p-5 shadow-sm">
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
              className="inline-flex min-h-11 items-center text-[15px] font-semibold text-pine underline decoration-sage-deep underline-offset-2"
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
              className="inline-flex min-h-11 items-center text-[15px] font-semibold text-pine underline decoration-sage-deep underline-offset-2"
            >
              chess.js
            </a>
            <p>BSD-2-Clause licence. Move legality, SAN, PGN and FEN handling.</p>
          </li>
          <li>
            <p className="font-semibold text-ink">cm-chessboard</p>
            <a
              href="https://github.com/shaack/cm-chessboard"
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center text-[15px] font-semibold text-pine underline decoration-sage-deep underline-offset-2"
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
            <p className="font-semibold text-ink">App libraries</p>
            <p className="mt-0.5">
              React (MIT), Vite (MIT), Tailwind CSS (MIT), idb (ISC), and vite-plugin-pwa
              with Workbox (MIT). The app icon is original artwork generated for this
              project.
            </p>
          </li>
        </ul>
      </section>

      <ConfirmDialog
        open={pendingImport !== null}
        title="Replace progress on this device?"
        body={
          pendingImport && importedSummary
            ? `The selected file contains ${importedSummary.cards} cards and ${
                importedSummary.reviews
              } reviews (last activity ${
                importedSummary.lastActivity ?? "none"
              }). Current progress has ${currentSummary.cards} cards and ${
                currentSummary.reviews
              } reviews (last activity ${
                currentSummary.lastActivity ?? "none"
              }). Importing replaces the cards, review log, streak, rewards and introduction dates currently stored here.`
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
        open={resetDialogOpen}
        title="Reset all progress?"
        body="This permanently deletes every card, review log entry, streak, reward, saved Chess.com username, personal analysis, saved coach pack and introduction date on this device. This also removes your saved Chess.com username and personal analysis. This cannot be undone."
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

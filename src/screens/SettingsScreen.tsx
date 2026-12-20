import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import {
  DownloadIcon,
  TrashIcon,
  UploadIcon,
} from "../components/Icons";
import { exportJSON, readProgressFile } from "../lib/storage";
import { todayISO } from "../lib/srs";
import type { ProgressData } from "../lib/types";

interface SettingsScreenProps {
  progress: ProgressData;
  onReplaceProgress: (data: ProgressData) => Promise<void>;
  onResetProgress: () => Promise<void>;
}

interface Notice {
  id: number;
  kind: "ok" | "error";
  text: string;
}

export function SettingsScreen({
  progress,
  onReplaceProgress,
  onResetProgress,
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
  const noticeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (notice && noticeRef.current) {
      noticeRef.current.scrollIntoView({ block: "nearest" });
    }
  }, [notice]);

  const cardCount = Object.keys(progress.cards).length;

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
              {progress.streak.current}
            </p>
            <p className="mt-1 text-sm font-medium text-ink-soft">day streak</p>
          </div>
        </div>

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

      <section className="rounded-3xl border border-brick/15 bg-card p-5 shadow-sm">
        <h2 className="font-display text-xl font-semibold text-ink">Reset progress</h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          Deletes every card, review log entry, streak and introduction date stored on
          this device. Export a backup first if you might want it back.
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
          pendingImport
            ? `The selected file contains ${Object.keys(pendingImport.cards).length} cards and ${
                pendingImport.reviews.length
              } reviews. Importing replaces the cards, review log, streak and introduction dates currently stored here.`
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
        body="This permanently deletes every card, review log entry, streak and introduction date on this device. This cannot be undone."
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

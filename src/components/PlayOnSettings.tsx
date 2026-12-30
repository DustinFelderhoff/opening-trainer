import { useEffect, useRef, useState } from "react";
import { maiaCopy } from "../copy/maia";
import { Card } from "./Card";
import { Button, ProgressBar, SegmentedControl } from "./ui";
import {
  MAIA_DOWNLOAD_BYTES,
  PLAY_ON_DEFAULT_DIFFICULTY,
  PLAY_ON_ELO,
  PLAY_ON_PREFS_EVENT,
  humanOpponentSupported,
  isMaiaDownloaded,
  isPlayOnDifficulty,
  readPlayOnDifficulty,
  writePlayOnDifficulty,
  type PlayOnDifficulty,
} from "../lib/playOnPrefs";

const OPTIONS = [
  { id: "easy", label: "Easy", meta: String(PLAY_ON_ELO.easy) },
  { id: "hard", label: "Hard", meta: String(PLAY_ON_ELO.hard) },
  { id: "human", label: maiaCopy.humanLabel, meta: maiaCopy.humanMeta },
];

type DownloadPhase = "idle" | "downloading" | "error";

function megabytes(bytes: number): number {
  return Math.max(0, Math.round(bytes / 1_000_000));
}

export function PlayOnSettings() {
  const [difficulty, setDifficulty] = useState<PlayOnDifficulty>(
    PLAY_ON_DEFAULT_DIFFICULTY,
  );
  const [humanReady, setHumanReady] = useState(false);
  const [phase, setPhase] = useState<DownloadPhase>("idle");
  const [progress, setProgress] = useState({
    loaded: 0,
    total: MAIA_DOWNLOAD_BYTES,
  });
  const [removing, setRemoving] = useState(false);
  const touchedRef = useRef(false);
  const mountedRef = useRef(true);
  const usedMaiaRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    const load = () => {
      void Promise.all([readPlayOnDifficulty(), isMaiaDownloaded()]).then(
        ([value, ready]) => {
          if (!active) return;
          if (!touchedRef.current) {
            setDifficulty((current) => (current === value ? current : value));
          }
          setHumanReady(ready);
        },
      );
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") load();
    };
    const onChanged = (event: Event) => {
      const detail = (
        event as CustomEvent<{ difficulty?: unknown; humanReady?: unknown }>
      ).detail;
      if (!detail) return;
      if (isPlayOnDifficulty(detail.difficulty) && !touchedRef.current) {
        const next = detail.difficulty;
        setDifficulty((current) => (current === next ? current : next));
      }
      if (typeof detail.humanReady === "boolean") {
        setHumanReady(detail.humanReady);
        if (detail.humanReady) setPhase("idle");
      }
    };

    load();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(PLAY_ON_PREFS_EVENT, onChanged);
    return () => {
      active = false;
      mountedRef.current = false;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(PLAY_ON_PREFS_EVENT, onChanged);
      if (usedMaiaRef.current) {
        void import("../lib/maiaSession")
          .then((session) => session.disposeMaia())
          .catch(() => undefined);
      }
    };
  }, []);

  const choose = (id: string) => {
    if (!isPlayOnDifficulty(id)) return;
    const next = id;
    const previous = difficulty;
    if (next === previous) return;
    touchedRef.current = true;
    setDifficulty(next);
    setPhase((current) => (current === "error" ? "idle" : current));
    void writePlayOnDifficulty(next).catch(() => {
      touchedRef.current = false;
      setDifficulty((current) => (current === next ? previous : current));
    });
  };

  const startDownload = () => {
    if (phase === "downloading") return;
    usedMaiaRef.current = true;
    setPhase("downloading");
    setProgress({ loaded: 0, total: MAIA_DOWNLOAD_BYTES });
    void (async () => {
      try {
        const session = await import("../lib/maiaSession");
        await session.ensureMaiaReady((loaded, total) => {
          if (mountedRef.current) setProgress({ loaded, total });
        });
        if (!mountedRef.current) return;
        setHumanReady(true);
        setPhase("idle");
      } catch {
        if (mountedRef.current) setPhase("error");
      }
    })();
  };

  const removeDownload = () => {
    if (removing || phase === "downloading") return;
    setRemoving(true);
    void (async () => {
      try {
        const session = await import("../lib/maiaSession");
        await session.removeMaiaDownload();
      } catch {
        // The flag is cleared by the session when it loads; keep the UI honest.
      } finally {
        if (mountedRef.current) {
          setRemoving(false);
          setHumanReady(false);
          setPhase("idle");
        }
      }
    })();
  };

  const supported = humanOpponentSupported();

  return (
    <Card padding="sm">
      <h2 className="font-display text-xl font-semibold text-ink">Play on</h2>
      <p className="mt-1 text-sm leading-relaxed text-ink-soft">
        Choose how strong the computer plays when you continue a line. Your
        progress is not affected.
      </p>
      <div className="mt-3">
        <SegmentedControl
          label="Play on strength"
          value={difficulty}
          onChange={choose}
          options={OPTIONS}
        />
      </div>

      {difficulty === "human" ? (
        <div className="mt-3 rounded-panel bg-paper p-3">
          {!supported ? (
            <p className="text-sm leading-relaxed text-ink-soft">
              {maiaCopy.humanUnsupported}
            </p>
          ) : humanReady ? (
            <div>
              <p className="text-sm font-semibold text-ink">
                {maiaCopy.humanIntro}
              </p>
              <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                {maiaCopy.humanReady}
              </p>
              <Button
                variant="secondary"
                size="sm"
                className="mt-3"
                disabled={removing}
                onClick={removeDownload}
              >
                {removing ? maiaCopy.humanRemoving : maiaCopy.humanRemove}
              </Button>
            </div>
          ) : (
            <div>
              <p className="text-sm font-semibold text-ink">
                {maiaCopy.humanIntro}
              </p>
              <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                {maiaCopy.humanDownloadHint}
              </p>
              <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                {maiaCopy.humanFallback}
              </p>
              {phase === "downloading" ? (
                <div className="mt-3">
                  <ProgressBar
                    value={progress.loaded}
                    max={progress.total}
                    label={maiaCopy.humanProgressLabel}
                  />
                  <p className="mt-2 text-sm text-ink-soft">
                    {maiaCopy.humanDownloading(
                      megabytes(progress.loaded),
                      megabytes(progress.total),
                    )}
                  </p>
                </div>
              ) : (
                <div className="mt-3">
                  {phase === "error" ? (
                    <p className="mb-2 text-sm leading-relaxed text-brick-text">
                      {maiaCopy.humanFailed}
                    </p>
                  ) : null}
                  <Button
                    variant="secondary"
                    size="sm"
                    block
                    onClick={startDownload}
                  >
                    {phase === "error"
                      ? maiaCopy.humanRetry
                      : maiaCopy.humanDownload}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      ) : null}
    </Card>
  );
}

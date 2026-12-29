import { useEffect, useRef, useState } from "react";
import { Card } from "./Card";
import { SegmentedControl } from "./ui";
import {
  PLAY_ON_DEFAULT_DIFFICULTY,
  PLAY_ON_ELO,
  PLAY_ON_PREFS_EVENT,
  isPlayOnDifficulty,
  readPlayOnDifficulty,
  writePlayOnDifficulty,
  type PlayOnDifficulty,
} from "../lib/playOnPrefs";

const OPTIONS = [
  { id: "easy", label: "Easy", meta: String(PLAY_ON_ELO.easy) },
  { id: "hard", label: "Hard", meta: String(PLAY_ON_ELO.hard) },
];

export function PlayOnSettings() {
  const [difficulty, setDifficulty] = useState<PlayOnDifficulty>(
    PLAY_ON_DEFAULT_DIFFICULTY,
  );
  const touchedRef = useRef(false);

  useEffect(() => {
    let active = true;
    const load = () => {
      void readPlayOnDifficulty().then((value) => {
        if (!active || touchedRef.current) return;
        setDifficulty((current) => (current === value ? current : value));
      });
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") load();
    };
    const onChanged = (event: Event) => {
      const detail = (
        event as CustomEvent<{ difficulty?: unknown }>
      ).detail;
      if (
        !detail ||
        !isPlayOnDifficulty(detail.difficulty) ||
        touchedRef.current
      ) {
        return;
      }
      const next = detail.difficulty;
      setDifficulty((current) => (current === next ? current : next));
    };

    load();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(PLAY_ON_PREFS_EVENT, onChanged);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(PLAY_ON_PREFS_EVENT, onChanged);
    };
  }, []);

  const choose = (id: string) => {
    if (!isPlayOnDifficulty(id)) return;
    const next = id;
    const previous = difficulty;
    if (next === previous) return;
    touchedRef.current = true;
    setDifficulty(next);
    void writePlayOnDifficulty(next).catch(() => {
      touchedRef.current = false;
      setDifficulty((current) => (current === next ? previous : current));
    });
  };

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
    </Card>
  );
}

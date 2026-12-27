import { useEffect, useRef, useState } from "react";
import { Card } from "./Card";
import { Toggle } from "./ui";
import {
  EXPLAIN_DEFAULTS,
  EXPLAIN_PREFS_EVENT,
  EXPLAIN_PREF_KEYS,
  readExplainPref,
  writeExplainPref,
  type ExplainPrefKey,
} from "../lib/explainPrefs";

type ExplainPrefs = Record<ExplainPrefKey, boolean>;

const ROWS: Array<{
  key: ExplainPrefKey;
  label: string;
  description: string;
}> = [
  {
    key: "explainOpeningLessons",
    label: "Opening lessons",
    description: "Show attacks and unprotected pieces during opening lessons.",
  },
  {
    key: "explainPuzzlesCrush",
    label: "Puzzles & Crush",
    description: "Show an idea before the move and threats after you answer.",
  },
  {
    key: "showEvalBar",
    label: "Who is ahead",
    description: "Show a small bar of who is ahead after you answer a Crush puzzle.",
  },
];

function isPrefKey(value: unknown): value is ExplainPrefKey {
  return (
    typeof value === "string" &&
    (EXPLAIN_PREF_KEYS as readonly string[]).includes(value)
  );
}

export function ExplainSettings() {
  const [prefs, setPrefs] = useState<ExplainPrefs>(() => ({
    ...EXPLAIN_DEFAULTS,
  }));
  const touchedRef = useRef<Partial<Record<ExplainPrefKey, boolean>>>({});

  useEffect(() => {
    let active = true;
    const load = () => {
      for (const key of EXPLAIN_PREF_KEYS) {
        void readExplainPref(key).then((value) => {
          if (!active || touchedRef.current[key]) return;
          setPrefs((current) =>
            current[key] === value ? current : { ...current, [key]: value },
          );
        });
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") load();
    };
    const onChanged = (event: Event) => {
      const detail = (
        event as CustomEvent<{ key?: unknown; value?: unknown }>
      ).detail;
      if (
        !detail ||
        !isPrefKey(detail.key) ||
        typeof detail.value !== "boolean" ||
        touchedRef.current[detail.key]
      ) {
        return;
      }
      const key = detail.key;
      const value = detail.value;
      setPrefs((current) =>
        current[key] === value ? current : { ...current, [key]: value },
      );
    };

    load();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(EXPLAIN_PREFS_EVENT, onChanged);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(EXPLAIN_PREFS_EVENT, onChanged);
    };
  }, []);

  const toggle = (key: ExplainPrefKey, next: boolean) => {
    const previous = prefs[key];
    touchedRef.current[key] = true;
    setPrefs((current) => ({ ...current, [key]: next }));
    void writeExplainPref(key, next).catch(() => {
      touchedRef.current[key] = undefined;
      setPrefs((current) =>
        current[key] === next ? { ...current, [key]: previous } : current,
      );
    });
  };

  return (
    <Card padding="sm">
      <h2 className="font-display text-xl font-semibold text-ink">
        Explanations
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-ink-soft">
        Optional hints shown on the board. Your progress is not affected.
      </p>
      <div className="mt-3 space-y-2">
        {ROWS.map((row) => (
          <Toggle
            key={row.key}
            checked={prefs[row.key]}
            onChange={(next) => toggle(row.key, next)}
            label={row.label}
            description={row.description}
          />
        ))}
      </div>
    </Card>
  );
}

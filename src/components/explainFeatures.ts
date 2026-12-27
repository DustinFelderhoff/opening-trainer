import { useEffect, useState } from "react";
import type { ExplainPrefKey } from "../lib/explainPrefs";

export type { ExplainPrefKey };

export const EXPLAIN_FEATURE_DEFAULTS: Record<ExplainPrefKey, boolean> = {
  explainOpeningLessons: true,
  explainPuzzlesCrush: false,
  showEvalBar: false,
};

const EXPLAIN_PREFS_EVENT_NAME = "explain-prefs-changed";

export type BoardThreatModule = typeof import("./BoardThreat");
export type PuzzleIdeaModule = typeof import("./PuzzleIdea");

/** Lazily loads the lazy feature modules; failures resolve to null silently. */
export async function loadBoardThreat(): Promise<BoardThreatModule | null> {
  try {
    return await import("./BoardThreat");
  } catch {
    return null;
  }
}

export async function loadPuzzleIdea(): Promise<PuzzleIdeaModule | null> {
  try {
    return await import("./PuzzleIdea");
  } catch {
    return null;
  }
}

/**
 * Reads one saved explanation preference lazily (defaults apply until loaded
 * or when storage/the chunk is unavailable) and follows same-tab changes.
 */
export function useExplainPref(
  key: ExplainPrefKey,
  fallback?: boolean,
): boolean {
  const [value, setValue] = useState<boolean>(
    () => fallback ?? EXPLAIN_FEATURE_DEFAULTS[key],
  );

  useEffect(() => {
    let active = true;
    const apply = (next: boolean) => {
      if (active) setValue(next);
    };
    const load = () => {
      void import("../lib/explainPrefs")
        .then((module) => module.readExplainPref(key))
        .then(apply)
        .catch(() => {});
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") load();
    };
    const onChanged = (event: Event) => {
      const detail = (
        event as CustomEvent<{ key?: unknown; value?: unknown }>
      ).detail;
      if (!detail || detail.key !== key || typeof detail.value !== "boolean") {
        return;
      }
      apply(detail.value);
    };

    load();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(EXPLAIN_PREFS_EVENT_NAME, onChanged);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(EXPLAIN_PREFS_EVENT_NAME, onChanged);
    };
  }, [key]);

  return value;
}

/** Loads a lazy feature module on demand; failures stay null (no error UI). */
export function useLazyFeature<M>(
  load: () => Promise<M | null>,
  enabled = true,
): M | null {
  const [module, setModule] = useState<M | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void load()
      .then((loaded) => {
        if (active) setModule(loaded);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [load, enabled]);

  return module;
}

export interface OpeningThreatState {
  module: BoardThreatModule | null;
  enabled: boolean;
}

/**
 * Plain subscription bridge for eager hosts (OpeningCardPlayer lives in the
 * entry graph through TodayScreen): everything heavy stays in the lazy chunk.
 * Reads the opening-lessons pref, loads BoardThreat only when enabled, emits
 * defaults until storage resolves and follows same-tab preference changes.
 */
export function subscribeOpeningThreat(
  listener: (state: OpeningThreatState) => void,
): () => void {
  let active = true;
  let enabled = EXPLAIN_FEATURE_DEFAULTS.explainOpeningLessons;
  let module: BoardThreatModule | null = null;
  let requested = false;

  const emit = () => {
    if (active) listener({ module, enabled });
  };
  const loadModule = () => {
    if (requested || !enabled) return;
    requested = true;
    void loadBoardThreat().then((loaded) => {
      if (!active) return;
      if (loaded) {
        module = loaded;
        emit();
      } else {
        requested = false;
      }
    });
  };
  const readPref = () => {
    void import("../lib/explainPrefs")
      .then((loaded) => loaded.readExplainPref("explainOpeningLessons"))
      .then((value) => {
        enabled = value;
        emit();
        loadModule();
      })
      .catch(() => {
        emit();
        loadModule();
      });
  };
  const onVisibility = () => {
    if (typeof document !== "undefined" && document.visibilityState === "visible") {
      readPref();
    }
  };
  const onChanged = (event: Event) => {
    const detail = (
      event as CustomEvent<{ key?: unknown; value?: unknown }>
    ).detail;
    if (
      !detail ||
      detail.key !== "explainOpeningLessons" ||
      typeof detail.value !== "boolean"
    ) {
      return;
    }
    enabled = detail.value;
    emit();
    loadModule();
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibility);
  }
  if (typeof window !== "undefined") {
    window.addEventListener(EXPLAIN_PREFS_EVENT_NAME, onChanged);
  }
  emit();
  readPref();
  return () => {
    active = false;
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibility);
    }
    if (typeof window !== "undefined") {
      window.removeEventListener(EXPLAIN_PREFS_EVENT_NAME, onChanged);
    }
  };
}

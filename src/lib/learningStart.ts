export interface LearningStartController {
  /** Starts a new run, superseding any earlier pending run. */
  start<T>(load: () => Promise<T>, apply: (value: T) => void): void;
  /** Cancels pending runs and silently discards their results (navigation/unmount). */
  cancel(): void;
}

/** Run-token guard for async learning starts. */
export function createLearningStartController(): LearningStartController {
  let token = 0;
  return {
    start(load, apply) {
      const run = ++token;
      void load().then((value) => {
        if (run === token) apply(value);
      });
    },
    cancel() {
      token += 1;
    },
  };
}

export interface LearningStartSignals {
  view: unknown;
  session: unknown;
  boardPlayer: unknown;
}

/**
 * Effect dependency for cancelling pending learning starts: only real
 * navigation (`view`) cancels; session/board-player changes must not.
 */
export function learningStartCancelKey(signals: LearningStartSignals): unknown {
  return signals.view;
}

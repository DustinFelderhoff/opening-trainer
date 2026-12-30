/** Bounded waits for opponent replies: a hung request must never leave the board dead. */

export function abortError(message = "Play on request aborted."): Error {
  const error = new Error(message);
  error.name = "AbortError";
  return error;
}

function timeoutError(): Error {
  const error = new Error("Opponent move timed out.");
  error.name = "TimeoutError";
  return error;
}

/**
 * Runs `work` with a derived signal and a hard deadline. The derived signal is
 * aborted on timeout or when the caller aborts, so an underlying engine request
 * can cancel its search. Caller aborts reject with AbortError; a timeout rejects
 * with TimeoutError (both let callers fall back or end the run in place).
 */
export async function withTimeout<T>(
  work: (signal?: AbortSignal) => Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) throw abortError();
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    controller.signal.addEventListener(
      "abort",
      () => reject(signal?.aborted ? abortError() : timeoutError()),
      { once: true },
    );
    timer = setTimeout(() => controller.abort(), timeoutMs);
  });
  // The deadline can reject after `work` has won the race; keep it handled.
  void deadline.catch(() => undefined);
  try {
    return await Promise.race([work(controller.signal), deadline]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

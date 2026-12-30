/** Bounded waits for opponent replies: a hung request must never leave the board dead. */

function namedError(name: string): Error {
  const error = new Error(name);
  error.name = name;
  return error;
}

export const abortError = (): Error => namedError("AbortError");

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
      () => reject(signal?.aborted ? abortError() : namedError("TimeoutError")),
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

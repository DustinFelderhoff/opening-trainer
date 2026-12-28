/** Short, plain text for the end of a branch during a scheduled review (110 characters or fewer). */
export const reviewCopy = {
  doneHeading: "Review done",
  doneLine: (passed: number, failed: number) =>
    failed > 0
      ? `${passed} clean, ${failed} to retry today. Tap Retry to go again.`
      : `${passed} clean, nothing to retry. Nice work.`,
  leftLine: (remaining: number) =>
    `${remaining} more due ${remaining === 1 ? "position" : "positions"} in this review.`,
  nextDue: "Next due position",
  backToToday: "Done: back to Today",
  retry: "Retry",
} as const;

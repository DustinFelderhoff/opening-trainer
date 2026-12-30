/** User-facing text for another line move (kept at 110 characters or less). */
export const lineAlternativeCopy = {
  heading: "Another line move",
  endText: (san: string) => `${san} is also played in the lines. The lines stop here.`,
} as const;

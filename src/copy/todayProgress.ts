/** Today's Progress card and Repertoire block: tree-based counts per opening. */
export const todayProgressCopy = {
  overall: (learned: number, solid: number, total: number) =>
    `${learned} learned · ${solid} solid of ${total} positions`,
  opening: (learned: number, solid: number, total: number) =>
    `${learned} learned · ${solid} solid of ${total}`,
  legend: "Learned = recalled once. Solid = review interval of 21 days or more.",
  loading: "Counting your positions…",
  unavailable: "Opening counts load after one online visit.",
};

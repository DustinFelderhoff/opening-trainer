// @ts-nocheck
// Canonical motif names. The list matches the motif/weakness vocabulary used by the
// puzzle packs (work/size/FORMATS.md §3.2 LMS1 motifs + tools/size/lib/storage.mjs
// STORAGE_MOTIFS). The coach pipeline emits only the COACH_MOTIFS subset; the two
// app-log-only names are recorded by the app (wrong legal move / illegal move) and
// are listed here so validation can use the single closed set.
//
// Forced mate for the opponent and back-rank mates are evidence on `king_safety`,
// not separate tags (there is no allowed_mate / back_rank tag).

export const COACH_MOTIFS = [
  "hanging_piece",
  "missed_capture",
  "king_safety",
  "hanging_pawn",
  "missed_mate",
  "allowed_fork",
  "allowed_pin",
  "opening_pawn_move",
];

export const APP_LOG_ONLY_MOTIFS = ["legal_wrong_puzzle_move", "illegal_move"];

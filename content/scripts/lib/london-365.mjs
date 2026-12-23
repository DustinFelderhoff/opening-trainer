// London System variation move sequences recorded from 365chess.com on
// 2026-12-23. Facts only (move sequences and short factual labels); no page
// prose is copied. Used as required paths for the London "next" tree.
//
// Primary source: https://www.365chess.com/chess-openings/London-System
// Additional 365chess opening-explorer lines found via web search on the same
// date (listed separately with the search URL in SOURCE-365chess.md).
//
// Each entry: { id, source, section, moves: SAN[], note? }

export const SOURCE_365_URL = "https://www.365chess.com/chess-openings/London-System";
export const SOURCE_365_FETCHED = "2026-12-23";
export const SOURCE_365_TITLE = "London System Opening Complete Guide";

export const V365_LINES = [
  {
    id: "365-main-line",
    source: "365chess",
    section: "Main Lines: main line (main line among masters; 2.Bf4 order)",
    moves: ["d4", "d5", "Bf4", "Nf6", "e3", "c5", "c3", "Nc6", "Nd2", "Bf5", "Ngf3", "e6"],
  },
  {
    id: "365-setup-order-alt",
    source: "365chess",
    section: "First moves: 1.d4, 2.Nf3, 3.Bf4 order alternative",
    moves: ["d4", "Nf6", "Nf3", "d5", "Bf4"],
  },
  {
    id: "365-bf5-line",
    source: "365chess",
    section: "Main Lines: Black plays ...Bf5 after 3.e3 (main continuation 4.c4 e6 5.Nc3 Bb4 6.Bd3)",
    moves: ["d4", "d5", "Bf4", "Nf6", "e3", "Bf5", "c4", "e6", "Nc3", "Bb4", "Bd3"],
  },
  {
    id: "365-g6-line",
    source: "365chess",
    section: "Main Lines: Black goes kingside fianchetto ...g6 (main line 3.e3 Bg7 4.h3 O-O 5.Nf3 d6 6.Be2 c5 7.c3; context is the ...Nf6/...g6 King's Indian setup, not the ...d5 centre)",
    moves: ["d4", "Nf6", "Bf4", "g6", "e3", "Bg7", "h3", "O-O", "Nf3", "d6", "Be2", "c5", "c3"],
    note: "The page prints '3.e3 Bg7 4.h3 O-O 5.Nf3 d6 6.Be2 c5 7.c3' under the ...g6 section; because ...d6 is illegal after ...d5, the line is recorded in the 1.d4 Nf6 2.Bf4 g6 context (marked [CONFIRM] in SOURCE-365chess.md).",
  },
  {
    id: "365-slav-main",
    source: "365chess",
    section: "Main Lines: Slav setup 2...c6 main line",
    moves: ["d4", "d5", "Bf4", "c6", "e3", "Bf5", "Nf3", "e6", "c4", "Bd6", "Bg3", "Nf6", "Nc3"],
  },
  {
    id: "365-slav-qb3",
    source: "365chess",
    section: "London vs Slav: 3.e3 Bf5 4.c4 e6 5.Nc3 Nf6 6.Qb3 Qc8 7.Rc1",
    moves: ["d4", "d5", "Bf4", "c6", "e3", "Bf5", "c4", "e6", "Nc3", "Nf6", "Qb3", "Qc8", "Rc1"],
  },
  {
    id: "365-slav-bg4",
    source: "365chess",
    section: "London vs Slav: aggressive ...Bg4 3.e3 Nf6 4.Bd3 Bg4 5.Ne2",
    moves: ["d4", "d5", "Bf4", "c6", "e3", "Nf6", "Bd3", "Bg4", "Ne2"],
  },
  {
    id: "365-kid-qb6",
    source: "365chess",
    section: "London System vs King's Indian Defense: 7.c3 Qb6 8.Qb3 Be6",
    moves: ["d4", "Nf6", "Bf4", "g6", "e3", "Bg7", "Nf3", "O-O", "Be2", "d6", "h3", "c5", "c3", "Qb6", "Qb3", "Be6"],
  },
  {
    id: "365-kid-b6-bh2",
    source: "365chess",
    section: "London System vs King's Indian Defense: 7...b6 8.O-O Bb7 9.Nbd2 Nbd7 10.a4 a6 11.Bh2",
    moves: ["d4", "Nf6", "Bf4", "g6", "e3", "Bg7", "Nf3", "O-O", "Be2", "d6", "h3", "c5", "c3", "b6", "O-O", "Bb7", "Nbd2", "Nbd7", "a4", "a6", "Bh2"],
  },
  {
    id: "365-kid-b6-qb3",
    source: "365chess",
    section: "London System vs King's Indian Defense: 11.Qb3 alternative (same prefix as ...Bh2 line)",
    moves: ["d4", "Nf6", "Bf4", "g6", "e3", "Bg7", "Nf3", "O-O", "Be2", "d6", "h3", "c5", "c3", "b6", "O-O", "Bb7", "Nbd2", "Nbd7", "a4", "a6", "Qb3"],
  },
  {
    id: "365-kid-b6-qb1",
    source: "365chess",
    section: "London System vs King's Indian Defense: 11.Qb1 alternative (same prefix as ...Bh2 line)",
    moves: ["d4", "Nf6", "Bf4", "g6", "e3", "Bg7", "Nf3", "O-O", "Be2", "d6", "h3", "c5", "c3", "b6", "O-O", "Bb7", "Nbd2", "Nbd7", "a4", "a6", "Qb1"],
  },
  {
    id: "365-grunfeld-main",
    source: "365chess",
    section: "London System vs Grunfeld Defense: 7.c3 Nc6 8.O-O Nd7 9.Bb5 Qb6 10.Qa4",
    moves: ["d4", "d5", "Bf4", "Nf6", "e3", "g6", "Nf3", "Bg7", "Bd3", "O-O", "Nbd2", "c5", "c3", "Nc6", "O-O", "Nd7", "Bb5", "Qb6", "Qa4"],
  },
  {
    id: "365-grunfeld-qb6",
    source: "365chess",
    section: "London System vs Grunfeld Defense: Black option 7...Qb6",
    moves: ["d4", "d5", "Bf4", "Nf6", "e3", "g6", "Nf3", "Bg7", "Bd3", "O-O", "Nbd2", "c5", "c3", "Qb6"],
  },
  {
    id: "365-grunfeld-b6",
    source: "365chess",
    section: "London System vs Grunfeld Defense: Black option 7...b6",
    moves: ["d4", "d5", "Bf4", "Nf6", "e3", "g6", "Nf3", "Bg7", "Bd3", "O-O", "Nbd2", "c5", "c3", "b6"],
  },
  {
    id: "365-grunfeld-h3",
    source: "365chess",
    section: "London System vs Grunfeld Defense: early h3 and Be2 (alternative)",
    moves: ["d4", "d5", "Bf4", "Nf6", "e3", "g6", "Nf3", "Bg7", "h3", "O-O", "Be2"],
  },
  {
    id: "365-qid",
    source: "365chess",
    section: "Best ways to counter the London: Queen's Indian setup 1.d4 Nf6 2.Bf4 e6 3.e3 b6",
    moves: ["d4", "Nf6", "Bf4", "e6", "e3", "b6"],
  },
  {
    id: "365-chigorin",
    source: "365chess",
    section: "Best ways to counter the London: Chigorin setup 1.d4 d5 2.Bf4 Nc6",
    moves: ["d4", "d5", "Bf4", "Nc6"],
  },
  {
    id: "365-jobava-main",
    source: "365chess",
    section: "Rapport-Jobava System: main line 1.d4 Nf6 2.Nc3 d5 3.Bf4 e6 4.Nb5 Na6 5.e3 c6 6.Nc3 Nc7",
    moves: ["d4", "Nf6", "Nc3", "d5", "Bf4", "e6", "Nb5", "Na6", "e3", "c6", "Nc3", "Nc7"],
  },
  {
    id: "365-jobava-g6",
    source: "365chess",
    section: "Rapport-Jobava System: Black 3...g6",
    moves: ["d4", "Nf6", "Nc3", "d5", "Bf4", "g6"],
  },
  {
    id: "365-jobava-c6",
    source: "365chess",
    section: "Rapport-Jobava System: Black 3...c6",
    moves: ["d4", "Nf6", "Nc3", "d5", "Bf4", "c6"],
  },
  {
    id: "365-jobava-c5",
    source: "365chess",
    section: "Rapport-Jobava System: Black 3...c5",
    moves: ["d4", "Nf6", "Nc3", "d5", "Bf4", "c5"],
  },
  {
    id: "365-jobava-a6",
    source: "365chess",
    section: "Rapport-Jobava System: Black 3...a6",
    moves: ["d4", "Nf6", "Nc3", "d5", "Bf4", "a6"],
  },
  // Extra 365chess opening pages surfaced by search on 2026-12-23 (same site,
  // exact move sequences from the search-result titles / opening pages).
  {
    id: "365-search-qb6-c4",
    source: "365chess-search",
    section: "D02 London System page: 1.d4 d5 2.Bf4 Nf6 3.Nf3 c5 4.e3 Nc6 5.c3 Qb6 6.Qb3 c4 7.Qc2 Bf5 8.Qc1 e6 9.Nbd2 Be7 10.Be2 O-O",
    moves: ["d4", "d5", "Bf4", "Nf6", "Nf3", "c5", "e3", "Nc6", "c3", "Qb6", "Qb3", "c4", "Qc2", "Bf5", "Qc1", "e6", "Nbd2", "Be7", "Be2", "O-O"],
  },
  {
    id: "365-search-kid-e4-e5",
    source: "365chess-search",
    section: "D02 London System page: 1.d4 Nf6 2.Nf3 d5 3.Bf4 e6 4.e3 c5 5.c3 Nc6 6.Nbd2 Bd6 7.Bg3 O-O 8.Bd3 b6 9.e4 Be7 10.e5 Nh5 11.Ng5 Bxg5 12.Qxh5",
    moves: ["d4", "Nf6", "Nf3", "d5", "Bf4", "e6", "e3", "c5", "c3", "Nc6", "Nbd2", "Bd6", "Bg3", "O-O", "Bd3", "b6", "e4", "Be7", "e5", "Nh5", "Ng5", "Bxg5", "Qxh5"],
  },
  {
    id: "365-search-c5-nc6",
    source: "365chess-search",
    section: "D02 London System page: 1.d4 Nf6 2.Nf3 d5 3.Bf4 c5 4.e3 Nc6",
    moves: ["d4", "Nf6", "Nf3", "d5", "Bf4", "c5", "e3", "Nc6"],
  },
  {
    id: "365-search-bd6",
    source: "365chess-search",
    section: "D02 London System page: 1.d4 d5 2.Nf3 Nf6 3.Bf4 e6 4.e3 Bd6",
    moves: ["d4", "d5", "Nf3", "Nf6", "Bf4", "e6", "e3", "Bd6"],
  },
  {
    id: "365-search-nf3-first",
    source: "365chess-search",
    section: "D02 London System page: 1.Nf3 d5 2.d4 Nf6 3.Bf4",
    moves: ["Nf3", "d5", "d4", "Nf6", "Bf4"],
  },
];

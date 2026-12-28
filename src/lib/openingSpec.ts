/**
 * One description per trainable opening. The trainer, the reply drill and the entry card read it
 * instead of assuming the learner plays White, so every opening gets the same experience.
 */
export type OpeningSide = "white" | "black";

export interface OpeningSpec {
  id: string;
  /** Short name shown in headings, for example "London". */
  title: string;
  /** The colour the learner plays. */
  side: OpeningSide;
  /** Prefix of spaced-repetition card ids. London keeps its existing ids. */
  cardPrefix: string;
  /** Folder under `content/` that holds the tree, patterns and mistakes. */
  contentFolder: string;
  /** Badge text for a node where the opening's own move beats the engine's top choice. */
  choiceBadge: string;
  /** Name of the retired line-based family this opening replaces on the Openings screen. */
  legacyFamily?: string;
}

export const LONDON_SPEC: OpeningSpec = {
  id: "london",
  title: "London",
  side: "white",
  cardPrefix: "london",
  contentFolder: "openings/london",
  choiceBadge: "London choice",
  legacyFamily: "London System",
};

/** Every opening that has a generated tree under `content/openings/<id>/`. */
export const CARO_KANN_SPEC: OpeningSpec = {
  id: "caro-kann",
  title: "Caro-Kann",
  side: "black",
  cardPrefix: "caro-kann",
  contentFolder: "openings/caro-kann",
  choiceBadge: "Caro-Kann choice",
  legacyFamily: "Caro-Kann Defense",
};

export const ITALIAN_SPEC: OpeningSpec = {
  id: "italian",
  title: "Italian",
  side: "white",
  cardPrefix: "italian",
  contentFolder: "openings/italian",
  choiceBadge: "Italian choice",
  legacyFamily: "Italian Game",
};

export const QUEENS_GAMBIT_SPEC: OpeningSpec = {
  id: "queens-gambit",
  title: "Queen's Gambit",
  side: "white",
  cardPrefix: "queens-gambit",
  contentFolder: "openings/queens-gambit",
  choiceBadge: "Gambit choice",
  legacyFamily: "Queen's Gambit",
};

export const FRENCH_SPEC: OpeningSpec = {
  id: "french",
  title: "French",
  side: "black",
  cardPrefix: "french",
  contentFolder: "openings/french",
  choiceBadge: "French choice",
  legacyFamily: "French Defense",
};

export const SCANDINAVIAN_SPEC: OpeningSpec = {
  id: "scandinavian",
  title: "Scandinavian",
  side: "black",
  cardPrefix: "scandinavian",
  contentFolder: "openings/scandinavian",
  choiceBadge: "Scandinavian choice",
  legacyFamily: "Scandinavian Defense",
};

export const SICILIAN_SPEC: OpeningSpec = {
  id: "sicilian",
  title: "Sicilian",
  side: "black",
  cardPrefix: "sicilian",
  contentFolder: "openings/sicilian",
  choiceBadge: "Sicilian choice",
  legacyFamily: "Sicilian Defense",
};

export const RUY_LOPEZ_SPEC: OpeningSpec = {
  id: "ruy-lopez",
  title: "Ruy Lopez",
  side: "white",
  cardPrefix: "ruy-lopez",
  contentFolder: "openings/ruy-lopez",
  choiceBadge: "Ruy Lopez choice",
};

export const ENGLISH_SPEC: OpeningSpec = {
  id: "english",
  title: "English",
  side: "white",
  cardPrefix: "english",
  contentFolder: "openings/english",
  choiceBadge: "English choice",
};

export const KINGS_INDIAN_SPEC: OpeningSpec = {
  id: "kings-indian",
  title: "King's Indian",
  side: "black",
  cardPrefix: "kings-indian",
  contentFolder: "openings/kings-indian",
  choiceBadge: "King's Indian choice",
};

export const PIRC_SPEC: OpeningSpec = {
  id: "pirc",
  title: "Pirc",
  side: "black",
  cardPrefix: "pirc",
  contentFolder: "openings/pirc",
  choiceBadge: "Pirc choice",
};

export const OPENING_SPECS: readonly OpeningSpec[] = [
  LONDON_SPEC,
  ITALIAN_SPEC,
  QUEENS_GAMBIT_SPEC,
  RUY_LOPEZ_SPEC,
  ENGLISH_SPEC,
  CARO_KANN_SPEC,
  FRENCH_SPEC,
  SICILIAN_SPEC,
  SCANDINAVIAN_SPEC,
  KINGS_INDIAN_SPEC,
  PIRC_SPEC,
];

export function specById(id: string | null | undefined): OpeningSpec {
  return OPENING_SPECS.find((spec) => spec.id === id) ?? LONDON_SPEC;
}

/** Folder (with a trailing slash) the opening's tree, patterns and mistakes are served from. */
export function contentBase(spec: OpeningSpec): string {
  return `content/${spec.contentFolder}/`;
}

/** Spaced-repetition card id of one node: `london:<node>` or `caro-kann:<node>`. */
export function cardIdFor(spec: OpeningSpec, nodeId: string): string {
  return `${spec.cardPrefix}:${nodeId}`;
}

/** The opening a card id belongs to, or null for other cards. */
export function specForCard(lineId: string): OpeningSpec | null {
  return OPENING_SPECS.find((spec) => lineId.startsWith(`${spec.cardPrefix}:`)) ?? null;
}

export function opponentSide(side: OpeningSide): OpeningSide {
  return side === "white" ? "black" : "white";
}

export function colorName(side: OpeningSide): "White" | "Black" {
  return side === "white" ? "White" : "Black";
}

/** "Black played d5", from the learner's point of view. */
export function opponentPlayed(spec: OpeningSpec, san: string): string {
  return `${colorName(opponentSide(spec.side))} played ${san}`;
}

/** "White to move" when no opponent move has been played yet (the learner's first move). */
export function learnerToMove(spec: OpeningSpec): string {
  return `${colorName(spec.side)} to move`;
}

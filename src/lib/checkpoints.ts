import checkpointsFile from "../../content/plans/checkpoints.json";
import type { CheckpointRecord } from "./checkpointGate";

export const CHECKPOINTS: CheckpointRecord[] = checkpointsFile.checkpoints.map(
  (checkpoint) => ({
    id: checkpoint.id,
    lineId: checkpoint.lineId,
    lineName: checkpoint.lineName,
    eco: checkpoint.eco,
    color: checkpoint.color === "black" ? "black" : "white",
    ply: checkpoint.ply,
    movesPrefix: [...checkpoint.movesPrefix],
    fen: checkpoint.fen,
    prompt: checkpoint.prompt,
    options: [...checkpoint.options],
    answer: checkpoint.answer,
    explanation: checkpoint.explanation,
  }),
);

export const CHECKPOINT_BY_ID = new Map(
  CHECKPOINTS.map((checkpoint) => [checkpoint.id, checkpoint]),
);

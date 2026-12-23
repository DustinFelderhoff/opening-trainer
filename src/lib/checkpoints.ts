import checkpointsFile from "../../content/plans/checkpoints.json";
import { findLine } from "../data";
import type { CheckpointRecord } from "./checkpointGate";

export const CHECKPOINTS: CheckpointRecord[] = checkpointsFile.checkpoints.flatMap(
  (checkpoint) => {
    const line = findLine(checkpoint.lineId);
    if (!line) return [];
    return [
      {
        id: checkpoint.id,
        lineId: line.id,
        lineName: line.name,
        eco: line.eco,
        color: line.color,
        fen: checkpoint.fen,
        prompt: checkpoint.prompt,
        options: [...checkpoint.options],
        answer: checkpoint.answer,
        explanation: checkpoint.explanation,
      },
    ];
  },
);

export const CHECKPOINT_BY_ID = new Map(
  CHECKPOINTS.map((checkpoint) => [checkpoint.id, checkpoint]),
);

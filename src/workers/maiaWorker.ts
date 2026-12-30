import * as ort from "onnxruntime-web/wasm";
import { createMaia, sampleMove } from "@indiefoundry/maia2-onnx";

/**
 * Human-like opponent worker: runs Maia-2 inference on 1 wasm thread so the
 * board stays responsive. The wasm binary and model arrive from maiaSession
 * (already cached on the device after the opt-in download).
 */

interface InitMessage {
  type: "init";
  id: number;
  model: ArrayBuffer;
  wasm: ArrayBuffer;
  fen: string;
  elo: number;
}

interface PredictMessage {
  type: "predict";
  id: number;
  fen: string;
  elo: number;
}

type InMessage = InitMessage | PredictMessage;

const scope = self as unknown as {
  onmessage: ((event: MessageEvent) => void) | null;
  postMessage: (message: unknown) => void;
};

let maia: ReturnType<typeof createMaia> | null = null;

scope.onmessage = async (event: MessageEvent) => {
  const msg = event.data as InMessage;
  try {
    if (msg?.type === "init") {
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.wasmBinary = new Uint8Array(msg.wasm);
      const session = await ort.InferenceSession.create(new Uint8Array(msg.model), {
        executionProviders: ["wasm"],
      });
      maia = createMaia({
        session: session as unknown as Parameters<typeof createMaia>[0]["session"],
        Tensor: ort.Tensor,
      });
      await maia.predict(msg.fen, msg.elo, msg.elo);
      scope.postMessage({ type: "ready", id: msg.id });
      return;
    }
    if (msg?.type === "predict") {
      if (!maia) throw new Error("Human-like opponent is not ready.");
      const prediction = await maia.predict(msg.fen, msg.elo, msg.elo);
      const move = sampleMove(prediction, { minP: 0.01 });
      scope.postMessage({ type: "pred", id: msg.id, uci: move.uci });
      return;
    }
    throw new Error("Unknown message.");
  } catch (error) {
    scope.postMessage({
      type: "error",
      id: (msg as { id?: number } | undefined)?.id,
      message: error instanceof Error ? error.message : String(error),
    });
  }
};

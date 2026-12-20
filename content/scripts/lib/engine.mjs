// Minimal UCI wrapper around the Stockfish WASM build (stockfish npm package,
// lite-single flavour). Used by the desktop validator/generator scripts in
// app/content to run the same engine checks the app runs on-device.
//
// Engine: Stockfish 17.1 lite-single (WASM, single-thread, NNUE built in), GPL-3.0.
//
// This module is only a tool for the Node scripts. The app runs its own Worker with
// the same engine build; both must use the constants in checkpoint-gate.mjs.

import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CONTENT_ROOT = path.resolve(HERE, "../..");
export const ENGINE_LABEL = "stockfish-17.1-lite-single";
export const ENGINE_SRC = path.join(CONTENT_ROOT, "node_modules/stockfish/src");

export function findEngineScript() {
  let files;
  try {
    files = readdirSync(ENGINE_SRC);
  } catch {
    throw new Error(
      `Stockfish package not installed (missing ${ENGINE_SRC}). Run "npm install" in app/content.`,
    );
  }
  const script = files.find((name) => /^stockfish-.*-lite-single-.*\.js$/.test(name));
  if (!script) throw new Error(`No stockfish-*-lite-single-*.js found in ${ENGINE_SRC}`);
  return path.join(ENGINE_SRC, script);
}

function parseScore(tokens) {
  // tokens start at ["score", type, value, ...]
  if (tokens[0] !== "score") return null;
  const value = Number(tokens[2]);
  if (!Number.isFinite(value)) return null;
  if (tokens[1] === "cp") return { type: "cp", value };
  if (tokens[1] === "mate") return { type: "mate", value };
  return null;
}

export class Engine {
  constructor({ hashMb = 32 } = {}) {
    this.hashMb = hashMb;
    this.proc = null;
    this.buffer = "";
    this.queue = [];
    this.waiter = null;
    this.closed = false;
    this.exitInfo = null;
    this.cleanup = () => {
      try {
        if (this.proc && this.proc.exitCode === null) this.proc.kill();
      } catch {
        // ignore
      }
    };
  }

  async start() {
    if (this.proc) return this;
    this.proc = spawn(process.execPath, [findEngineScript()], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    process.once("exit", this.cleanup);
    this.proc.stdout.setEncoding("utf8");
    this.proc.stdout.on("data", (chunk) => this._onData(chunk));
    this.proc.stderr.on("data", () => {});
    this.proc.on("exit", (code, signal) => {
      this.exitInfo = { code, signal };
      this._failWaiter(new Error(`Stockfish exited (${JSON.stringify(this.exitInfo)}).`));
    });
    this.proc.on("error", (error) => {
      this.exitInfo = { error: String(error?.message ?? error) };
      this._failWaiter(new Error(`Stockfish failed to start: ${this.exitInfo.error}`));
    });
    this._send("uci");
    await this._waitFor((line) => line === "uciok", 20000);
    this._send(`setoption name Hash value ${this.hashMb}`);
    this._send("setoption name Threads value 1");
    this._send("isready");
    await this._waitFor((line) => line === "readyok", 20000);
    return this;
  }

  _send(command) {
    if (!this.proc || this.proc.exitCode !== null) throw new Error("Stockfish is not running.");
    this.proc.stdin.write(`${command}\n`);
  }

  _onData(chunk) {
    this.buffer += chunk;
    let index;
    while ((index = this.buffer.indexOf("\n")) !== -1) {
      const line = this.buffer.slice(0, index).replace(/\r$/, "");
      this.buffer = this.buffer.slice(index + 1);
      this._onLine(line);
    }
  }

  _onLine(line) {
    if (this.waiter && this.waiter.match(line)) {
      const waiter = this.waiter;
      this.waiter = null;
      clearTimeout(waiter.timer);
      waiter.resolve(line);
      return;
    }
    this.queue.push(line);
    if (this.queue.length > 2000) this.queue.splice(0, this.queue.length - 2000);
  }

  _failWaiter(error) {
    if (!this.waiter) return;
    const waiter = this.waiter;
    this.waiter = null;
    clearTimeout(waiter.timer);
    waiter.reject(error);
  }

  _waitFor(match, timeoutMs) {
    // Check already-queued lines first.
    const existing = this.queue.findIndex(match);
    if (existing !== -1) {
      const [line] = this.queue.splice(existing, 1);
      return Promise.resolve(line);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.waiter) this.waiter = null;
        reject(new Error(`Engine timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      this.waiter = { match, timer, resolve, reject };
    });
  }

  async _nextStep(match, timeoutMs) {
    if (this.waiter) throw new Error("Internal error: concurrent engine wait.");
    const existing = this.queue.findIndex(match);
    if (existing !== -1) {
      const [line] = this.queue.splice(existing, 1);
      return line;
    }
    return this._waitFor(match, timeoutMs);
  }

  /**
   * Searches one position. Returns lines (from the side-to-move's point of view),
   * sorted by multipv index 1..n.
   */
  async analyse(fen, { depth = 12, multipv = 1, timeoutMs = 20000 } = {}) {
    if (this.closed) throw new Error("Engine is closed.");
    if (!this.proc) await this.start();
    this.queue.length = 0;
    this._send(`setoption name MultiPV value ${multipv}`);
    this._send("ucinewgame");
    this._send(`position fen ${fen}`);
    this._send(`go depth ${depth}`);
    const deadline = Date.now() + timeoutMs;
    const lines = new Map();
    let bestMove = null;
    while (bestMove === null) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error(`Engine search timed out on ${fen}`);
      const line = await this._nextStep((l) => l.startsWith("info ") || l.startsWith("bestmove"), remaining);
      if (line.startsWith("bestmove")) {
        const token = line.split(/\s+/)[1];
        bestMove = token && token !== "(none)" ? token : null;
        break;
      }
      if (!line.includes(" pv ")) continue;
      const tokens = line.split(/\s+/);
      let scoreAt = -1;
      for (let i = 0; i < tokens.length - 1; i += 1) {
        if (tokens[i] === "score") {
          scoreAt = i;
          break;
        }
      }
      const pvAt = tokens.indexOf("pv");
      if (scoreAt === -1 || pvAt === -1) continue;
      const score = parseScore(tokens.slice(scoreAt, scoreAt + 3));
      if (!score) continue;
      const mpvAt = tokens.indexOf("multipv");
      const multipvIndex = mpvAt !== -1 ? Number(tokens[mpvAt + 1]) : 1;
      const depthAt = tokens.indexOf("depth");
      const pvUci = tokens.slice(pvAt + 1).filter(Boolean);
      if (pvUci.length === 0) continue;
      lines.set(multipvIndex, {
        multipv: multipvIndex,
        score,
        pvUci,
        depth: depthAt !== -1 ? Number(tokens[depthAt + 1]) : depth,
      });
    }
    return {
      bestMoveUci: bestMove,
      lines: [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, value]) => value),
    };
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    const proc = this.proc;
    if (!proc) return;
    process.removeListener("exit", this.cleanup);
    if (proc.exitCode === null) {
      try {
        proc.stdin.write("quit\n");
      } catch {
        // ignore
      }
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          try {
            if (proc.exitCode === null) proc.kill();
          } catch {
            // ignore
          }
          resolve();
        }, 2000);
        proc.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }
}

import fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import type { Answer, Remote } from "../artifacts/types";
import type { Setup } from "../artifacts/worker";

interface Waiting {
  done: (value: unknown) => void;
  failed: (error: Error) => void;
}

/** the memory, running on a thread of its own so the editor never waits for it */
export class MemoryClient {
  private worker: Worker | null = null;
  private waiting = new Map<number, Waiting>();
  private next = 1;
  private started = 0;
  private closed = false;
  private listeners = new Set<() => void>();

  constructor(
    readonly root: string,
    private dist: string,
    private folders: () => string[],
  ) {
    fs.mkdirSync(root, { recursive: true });
    this.start();
  }

  /** every method of the memory, answered later */
  readonly ask = new Proxy({} as Remote, {
    get:
      (_, method: string) =>
      (...args: unknown[]) =>
        this.call(method, args),
  });

  onChange(listener: () => void): { dispose(): void } {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  }

  private start(): void {
    this.started = Date.now();
    const setup: Setup = {
      root: this.root,
      model: path.join(this.dist, "model.bin"),
      folders: this.folders(),
    };
    const worker = new Worker(path.join(this.dist, "memory.js"), {
      workerData: setup,
      name: "artifacts",
    });
    worker.on("message", (answer: Answer) => {
      if ("changed" in answer) {
        for (const listener of this.listeners) listener();
        return;
      }
      const waiting = this.waiting.get(answer.id);
      this.waiting.delete(answer.id);
      if (answer.error !== undefined) waiting?.failed(new Error(answer.error));
      else waiting?.done(answer.result);
    });
    worker.on("error", (error: Error) => {
      console.error("Artifacts stopped", error);
      this.lose(error);
    });
    worker.on("exit", () => this.lose(new Error("Artifacts restarted. Try that again.")));
    this.worker = worker;
  }

  /** what it reads is all on disk, so starting over loses nothing */
  private lose(error: Error): void {
    if (!this.worker) return;
    this.worker = null;
    for (const { failed } of this.waiting.values()) failed(error);
    this.waiting.clear();
    if (this.closed) return;
    const wait = Date.now() - this.started > 60_000 ? 500 : 30_000;
    setTimeout(() => !this.closed && this.start(), wait).unref?.();
  }

  call(method: string, args: unknown[]): Promise<unknown> {
    const { worker } = this;
    if (!worker) return Promise.reject(new Error("Artifacts is starting again. Try in a moment."));
    const id = this.next++;
    return new Promise((done, failed) => {
      this.waiting.set(id, { done, failed });
      worker.postMessage({ id, method, args });
    });
  }

  dispose(): void {
    this.closed = true;
    this.worker?.postMessage({ id: 0, method: "stop", args: [] });
  }
}

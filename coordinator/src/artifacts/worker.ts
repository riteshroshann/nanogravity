import fs from "node:fs";
import path from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { TRACKER, type WorkApi } from "../tracker/trackers";
import { DRAWINGS, WHITEBOARD } from "../tracker/whiteboard";
import { Capture } from "./capture";
import { Embedder } from "./embed";
import { Memory } from "./memory";
import { recall } from "./pack";
import type { Answer, Ask, Work } from "./types";
import { temporary, Vault } from "./vault";
import { Views } from "./views";

export interface Setup {
  root: string;
  model: string;
  folders: string[];
}

// everything that reads or writes happens here, so the editor never waits for it
const { root, model, folders } = workerData as Setup;
const port = parentPort;
if (!port) throw new Error("This runs as a worker.");
const send = (answer: Answer) => port.postMessage(answer);

let telling = false;
const changed = () => {
  if (telling) return;
  telling = true;
  setTimeout(() => {
    telling = false;
    send({ changed: true });
  }, 400);
};

const memory = new Memory(new Vault(root), new Embedder(model));
const capture = new Capture(memory, changed);
const here = () => {
  const [folder] = capture.folders;
  return folder && !temporary(folder) ? memory.vault.resolve(folder) : null;
};
const views = new Views(memory, here);

const extra: Omit<Work, keyof Views | keyof WorkApi> = {
  folders: (list) => capture.watchFolders(list),
  pause: (paused) => {
    memory.setMeta("paused", paused ? 1 : 0);
    if (!paused) void capture.catchUp();
  },
  keep: (file) => capture.readFile(path.resolve(file)),
  recall: (folder, task) => recall(views, memory.vault.resolve(folder), task),
};

port.on("message", async ({ id, method, args }: Ask | { id: 0; method: "stop"; args: [] }) => {
  if (method === "stop") {
    capture.stop();
    memory.close();
    process.exit(0);
  }
  try {
    const owner = [extra, views.trackers, views].find((o) => method in o) as unknown as Record<
      string,
      (...args: unknown[]) => unknown
    >;
    const result = await owner[method]?.(...args);
    send({ id, result });
  } catch (error) {
    send({ id, error: error instanceof Error ? error.message : String(error) });
  }
});

capture.start(folders);

// agents write to the tracker and leave drawings from a program of their own
fs.watch(memory.vault.projectsDir, { recursive: true }, (_, name) => {
  const [project, file] = String(name ?? "").split(/[\\/]/);
  if (project === here() && (file === TRACKER || file === WHITEBOARD || file === DRAWINGS))
    changed();
}).on("error", () => {});

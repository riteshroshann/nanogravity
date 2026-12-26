import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type Notice, Project } from "../src/engine/project";
import type {
  AskReply,
  OpenSession,
  SendOptions,
  SessionEvent,
  SessionOptions,
} from "../src/engine/session";
import { createMeta, ProjectStore } from "../src/engine/store";
import { emptyUsage } from "../src/shared/types";

export class FakeSession {
  sent: { uuid: string; text: string; options: SendOptions }[] = [];
  closed = false;
  interrupted = 0;
  cost = 0;

  constructor(readonly options: SessionOptions) {}

  emit(event: SessionEvent): void {
    this.options.onEvent(event);
  }

  get lastText(): string {
    return this.sent.at(-1)?.text ?? "";
  }

  say(text: string): void {
    this.emit({ type: "text", id: crypto.randomUUID(), text, done: true });
  }

  end(
    text = "",
    outcome: "done" | "stopped" | "failed" = "done",
    resetsAt: number | null = null,
  ): void {
    this.cost += 0.01;
    this.emit({
      type: "turnEnd",
      answered: this.sent.filter((s) => s.options.reply !== false).map((s) => s.uuid),
      outcome,
      text,
      usage: { ...emptyUsage(), output: this.cost * 1000, cost: this.cost },
      window: 200_000,
      resetsAt,
    });
  }

  ask(tool: string, input: Record<string, unknown>): Promise<AskReply> {
    const signal = new AbortController().signal;
    return this.options.ask({ tool, input, reason: "", canRemember: true, signal });
  }

  call(name: string, args: Record<string, unknown>): Promise<string> {
    const tool = this.options.tools.find((t) => t.name === name);
    if (!tool) throw new Error(`no tool ${name}`);
    return tool.run(args);
  }
}

export function setup(dir = fs.mkdtempSync(path.join(os.tmpdir(), "coordinator-"))) {
  const folder = path.join(dir, "work");
  fs.mkdirSync(folder, { recursive: true });
  const sessions: FakeSession[] = [];
  const notices: Notice[] = [];
  const open: OpenSession = (options) => {
    const session = new FakeSession(options);
    sessions.push(session);
    return {
      send: (uuid, text, sendOptions) => session.sent.push({ uuid, text, options: sendOptions }),
      interrupt: async () => {
        session.interrupted++;
        session.end("", "stopped");
      },
      setChoice: async () => {},
      setPermissionMode: async () => {},
      close: () => {
        session.closed = true;
      },
    };
  };
  const store = new ProjectStore(path.join(dir, "store"));
  const meta =
    store.readMeta() ??
    createMeta("p", { name: "Test", goal: "Ship it", folder, color: "clay" }, Date.now());
  const project = new Project(meta, store, open, {
    changed: () => {},
    item: () => {},
    reset: () => {},
    notify: (notice) => notices.push(notice),
    models: () => {},
  });
  return {
    dir,
    folder,
    project,
    store,
    sessions,
    notices,
    coordinator: () => sessions.findLast((s) => s.options.role === "coordinator") as FakeSession,
    workers: () => sessions.filter((s) => s.options.role === "thread"),
  };
}

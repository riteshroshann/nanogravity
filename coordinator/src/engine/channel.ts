import { randomUUID } from "node:crypto";
import {
  type ContextFill,
  emptyUsage,
  type Item,
  type ItemOf,
  type ModelOption,
  type Question,
  type Usage,
} from "../shared/types";
import { clip, detail, summarize } from "./describe";
import type {
  Ask,
  AskReply,
  OpenSession,
  SendOptions,
  Session,
  SessionEvent,
  SessionOptions,
} from "./session";

/** what a channel remembers about its session between runs */
export interface SessionRecord {
  sessionId: string | null;
  usage: Usage;
  context: ContextFill | null;
}

export interface TurnEnd {
  outcome: "done" | "stopped" | "failed";
  text: string;
  resetsAt: number | null;
}

export interface ChannelHooks {
  options(): Omit<SessionOptions, "resume" | "ask" | "onEvent">;
  record: SessionRecord;
  changed(): void;
  item(item: Item): void;
  /** the whole list changed shape, not just one item */
  reset(): void;
  busy(busy: boolean): void;
  turnEnd(end: TurnEnd): void;
  pending(count: number): void;
  background(count: number): void;
  models(models: ModelOption[]): void;
}

type Settle = (reply: AskReply) => void;
type NewItem = Item extends infer T
  ? T extends Item
    ? Omit<T, "id" | "at"> & { id?: string }
    : never
  : never;

const add = (a: Usage, b: Usage): Usage => ({
  input: a.input + b.input,
  output: a.output + b.output,
  cached: a.cached + b.cached,
  cost: a.cost + b.cost,
});

/** one conversation: its history, its live session, and the questions it is waiting on */
export class Channel {
  busy = false;
  background = 0;
  lastActive = Date.now();
  /** threads to credit on the next message the assistant writes */
  about: string[] = [];

  private session: Session | null = null;
  private unanswered = new Set<string>();
  private waiting = new Map<string, Settle>();
  private stopping = false;
  private stopTimer: NodeJS.Timeout | undefined;
  private baseUsage: Usage = emptyUsage();
  private firstResult = true;

  constructor(
    readonly items: Item[],
    private open: OpenSession,
    private hooks: ChannelHooks,
  ) {}

  get live(): boolean {
    return this.session !== null;
  }

  get pendingCount(): number {
    return this.waiting.size;
  }

  add<T extends NewItem>(item: T): Item {
    const full = { id: randomUUID(), at: Date.now(), ...item } as unknown as Item;
    this.items.push(full);
    this.hooks.item(full);
    return full;
  }

  send(text: string, options: SendOptions): void {
    this.lastActive = Date.now();
    const uuid = randomUUID();
    const session = this.ensure();
    if (options.reply !== false) {
      this.unanswered.add(uuid);
      this.setBusy(true);
    }
    session.send(uuid, text, options);
  }

  async stop(): Promise<void> {
    const session = this.session;
    if (!session || !this.busy) return;
    this.stopping = true;
    this.expire("The owner stopped this turn.");
    // a session that ignores the interrupt still has to stop
    this.stopTimer = setTimeout(() => {
      if (this.session !== session) return;
      this.close();
      this.endTurn("stopped", "", null);
    }, 8000);
    // if the interrupt itself fails, the timer above finishes the job
    await session.interrupt().catch(() => {});
  }

  close(): void {
    const session = this.session;
    this.session = null;
    this.background = 0;
    this.unanswered.clear();
    this.expire("The session closed.");
    session?.close();
    if (session) this.hooks.changed();
  }

  /** close it for good, without waiting for a turn that may never say it ended */
  drop(): void {
    this.close();
    this.stopping = false;
    clearTimeout(this.stopTimer);
    this.setBusy(false);
  }

  /** forget the session so the next message starts a new one */
  forget(): void {
    this.drop();
    this.hooks.record.sessionId = null;
    this.hooks.record.context = null;
  }

  async configure(apply: (session: Session) => Promise<void>): Promise<void> {
    if (this.session) await apply(this.session);
  }

  approve(itemId: string, decision: "allow" | "remember" | "deny", note = ""): void {
    const item = this.find(itemId, "approval");
    const settle = this.waiting.get(itemId);
    if (!item || !settle) return;
    item.decision =
      decision === "deny" ? "denied" : decision === "remember" ? "remembered" : "allowed";
    this.settle(
      item,
      decision === "deny"
        ? {
            allow: false,
            message: note || "The owner declined this. Ask before trying another way.",
          }
        : { allow: true, remember: decision === "remember" },
    );
  }

  answer(itemId: string, answers: Record<string, string>): void {
    const item = this.find(itemId, "question");
    if (!item || !this.waiting.has(itemId)) return;
    item.answers = answers;
    this.settle(item, { allow: true, input: { questions: item.questions, answers } });
  }

  /** history from a window that closed mid-turn */
  settleHistory(): boolean {
    let touched = false;
    for (const item of this.items) {
      if (item.type === "assistant" && item.streaming) {
        item.streaming = false;
        touched = true;
      }
      if (item.type === "approval" && !item.decision) {
        item.decision = "expired";
        touched = true;
      }
      if (item.type === "question" && !item.answers && !item.expired) {
        item.expired = true;
        touched = true;
      }
      if (item.type === "tools")
        for (const entry of item.entries)
          if (entry.state === "running") {
            entry.state = "error";
            touched = true;
          }
    }
    return touched;
  }

  private find<T extends Item["type"]>(id: string, type: T): ItemOf<T> | undefined {
    return this.items.find((i): i is ItemOf<T> => i.id === id && i.type === type);
  }

  private settle(item: Item, reply: AskReply): void {
    const resolve = this.waiting.get(item.id);
    this.waiting.delete(item.id);
    this.hooks.item(item);
    this.hooks.pending(this.waiting.size);
    resolve?.(reply);
  }

  private expire(message: string): void {
    for (const id of [...this.waiting.keys()]) {
      const item = this.items.find((i) => i.id === id);
      if (!item) continue;
      if (item.type === "approval") item.decision = "expired";
      if (item.type === "question") item.expired = true;
      this.settle(item, { allow: false, message });
    }
  }

  private ensure(): Session {
    if (this.session) return this.session;
    const { record } = this.hooks;
    this.baseUsage = record.usage;
    this.firstResult = true;
    this.stopping = false;
    const session = this.open({
      ...this.hooks.options(),
      resume: record.sessionId,
      ask: (ask) => this.ask(ask),
      onEvent: (event) => {
        // a closed session may still have events in flight
        if (this.session === session) this.on(event);
      },
    });
    this.session = session;
    this.hooks.changed();
    return session;
  }

  private ask(ask: Ask): Promise<AskReply> {
    const item =
      ask.tool === "AskUserQuestion"
        ? this.add({
            type: "question",
            questions: ask.input.questions as Question[],
            answers: null,
          })
        : this.add({
            type: "approval",
            tool: ask.tool,
            summary: summarize(ask.tool, ask.input),
            detail: detail(ask.tool, ask.input),
            reason: ask.reason,
            canRemember: ask.canRemember,
            decision: null,
          });
    return new Promise((resolve) => {
      this.waiting.set(item.id, resolve);
      this.hooks.pending(this.waiting.size);
      ask.signal.addEventListener("abort", () => {
        if (!this.waiting.has(item.id)) return;
        if (item.type === "approval") item.decision = "expired";
        if (item.type === "question") item.expired = true;
        this.settle(item, { allow: false, message: "Cancelled." });
      });
    });
  }

  private setBusy(busy: boolean): void {
    if (this.busy === busy) return;
    this.busy = busy;
    this.hooks.busy(busy);
  }

  private on(event: SessionEvent): void {
    this.lastActive = Date.now();
    const { record } = this.hooks;
    switch (event.type) {
      case "ready":
        if (record.sessionId !== event.sessionId) {
          record.sessionId = event.sessionId;
          this.hooks.changed();
        }
        break;
      case "active":
        this.setBusy(true);
        break;
      case "text":
        this.text(event.id, event.text, event.done);
        break;
      case "drop": {
        const at = this.items.findIndex((i) => i.id === event.id);
        if (at < 0) break;
        this.items.splice(at, 1);
        this.hooks.reset();
        break;
      }
      case "tool":
        this.tool(event.id, event.name, event.input);
        break;
      case "toolResult":
        this.toolResult(event.id, event.output, event.failed);
        break;
      case "background":
        this.background = event.count;
        this.hooks.background(event.count);
        break;
      case "context":
        record.context = { used: event.used, window: record.context?.window ?? 0 };
        this.hooks.changed();
        break;
      case "compacted":
        this.add({
          type: "notice",
          tone: "info",
          text: "Earlier messages were summarized to make room.",
        });
        break;
      case "models":
        this.hooks.models(event.models);
        break;
      case "turnEnd":
        this.count(event.usage);
        if (record.context && event.window) record.context.window = event.window;
        for (const id of event.answered) this.unanswered.delete(id);
        // no ids means we can't match turns to messages, so trust the result
        if (this.stopping || event.outcome === "failed" || !event.answered.length)
          this.unanswered.clear();
        if (this.unanswered.size === 0)
          this.endTurn(this.stopping ? "stopped" : event.outcome, event.text, event.resetsAt);
        break;
      case "closed": {
        const wasBusy = this.busy;
        this.close();
        if (wasBusy) this.endTurn("failed", event.error ?? "The session ended early.", null);
        break;
      }
    }
  }

  /** the SDK reports running totals, which may or may not include earlier runs */
  private count(total: Usage): void {
    if (this.firstResult) {
      this.firstResult = false;
      if (total.cost >= this.baseUsage.cost && total.output >= this.baseUsage.output)
        this.baseUsage = emptyUsage();
    }
    this.hooks.record.usage = add(this.baseUsage, total);
  }

  private endTurn(outcome: TurnEnd["outcome"], text: string, resetsAt: number | null): void {
    this.stopping = false;
    clearTimeout(this.stopTimer);
    this.unanswered.clear();
    this.about = [];
    if (this.settleHistory()) this.hooks.reset();
    this.setBusy(false);
    this.hooks.turnEnd({ outcome, text, resetsAt });
  }

  private text(id: string, text: string, done: boolean): void {
    const existing = this.find(id, "assistant");
    if (existing) {
      existing.text = text;
      existing.streaming = !done;
      this.hooks.item(existing);
      return;
    }
    if (!text.trim()) return;
    const about = this.about;
    this.about = [];
    this.add({ type: "assistant", id, text, streaming: !done, ...(about.length ? { about } : {}) });
  }

  private tool(id: string, name: string, input: Record<string, unknown>): void {
    // the project's own tools and questions draw themselves
    if (name.startsWith("mcp__project__") || name === "AskUserQuestion") return;
    const entry = {
      id,
      name,
      summary: summarize(name, input),
      input: detail(name, input),
      output: null,
      state: "running" as const,
    };
    const last = this.items.at(-1);
    if (last?.type === "tools") {
      last.entries.push(entry);
      this.hooks.item(last);
    } else this.add({ type: "tools", entries: [entry] });
  }

  private toolResult(id: string, output: string, failed: boolean): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i];
      if (item?.type !== "tools") continue;
      const entry = item.entries.find((e) => e.id === id);
      if (!entry) continue;
      entry.output = clip(output);
      entry.state = failed ? "error" : "done";
      this.hooks.item(item);
      return;
    }
  }
}

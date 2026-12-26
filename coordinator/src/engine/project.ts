import fs from "node:fs";
import path from "node:path";
import { remote } from "../artifacts/vault";
import {
  type ContextFile,
  emptyUsage,
  groupOf,
  type Item,
  MAIN,
  type ModelChoice,
  type ModelOption,
  type ProjectMeta,
  type ProjectState,
  type SettingsPatch,
  type Thread,
} from "../shared/types";
import { Channel, type TurnEnd } from "./channel";
import {
  addWorktree,
  isPullRequestUrl,
  pullRequestState,
  removeWorktree,
  repoRoot,
  slug,
} from "./git";
import {
  board,
  CONTINUE,
  contain,
  coordinatorPrompt,
  openingMessage,
  ownerMessage,
  recap,
  relayedMessage,
  threadPrompt,
  threadUpdate,
  withFiles,
} from "./prompts";
import type { OpenSession } from "./session";
import { type ProjectStore, Settings } from "./store";
import {
  type CoordinatorActions,
  coordinatorTools,
  type StartRequest,
  type ThreadActions,
  threadTools,
} from "./tools";

const MINUTE = 60_000;
const IDLE_SESSION = 10 * MINUTE;
const RESOLVE_AFTER = 7 * 24 * 60 * MINUTE;
const PULL_REQUEST_EVERY = 3 * MINUTE;
const REPORT_LIMIT = 8000;

export interface Notice {
  channel: string;
  kind: "post" | "needs-you" | "failed" | "finished";
  title: string;
  text: string;
}

export interface ProjectHooks {
  /** anything in the project's state moved */
  changed(): void;
  item(channel: string, item: Item): void;
  reset(channel: string): void;
  notify(notice: Notice): void;
  models(models: ModelOption[]): void;
  recall?(folder: string, task: string): Promise<string>;
}

/** follows links, so one inside a folder can't stand for a place outside it */
const real = (target: string): string =>
  fs.existsSync(target) ? fs.realpathSync(target) : path.resolve(target);

const isInside = (folder: string, target: string): boolean => {
  const relative = path.relative(real(folder), real(target));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
};

/** a coordinator, its threads, and the rules that move work between them */
export class Project {
  readonly threads: Thread[];
  private main: Channel;
  private channels = new Map<string, Channel>();
  private lastBoard = "";
  private quietTurn = false;
  private lastPullRequestCheck = 0;
  private ticker: NodeJS.Timeout;
  private closed = false;

  constructor(
    readonly meta: ProjectMeta,
    private store: ProjectStore,
    private open: OpenSession,
    private hooks: ProjectHooks,
  ) {
    this.threads = store.readThreads();
    this.main = this.buildMain();
    if (this.main.settleHistory()) this.saveItems(MAIN, this.main);
    for (const thread of this.threads) this.recover(thread);
    for (const file of store.damaged)
      this.main.add({
        type: "notice",
        tone: "error",
        text: `Part of this project couldn't be read. What was there is kept in ${file}.`,
      });
    this.save();
    this.ticker = setInterval(() => this.tick(), MINUTE);
    setTimeout(() => this.tick(), 0);
  }

  get state(): ProjectState {
    return {
      meta: this.meta,
      threads: this.threads,
      busy: this.main.busy,
      pending: this.main.pendingCount,
      memory: this.store.readMemory(),
    };
  }

  items(channel: string): Item[] {
    return this.channel(channel).items;
  }

  // ---- what the owner does

  send(channel: string, text: string, files: string[], quote?: string): void {
    if (this.meta.paused) throw new Error("The project is paused. Resume it to send messages.");
    if (channel === MAIN) {
      this.sendToCoordinator(text, files, quote);
      return;
    }
    const thread = this.thread(channel);
    const target = this.channel(channel);
    target.add({ type: "user", text, files, ...(quote ? { quote } : {}) });
    thread.resolvedAt = null;
    thread.resumeAt = null;
    // held messages go first so the thread reads things in order
    for (const held of thread.outbox.splice(0)) target.send(held, { from: "project" });
    this.ownerTurns.add(thread.id);
    target.send(quoted(withFiles(text, files), quote), { from: "owner" });
  }

  /** threads whose current turn the owner started from inside the thread */
  private ownerTurns = new Set<string>();

  private sendToCoordinator(text: string, files: string[], quote?: string): void {
    // short ids: the coordinator has to repeat them to forward a message
    const id = `m${Date.now().toString(36)}`;
    const item = this.main.add({ type: "user", id, text, files, ...(quote ? { quote } : {}) });
    this.quietTurn = false;
    this.meta.resumeAt = null;
    this.brief();
    for (const report of this.meta.inbox.splice(0))
      this.main.send(report.text, { from: "report", reply: false });
    this.main.send(ownerMessage(item.id, quoted(text, quote), files), { from: "owner" });
    this.save();
  }

  async stop(channel: string): Promise<void> {
    await this.channel(channel).stop();
  }

  approve(channel: string, item: string, decision: "allow" | "remember" | "deny"): void {
    this.channel(channel).approve(item, decision);
  }

  answer(channel: string, item: string, answers: Record<string, string>): void {
    this.channel(channel).answer(item, answers);
  }

  private starting = new Set<string>();

  async startSuggestion(itemId: string, index: number | null): Promise<void> {
    const item = this.main.items.find((i) => i.id === itemId);
    if (item?.type !== "suggested") return;
    const chosen = index === null ? item.threads : [item.threads[index]];
    for (const suggestion of chosen) {
      const key = suggestion ? `${itemId}/${item.threads.indexOf(suggestion)}` : "";
      // starting takes a moment, and a second click must not start it again
      if (!suggestion || suggestion.startedAs || this.starting.has(key)) continue;
      this.starting.add(key);
      try {
        const thread = await this.startThread({
          title: suggestion.title,
          brief: suggestion.brief,
          messageIds: [],
          isolate: await this.shouldIsolate(),
          folder: null,
          model: null,
          effort: null,
        });
        suggestion.startedAs = thread.id;
        this.report(thread, `The owner started this suggested thread as ${thread.id}.`, true);
      } finally {
        this.starting.delete(key);
      }
    }
    this.hooks.item(MAIN, item);
    this.saveItems(MAIN, this.main);
  }

  rename(id: string, title: string): void {
    const clean = title.trim().slice(0, 80);
    if (!clean) return;
    this.thread(id).title = clean;
    this.save();
  }

  async resolve(id: string): Promise<void> {
    const thread = this.thread(id);
    const channel = this.channel(id);
    await channel.stop();
    channel.drop();
    thread.status = "resolved";
    thread.resolvedAt = Date.now();
    thread.outbox = [];
    thread.resumeAt = null;
    this.save();
    this.pump();
  }

  reopen(id: string): void {
    const thread = this.thread(id);
    if (thread.status !== "resolved") return;
    thread.status = "idle";
    thread.resolvedAt = null;
    thread.updatedAt = Date.now();
    this.save();
  }

  retry(id: string): void {
    this.send(id, CONTINUE, []);
  }

  /** resolves to a warning when a worktree with unsaved work was left behind */
  async deleteThread(id: string): Promise<string | null> {
    const thread = this.thread(id);
    this.channel(id).close();
    this.channels.delete(id);
    this.threads.splice(this.threads.indexOf(thread), 1);
    this.store.deleteItems(id);
    this.save();
    this.pump();
    if (thread.worktree && !(await removeWorktree(thread.worktree)))
      return `“${thread.title}” had changes that aren't committed, so its worktree stays at ${thread.worktree.path}.`;
    return null;
  }

  async setThreadChoice(id: string, choice: ModelChoice): Promise<void> {
    this.thread(id).choice = choice;
    this.save();
    await this.channel(id).configure((session) => session.setChoice(choice));
  }

  async updateSettings(patch: SettingsPatch): Promise<void> {
    const before = { ...this.meta };
    Object.assign(this.meta, Settings.parse(patch));
    this.save();
    const { coordinator, permissionMode } = this.meta;
    if (patch.coordinator) await this.main.configure((s) => s.setChoice(coordinator));
    if (patch.permissionMode && patch.permissionMode !== before.permissionMode)
      for (const channel of [this.main, ...this.channels.values()])
        await channel.configure((s) => s.setPermissionMode(permissionMode));
    // these live in the system prompt, which is fixed when a session opens
    if (patch.goal !== undefined || patch.instructions !== undefined || patch.name !== undefined)
      this.refreshIdleSessions();
    this.pump();
  }

  setMemory(text: string): void {
    this.store.writeMemory(text);
    this.refreshIdleSessions();
    this.save();
  }

  async pause(paused: boolean): Promise<void> {
    this.meta.paused = paused;
    this.save();
    if (paused) {
      await Promise.all([this.main, ...this.channels.values()].map((channel) => channel.stop()));
      return;
    }
    this.pump();
    this.flushInbox();
  }

  restartCoordinator(): void {
    this.main.forget();
    this.lastBoard = "";
    this.main.add({
      type: "notice",
      tone: "info",
      text: "The coordinator restarted. It keeps the project's memory and a summary of recent messages.",
    });
    this.save();
  }

  addContext(file: ContextFile): void {
    const files = this.meta.files.filter((f) => f.path !== file.path);
    this.meta.files = [...files, file];
    this.refreshIdleSessions();
    this.save();
  }

  removeContext(target: string): void {
    this.meta.files = this.meta.files.filter((f) => f.path !== target);
    this.refreshIdleSessions();
    this.save();
  }

  seen(channel: string): void {
    const now = Date.now();
    if (channel === MAIN) this.meta.seenAt = now;
    else {
      const thread = this.threads.find((t) => t.id === channel);
      if (!thread) return;
      thread.seenAt = now;
    }
    this.save();
  }

  seenAt(channel: string): number {
    return channel === MAIN ? this.meta.seenAt : this.thread(channel).seenAt;
  }

  /** hand a thread's session to another program */
  release(id: string): Thread {
    const thread = this.thread(id);
    this.channel(id).close();
    return thread;
  }

  close(): void {
    this.closed = true;
    clearInterval(this.ticker);
    this.main.close();
    for (const channel of this.channels.values()) channel.close();
    this.store.flush();
    this.store.unlock();
  }

  // ---- what the coordinator does

  private coordinatorActions(): CoordinatorActions {
    return {
      start: async (request) => {
        const thread = await this.startThread(request);
        this.credit(thread.id);
        const where = thread.worktree
          ? ` in its own worktree on ${thread.worktree.branch}, starting from the last commit`
          : "";
        return thread.status === "queued"
          ? `${thread.id} is up next${where}. ${this.meta.maxParallel} threads are already running, which is the owner's limit; it starts by itself.`
          : `${thread.id} started${where}.`;
      },
      message: (id, text, messageIds) => {
        const thread = this.thread(id);
        const words = this.ownerWords(messageIds);
        const channel = this.channel(id);
        this.showForwarded(channel, words);
        channel.add({ type: "brief", text });
        thread.outbox.push(
          relayedMessage(
            text,
            words.map((w) => withFiles(w.text, w.files)),
          ),
        );
        thread.resolvedAt = null;
        this.credit(id);
        if (channel.busy) this.deliver(thread);
        else {
          thread.status = "queued";
          this.pump();
        }
        this.save();
        return thread.status === "queued"
          ? `${id} gets it as soon as a slot frees up.`
          : `Sent to ${id}.`;
      },
      suggest: (threads) => {
        this.main.add({
          type: "suggested",
          threads: threads.map((t) => ({ ...t, startedAs: null })),
        });
        return "The owner can see them. Wait for their choice.";
      },
      list: () => board(this.threads),
      read: (id) => this.transcript(id),
      update: (id, { title, state }) => {
        const thread = this.thread(id);
        if (title) this.rename(id, title);
        if (state === "resolved") void this.resolve(id);
        if (state === "open") this.reopen(id);
        if (state === "stopped") void this.stop(id);
        return `${thread.id} updated.`;
      },
      remember: (note) => this.remember(note),
      rewriteMemory: (text) => {
        this.store.writeMemory(text);
        this.hooks.changed();
        return "Memory replaced.";
      },
      stayQuiet: () => {
        this.quietTurn = true;
        return "Fine. End your turn without writing anything.";
      },
    };
  }

  /** a thread never waits long for memories, and never fails for want of them */
  private async recall(folder: string, task: string): Promise<string> {
    const late = new Promise<string>((done) => setTimeout(done, 3000, ""));
    return Promise.race([this.hooks.recall?.(folder, task) ?? "", late]).catch(() => "");
  }

  private async startThread(request: StartRequest): Promise<Thread> {
    const folder = this.allowedFolder(request.folder);
    const now = Date.now();
    const id = `t${this.meta.nextThread++}`;
    const isolated = request.isolate
      ? await addWorktree(
          folder,
          path.join(this.store.dir, "worktrees", id),
          `thread/${slug(request.title)}-${id}`,
        )
      : null;
    const words = this.ownerWords(request.messageIds);
    const earlier = await this.recall(folder, `${request.title}\n${request.brief}`);
    const thread: Thread = {
      id,
      title: request.title.trim(),
      status: "queued",
      line: "",
      steps: [],
      choice: {
        model: request.model ?? this.meta.threads.model,
        effort: request.effort ?? this.meta.threads.effort,
      },
      cwd: isolated?.cwd ?? folder,
      worktree: isolated?.worktree ?? null,
      pr: null,
      sessionId: null,
      usage: emptyUsage(),
      context: null,
      pending: 0,
      background: 0,
      outbox: [
        openingMessage(
          request.brief,
          words.map((w) => withFiles(w.text, w.files)),
          earlier,
        ),
      ],
      resumeAt: null,
      createdAt: now,
      updatedAt: now,
      seenAt: now,
      resolvedAt: null,
    };
    this.threads.push(thread);
    const channel = this.channel(id);
    this.showForwarded(channel, words);
    channel.add({ type: "brief", text: request.brief });
    this.pump();
    this.save();
    return thread;
  }

  private allowedFolder(folder: string | null): string {
    if (!folder) return this.meta.folder;
    const known = [
      this.meta.folder,
      ...this.meta.files.filter((f) => f.kind === "folder" && this.reachable(f)).map((f) => f.path),
    ];
    if (!known.some((root) => isInside(root, folder)))
      throw new Error(
        `${folder} is outside the project. Ask the owner to add it in the Context tab first.`,
      );
    if (!fs.existsSync(folder)) throw new Error(`${folder} doesn't exist.`);
    return path.resolve(folder);
  }

  private async shouldIsolate(): Promise<boolean> {
    const othersWorking = this.threads.some((t) => t.status === "working" && !t.worktree);
    return othersWorking && (await repoRoot(this.meta.folder)) !== null;
  }

  private ownerWords(ids: string[]): { text: string; files: string[] }[] {
    return ids.flatMap((id) => {
      const item = this.main.items.find((i) => i.id === id);
      return item?.type === "user" ? [{ text: item.text, files: item.files }] : [];
    });
  }

  private showForwarded(channel: Channel, words: { text: string; files: string[] }[]): void {
    for (const { text, files } of words)
      channel.add({ type: "user", text, files, forwarded: true });
  }

  /** show thread chips under the coordinator's words, one row per burst */
  private credit(id: string): void {
    const last = this.main.items.at(-1);
    if (last?.type === "started") {
      if (!last.threads.includes(id)) last.threads.push(id);
      this.hooks.item(MAIN, last);
      this.saveItems(MAIN, this.main);
    } else this.main.add({ type: "started", threads: [id] });
  }

  private transcript(id: string): string {
    const lines = this.channel(id).items.flatMap((item) => {
      if (item.type === "user") return [`Owner: ${item.text}`];
      if (item.type === "brief") return [`Coordinator: ${item.text}`];
      if (item.type === "assistant") return [`Thread: ${contain(item.text)}`];
      if (item.type === "tools")
        return [`(${contain(item.entries.map((e) => e.summary).join("; "))})`];
      return [];
    });
    return `<thread_transcript id="${id}">\n${lines.join("\n\n").slice(-16000)}\n</thread_transcript>`;
  }

  private remember(note: string): string {
    const memory = this.store.readMemory().trimEnd();
    const line = `- ${note.trim().replace(/\s+/g, " ")}`;
    if (memory.split("\n").includes(line)) return "Already in memory.";
    this.store.writeMemory(`${memory ? `${memory}\n` : ""}${line}\n`);
    this.hooks.changed();
    return "Saved.";
  }

  // ---- what a thread does

  private threadActions(thread: Thread): ThreadActions {
    return {
      setStatus: (line, steps) => {
        thread.line = line.trim();
        if (steps) thread.steps = steps;
        this.save();
        return "Shown.";
      },
      shareFile: (file, title) => {
        const target = path.resolve(thread.cwd, file);
        if (remote(file)) throw new Error("Files on a network path can't be shared.");
        const stat = fs.statSync(target, { throwIfNoEntry: false });
        if (!stat) throw new Error(`${target} doesn't exist.`);
        this.meta.files = [
          ...this.meta.files.filter((f) => f.path !== target),
          {
            path: target,
            title,
            kind: stat.isDirectory() ? "folder" : "file",
            from: thread.id,
            at: Date.now(),
          },
        ];
        this.save();
        return "Shared.";
      },
      linkPullRequest: async (url) => {
        if (!isPullRequestUrl(url)) throw new Error("That isn't a GitHub pull request URL.");
        thread.pr = { url, state: (await pullRequestState(url)) ?? "open" };
        this.save();
        return "Linked.";
      },
      remember: (note) => this.remember(note),
    };
  }

  // ---- moving work

  /** give waiting threads the free slots, oldest first */
  private pump(): void {
    if (this.closed || this.meta.paused) return;
    const now = Date.now();
    let free = this.meta.maxParallel - this.threads.filter((t) => t.status === "working").length;
    for (const thread of this.threads) {
      if (free <= 0) return;
      if (thread.status !== "queued" || (thread.resumeAt ?? 0) > now) continue;
      thread.resumeAt = null;
      this.deliver(thread);
      free--;
    }
  }

  private deliver(thread: Thread): void {
    const channel = this.channel(thread.id);
    const held = thread.outbox.splice(0);
    if (!held.length) held.push(CONTINUE);
    // the coordinator wants to hear about this turn, whoever started it
    this.ownerTurns.delete(thread.id);
    for (const text of held) channel.send(text, { from: "project" });
  }

  private threadBusy(thread: Thread, busy: boolean): void {
    if (busy) thread.status = "working";
    thread.updatedAt = Date.now();
    this.save();
  }

  private threadEnded(thread: Thread, end: TurnEnd): void {
    const channel = this.channel(thread.id);
    const fromOwner = this.ownerTurns.delete(thread.id);
    thread.updatedAt = Date.now();
    thread.background = channel.background;

    if (end.outcome === "failed" && end.resetsAt && end.resetsAt > Date.now()) {
      channel.add({
        type: "notice",
        tone: "error",
        text: limitText(end.resetsAt, this.meta.resumeAfterLimit),
      });
      if (this.meta.resumeAfterLimit) {
        thread.status = "queued";
        thread.resumeAt = end.resetsAt + MINUTE;
        thread.outbox.push(CONTINUE);
      } else thread.status = "failed";
    } else if (end.outcome === "failed") {
      thread.status = "failed";
      channel.add({ type: "notice", tone: "error", text: end.text || "The turn failed." });
      this.report(thread, `The turn failed: ${end.text}`, fromOwner);
      this.hooks.notify({
        channel: thread.id,
        kind: "failed",
        title: thread.title,
        text: end.text,
      });
    } else if (end.outcome === "stopped") {
      thread.status = "idle";
      channel.add({
        type: "notice",
        tone: "info",
        text: this.meta.paused ? "Paused." : "Stopped.",
      });
      this.report(thread, "The owner stopped this turn.", true);
    } else {
      thread.status = "idle";
      this.report(thread, this.finalReport(thread, end.text), fromOwner);
      if (this.meta.notifyFinished)
        this.hooks.notify({
          channel: thread.id,
          kind: "finished",
          title: thread.title,
          text: end.text,
        });
    }
    this.save();
    this.pump();
  }

  private finalReport(thread: Thread, text: string): string {
    const files = this.meta.files
      .filter((f) => f.from === thread.id)
      .map((f) => `- ${f.title}: ${f.path}`);
    return [
      text.slice(0, REPORT_LIMIT) || "(no closing message)",
      files.length ? `Files shared:\n${files.join("\n")}` : "",
      thread.pr ? `Pull request: ${thread.pr.url} (${thread.pr.state})` : "",
      thread.worktree ? `Branch: ${thread.worktree.branch}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  private report(thread: Thread, text: string, quiet: boolean): void {
    this.meta.inbox.push({ thread: thread.id, text: threadUpdate(thread, text), quiet });
    this.flushInbox();
  }

  /** wake the coordinator once it is free and something is worth waking it for */
  private flushInbox(): void {
    const { inbox, paused, resumeAt } = this.meta;
    if (this.closed || paused || this.main.busy || (resumeAt ?? 0) > Date.now()) return;
    if (!inbox.some((r) => !r.quiet)) return;
    const reports = inbox.splice(0);
    this.quietTurn = false;
    this.main.about = [...new Set(reports.filter((r) => !r.quiet).map((r) => r.thread))];
    this.brief();
    this.main.send(reports.map((r) => r.text).join("\n\n"), { from: "report" });
    this.save();
  }

  /** tell the coordinator what moved since it last looked */
  private brief(): void {
    if (!this.meta.sessionId && !this.main.live && this.main.items.length > 1) {
      const history = recap(this.main.items.slice(0, -1));
      if (history) this.main.send(history, { from: "report", reply: false });
    }
    const now = board(this.threads);
    if (now === this.lastBoard || !this.threads.length) return;
    this.lastBoard = now;
    this.main.send(now, { from: "report", reply: false });
  }

  private coordinatorEnded(end: TurnEnd): void {
    if (end.outcome === "failed") {
      const limited = end.resetsAt && end.resetsAt > Date.now() ? end.resetsAt : null;
      this.main.add({
        type: "notice",
        tone: "error",
        text: limited
          ? limitText(limited, this.meta.resumeAfterLimit)
          : end.text || "The coordinator's turn failed. Send your message again.",
      });
      if (limited && this.meta.resumeAfterLimit) this.meta.resumeAt = limited + MINUTE;
      this.hooks.notify({ channel: MAIN, kind: "failed", title: this.meta.name, text: end.text });
    } else if (end.outcome === "stopped") {
      this.main.add({
        type: "notice",
        tone: "info",
        text: this.meta.paused ? "Paused." : "Stopped.",
      });
    } else if (end.text.trim() && !this.quietTurn)
      this.hooks.notify({ channel: MAIN, kind: "post", title: this.meta.name, text: end.text });
    this.quietTurn = false;
    this.save();
    if (end.outcome !== "failed") this.flushInbox();
  }

  // ---- upkeep

  private recover(thread: Thread): void {
    const channel = this.channel(thread.id);
    const interrupted = thread.status === "working" || thread.pending > 0;
    thread.pending = 0;
    thread.background = 0;
    if (channel.settleHistory()) this.saveItems(thread.id, channel);
    if (!interrupted) return;
    thread.status = "failed";
    channel.add({
      type: "notice",
      tone: "error",
      text: "The window closed while this thread was working.",
    });
  }

  private tick(): void {
    if (this.closed) return;
    const now = Date.now();
    for (const thread of this.threads)
      if (groupOf(thread) === "idle" && now - thread.updatedAt > RESOLVE_AFTER)
        void this.resolve(thread.id);
    for (const channel of [this.main, ...this.channels.values()])
      if (
        channel.live &&
        !channel.busy &&
        !channel.background &&
        now - channel.lastActive > IDLE_SESSION
      )
        channel.close();
    if (this.meta.resumeAt && this.meta.resumeAt <= now && !this.meta.paused && !this.main.busy) {
      this.meta.resumeAt = null;
      this.main.send(CONTINUE, { from: "project" });
    }
    if (now - this.lastPullRequestCheck >= PULL_REQUEST_EVERY) {
      this.lastPullRequestCheck = now;
      void this.checkPullRequests();
    }
    this.pump();
    this.flushInbox();
  }

  private async checkPullRequests(): Promise<void> {
    for (const thread of this.threads) {
      const { pr } = thread;
      if (!pr || thread.status === "resolved" || pr.state === "merged" || pr.state === "closed")
        continue;
      const state = await pullRequestState(pr.url);
      if (!state || state === pr.state) continue;
      pr.state = state;
      this.report(thread, `Its pull request is now ${state}.`, true);
      if (state === "merged" && thread.status === "idle") await this.resolve(thread.id);
      this.save();
    }
  }

  private refreshIdleSessions(): void {
    for (const channel of [this.main, ...this.channels.values()])
      if (!channel.busy && !channel.background) channel.close();
  }

  private save(): void {
    if (this.closed) return;
    this.meta.updatedAt = Date.now();
    this.store.writeMeta(this.meta);
    this.store.writeThreads(this.threads);
    this.hooks.changed();
  }

  private saveItems(id: string, channel: Channel): void {
    if (!this.closed) this.store.writeItems(id, channel.items);
  }

  // ---- channels

  private thread(id: string): Thread {
    const thread = this.threads.find((t) => t.id === id);
    if (!thread) throw new Error(`There is no thread ${id}.`);
    return thread;
  }

  private channel(id: string): Channel {
    if (id === MAIN) return this.main;
    const known = this.channels.get(id);
    if (known) return known;
    const channel = this.buildThread(this.thread(id));
    this.channels.set(id, channel);
    return channel;
  }

  /** only the owner can widen what sessions reach; a thread sharing a file doesn't */
  private reachable(file: ContextFile): boolean {
    const roots = [this.meta.folder, ...this.threads.flatMap((t) => t.worktree?.path ?? [])];
    return file.from === null || roots.some((root) => isInside(root, file.path));
  }

  private directories(): string[] {
    const files = this.meta.files.filter((f) => this.reachable(f));
    const folders = files.map((f) => (f.kind === "folder" ? f.path : path.dirname(f.path)));
    fs.mkdirSync(this.store.uploads, { recursive: true });
    return [...new Set([this.store.uploads, ...folders])].filter((f) => fs.existsSync(f));
  }

  private buildMain(): Channel {
    const { meta } = this;
    const channel: Channel = new Channel(this.store.readItems(MAIN), this.open, {
      options: () => ({
        role: "coordinator",
        cwd: meta.folder,
        choice: meta.coordinator,
        permissionMode: meta.permissionMode,
        system: coordinatorPrompt(meta, this.store.readMemory()),
        directories: this.directories(),
        tools: coordinatorTools(this.coordinatorActions()),
      }),
      record: meta,
      changed: () => this.save(),
      item: (item) => {
        this.hooks.item(MAIN, item);
        this.saveItems(MAIN, channel);
      },
      reset: () => {
        this.hooks.reset(MAIN);
        this.saveItems(MAIN, channel);
      },
      busy: () => this.save(),
      turnEnd: (end) => this.coordinatorEnded(end),
      pending: (count) => {
        this.save();
        if (count) this.askOwner(MAIN, meta.name);
      },
      background: () => {},
      models: (models) => this.hooks.models(models),
    });
    return channel;
  }

  private buildThread(thread: Thread): Channel {
    const channel: Channel = new Channel(this.store.readItems(thread.id), this.open, {
      options: () => ({
        role: "thread",
        cwd: thread.cwd,
        ...(thread.worktree ? { configRoot: thread.worktree.repo } : {}),
        choice: thread.choice,
        permissionMode: this.meta.permissionMode,
        system: threadPrompt(this.meta, thread, this.store.readMemory()),
        directories: this.directories(),
        tools: threadTools(this.threadActions(thread)),
      }),
      record: thread,
      changed: () => this.save(),
      item: (item) => {
        this.hooks.item(thread.id, item);
        this.saveItems(thread.id, channel);
      },
      reset: () => {
        this.hooks.reset(thread.id);
        this.saveItems(thread.id, channel);
      },
      busy: (busy) => this.threadBusy(thread, busy),
      turnEnd: (end) => this.threadEnded(thread, end),
      pending: (count) => {
        const more = count > thread.pending;
        thread.pending = count;
        this.save();
        if (more) this.askOwner(thread.id, thread.title);
      },
      background: (count) => {
        thread.background = count;
        this.save();
      },
      models: (models) => this.hooks.models(models),
    });
    return channel;
  }

  private askOwner(channel: string, title: string): void {
    this.hooks.notify({ channel, kind: "needs-you", title, text: "Waiting for your answer." });
  }
}

const quoted = (text: string, quote?: string): string =>
  quote
    ? `${contain(quote)
        .split("\n")
        .map((line) => `> ${line}`)
        .join("\n")}\n\n${text}`
    : text;

function limitText(resetsAt: number, resumes: boolean): string {
  const time = new Date(resetsAt).toLocaleString([], {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
  return resumes
    ? `You reached your usage limit. This continues by itself after it resets, ${time}.`
    : `You reached your usage limit. It resets ${time}.`;
}

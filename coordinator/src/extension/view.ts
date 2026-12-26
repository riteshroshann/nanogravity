import fs from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { inside, remote } from "../artifacts/vault";
import { type Hub, ownerFile, previewFile } from "../engine/hub";
import type { Notice, Project, ProjectHooks } from "../engine/project";
import { type Item, MAIN, type ToHost, type ToView } from "../shared/types";
import { page } from "./page";
import type { PetChoice } from "./pet";
import { markFiles } from "./projects";

/** the one panel this window shows projects in */
export class CoordinatorPanel {
  private panel: vscode.WebviewPanel | null = null;
  private project: Project | null = null;
  private channel: string | null = null;
  private stateTimer: NodeJS.Timeout | null = null;
  private itemTimer: NodeJS.Timeout | null = null;
  private dirty = new Map<string, { channel: string; item: Item }>();
  /** where to go once the page has loaded */
  private landing: { project: string | null; channel: string } = { project: null, channel: MAIN };

  constructor(
    private context: vscode.ExtensionContext,
    private hub: Hub,
    private listChanged: () => void,
    private claude: () => string,
    private pet: PetChoice,
  ) {
    context.subscriptions.push(pet.onChange((pet) => this.post({ type: "pet", pet })));
  }

  show(projectId: string | null = null, channel = MAIN): void {
    this.landing = { project: projectId ?? this.project?.meta.id ?? this.lastProject(), channel };
    if (this.panel) {
      this.panel.reveal();
      void this.land();
      return;
    }
    this.attach(
      vscode.window.createWebviewPanel("coordinator", "Coordinator", vscode.ViewColumn.Active, {
        enableScripts: true,
        retainContextWhenHidden: true,
      }),
    );
  }

  restore(panel: vscode.WebviewPanel, projectId: string | null): void {
    this.landing = { project: projectId, channel: MAIN };
    this.attach(panel);
  }

  showHome(): void {
    this.project = null;
    this.channel = null;
    this.dress();
    void this.context.workspaceState.update("project", undefined);
    this.post({
      type: "home",
      projects: this.hub.list(),
      folder: vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? "",
    });
  }

  private lastProject(): string | null {
    return this.context.workspaceState.get<string>("project") ?? null;
  }

  private attach(panel: vscode.WebviewPanel): void {
    this.panel = panel;
    const media = vscode.Uri.joinPath(this.context.extensionUri, "dist");
    panel.webview.options = { enableScripts: true, localResourceRoots: [media] };
    this.dress();
    panel.webview.onDidReceiveMessage((message: ToHost) => void this.handle(message));
    panel.onDidDispose(() => {
      this.panel = null;
    });
    panel.webview.html = page(panel.webview, media, "ui", "Coordinator");
  }

  private async land(): Promise<void> {
    const { project, channel } = this.landing;
    if (!project || !(await this.openProject(project))) return;
    if (channel !== MAIN) this.post({ type: "openChannel", channel });
  }

  /**
   * Claude Code runs the hooks a folder brings, and asks nothing when it's started from here. The
   * editor has vouched for the folder that is open; any other needs the owner's word, once.
   */
  private async trusts(folder: string): Promise<boolean> {
    const open = vscode.workspace.workspaceFolders ?? [];
    const known = this.context.globalState.get<string[]>("trusted") ?? [];
    if ([...open.map((f) => f.uri.fsPath), ...known].some((f) => inside(f, folder))) return true;
    const answer = await vscode.window.showWarningMessage(
      `Do you trust ${folder}?`,
      {
        modal: true,
        detail:
          "Claude Code follows the settings in this folder, and they can run programs. Only go on if you know where it came from.",
      },
      "Trust this folder",
    );
    if (!answer) return false;
    await this.context.globalState.update("trusted", [...known, folder]);
    return true;
  }

  private async openProject(id: string): Promise<boolean> {
    const folder = this.hub.list().find((p) => p.id === id)?.folder;
    if (folder && !(await this.trusts(folder))) {
      this.showHome();
      return false;
    }
    let project: Project | null;
    try {
      project = this.hub.load(id, this.hooks(id));
    } catch (error) {
      this.showHome();
      this.fail(error);
      return false;
    }
    if (!project) {
      const name = this.hub.list().find((p) => p.id === id)?.name ?? "This project";
      this.post({ type: "blocked", name });
      return false;
    }
    if (project !== this.project) this.channel = null;
    this.project = project;
    void this.context.workspaceState.update("project", id);
    this.dress();
    this.sendState();
    this.sendItems(MAIN);
    return true;
  }

  /** the tab carries the project's name and mark */
  private dress(): void {
    if (!this.panel) return;
    const meta = this.project?.meta;
    this.panel.title = meta?.name ?? "Coordinator";
    this.panel.iconPath = meta
      ? markFiles(this.hub.root, meta)
      : vscode.Uri.joinPath(this.context.extensionUri, "media", "icon.svg");
  }

  private hooks(id: string): ProjectHooks {
    const mine = () => this.project?.meta.id === id;
    return {
      changed: () => {
        if (mine()) this.stateTimer ??= setTimeout(() => this.sendState(), 40);
        this.listChanged();
      },
      item: (channel, item) => {
        if (!mine() || (channel !== MAIN && channel !== this.channel)) return;
        this.dirty.set(`${channel}/${item.id}`, { channel, item });
        this.itemTimer ??= setTimeout(() => this.sendDirty(), 40);
      },
      reset: (channel) => {
        if (mine() && (channel === MAIN || channel === this.channel)) this.sendItems(channel);
      },
      notify: (notice) => void this.notify(id, notice),
      models: () => {
        if (mine()) this.sendState();
      },
    };
  }

  private async notify(id: string, notice: Notice): Promise<void> {
    const watching =
      this.panel?.visible && vscode.window.state.focused && this.project?.meta.id === id;
    if (watching) return;
    const text = notice.text.replace(/\s+/g, " ").trim().slice(0, 140);
    const message = {
      post: `${notice.title}: ${text}`,
      "needs-you": `${notice.title} needs your answer`,
      failed: `${notice.title} stopped: ${text || "it failed"}`,
      finished: `${notice.title} finished`,
    }[notice.kind];
    const show =
      notice.kind === "failed"
        ? vscode.window.showWarningMessage
        : vscode.window.showInformationMessage;
    if ((await show(message, "Open")) === "Open") this.show(id, notice.channel);
  }

  private sendState(): void {
    if (this.stateTimer) clearTimeout(this.stateTimer);
    this.stateTimer = null;
    if (this.project)
      this.post({ type: "project", state: this.project.state, models: this.hub.models });
  }

  private sendItems(channel: string): void {
    if (!this.project) return;
    for (const [key, entry] of this.dirty) if (entry.channel === channel) this.dirty.delete(key);
    this.post({
      type: "items",
      channel,
      items: this.project.items(channel),
      seenAt: this.project.seenAt(channel),
    });
  }

  private sendDirty(): void {
    this.itemTimer = null;
    const entries = [...this.dirty.values()];
    this.dirty.clear();
    for (const entry of entries) this.post({ type: "item", ...entry });
  }

  private post(message: ToView): void {
    void this.panel?.webview.postMessage(message);
  }

  private fail(error: unknown): void {
    this.post({ type: "error", text: error instanceof Error ? error.message : String(error) });
  }

  private async handle(message: ToHost): Promise<void> {
    try {
      await this.act(message);
    } catch (error) {
      this.fail(error);
    }
  }

  private async act(m: ToHost): Promise<void> {
    switch (m.type) {
      case "ready":
        this.post({ type: "pet", pet: this.pet.read() });
        if (this.landing.project) return this.land();
        else this.showHome();
        return;
      case "home":
        return this.showHome();
      case "createProject":
        await this.openProject(this.hub.create(m.project));
        return this.listChanged();
      case "openProject":
        await this.openProject(m.id);
        return;
      case "pet":
        return this.pet.choose(m.pet);
      case "pickFolder": {
        const [folder] = (await pick("folder", "Use this folder", false)) ?? [];
        if (folder) this.post({ type: "folder", path: folder });
        return;
      }
      case "archiveProject":
        this.hub.archive(m.id, m.archived);
        this.showHome();
        return this.listChanged();
      case "deleteProject":
        return this.deleteProject(m.id);
      case "openUrl":
        if (/^https?:\/\//.test(m.url)) await vscode.env.openExternal(vscode.Uri.parse(m.url));
        return;
      case "copy":
        await vscode.env.clipboard.writeText(m.text);
        return;
    }
    const project = this.project;
    if (!project) return;
    switch (m.type) {
      case "openChannel":
        this.channel = m.channel;
        if (m.channel) this.sendItems(m.channel);
        return;
      case "seen":
        return project.seen(m.channel);
      case "send":
        return project.send(m.channel, m.text, m.files, m.quote);
      case "stop":
        return project.stop(m.channel);
      case "approve":
        return project.approve(m.channel, m.item, m.decision);
      case "answer":
        return project.answer(m.channel, m.item, m.answers);
      case "startSuggestion":
        return project.startSuggestion(m.item, m.index);
      case "thread":
        return this.threadAction(project, m.id, m.action);
      case "renameThread":
        return project.rename(m.id, m.title);
      case "threadModel":
        return project.setThreadChoice(m.id, m.choice);
      case "settings":
        await project.updateSettings(m.patch);
        return this.dress();
      case "memory":
        return project.setMemory(m.text);
      case "pause":
        return project.pause(m.paused);
      case "restartCoordinator":
        return project.restartCoordinator();
      case "attach": {
        const files = await pick("file", "Attach", true);
        if (files) this.post({ type: "attached", channel: m.channel, files });
        return;
      }
      case "pasteImage": {
        const file = this.hub
          .store(project.meta.id)
          .saveUpload(m.name, Buffer.from(m.data, "base64"));
        return this.post({ type: "attached", channel: m.channel, files: [file] });
      }
      case "addContext":
        for (const target of (await pick(m.kind, "Add to Context", true)) ?? []) {
          // threads can work in an added folder
          if (m.kind === "folder" && !(await this.trusts(target))) continue;
          project.addContext(ownerFile(target, m.kind));
        }
        return;
      case "removeContext":
        return project.removeContext(m.path);
      case "preview":
        // only files already in the project are read for a card
        if (project.meta.files.some((f) => f.path === m.path))
          this.post({ type: "preview", path: m.path, preview: previewFile(m.path) });
        return;
      case "openFile":
        return this.openFile(project, m.path);
    }
  }

  private async openFile(project: Project, target: string): Promise<void> {
    const [, name = target, line] = decodeURI(target).match(/^(.*?)(?:(?::|#L)(\d+).*)?$/) ?? [];
    const thread = project.threads.find((t) => t.id === this.channel);
    const file = path.resolve(thread?.cwd ?? project.meta.folder, name.replace(/^file:\/\/\//, ""));
    // a message can hold any link, and only looking at a network path signs in to its owner
    if (remote(name.replace(/^file:/, ""))) throw new Error("That link leads to another computer.");
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    if (!stat) throw new Error(`${path.basename(file)} isn't there any more.`);
    const uri = vscode.Uri.file(file);
    if (stat.isDirectory()) {
      await vscode.commands.executeCommand("revealFileInOS", uri);
      return;
    }
    const at = Number(line ?? 1) - 1;
    await vscode.commands.executeCommand("vscode.open", uri, {
      preview: true,
      ...(line ? { selection: new vscode.Range(at, 0, at, 0) } : {}),
    });
  }

  private async threadAction(
    project: Project,
    id: string,
    action: Extract<ToHost, { type: "thread" }>["action"],
  ): Promise<void> {
    const thread = project.threads.find((t) => t.id === id);
    if (!thread) return;
    if (action === "resolve") await project.resolve(id);
    if (action === "reopen") project.reopen(id);
    if (action === "retry") project.retry(id);
    if (action === "openFolder")
      await vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(thread.cwd));
    if (action === "openInTerminal") {
      if (thread.status === "working")
        throw new Error("Stop the thread first. Two programs can't write to one session.");
      const { sessionId, cwd, title } = project.release(id);
      if (!sessionId) throw new Error("This thread hasn't started yet.");
      // the Claude Code extension hides sessions it didn't start, so resume it directly
      vscode.window
        .createTerminal({
          name: title,
          cwd,
          shellPath: this.claude(),
          shellArgs: ["--resume", sessionId],
        })
        .show();
    }
    if (action === "delete") {
      const sure = await confirm(
        `Delete “${thread.title}”?`,
        "Its conversation is removed. Files it made stay where they are.",
      );
      if (!sure) return;
      const warning = await project.deleteThread(id);
      if (warning) void vscode.window.showWarningMessage(warning);
    }
  }

  private async deleteProject(id: string): Promise<void> {
    const card = this.hub.list().find((p) => p.id === id);
    if (!card) return;
    const worktrees = this.hub.worktrees(id);
    const sure = await confirm(
      `Delete “${card.name}”?`,
      worktrees.length
        ? `Its conversation and threads are removed, and so are the working copies of ${worktrees.join(", ")}. Anything not committed there is lost. ${card.folder} isn't touched.`
        : `Its conversation and threads are removed. ${card.folder} isn't touched.`,
    );
    if (!sure) return;
    this.hub.delete(id);
    this.showHome();
    this.listChanged();
  }
}

const confirm = async (message: string, detail: string): Promise<boolean> =>
  (await vscode.window.showWarningMessage(message, { modal: true, detail }, "Delete")) === "Delete";

async function pick(
  kind: "file" | "folder",
  openLabel: string,
  many: boolean,
): Promise<string[] | undefined> {
  const chosen = await vscode.window.showOpenDialog({
    canSelectFiles: kind === "file",
    canSelectFolders: kind === "folder",
    canSelectMany: many,
    openLabel,
    defaultUri: vscode.workspace.workspaceFolders?.[0]?.uri,
  });
  return chosen?.map((uri) => uri.fsPath);
}

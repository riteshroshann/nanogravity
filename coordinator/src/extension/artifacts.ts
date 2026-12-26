import fs from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { type Ask, type DeskHost, DIRECT, type News } from "../artifacts/types";
import type { Agents } from "./agents";
import type { MemoryClient } from "./memory";
import { page } from "./page";

type Handler = (...args: unknown[]) => unknown;

/** the panel that shows everything this machine remembers */
export class ArtifactsPanel {
  private panel: vscode.WebviewPanel | null = null;
  private landing: string | null = null;
  private stale = false;

  constructor(
    private context: vscode.ExtensionContext,
    private memory: MemoryClient,
    private agents: Agents,
  ) {
    context.subscriptions.push(
      memory.onChange(() => {
        // a hidden page catches up when it is shown again
        if (this.panel?.visible) this.post({ changed: true });
        else this.stale = true;
      }),
    );
  }

  show(project: string | null = null): void {
    this.landing = project;
    if (this.panel) {
      this.panel.reveal();
      if (project) this.post({ open: project });
      return;
    }
    this.attach(
      vscode.window.createWebviewPanel("artifacts", "Artifacts", vscode.ViewColumn.Active, {
        enableScripts: true,
        retainContextWhenHidden: true,
      }),
    );
  }

  attach(panel: vscode.WebviewPanel): void {
    this.panel = panel;
    const dist = vscode.Uri.joinPath(this.context.extensionUri, "dist");
    panel.webview.options = { enableScripts: true, localResourceRoots: [dist] };
    panel.iconPath = vscode.Uri.joinPath(this.context.extensionUri, "media", "artifacts.svg");
    panel.webview.onDidReceiveMessage((ask: Ask) => void this.answer(ask));
    panel.onDidChangeViewState(() => {
      if (!panel.visible || !this.stale) return;
      this.stale = false;
      this.post({ changed: true });
    });
    panel.onDidDispose(() => {
      this.panel = null;
    });
    panel.webview.html = page(panel.webview, dist, "artifacts", "Artifacts");
  }

  private post(message: News): void {
    void this.panel?.webview.postMessage(message);
  }

  private async answer({ id, method, args }: Ask): Promise<void> {
    try {
      const own = (this.desk as unknown as Record<string, Handler | undefined>)[method];
      if (!own && !(DIRECT as readonly string[]).includes(method))
        throw new Error(`Artifacts can't ${method}.`);
      const result = own ? await own(...args) : await this.memory.call(method, args);
      this.post({ id, result });
    } catch (error) {
      this.post({ id, error: error instanceof Error ? error.message : String(error) });
    }
  }

  private desk: DeskHost = {
    landing: () => {
      const project = this.landing;
      this.landing = null;
      return { project, connected: this.agents.connected };
    },

    openFile: async (file: string) => {
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      if (!stat) throw new Error(`${path.basename(file)} isn't there any more.`);
      const uri = vscode.Uri.file(file);
      await vscode.commands.executeCommand(
        stat.isDirectory() ? "revealFileInOS" : "vscode.open",
        uri,
      );
    },

    openUrl: async (url: string) => {
      if (/^https?:\/\//.test(url)) await vscode.env.openExternal(vscode.Uri.parse(url));
    },

    copy: async (text: string) => vscode.env.clipboard.writeText(text),

    continueFrom: async (event: string) => {
      const { prompt } = await this.memory.ask.pack(event);
      await openClaude(undefined, prompt);
    },

    copyContext: async (event: string) => {
      const { prompt } = await this.memory.ask.pack(event);
      await vscode.env.clipboard.writeText(prompt.trim());
    },

    openSession: (session: string) => openClaude(session),

    compareFile: async (file: string, id: string) => {
      const version = await this.memory.ask.version(id);
      const old = await vscode.workspace.openTextDocument({
        content: version?.content ?? "",
        language: (await vscode.workspace.openTextDocument(file)).languageId,
      });
      await vscode.commands.executeCommand(
        "vscode.diff",
        old.uri,
        vscode.Uri.file(file),
        `${path.basename(file)}: earlier and now`,
      );
    },

    restoreFile: async (file: string, id: string) => {
      const version = await this.memory.ask.version(id);
      if (!version?.content) throw new Error("This version's contents weren't kept.");
      const name = path.basename(file);
      const sure = await confirm(
        `Put back this version of ${name}?`,
        "The file is replaced. How it is now is kept as a version first, and Undo works too.",
        "Put back",
      );
      if (!sure) return false;
      await this.memory.ask.keep(file);
      const document = await vscode.workspace.openTextDocument(file);
      const edit = new vscode.WorkspaceEdit();
      const end = document.lineAt(document.lineCount - 1).rangeIncludingLineBreak.end;
      edit.replace(document.uri, new vscode.Range(new vscode.Position(0, 0), end), version.content);
      if (!(await vscode.workspace.applyEdit(edit))) throw new Error(`${name} can't be changed.`);
      await document.save();
      await vscode.window.showTextDocument(document, vscode.ViewColumn.Beside);
      return true;
    },

    forget: async (project: string) => {
      const name = await this.nameOf(project);
      const sure = await confirm(
        `Forget everything about ${name}?`,
        "Its conversations, versions and notes are deleted from Artifacts. The project's own files and your Claude history aren't touched.",
        "Forget",
      );
      if (sure) await this.memory.ask.forget(project);
      return sure;
    },

    merge: async (from: string, into: string) => {
      const [name, target] = await Promise.all([this.nameOf(from), this.nameOf(into)]);
      const sure = await confirm(
        `Join ${name} into ${target}?`,
        `Everything in ${name} is shown under ${target} from now on. This can't be undone.`,
        "Join",
      );
      if (sure) await this.memory.ask.merge(from, into);
      return sure;
    },

    exportProject: async (project: string) => {
      const folder = await pickFolder("Export here");
      if (!folder) return null;
      const target = await this.memory.ask.exportProject(project, folder);
      await vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(target));
      return target;
    },

    importFolder: async () => {
      const folder = await pickFolder("Import this folder");
      return folder ? this.memory.ask.importFolder(folder) : null;
    },

    connect: async () => {
      if (this.agents.connected) {
        await this.agents.disconnect();
        return false;
      }
      const sure = await confirm(
        "Let your agents read this memory?",
        "This adds a local server called artifacts to Claude Code's user settings and to Antigravity's agent. They can then look things up and save notes, and what they look up goes to their model like the rest of a chat. New chats pick it up.",
        "Connect",
      );
      if (sure) await this.agents.connect();
      return sure;
    },
  };

  private async nameOf(project: string): Promise<string> {
    const { projects } = await this.memory.ask.overview();
    return projects.find((p) => p.id === project)?.name ?? "this project";
  }
}

async function openClaude(session?: string, prompt?: string): Promise<void> {
  try {
    await vscode.commands.executeCommand("claude-vscode.editor.open", session, prompt);
  } catch {
    if (prompt) await vscode.env.clipboard.writeText(prompt);
    throw new Error(
      prompt
        ? "The Claude Code extension didn't open, so the context is on your clipboard instead."
        : "The Claude Code extension didn't open.",
    );
  }
}

const confirm = async (message: string, detail: string, action: string): Promise<boolean> =>
  (await vscode.window.showWarningMessage(message, { modal: true, detail }, action)) === action;

async function pickFolder(openLabel: string): Promise<string | undefined> {
  const [chosen] =
    (await vscode.window.showOpenDialog({
      canSelectFiles: false,
      canSelectFolders: true,
      openLabel,
    })) ?? [];
  return chosen?.fsPath;
}

/** the projects in the sidebar, newest first */
export class MemoryTree implements vscode.TreeDataProvider<vscode.TreeItem> {
  private emitter = new vscode.EventEmitter<undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  private timer: NodeJS.Timeout | null = null;

  constructor(private memory: MemoryClient) {
    memory.onChange(() => {
      this.timer ??= setTimeout(() => {
        this.timer = null;
        this.emitter.fire(undefined);
      }, 5000);
    });
  }

  getTreeItem(item: vscode.TreeItem): vscode.TreeItem {
    return item;
  }

  async getChildren(parent?: vscode.TreeItem): Promise<vscode.TreeItem[]> {
    if (parent) return [];
    const { projects, here } = await this.memory.ask.overview();
    return projects.slice(0, 40).map((p) => {
      const item = new vscode.TreeItem(p.name);
      item.id = p.id;
      item.description = p.id === here ? "open here" : "";
      item.tooltip = p.folder;
      item.command = { command: "artifacts.open", title: "Open", arguments: [p.id] };
      return item;
    });
  }
}

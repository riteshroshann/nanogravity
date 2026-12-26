import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as vscode from "vscode";
import type { DeskHost } from "../artifacts/types";
import { remote } from "../artifacts/vault";
import { fileName, printed, sheet, toPdf, WORD } from "../engine/paper";
import type { Item } from "../tracker/types";
import type { Agents } from "./agents";
import type { MemoryClient } from "./memory";

/** what only the editor can do, for every page */
export class Desk {
  constructor(
    private memory: MemoryClient,
    private agents: Agents,
    private dist: string,
    private openPage: (page: "artifacts" | "tracker", id: string) => void,
  ) {}

  readonly host: DeskHost = {
    connected: () => this.agents.connected,

    openFile: async (file: string) => {
      if (remote(file))
        throw new Error("That link leads to another computer, so it wasn't opened.");
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      if (!stat) throw new Error(`${path.basename(file)} isn't there any more.`);
      const uri = vscode.Uri.file(file);
      await vscode.commands.executeCommand(
        stat.isDirectory() ? "revealFileInOS" : "vscode.open",
        uri,
      );
    },

    openLinked: async (project: string, relative: string) => {
      const file = await this.memory.ask.locate(project, relative);
      if (!file) throw new Error("That link doesn't lead to a file in this project.");
      await this.host.openFile(file);
    },

    openUrl: async (url: string) => {
      if (/^https?:\/\//.test(url)) await vscode.env.openExternal(vscode.Uri.parse(url));
    },

    copy: async (text: string) => vscode.env.clipboard.writeText(text),

    saveImage: async (kind, base64) => {
      if (kind !== "png" && kind !== "svg") throw new Error("That isn't a picture.");
      const folder = vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(os.homedir());
      const target = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.joinPath(folder, `whiteboard.${kind}`),
        filters: { Pictures: [kind] },
      });
      if (target) await vscode.workspace.fs.writeFile(target, Buffer.from(base64, "base64"));
    },

    saveDocument: async (kind, title, html) => {
      if (kind !== "pdf" && kind !== "doc") throw new Error("That can't be saved as this.");
      const downloads = path.join(os.homedir(), "Downloads");
      const target = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(
          path.join(
            fs.existsSync(downloads) ? downloads : os.homedir(),
            `${fileName(title)}.${kind}`,
          ),
        ),
        filters: kind === "pdf" ? { PDF: ["pdf"] } : { Word: ["doc"] },
      });
      if (!target) return false;
      // a page brings its own styles
      const css = kind === "doc" ? WORD : printed(this.dist);
      const page = sheet(title, html, /\.html?$/i.test(title) ? "" : css);
      if (kind === "pdf")
        await vscode.window.withProgress(
          { location: vscode.ProgressLocation.Notification, title: "Making the PDF" },
          () => toPdf(page, target.fsPath),
        );
      // Word reads a web page as a document of its own
      else fs.writeFileSync(target.fsPath, `\uFEFF${page}`);
      await vscode.commands.executeCommand("revealFileInOS", target);
      return true;
    },

    continueFrom: async (event: string) => {
      const { prompt } = await this.memory.ask.pack(event);
      await openClaude(undefined, prompt);
    },

    copyContext: async (event: string) => {
      const { prompt } = await this.memory.ask.pack(event);
      await vscode.env.clipboard.writeText(prompt.trim());
    },

    openSession: (session: string) => openClaude(session),

    startWork: async (project, id, how) => {
      const { items } = await this.memory.ask.work(project);
      const item = items.find((i) => i.id === id);
      if (!item) throw new Error("That item isn't here any more.");
      if (!this.agents.connected && !(await this.host.connect())) return;
      await openClaude(undefined, how === "do" ? doIt(item) : splitIt(item));
    },

    openIn: (page, id) => this.openPage(page, id),

    compareFile: async (id: string) => {
      const { version, file } = await this.versionOf(id);
      const old = await vscode.workspace.openTextDocument({
        content: version.content,
        language: (await vscode.workspace.openTextDocument(file)).languageId,
      });
      await vscode.commands.executeCommand(
        "vscode.diff",
        old.uri,
        vscode.Uri.file(file),
        `${path.basename(file)}: earlier and now`,
      );
    },

    restoreFile: async (id: string) => {
      const { version, file } = await this.versionOf(id);
      if (!version.content) throw new Error("This version's contents weren't kept.");
      const name = path.basename(file);
      const sure = await confirm(
        `Put back this version of ${vscode.workspace.asRelativePath(file)}?`,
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
        "Its conversations, versions, notes, tracker and whiteboard are deleted. The project's own files and your Claude history aren't touched.",
        "Forget",
      );
      if (sure) await this.memory.ask.forget(project);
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
        "Let your agents use this memory and the tracker?",
        "This adds a local server called snow to Claude Code's user settings. Its chats can then look things up, save notes, keep the tracker and draw on the whiteboard, only in the project they run in. What they look up goes to their model like the rest of a chat. New chats pick it up.",
        "Connect",
      );
      if (sure) await this.agents.connect();
      return sure;
    },
  };

  /** which file it is comes from the memory, never from the page */
  private async versionOf(id: string) {
    const version = await this.memory.ask.version(id);
    if (!version?.file) throw new Error("That file isn't in this project any more.");
    return { version, file: version.file };
  }

  private async nameOf(project: string): Promise<string> {
    const { projects } = await this.memory.ask.overview();
    return projects.find((p) => p.id === project)?.name ?? "this project";
  }
}

// only the key: a title may be an agent's words, and these prompts are the owner's

const doIt = (item: Item): string =>
  `Work on ${item.key} from this project's tracker. Read all of it with the snow tool task, then set it to doing. While you work, comment on what you find and decide. ${
    item.gate
      ? "It needs my approval, so when it is finished and checked, leave it in review and tell me what to look at."
      : "When it is finished and checked, set it to done."
  }`;

const splitIt = (item: Item): string =>
  `Split up ${item.key} from this project's tracker. Read it with the snow tool task and look at the code it touches. Then add its parts with save_tasks: each small enough to check by itself, with this item as the parent, what has to come first in blockedBy, and how to tell that it is done in the body. Don't start on any of them.`;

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

/** the open project in the sidebar */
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
    return projects.flatMap((p) => {
      if (p.id !== here) return [];
      const item = new vscode.TreeItem(p.name);
      item.id = p.id;
      item.tooltip = p.folder;
      item.command = { command: "snow.open", title: "Open" };
      return item;
    });
  }
}

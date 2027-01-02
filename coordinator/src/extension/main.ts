import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as vscode from "vscode";
import { Hub } from "../engine/hub";
import { claudeSessions } from "../engine/session";
import type { Pet } from "../shared/types";
import { Agents } from "./agents";
import { Desk, MemoryTree } from "./artifacts";
import { download } from "./download";
import { MemoryClient } from "./memory";
import { Menu } from "./menu";
import { openGraph } from "./obsidian";
import { Panel } from "./panel";
import { Papers } from "./papers";
import { PetChoice } from "./pet";
import { Pictures } from "./picture";
import { ProjectTree } from "./projects";
import { CoordinatorPanel } from "./view";

/** the user's own Claude Code, so its login, version and settings all carry over */
function findClaude(): string {
  const name = process.platform === "win32" ? "claude.exe" : "claude";
  const extension = vscode.extensions.getExtension("anthropic.claude-code");
  const candidates = [
    vscode.workspace.getConfiguration("coordinator").get<string>("claudePath") ?? "",
    extension ? path.join(extension.extensionPath, "resources", "native-binary", name) : "",
    path.join(os.homedir(), ".local", "bin", name),
  ];
  const found = candidates.find((file) => file && fs.existsSync(file));
  if (found) return found;
  throw new Error("Claude Code isn't installed. Install its extension, sign in, and try again.");
}

let hub: Hub | null = null;
let memory: MemoryClient | null = null;

export function activate(context: vscode.ExtensionContext): void {
  const root = process.env.COORDINATOR_HOME ?? path.join(os.homedir(), ".coordinator");
  const dist = path.join(context.extensionPath, "dist");
  const papers = [
    { name: "pdf", title: "PDF", begins: "%PDF-" },
    { name: "word", title: "Word", begins: "PK" },
    { name: "excel", title: "Excel", begins: "PK" },
    { name: "text", title: "Page", begins: "", prose: true },
  ].map((kind) => new Papers(vscode.Uri.file(dist), kind));
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(Pictures.id, new Pictures(vscode.Uri.file(dist))),
    ...papers.map((kind) => kind.register()),
    vscode.commands.registerCommand("nanogravity.page", (uri?: vscode.Uri) => {
      const at = uri ?? vscode.window.activeTextEditor?.document.uri;
      return at && vscode.commands.executeCommand("vscode.openWith", at, "coordinator.text");
    }),
    vscode.commands.registerCommand("nanogravity.download", async (given?: unknown) => {
      const tab = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      const uri =
        given instanceof vscode.Uri
          ? given
          : tab instanceof vscode.TabInputCustom
            ? tab.uri
            : undefined;
      try {
        for (const kind of papers) if (await kind.download(uri)) return;
        if (!uri) throw new Error("Open a picture or a document first.");
        const bytes = async () => vscode.workspace.fs.readFile(uri);
        await download({ uri, bytes }, dist);
      } catch (error) {
        void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
      }
    }),
  );
  context.subscriptions.push(new Menu(context, findClaude));
  remember(context, dist);
  hub = new Hub(root, claudeSessions(findClaude), (folder, task) =>
    memory ? memory.ask.recall(folder, task) : Promise.resolve(""),
  );
  const tree = new ProjectTree(hub);
  const pet = new PetChoice(root, path.join(dist, "pets"));
  const panel = new CoordinatorPanel(context, hub, tree.refresh, findClaude, pet);
  const view = vscode.window.createTreeView("coordinator.projects", { treeDataProvider: tree });
  tree.view = view;
  tree.count();

  context.subscriptions.push(
    pet,
    vscode.commands.registerCommand("coordinator.pet", (choice?: Partial<Pet>) =>
      choice ? pet.choose(choice) : pet.ask(),
    ),
    vscode.commands.registerCommand("obsidian.openGraph", () =>
      openGraph(path.join(context.extensionPath, "media", "vanta")).catch((error: Error) =>
        vscode.window.showErrorMessage(error.message),
      ),
    ),
    view,
    tree.status,
    vscode.commands.registerCommand("coordinator.open", (id?: unknown) =>
      panel.show(typeof id === "string" ? id : null),
    ),
    vscode.commands.registerCommand("coordinator.projects", () => {
      panel.show();
      panel.showHome();
    }),
    vscode.window.registerWebviewPanelSerializer("coordinator", {
      async deserializeWebviewPanel(restored, state: { project?: string | null } | undefined) {
        panel.restore(restored, state?.project ?? null);
      },
    }),
  );
}

/** starts keeping everything, in the background, for every project opened here */
function remember(context: vscode.ExtensionContext, dist: string): void {
  const root = process.env.ARTIFACTS_HOME ?? path.join(os.homedir(), ".artifacts");
  const folders = () =>
    (vscode.workspace.workspaceFolders ?? [])
      .filter((f) => f.uri.scheme === "file")
      .map((f) => f.uri.fsPath);
  const client = new MemoryClient(root, dist, folders);
  memory = client;
  const { host } = new Desk(
    client,
    new Agents(root, dist, findClaude),
    dist,
    (page, id) => void (page === "tracker" ? tracker : artifacts).show(id),
  );
  const artifacts = new Panel(context, client, host, { name: "artifacts", title: "Snow" });
  const tracker = new Panel(context, client, host, {
    name: "tracker",
    title: "Tracker",
    apart: true,
  });
  const whiteboard = new Panel(context, client, host, {
    name: "whiteboard",
    title: "Whiteboard",
    apart: true,
  });
  const view = vscode.window.createTreeView("artifacts.projects", {
    treeDataProvider: new MemoryTree(client),
  });
  context.subscriptions.push(
    client,
    view,
    // its icon in the top bar leads straight to it
    view.onDidChangeVisibility(({ visible }) => visible && artifacts.show()),
    vscode.workspace.onDidChangeWorkspaceFolders(() => void client.ask.folders(folders())),
    vscode.commands.registerCommand("snow.open", () => artifacts.show()),
    vscode.commands.registerCommand("tracker.open", () => tracker.show()),
    vscode.commands.registerCommand("whiteboard.open", () => whiteboard.show()),
  );
}

export function deactivate(): void {
  hub?.dispose();
}

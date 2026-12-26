import * as vscode from "vscode";
import { type Ask, type DeskHost, DIRECT, type News } from "../artifacts/types";
import type { MemoryClient } from "./memory";
import { page } from "./page";

type Handler = (...args: unknown[]) => unknown;

interface Look {
  /** its view type, script and icon all go by this name */
  name: "artifacts" | "tracker" | "whiteboard";
  title: string;
  /** opens in a window of its own */
  apart?: boolean;
}

/** one page about the open project; there is never more than one of each */
export class Panel {
  private panel: vscode.WebviewPanel | null = null;
  private stale = false;
  private wanted: string | null = null;

  constructor(
    private context: vscode.ExtensionContext,
    private memory: MemoryClient,
    private desk: DeskHost,
    private look: Look,
  ) {
    context.subscriptions.push(
      memory.onChange(() => {
        // a hidden page catches up when it is shown again
        if (this.panel?.visible) this.post({ changed: true });
        else this.stale = true;
      }),
      vscode.window.registerWebviewPanelSerializer(look.name, {
        deserializeWebviewPanel: async (restored) => this.attach(restored),
      }),
    );
  }

  /** shows it, on one thing if asked */
  async show(id?: string): Promise<void> {
    if (id) this.wanted = id;
    if (this.panel) {
      this.panel.reveal();
      this.lead();
      return;
    }
    const { name, title, apart } = this.look;
    const project = vscode.workspace.workspaceFolders?.[0]?.name;
    this.attach(
      vscode.window.createWebviewPanel(
        name,
        apart && project ? `${title}, ${project}` : title,
        vscode.ViewColumn.Active,
        { enableScripts: true, retainContextWhenHidden: true },
      ),
    );
    // it stays a tab where the editor can't do this
    if (apart)
      await vscode.commands
        .executeCommand("workbench.action.moveEditorToNewWindow")
        .then(undefined, () => {});
  }

  private attach(panel: vscode.WebviewPanel): void {
    const { name, title } = this.look;
    this.panel = panel;
    const dist = vscode.Uri.joinPath(this.context.extensionUri, "dist");
    panel.webview.options = { enableScripts: true, localResourceRoots: [dist] };
    panel.iconPath = vscode.Uri.joinPath(this.context.extensionUri, "media", `${name}.svg`);
    panel.webview.onDidReceiveMessage((ask: Ask) => void this.answer(ask));
    panel.onDidChangeViewState(() => {
      if (!panel.visible || !this.stale) return;
      this.stale = false;
      this.post({ changed: true });
    });
    panel.onDidDispose(() => {
      this.panel = null;
    });
    panel.webview.html = page(panel.webview, dist, name, title);
  }

  private post(message: News): void {
    void this.panel?.webview.postMessage(message);
  }

  /** a page that is only now starting asks for this itself */
  private lead(): void {
    if (this.wanted) this.post({ open: this.wanted });
    this.wanted = null;
  }

  private async answer({ id, method, args }: Ask): Promise<void> {
    try {
      if (method === "connected") this.lead();
      const own = Object.hasOwn(this.desk, method)
        ? (this.desk as unknown as Record<string, Handler>)[method]
        : undefined;
      if (!own && !(DIRECT as readonly string[]).includes(method))
        throw new Error(`${this.look.title} can't ${method}.`);
      const result = own ? await own(...args) : await this.memory.call(method, args);
      this.post({ id, result });
    } catch (error) {
      this.post({ id, error: error instanceof Error ? error.message : String(error) });
    }
  }
}

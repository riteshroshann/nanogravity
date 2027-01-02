import * as vscode from "vscode";
import { picturePage } from "./page";

const CHANGED = 120;

/** opens pictures in a pane you can move around in, in place of the editor's own viewer */
export class Pictures implements vscode.CustomReadonlyEditorProvider {
  static readonly id = "coordinator.picture";

  constructor(private dist: vscode.Uri) {}

  openCustomDocument(uri: vscode.Uri): vscode.CustomDocument {
    return { uri, dispose() {} };
  }

  async resolveCustomEditor(
    { uri }: vscode.CustomDocument,
    panel: vscode.WebviewPanel,
  ): Promise<void> {
    const { webview } = panel;
    const folder = vscode.Uri.joinPath(uri, "..");
    webview.options = { enableScripts: true, localResourceRoots: [this.dist, folder] };
    webview.onDidReceiveMessage((message: unknown) => {
      if ((message as { type?: unknown } | null)?.type === "text")
        void vscode.commands.executeCommand("vscode.openWith", uri, "default", panel.viewColumn);
    });
    this.follow(uri, folder, panel);
    webview.html = picturePage(webview, this.dist, await source(webview, uri), {
      drawing: /\.svg$/i.test(uri.path),
      past: uri.scheme === "git",
    });
  }

  /** a picture made again by a script or an agent shows its new self */
  private follow(uri: vscode.Uri, folder: vscode.Uri, panel: vscode.WebviewPanel): void {
    if (uri.scheme !== "file") return;
    const name = uri.path.slice(uri.path.lastIndexOf("/") + 1).replace(/[[\]{}*?]/g, "[$&]");
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(folder, name),
    );
    let soon: ReturnType<typeof setTimeout> | undefined;
    const again = () => {
      clearTimeout(soon);
      soon = setTimeout(async () => {
        const src = await source(panel.webview, uri);
        if (src) void panel.webview.postMessage({ type: "src", src });
      }, CHANGED);
    };
    watcher.onDidChange(again);
    watcher.onDidCreate(again);
    panel.onDidDispose(() => {
      clearTimeout(soon);
      watcher.dispose();
    });
  }
}

/** its address in the page, or nothing when there is no picture, as before it was first committed */
async function source(webview: vscode.Webview, uri: vscode.Uri): Promise<string> {
  const stat = await vscode.workspace.fs.stat(uri).then(
    (found) => found,
    () => null,
  );
  if (!stat?.size) return "";
  const address = webview.asWebviewUri(uri);
  // git keeps which version it is in the query
  return (uri.query ? address : address.with({ query: `v=${stat.mtime}-${stat.size}` })).toString();
}

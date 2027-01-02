import * as vscode from "vscode";
import { follow } from "./follow";
import { picturePage } from "./page";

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
      const type = (message as { type?: unknown } | null)?.type;
      if (type === "download") void vscode.commands.executeCommand("nanogravity.download", uri);
      if (type === "text")
        void vscode.commands.executeCommand("vscode.openWith", uri, "default", panel.viewColumn);
    });
    // a picture made again by a script or an agent shows its new self
    const following = follow(uri, async () => {
      const src = await source(webview, uri);
      if (src) void webview.postMessage({ type: "src", src });
    });
    panel.onDidDispose(() => following.dispose());
    webview.html = picturePage(webview, this.dist, await source(webview, uri), {
      drawing: /\.svg$/i.test(uri.path),
      past: uri.scheme === "git",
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

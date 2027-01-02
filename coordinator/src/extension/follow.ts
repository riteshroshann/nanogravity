import * as vscode from "vscode";

const CHANGED = 120;

/** says when a file on disk is written again, once it has been quiet for a moment */
export function follow(uri: vscode.Uri, changed: () => unknown): vscode.Disposable {
  if (uri.scheme !== "file") return new vscode.Disposable(() => {});
  const name = uri.path.slice(uri.path.lastIndexOf("/") + 1).replace(/[[\]{}*?]/g, "[$&]");
  const watcher = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(vscode.Uri.joinPath(uri, ".."), name),
  );
  let soon: ReturnType<typeof setTimeout> | undefined;
  const again = () => {
    clearTimeout(soon);
    soon = setTimeout(changed, CHANGED);
  };
  watcher.onDidChange(again);
  watcher.onDidCreate(again);
  return new vscode.Disposable(() => {
    clearTimeout(soon);
    watcher.dispose();
  });
}

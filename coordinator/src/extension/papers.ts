import * as vscode from "vscode";
import { download } from "./download";
import { follow } from "./follow";
import { paperPage } from "./page";

/** what the page can say. It shows files from anywhere, so nothing it says is taken on trust */
type Said =
  | { type: "ready" | "changed" | "text" | "download" }
  | { type: "link"; href: string }
  | { type: "secret"; again: boolean }
  | { type: "bytes"; id: number; bytes: Uint8Array }
  | { type: "failed"; id: number; why: string };

export interface Kind {
  name: string;
  title: string;
  /** how every file of this kind begins */
  begins: string;
  /** it can be laid out as a web page, and shows the pictures beside it */
  prose?: boolean;
}

/** one open document. The page holds it while it is edited; this knows what is on disk */
class Paper implements vscode.CustomDocument {
  panel: vscode.WebviewPanel | null = null;
  changed = false;
  /** what the file looked like when it was last read or written here */
  seen = "";
  private asked = new Map<number, [(bytes: Uint8Array) => void, (why: Error) => void]>();
  private last = 0;

  constructor(
    readonly uri: vscode.Uri,
    private from: vscode.Uri,
  ) {}

  get readonly(): boolean {
    return vscode.workspace.fs.isWritableFileSystem(this.uri.scheme) !== true;
  }

  async read(): Promise<Uint8Array> {
    this.seen = await stamp(this.uri);
    // what comes back is Node's own kind of array, which doesn't survive the way to the page
    return new Uint8Array(await vscode.workspace.fs.readFile(this.from));
  }

  /** from now on what is on disk counts, not what was kept from a window that closed */
  forget(): void {
    this.from = this.uri;
    this.changed = false;
  }

  /** the document as it is in the page now */
  bytes(stop: vscode.CancellationToken | null, quiet: boolean): Promise<Uint8Array> {
    return this.ask({ type: "save", quiet }, stop);
  }
  async print(kind: "pdf" | "doc"): Promise<string> {
    return new TextDecoder().decode(await this.ask({ type: "print", kind }, null));
  }

  private ask(what: object, stop: vscode.CancellationToken | null): Promise<Uint8Array> {
    const { panel } = this;
    if (!panel) return Promise.reject(new Error("The document isn't open any more."));
    const id = ++this.last;
    return new Promise<Uint8Array>((done, fail) => {
      this.asked.set(id, [done, fail]);
      stop?.onCancellationRequested(() => this.answer(id, new Error("Stopped.")));
      void panel.webview.postMessage({ ...what, id });
    });
  }

  answer(id: number, result: Uint8Array | Error): void {
    const waiting = this.asked.get(id);
    this.asked.delete(id);
    if (result instanceof Error) waiting?.[1](result);
    else waiting?.[0](result);
  }

  dispose(): void {
    for (const id of [...this.asked.keys()]) this.answer(id, new Error("The document was closed."));
  }
}

/** opens one kind of document in a pane, where it can be changed and saved like any other file */
export class Papers implements vscode.CustomEditorProvider<Paper> {
  private changes = new vscode.EventEmitter<vscode.CustomDocumentContentChangeEvent<Paper>>();
  readonly onDidChangeCustomDocument = this.changes.event;
  private open = new Set<Paper>();

  constructor(
    private dist: vscode.Uri,
    private kind: Kind,
  ) {}

  register(): vscode.Disposable {
    return vscode.window.registerCustomEditorProvider(`coordinator.${this.kind.name}`, this, {
      // what was changed lives in the page, so the page stays when its tab is hidden
      webviewOptions: { retainContextWhenHidden: true, enableFindWidget: false },
    });
  }

  openCustomDocument(uri: vscode.Uri, { backupId }: vscode.CustomDocumentOpenContext): Paper {
    return new Paper(uri, backupId ? vscode.Uri.parse(backupId) : uri);
  }

  resolveCustomEditor(paper: Paper, panel: vscode.WebviewPanel): void {
    const { webview } = panel;
    paper.panel = panel;
    this.open.add(paper);
    const beside = this.kind.prose
      ? [
          vscode.Uri.joinPath(paper.uri, ".."),
          ...(vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri),
        ]
      : [];
    webview.options = { enableScripts: true, localResourceRoots: [this.dist, ...beside] };
    const following = follow(paper.uri, async () => {
      // an unsaved change is worth more than the newer file; saving asks about it
      if (!paper.changed && (await stamp(paper.uri)) !== paper.seen) await this.send(paper);
    });
    webview.onDidReceiveMessage((said: Said) => void this.hear(paper, said));
    panel.onDidDispose(() => {
      following.dispose();
      paper.panel = null;
      this.open.delete(paper);
    });
    webview.html = paperPage(webview, this.dist, this.kind.name, this.kind.title);
  }

  private async send(paper: Paper): Promise<void> {
    try {
      const bytes = await paper.read();
      const { webview } = paper.panel ?? {};
      const from = this.kind.prose && {
        name: paper.uri.path.split("/").at(-1),
        near: `${webview?.asWebviewUri(vscode.Uri.joinPath(paper.uri, ".."))}/`,
      };
      await webview?.postMessage({ type: "open", bytes, readonly: paper.readonly, from });
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      await paper.panel?.webview.postMessage({ type: "broken", why });
    }
  }

  /** the one that is open, or the one in front when no place is given */
  async download(uri?: vscode.Uri): Promise<boolean> {
    const paper = [...this.open].find((one) =>
      uri ? one.uri.toString() === uri.toString() : one.panel?.active,
    );
    if (!paper) return false;
    await download(
      {
        uri: paper.uri,
        bytes: () => paper.bytes(null, false),
        ...(this.kind.prose ? { page: (kind) => paper.print(kind) } : {}),
      },
      this.dist.fsPath,
    );
    return true;
  }

  private async link(paper: Paper, href: string): Promise<void> {
    if (/^https?:\/\//i.test(href))
      return void (await vscode.env.openExternal(vscode.Uri.parse(href)));
    const [file = ""] = href.split("#");
    if (!file || /^[a-z][a-z\d+.-]*:|^[\\/]/i.test(file)) return;
    const at = vscode.Uri.joinPath(paper.uri, "..", decodeURIComponent(file));
    // only what is in the project: a document may come from anyone
    if (!vscode.workspace.getWorkspaceFolder(at)) return;
    await vscode.commands.executeCommand("vscode.open", at);
  }

  private async hear(paper: Paper, said: Said): Promise<void> {
    switch (said?.type) {
      case "ready":
        return this.send(paper);
      case "changed":
        if (paper.readonly) return;
        paper.changed = true;
        return this.changes.fire({ document: paper });
      case "text":
        return void vscode.commands.executeCommand("vscode.openWith", paper.uri, "default");
      case "download":
        return void vscode.commands.executeCommand("nanogravity.download", paper.uri);
      case "link":
        return this.link(paper, String(said.href));
      case "secret": {
        const secret = await vscode.window.showInputBox({
          password: true,
          ignoreFocusOut: true,
          title: paper.uri.path.split("/").at(-1),
          prompt: said.again ? "That password didn't open it. Try again." : "Its password",
        });
        return void paper.panel?.webview.postMessage({ type: "secret", secret: secret ?? null });
      }
      case "bytes":
        return paper.answer(said.id, new Uint8Array(said.bytes));
      case "failed":
        return paper.answer(said.id, new Error(String(said.why).slice(0, 300)));
    }
  }

  /** never writes something that isn't a document of its kind over one that is */
  private async write(
    paper: Paper,
    to: vscode.Uri,
    stop: vscode.CancellationToken,
    quiet = false,
  ): Promise<void> {
    const bytes = await paper.bytes(stop, quiet);
    const start = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
    if (!start.includes(this.kind.begins))
      throw new Error("What came back isn't a whole document, so nothing was written.");
    if (stop.isCancellationRequested) throw new Error("Stopped.");
    await vscode.workspace.fs.writeFile(to, bytes);
  }

  async saveCustomDocument(paper: Paper, stop: vscode.CancellationToken): Promise<void> {
    const now = await stamp(paper.uri);
    if (now && now !== paper.seen) {
      const over = "Save Over It";
      const answer = await vscode.window.showWarningMessage(
        "Something else changed this file since you opened it.",
        { modal: true, detail: "Saving replaces that version with yours." },
        over,
      );
      if (answer !== over) throw new Error("Not saved. The file has a newer version on disk.");
    }
    await this.write(paper, paper.uri, stop);
    paper.seen = await stamp(paper.uri);
    paper.forget();
    void paper.panel?.webview.postMessage({ type: "saved" });
  }

  saveCustomDocumentAs(paper: Paper, to: vscode.Uri, stop: vscode.CancellationToken) {
    return this.write(paper, to, stop);
  }

  async revertCustomDocument(paper: Paper): Promise<void> {
    paper.forget();
    await this.send(paper);
  }

  async backupCustomDocument(
    paper: Paper,
    { destination }: vscode.CustomDocumentBackupContext,
    stop: vscode.CancellationToken,
  ): Promise<vscode.CustomDocumentBackup> {
    await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(destination, ".."));
    await this.write(paper, destination, stop, true);
    return {
      id: destination.toString(),
      delete: () => void vscode.workspace.fs.delete(destination).then(undefined, () => {}),
    };
  }
}

const stamp = (uri: vscode.Uri): Promise<string> =>
  Promise.resolve(vscode.workspace.fs.stat(uri)).then(
    ({ mtime, size }) => `${mtime}-${size}`,
    () => "",
  );

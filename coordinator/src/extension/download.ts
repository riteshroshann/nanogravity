import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as vscode from "vscode";
import { officePdf, officeThere, printed, sheet, toPdf, WORD } from "../engine/paper";

/** what a download can be made from. The page is asked only for what is chosen */
export interface Source {
  uri: vscode.Uri;
  /** the file as it is now, with what isn't saved yet */
  bytes(): Promise<Uint8Array>;
  /** the document as a web page, when it is one that can be laid out */
  page?(kind: "pdf" | "doc"): Promise<string>;
}

interface Way extends vscode.QuickPickItem {
  ending: string;
  make(target: string): Promise<void>;
}

const TYPES: Record<string, string> = {
  svg: "image/svg+xml",
  jpg: "image/jpeg",
  jpe: "image/jpeg",
};

function ways({ uri, bytes, page }: Source, dist: string): Way[] {
  const name = path.posix.basename(uri.path);
  const own = path.posix.extname(name).slice(1);
  const kind = own.toLowerCase();
  const copy: Way = {
    label: own ? own.toUpperCase() : "A copy",
    description: "the file itself, with your changes",
    ending: own,
    make: async (to) => fs.promises.writeFile(to, await bytes()),
  };
  const pdf = (make: Way["make"]): Way => ({
    label: "PDF",
    description: "to send, print or hand in",
    ending: "pdf",
    make,
  });
  if (page)
    return [
      pdf(async (to) => toPdf(sheet(name, await page("pdf"), printed(dist)), to)),
      {
        label: "Word",
        description: "to go on writing elsewhere",
        ending: "doc",
        // Word reads a web page as a document of its own
        make: async (to) =>
          fs.promises.writeFile(to, `\uFEFF${sheet(name, await page("doc"), WORD)}`),
      },
      copy,
    ];
  if (/^(docx|xls[xm])$/.test(kind))
    return officeThere() ? [pdf(async (to) => officePdf(await bytes(), kind, to)), copy] : [copy];
  if (kind === "pdf") return [copy];
  return [
    copy,
    pdf(async (to) => {
      const data = Buffer.from(await bytes()).toString("base64");
      const css =
        "@page{size:A4;margin:12mm}body{margin:0;height:273mm;display:grid;place-items:center}img{max-width:186mm;max-height:272mm}";
      const img = `<img src="data:${TYPES[kind] ?? `image/${kind}`};base64,${data}">`;
      await toPdf(sheet(name, img, css), to);
    }),
  ];
}

export async function download(source: Source, dist: string): Promise<void> {
  const all = ways(source, dist);
  const way =
    all.length > 1
      ? await vscode.window.showQuickPick(all, { placeHolder: "Download as" })
      : all[0];
  if (!way) return;
  const downloads = path.join(os.homedir(), "Downloads");
  const { name } = path.posix.parse(source.uri.path);
  const target = await vscode.window.showSaveDialog({
    title: "Download",
    defaultUri: vscode.Uri.file(
      path.join(
        fs.existsSync(downloads) ? downloads : os.homedir(),
        way.ending ? `${name}.${way.ending}` : name,
      ),
    ),
    filters: way.ending ? { [way.label]: [way.ending] } : {},
  });
  if (!target) return;
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Window, title: `Making ${path.basename(target.fsPath)}` },
    () => way.make(target.fsPath),
  );
  const open = "Open";
  const show = "Show in Folder";
  const then = await vscode.window.showInformationMessage(
    `Downloaded ${path.basename(target.fsPath)}.`,
    open,
    show,
  );
  if (then === open) await vscode.commands.executeCommand("vscode.open", target);
  if (then === show) await vscode.commands.executeCommand("revealFileInOS", target);
}

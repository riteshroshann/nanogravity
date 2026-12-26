import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import * as vscode from "vscode";
import {
  dress,
  frontGraph,
  isShelf,
  plant,
  projectsIn,
  type Registry,
  read,
  register,
  vaultOf,
} from "../engine/obsidian";
import { program } from "../engine/program";

const run = promisify(execFile);
const NAME = "Obsidian.exe";

async function running(): Promise<boolean> {
  const { stdout } = await run(program("tasklist"), ["/FI", `IMAGENAME eq ${NAME}`, "/NH"], {
    windowsHide: true,
  });
  return stdout.includes(NAME);
}

/** asks every window to close, the way its own X does, so it saves first. never forced */
async function quit(): Promise<void> {
  // it complains about the helper processes, which have no window to ask
  await run(program("taskkill"), ["/IM", NAME], { windowsHide: true }).catch(() => {});
  for (let i = 0; i < 40; i++) {
    if (!(await running())) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error("Obsidian didn't close. Close it yourself and press the button again.");
}

async function currentProject(registry: Registry): Promise<string | undefined> {
  const file = vscode.window.activeTextEditor?.document.uri;
  const folders = vscode.workspace.workspaceFolders ?? [];
  const open =
    folders.length > 1
      ? ((file && vscode.workspace.getWorkspaceFolder(file)) ??
        (await vscode.window.showWorkspaceFolderPick()))
      : folders[0];
  if (!open) {
    if (!folders.length) vscode.window.showInformationMessage("Open a project folder first.");
    return;
  }
  if (open.uri.scheme !== "file") throw new Error("This project isn't on this computer.");
  let folder = fs.realpathSync.native(open.uri.fsPath);
  while (vaultOf(folder, registry) === null && isShelf(folder, registry)) {
    const name = await vscode.window.showQuickPick(projectsIn(folder), {
      placeHolder: `${path.basename(folder) || folder} holds many projects. Which one?`,
    });
    if (!name) return;
    folder = path.join(folder, name);
  }
  return folder;
}

const isLight = (): boolean =>
  [vscode.ColorThemeKind.Light, vscode.ColorThemeKind.HighContrastLight].includes(
    vscode.window.activeColorTheme.kind,
  );

/** opens the graph of the open project, and of nothing else */
export async function openGraph(theme: string): Promise<void> {
  if (process.platform !== "win32") throw new Error("This works on Windows only for now.");
  const file = path.join(process.env.APPDATA ?? "", "obsidian", "obsidian.json");
  if (!fs.existsSync(file)) throw new Error("Install Obsidian and open it once first.");
  const registry = read(file);
  const folder = await currentProject(registry);
  if (!folder) return;

  const id = vaultOf(folder, registry);
  const vault = id && registry.vaults?.[id];
  if (vault) {
    dress(vault.path, isLight());
    // an open vault keeps its layout in memory and would write over this
    if (!vault.open || !(await running())) frontGraph(vault.path);
    await vscode.env.openExternal(vscode.Uri.parse(`obsidian://open?vault=${id}`));
    return;
  }

  const busy = await running();
  const answer = await vscode.window.showInformationMessage(
    `Give ${path.basename(folder)} its own Obsidian vault?`,
    {
      modal: true,
      detail: `Its graph, search and links stay inside this project. This adds a .obsidian folder that git ignores, and a first note if there are none.${
        busy ? "\n\nObsidian restarts once and reopens what you had open." : ""
      }`,
    },
    "Create",
  );
  if (answer !== "Create") return;
  await plant(folder, theme);
  dress(folder, isLight());
  frontGraph(folder);
  const before = read(file);
  if (await running()) await quit();
  const added = register(file, folder, before);
  // started plainly it brings back every open vault; started by a link, only the one in the link
  const exe = path.join(process.env.LOCALAPPDATA ?? "", "Programs", "Obsidian", NAME);
  if (fs.existsSync(exe)) spawn(exe, { detached: true, stdio: "ignore" }).unref();
  else await vscode.env.openExternal(vscode.Uri.parse(`obsidian://open?vault=${added}`));
}

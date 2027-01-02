import path from "node:path";
import * as vscode from "vscode";
import { type Chore, chores } from "../engine/chores";
import { type Branch, branchBack, branchOut, repoRoot, worktrees } from "../engine/git";

/** One place for everything, and a key for what is done all day. The idea is Omarchy's: a menu, a
 * list of every key, layouts in one press, and a branch that is a folder. */

interface Item extends vscode.QuickPickItem {
  run?: () => unknown;
}
interface Binding {
  command: string;
  key: string;
  mac?: string;
  args?: unknown;
}

/** what opens in a pane of its own here. The endings match the custom editors in package.json */
const KINDS = {
  picture: {
    name: "picture",
    ends: ["jpg", "jpe", "jpeg", "png", "bmp", "gif", "ico", "webp", "avif", "svg"],
    icon: "file-media",
  },
  pdf: { name: "PDF", ends: ["pdf"], icon: "file-pdf" },
  word: { name: "Word document", ends: ["docx"], icon: "file-text" },
  excel: { name: "spreadsheet", ends: ["xlsx", "xlsm"], icon: "table" },
};
type Kind = keyof typeof KINDS;

const project = (): string => {
  const active = vscode.window.activeTextEditor?.document.uri;
  const folder =
    (active && vscode.workspace.getWorkspaceFolder(active)) ??
    vscode.workspace.workspaceFolders?.[0];
  if (folder?.uri.scheme !== "file") throw new Error("Open a folder first.");
  return folder.uri.fsPath;
};
const go = (command: string, ...args: unknown[]) =>
  vscode.commands.executeCommand(command, ...args);

export class Menu implements vscode.Disposable {
  private last: Chore | null;
  private running: vscode.TaskExecution | null = null;
  private began = 0;
  private lamp = vscode.window.createStatusBarItem(
    "nanogravity.chore",
    vscode.StatusBarAlignment.Left,
    0,
  );
  private held: vscode.Disposable[] = [this.lamp];

  constructor(
    private context: vscode.ExtensionContext,
    private claude: () => string,
  ) {
    this.last = context.workspaceState.get<Chore>("chore") ?? null;
    this.lamp.name = "Last thing run";
    this.lamp.command = "nanogravity.again";
    const commands: Record<string, (args?: { kind?: Kind }) => unknown> = {
      menu: () => this.menu(),
      keys: () => this.keys(),
      run: () => this.run(),
      again: () => (this.last ? this.start(this.last) : this.run()),
      layout: () => this.layout(),
      swarm: () => this.swarm(),
      branch: () => this.branch(),
      branches: () => this.branches(),
      file: (args) => this.file(args?.kind),
    };
    for (const [name, use] of Object.entries(commands))
      this.held.push(
        vscode.commands.registerCommand(`nanogravity.${name}`, async (args) => {
          try {
            await use(args);
          } catch (error) {
            void vscode.window.showErrorMessage(
              error instanceof Error ? error.message : String(error),
            );
          }
        }),
      );
    this.held.push(vscode.tasks.onDidEndTaskProcess((e) => this.ended(e)));
  }

  private bindings(): Binding[] {
    return this.context.extension.packageJSON.contributes.keybindings as Binding[];
  }
  /** the key for a command, as it is written on a keyboard */
  private key(command: string): string {
    const own = this.bindings().find((b) => b.command === command && !/f\d\d/.test(b.key));
    if (!own) return "";
    const key = process.platform === "darwin" ? (own.mac ?? own.key) : own.key;
    return key
      .split("+")
      .map((k) => (k[0] ?? "").toUpperCase() + k.slice(1))
      .join("+");
  }

  private async pick(items: Item[], placeholder: string): Promise<void> {
    const picked = await vscode.window.showQuickPick(items, {
      placeHolder: placeholder,
      matchOnDescription: true,
    });
    await picked?.run?.();
  }

  private async menu(): Promise<void> {
    const line = (label: string): Item => ({ label, kind: vscode.QuickPickItemKind.Separator });
    const own = (icon: string, label: string, command: string): Item => ({
      label: `$(${icon}) ${label}`,
      description: this.key(command),
      run: () => go(command),
    });
    const last: Item[] = this.last
      ? [
          {
            label: `$(debug-restart) ${this.last.name} again`,
            description: [this.key("nanogravity.again"), this.last.where]
              .filter(Boolean)
              .join("  "),
            run: () => this.last && this.start(this.last),
          },
        ]
      : [];
    await this.pick(
      [
        line("do"),
        ...last,
        own("play", "Run something", "nanogravity.run"),
        own("layout", "Arrange the window", "nanogravity.layout"),
        own("hubot", "Several Claudes at once", "nanogravity.swarm"),
        own("source-control", "New branch in its own window", "nanogravity.branch"),
        own("repo-forked", "Branches that are open", "nanogravity.branches"),
        line("go"),
        own("files", "A picture or document", "nanogravity.file"),
        own("type-hierarchy-sub", "Coordinator", "coordinator.open"),
        own("project", "Tracker", "tracker.open"),
        own("edit", "Whiteboard", "whiteboard.open"),
        own("layers", "Snow", "snow.open"),
        own("type-hierarchy", "Graph in Obsidian", "obsidian.openGraph"),
        {
          label: "$(history) Another project",
          description: "",
          run: () => go("workbench.action.openRecent"),
        },
        line("look"),
        own("keyboard", "Every key", "nanogravity.keys"),
        {
          label: "$(color-mode) Light or dark",
          run: () => go("workbench.action.toggleLightDarkThemes"),
        },
        own("smiley", "Companion", "coordinator.pet"),
      ],
      "What now?",
    );
  }

  /** every key this brings, then the editor's own that are worth knowing. Choosing one presses it */
  private async keys(): Promise<void> {
    const titles = new Map(
      (
        this.context.extension.packageJSON.contributes.commands as {
          command: string;
          title: string;
        }[]
      ).map((c) => [c.command, c.title]),
    );
    const own = [...new Set(this.bindings().map((b) => b.command))].flatMap((command): Item[] => {
      const key = this.key(command);
      return key
        ? [{ label: key, description: titles.get(command) ?? command, run: () => go(command) }]
        : [];
    });
    const mod = process.platform === "darwin" ? "Cmd" : "Ctrl";
    const theirs: [key: string, what: string, command: string][] = [
      [`${mod}+P`, "Open a file by name", "workbench.action.quickOpen"],
      [`${mod}+Shift+P`, "Every command", "workbench.action.showCommands"],
      [`${mod}+Shift+F`, "Search every file", "workbench.action.findInFiles"],
      [`${mod}+T`, "Go to a name in the code", "workbench.action.showAllSymbols"],
      [`${mod}+\``, "Terminal", "workbench.action.terminal.toggleTerminal"],
      [`${mod}+B`, "Side bar", "workbench.action.toggleSidebarVisibility"],
      [`${mod}+\\`, "Split the editor", "workbench.action.splitEditor"],
      [`${mod}+K Z`, "Nothing but the editor", "workbench.action.toggleZenMode"],
    ];
    await this.pick(
      [
        ...own,
        { label: "the editor's own", kind: vscode.QuickPickItemKind.Separator },
        ...theirs.map(([label, description, command]) => ({
          label,
          description,
          run: () => go(command),
        })),
      ],
      "Type what you want to do, or a key",
    );
  }

  /** the ones in this project, newest first, or any other on the disk */
  private async file(kind?: Kind): Promise<void> {
    const kinds = kind && KINDS[kind] ? [KINDS[kind]] : Object.values(KINDS);
    const ends = kinds.flatMap((k) => k.ends);
    const name = kinds.length === 1 && kinds[0] ? kinds[0].name : "picture or document";
    const open = `Open ${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}`;
    // SCAN.PDF counts too
    const either = ends.map((e) => e.replace(/[a-z]/g, (c) => `[${c}${c.toUpperCase()}]`));
    const found = await vscode.workspace.findFiles(
      `**/*.{${either.join(",")}}`,
      "**/{node_modules,.git,.venv}/**",
      1000,
    );
    const dated = await Promise.all(
      found.map(async (uri) => ({
        uri,
        when: await vscode.workspace.fs.stat(uri).then(
          (s) => s.mtime,
          () => 0,
        ),
      })),
    );
    const browse = async () => {
      const picked = await vscode.window.showOpenDialog({
        title: open,
        filters: { [name]: ends },
      });
      if (picked?.[0]) await go("vscode.open", picked[0]);
    };
    if (!dated.length) return browse();
    await this.pick(
      [
        ...dated
          .sort((a, b) => b.when - a.when)
          .map(({ uri }): Item => {
            const ending = path.extname(uri.path).slice(1).toLowerCase();
            const icon = kinds.find((k) => k.ends.includes(ending))?.icon ?? "file";
            const folder = path.posix.dirname(vscode.workspace.asRelativePath(uri));
            return {
              label: `$(${icon}) ${path.posix.basename(uri.path)}`,
              description: folder === "." ? "" : folder,
              run: () => go("vscode.open", uri),
            };
          }),
        { label: "", kind: vscode.QuickPickItemKind.Separator },
        { label: "$(folder-opened) Somewhere else", alwaysShow: true, run: browse },
      ],
      open,
    );
  }

  private async run(): Promise<void> {
    const all = await chores(project());
    if (!all.length)
      throw new Error(
        "Nothing to run here. A justfile, package.json, Makefile, Cargo.toml or go.mod is where it looks.",
      );
    const items = all.flatMap((chore, i): Item[] => {
      const first = all[i - 1]?.where !== chore.where && chore.where;
      return [
        ...(first ? [{ label: first, kind: vscode.QuickPickItemKind.Separator }] : []),
        { label: chore.name, description: chore.about, run: () => this.start(chore) },
      ];
    });
    await this.pick(items, `Run. ${this.key("nanogravity.again")} does the same one again`);
  }

  private async start(chore: Chore): Promise<void> {
    this.last = chore;
    await this.context.workspaceState.update("chore", chore);
    this.running?.terminate();
    await vscode.workspace.saveAll(false);
    const task = new vscode.Task(
      { type: "nanogravity", name: chore.name, where: chore.where },
      vscode.TaskScope.Workspace,
      chore.where ? `${chore.name} in ${chore.where}` : chore.name,
      chore.command,
      new vscode.ShellExecution(chore.command, chore.args, { cwd: chore.cwd }),
    );
    task.presentationOptions = {
      reveal: vscode.TaskRevealKind.Always,
      panel: vscode.TaskPanelKind.Dedicated,
      focus: false,
      clear: true,
      showReuseMessage: false,
    };
    this.began = Date.now();
    this.show("sync~spin", `${chore.name} is running. Click to start it over`);
    this.running = await vscode.tasks.executeTask(task);
  }

  private ended({ execution, exitCode }: vscode.TaskProcessEndEvent): void {
    if (execution !== this.running || !this.last) return;
    this.running = null;
    const { name } = this.last;
    const took = (Date.now() - this.began) / 1000;
    const time =
      took < 60
        ? `${took.toFixed(took < 10 ? 1 : 0)} s`
        : `${Math.floor(took / 60)} min ${Math.round(took % 60)} s`;
    if (exitCode === undefined)
      this.show("debug-stop", `${name} was stopped. Click to run it again`);
    else if (exitCode === 0)
      this.show("check", `${name} finished in ${time}. Click to run it again`, time);
    else this.show("error", `${name} failed after ${time}. Click to run it again`, time);
  }
  private show(icon: string, tip: string, time = ""): void {
    this.lamp.text = `$(${icon}) ${this.last?.name ?? ""}${time ? ` ${time}` : ""}`;
    this.lamp.tooltip = tip;
    this.lamp.show();
  }

  private talk(cwd: string, column: vscode.ViewColumn, ask = "", name = "Claude"): vscode.Terminal {
    return vscode.window.createTerminal({
      name,
      cwd,
      iconPath: new vscode.ThemeIcon("hubot"),
      shellPath: this.claude(),
      // what is asked is never read as an option
      shellArgs: ask ? ["--", ask] : [],
      location: { viewColumn: column, preserveFocus: true },
    });
  }

  private async layout(): Promise<void> {
    const cwd = project();
    const side = { orientation: 0, groups: [{ size: 0.66 }, { size: 0.34 }] };
    const square = {
      orientation: 0,
      groups: [
        { groups: [{}, {}], size: 0.5 },
        { groups: [{}, {}], size: 0.5 },
      ],
    };
    await this.pick(
      [
        {
          label: "$(layout-sidebar-right) Code",
          description: "the editor, Claude beside it, a terminal below",
          run: async () => {
            await go("vscode.setEditorLayout", side);
            this.talk(cwd, vscode.ViewColumn.Two);
            const below =
              vscode.window.terminals.find(
                (t) => !("shellPath" in t.creationOptions && t.creationOptions.shellPath),
              ) ?? vscode.window.createTerminal({ cwd });
            below.show(true);
            await go("workbench.action.focusFirstEditorGroup");
          },
        },
        {
          label: "$(editor-layout) Square",
          description: "the editor, what has changed, a terminal and Claude",
          run: async () => {
            await go("vscode.setEditorLayout", square);
            vscode.window.createTerminal({
              cwd,
              location: { viewColumn: vscode.ViewColumn.Two, preserveFocus: true },
            });
            this.talk(cwd, vscode.ViewColumn.Four);
            if (await repoRoot(cwd)) {
              await go("workbench.action.focusThirdEditorGroup");
              await go("git.viewChanges");
            }
            await go("workbench.action.focusFirstEditorGroup");
          },
        },
        {
          label: "$(screen-full) Quiet",
          description: "nothing but what you are writing. Esc Esc comes back",
          run: () => go("workbench.action.toggleZenMode"),
        },
        {
          label: "$(close-all) One",
          description: "everything back into one editor",
          run: () => go("workbench.action.editorLayoutSingle"),
        },
      ],
      "Arrange the window",
    );
  }

  /** several at once on the same thing. Apart, they can't undo each other's work */
  private async swarm(): Promise<void> {
    const cwd = project();
    const repo = await repoRoot(cwd);
    const rows = (apart: boolean): Item[] =>
      [2, 3, 4].map((n) => ({
        label: `$(${apart ? "repo-forked" : "folder"}) ${n} Claudes`,
        description: apart
          ? "each on a branch of its own, from the last commit"
          : "all in this folder",
        run: () => this.send(cwd, n, apart),
      }));
    await this.pick([...(repo ? rows(true) : []), ...rows(false)], "How many, and where?");
  }
  private async send(cwd: string, count: number, apart: boolean): Promise<void> {
    const ask = await vscode.window.showInputBox({
      title: `Ask all ${count} the same`,
      prompt: "Leave it empty to talk to each one yourself",
      ignoreFocusOut: true,
    });
    if (ask === undefined) return;
    const folders = Array.from({ length: count }, () => cwd);
    if (apart) {
      const day = new Date().toISOString().slice(5, 16).replace(/\D/g, "");
      for (let i = 0; i < count; i++) folders[i] = await branchOut(cwd, `swarm/${day}-${i + 1}`);
    }
    const pair = { groups: [{}, {}], size: 0.5 };
    await go("vscode.setEditorLayout", {
      orientation: 0,
      groups:
        count === 4 ? [pair, pair] : Array.from({ length: count }, () => ({ size: 1 / count })),
    });
    folders.forEach((folder, i) => {
      this.talk(
        folder,
        i + 1,
        ask.trim(),
        apart ? `Claude ${i + 1}, ${path.basename(folder)}` : `Claude ${i + 1}`,
      );
    });
  }

  private async branch(): Promise<void> {
    const cwd = project();
    const name = await vscode.window.showInputBox({
      title: "New branch in its own window",
      prompt: "It starts from the last commit, in a folder beside this one",
      placeHolder: "fix/login",
      validateInput: (text) =>
        !text || /^(?!.*(\.\.|\/\/|@\{|\.lock$))[\w][\w./-]*[\w]$/.test(text)
          ? undefined
          : "Letters, numbers, - and / only.",
    });
    if (!name) return;
    await go("vscode.openFolder", vscode.Uri.file(await branchOut(cwd, name)), {
      forceNewWindow: true,
    });
  }

  private async branches(): Promise<void> {
    const cwd = project();
    const [main, ...others] = await worktrees(cwd);
    if (!main || !others.length)
      throw new Error(`No other branches are open. ${this.key("nanogravity.branch")} opens one.`);
    const here = await repoRoot(cwd);
    const bin: vscode.QuickInputButton = {
      iconPath: new vscode.ThemeIcon("trash"),
      tooltip: "Put it away",
    };
    const box = vscode.window.createQuickPick<Item & { its: Branch }>();
    const fill = (all: Branch[]) => {
      box.items = all.map((its) => ({
        label: its.branch,
        description: path.resolve(its.path) === here ? "this window" : path.basename(its.path),
        its,
        buttons: its === all[0] || path.resolve(its.path) === here ? [] : [bin],
      }));
    };
    fill([main, ...others]);
    box.placeholder = "Open one, or put it away";
    box.onDidTriggerItemButton(async ({ item }) => {
      const { branch, path: at } = item.its;
      const how = await branchBack(item.its, main.path);
      void vscode.window.showInformationMessage(
        how === "kept"
          ? `${branch} has work that isn't committed, so it stays at ${at}.`
          : how === "branch"
            ? `The folder is gone. ${branch} isn't merged yet, so the branch stays.`
            : `${branch} was merged, and is put away.`,
      );
      fill(await worktrees(main.path));
    });
    box.onDidAccept(() => {
      const [one] = box.selectedItems;
      box.hide();
      if (one)
        void go("vscode.openFolder", vscode.Uri.file(one.its.path), { forceNewWindow: true });
    });
    box.onDidHide(() => box.dispose());
    box.show();
  }

  dispose(): void {
    for (const one of this.held) one.dispose();
  }
}

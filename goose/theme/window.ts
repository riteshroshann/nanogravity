// What the page can't do by itself: Windows' own buttons drawn inside our title bar, the app menu,
// reading the project's files for the explorer, and git's view of them. Plain JavaScript text, since
// it runs inside Goose. A syntax error in it stops Goose from starting, so test on a copy.

const FRAME = "titleBarStyle:process.platform===`darwin`?`hidden`:`default`";

export function frameless(main: string): string {
  if (main.split(FRAME).length !== 2) throw new Error("main window options not found; Goose's bundle changed");
  return main.replace(FRAME, "titleBarStyle:`hidden`,titleBarOverlay:globalThis.nanoChrome()");
}

export const MAIN_SNIPPET = `
;(() => {
  const { app, BrowserWindow, Menu, ipcMain, nativeTheme, shell } = require("electron");
  const { execFile, spawn } = require("child_process");
  const fs = require("fs");
  const os = require("os");
  const path = require("path");
  const MAX_TEXT = 1024 * 1024, MAX_IMAGE = 20 * 1024 * 1024, MAX_FILES = 5000;
  const IMAGES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
    bmp: "image/bmp", ico: "image/x-icon", svg: "image/svg+xml", avif: "image/avif" };

  const colours = (dark) => dark
    ? { color: "#000000", symbolColor: "#e8e8e8", height: 35 }
    : { color: "#ffffff", symbolColor: "#1d1d1f", height: 35 };
  globalThis.nanoChrome = () => {
    let dark = nativeTheme.shouldUseDarkColors;
    try {
      const saved = JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "settings.json"), "utf8"));
      if (!saved.useSystemTheme && saved.theme) dark = saved.theme === "dark";
    } catch {}
    return colours(dark);
  };

  // only Goose's own page may ask, never a frame inside it
  const handle = (name, run) => ipcMain.handle("nano:" + name, (event, ...args) => {
    if (event.senderFrame !== event.sender.mainFrame) throw new Error("not allowed");
    return run(BrowserWindow.fromWebContents(event.sender), ...args);
  });

  handle("chrome", (win, dark) => { try { win?.setTitleBarOverlay(colours(!!dark)); } catch {} });
  handle("menu", (win, x, y) => {
    Menu.getApplicationMenu()?.popup({ window: win, x: Math.round(x), y: Math.round(y) });
  });
  handle("pet", async () => {
    try { return JSON.parse(await fs.promises.readFile(path.join(os.homedir(), ".coordinator", "pet.json"), "utf8")); }
    catch { return null; }
  });

  handle("dir", async (_win, dir) => {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    return entries
      .filter((e) => e.name !== ".git" && e.name !== "desktop.ini")
      .map((e) => ({ name: e.name, dir: e.isDirectory() }))
      .sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name, undefined, { numeric: true }));
  });

  handle("read", async (_win, file) => {
    const { size } = await fs.promises.stat(file);
    const type = IMAGES[path.extname(file).slice(1).toLowerCase()];
    if (type) {
      if (size > MAX_IMAGE) return { kind: "large" };
      return { kind: "image", data: "data:" + type + ";base64," + (await fs.promises.readFile(file)).toString("base64") };
    }
    if (size > MAX_TEXT) return { kind: "large" };
    const bytes = await fs.promises.readFile(file);
    return bytes.includes(0) ? { kind: "binary" } : { kind: "text", data: bytes.toString("utf8") };
  });

  handle("reveal", (_win, file) => shell.showItemInFolder(path.normalize(file)));

  handle("terminal", (_win, dir) => {
    const open = (command, args) => {
      const child = spawn(command, args, { cwd: dir, detached: true, stdio: "ignore", shell: false });
      child.unref();
      return child;
    };
    open("wt.exe", ["-d", dir]).on("error", () => open("cmd.exe", ["/c", "start", "powershell.exe"]).on("error", () => {}));
  });

  // a repository can name programs for git to run; fsmonitor is the one a plain status would start
  const git = (dir, args) => new Promise((done) => {
    execFile("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "-C", dir, ...args],
      { timeout: 5000, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (error, out) => done(error ? null : out));
  });
  handle("git", async (_win, dir) => {
    const [top, status] = await Promise.all([
      git(dir, ["rev-parse", "--show-toplevel"]),
      git(dir, ["status", "--porcelain=v1", "-z", "--ignored", "--no-renames"]),
    ]);
    if (!top || status === null) return null;
    return { root: path.normalize(top.trim()), status: status.split("\\0").filter(Boolean) };
  });

  const walk = async (root) => {
    const found = [], queue = [""];
    while (queue.length && found.length < MAX_FILES) {
      const at = queue.shift();
      let entries = [];
      try { entries = await fs.promises.readdir(path.join(root, at), { withFileTypes: true }); } catch {}
      for (const e of entries) {
        if (e.name.startsWith(".") || e.name === "node_modules" || e.name === "AppData") continue;
        const rel = at ? at + "/" + e.name : e.name;
        if (!e.isDirectory()) found.push(rel);
        else if (rel.split("/").length < 5) queue.push(rel);
      }
    }
    return found;
  };
  handle("files", async (_win, dir) => {
    const listed = await git(dir, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
    const files = listed === null ? await walk(dir) : listed.split("\\0").filter(Boolean);
    return files.filter((f) => path.basename(f) !== "desktop.ini").slice(0, MAX_FILES);
  });
})();
`;

export const PRELOAD_SNIPPET = `
;(() => {
  const { contextBridge, ipcRenderer } = require("electron");
  const ask = (name) => (...args) => ipcRenderer.invoke("nano:" + name, ...args);
  const names = ["chrome", "menu", "pet", "dir", "read", "reveal", "terminal", "git", "files"];
  contextBridge.exposeInMainWorld("nano", Object.fromEntries(names.map((name) => [name, ask(name)])));
})();
`;

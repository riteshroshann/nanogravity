import { expect, test } from "bun:test";
import { dark, light, retheme } from "../theme/palette";
import { frameless, MAIN_SNIPPET, PRELOAD_SNIPPET } from "../theme/window";

// a syntax error in either stops Goose from starting
test("the snippets are valid javascript", () => {
  expect(() => new Function("require", MAIN_SNIPPET)).not.toThrow();
  expect(() => new Function("require", PRELOAD_SNIPPET)).not.toThrow();
});

test("every name the page asks for is answered", () => {
  const answered = new Set<string>();
  let asked: string[] = [];
  const electron = {
    app: { getPath: () => "." },
    nativeTheme: {},
    ipcMain: { handle: (name: string) => answered.add(name.replace("nano:", "")) },
    contextBridge: { exposeInMainWorld: (_: string, api: object) => (asked = Object.keys(api)) },
  };
  const fake = (name: string) => (name === "electron" ? electron : require(`node:${name}`));
  new Function("require", MAIN_SNIPPET)(fake);
  new Function("require", PRELOAD_SNIPPET)(fake);
  expect([...answered].sort()).toEqual([...asked].sort());
});

test("only goose's own page is answered, never a frame inside it", () => {
  let chrome: ((event: unknown, dark: boolean) => void) | undefined;
  const electron = {
    app: {},
    nativeTheme: {},
    BrowserWindow: { fromWebContents: () => null },
    ipcMain: { handle: (name: string, run: typeof chrome) => name === "nano:chrome" && (chrome = run) },
  };
  new Function("require", MAIN_SNIPPET)((name: string) => (name === "electron" ? electron : require(`node:${name}`)));
  const mainFrame = {};
  expect(() => chrome?.({ senderFrame: {}, sender: { mainFrame } }, true)).toThrow("not allowed");
  expect(() => chrome?.({ senderFrame: mainFrame, sender: { mainFrame } }, true)).not.toThrow();
});

test("the title bar patch needs its one place", () => {
  const options = "{titleBarStyle:process.platform===`darwin`?`hidden`:`default`,x:1}";
  expect(frameless(options)).toBe("{titleBarStyle:`hidden`,titleBarOverlay:globalThis.nanoChrome(),x:1}");
  expect(() => frameless("{}")).toThrow("bundle changed");
  expect(() => frameless(options + options)).toThrow("bundle changed");
});

test("a theme is swapped whole, and its neighbours stay", () => {
  const out = retheme(
    'a=1,fW={"--color-background-primary":`#fff`},pW={"--color-background-primary":`#000`},b=2',
    "fW",
    light,
  );
  expect(out).toStartWith('a=1,fW={"');
  expect(out).toEndWith(',pW={"--color-background-primary":`#000`},b=2');
  expect(Object.keys(light).sort()).toEqual(Object.keys(dark).sort());
  expect(() => retheme("", "fW", light)).toThrow("bundle changed");
});

// What the added interface knows about Goose: where it is, which chats are open as tabs, and where to
// put itself. Goose's React tree is never edited, only joined by our own hosts beside its elements.
import { useSyncExternalStore } from "react";
import { chatPath, type Entry, neighbour, openTab, type Tab } from "./logic";
import { rpc, whenReady } from "./mode";

export type Opened = { kind: "text" | "image"; data: string } | { kind: "large" | "binary" };
type Bridge = {
  chrome(dark: boolean): Promise<void>;
  menu(x: number, y: number): Promise<void>;
  pet(): Promise<{ animal?: string; habit?: string } | null>;
  dir(path: string): Promise<Entry[]>;
  read(path: string): Promise<Opened>;
  reveal(path: string): Promise<void>;
  terminal(dir: string): Promise<void>;
  git(dir: string): Promise<{ root: string; status: string[] } | null>;
  files(dir: string): Promise<string[]>;
};
type Electron = {
  directoryChooser(): Promise<{ canceled: boolean; filePaths: string[] }>;
  createChatWindow(options?: { dir?: string }): void;
  broadcastThemeChange(theme: object): void;
  emit(channel: string, ...args: unknown[]): void;
};
const page = window as unknown as {
  nano: Bridge;
  electron: Electron;
  appConfig: { get(key: string): unknown };
};
export const nano = page.nano;
export const electron = page.electron;

export type Chat = { id: string; title: string; cwd: string };
export type View = "explorer" | "chats";

type State = {
  path: string;
  hash: string;
  chat: string | null;
  tabs: Tab[];
  chats: Chat[];
  view: View;
  open: string | null;
  working: boolean;
};

const PAGES: Record<string, string> = {
  "/": "New chat",
  "/pair": "New chat",
  "/recipes": "Recipes",
  "/skills": "Skills",
  "/apps": "Apps",
  "/schedules": "Scheduler",
  "/extensions": "Extensions",
  "/sessions": "History",
  "/settings": "Settings",
};

const remembered = (): Tab[] => {
  try {
    return JSON.parse(sessionStorage.getItem("nano-tabs") ?? "[]") as Tab[];
  } catch {
    return [];
  }
};

let state: State = {
  path: "/",
  hash: "",
  chat: null,
  tabs: remembered(),
  chats: [],
  view: localStorage.getItem("nano-view") === "chats" ? "chats" : "explorer",
  open: null,
  working: false,
};
const listeners = new Set<() => void>();
const subscribe = (run: () => void) => {
  listeners.add(run);
  return () => listeners.delete(run);
};

export function set(next: Partial<State>) {
  if (Object.entries(next).every(([k, v]) => state[k as keyof State] === v)) return;
  if (next.tabs) sessionStorage.setItem("nano-tabs", JSON.stringify(next.tabs.filter((t) => t.chat)));
  state = { ...state, ...next };
  for (const run of listeners) run();
}
export const now = () => state;
export const useNano = () => useSyncExternalStore(subscribe, now);

export const go = (path: string) => {
  location.hash = `#${path}`;
};
export const pageName = (path: string) => PAGES[path] ?? "Goose";

export const visible = <T extends HTMLElement>(selector: string) =>
  [...document.querySelectorAll<T>(selector)].find((e) => e.getClientRects().length > 0) ?? null;

/** the folder the chat on screen works in */
export function folder({ chat, chats }: State = state): string {
  const shown = visible(".lucide-folder-dot + div")?.textContent?.trim();
  return chats.find((c) => c.id === chat)?.cwd ?? shown ?? String(page.appConfig.get("GOOSE_WORKING_DIR") ?? "");
}

export function closeTab(tab: Tab) {
  if (!tab.chat) return go(state.tabs.at(-1)?.hash ?? "/");
  const next = neighbour(state.tabs, tab.chat);
  const here = state.chat === tab.chat;
  closing = here ? tab.chat : null;
  set({ tabs: state.tabs.filter((t) => t.chat !== tab.chat) });
  if (here) go(next);
}
let closing: string | null = null; // leaving takes a moment, and must not bring the tab back

/** reads where Goose is; runs after every change to the page */
export function follow() {
  const hash = location.hash.replace(/^#/, "") || "/";
  const [path = "/", query = ""] = hash.split("?");
  const chat = path === "/pair" ? new URLSearchParams(query).get("resumeSessionId") : null;
  if (chat !== closing) closing = null;
  let { tabs } = state;
  if (chat && chat !== closing) {
    const known = state.chats.find((c) => c.id === chat)?.title;
    tabs = openTab(tabs, chat, known ?? "New chat");
  }
  if (chat !== state.chat) loadChats();
  set({ path, hash, chat, tabs, working: !!visible("[data-testid=loading-indicator]") });
}

type Listed = { sessions?: { sessionId: string; title?: string; cwd: string }[] };
export function loadChats() {
  rpc("session/list", {}).then(
    (result) => {
      const chats = ((result as Listed).sessions ?? []).map((s) => ({
        id: s.sessionId,
        title: s.title || "New chat",
        cwd: s.cwd,
      }));
      if (JSON.stringify(chats) === JSON.stringify(state.chats)) return;
      const named = state.tabs.map((t) => ({ ...t, title: chats.find((c) => c.id === t.chat)?.title ?? t.title }));
      set({ chats, tabs: named });
    },
    () => {},
  );
}
whenReady(loadChats);
setInterval(() => document.hasFocus() && loadChats(), 4000);

export const isDark = () => document.documentElement.classList.contains("dark");
export function flipTheme() {
  const theme = isDark() ? "light" : "dark";
  const change = { mode: theme, useSystemTheme: false, theme };
  electron.emit("theme-changed", null, change); // Goose's own handler applies and saves it
  electron.broadcastThemeChange(change);
}

/** types into Goose's message box the way a person would, so its React state follows */
export function typeInto(text: string) {
  const box = visible<HTMLTextAreaElement>('textarea[data-testid="chat-input"]');
  if (!box) return;
  const write = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  write?.call(box, text + box.value);
  box.focus();
  box.setSelectionRange(text.length, text.length);
  box.dispatchEvent(new Event("input", { bubbles: true }));
}

import { useLayoutEffect, useReducer } from "preact/hooks";
import type {
  Item,
  ModelOption,
  Pet,
  Preview,
  ProjectCard,
  ProjectState,
  Thread,
  ToHost,
  ToView,
} from "../shared/types";
import { DEFAULT_MODELS, MAIN } from "../shared/types";
import { outside } from "./outside";

declare function acquireVsCodeApi(): {
  postMessage(message: ToHost): void;
  getState(): Saved | undefined;
  setState(state: Saved): void;
};

export type PaneView = "threads" | "context" | "settings";

/** survives a window reload */
interface Saved {
  project: string | null;
  split: number;
  paneOpen: boolean;
}

export interface ChannelView {
  items: Item[];
  /** where the "New" line goes; fixed while you read */
  seenAt: number;
}

interface AppState {
  screen: "loading" | "home" | "blocked" | "project";
  blockedName: string;
  projects: ProjectCard[];
  folder: string;
  picked: string | null;
  project: ProjectState | null;
  models: ModelOption[];
  channels: Record<string, ChannelView | undefined>;
  previews: Record<string, Preview | undefined>;
  attachments: Record<string, string[] | undefined>;
  quotes: Record<string, string | undefined>;
  thread: string | null;
  pane: PaneView;
  paneOpen: boolean;
  paneFull: boolean;
  split: number;
  toast: string | null;
  pet: Pet;
}

const vscode = acquireVsCodeApi();
const saved = vscode.getState();

export const state: AppState = {
  screen: "loading",
  blockedName: "",
  projects: [],
  folder: "",
  picked: null,
  project: null,
  models: DEFAULT_MODELS,
  channels: {},
  previews: {},
  attachments: {},
  quotes: {},
  thread: null,
  pane: "threads",
  // a narrow panel shows one side at a time, and the conversation comes first
  paneOpen: window.innerWidth > 820 && (saved?.paneOpen ?? true),
  paneFull: false,
  split: saved?.split ?? 0.42,
  toast: null,
  pet: { animal: "none", habit: "auto" },
};

const listeners = new Set<() => void>();
let scheduled = false;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** one paint per frame, however fast text streams in */
function paint(): void {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    for (const listener of listeners) listener();
  });
}

export function update(patch: Partial<AppState>): void {
  Object.assign(state, patch);
  vscode.setState({
    project: state.project?.meta.id ?? null,
    split: state.split,
    paneOpen: state.paneOpen,
  });
  paint();
}

export function useStore(): AppState {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  // before paint: a change between drawing and listening would never be shown
  useLayoutEffect(() => {
    const listener = () => refresh(undefined as never);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return state;
}

export const post = (message: ToHost): void => vscode.postMessage(message);

export function toast(text: string): void {
  clearTimeout(toastTimer);
  update({ toast: text });
  toastTimer = setTimeout(() => update({ toast: null }), 5000);
}

export function copy(text: string): void {
  post({ type: "copy", text });
  toast("Copied");
}

export function openThread(id: string): void {
  update({ thread: id, pane: "threads", paneOpen: true });
  post({ type: "openChannel", channel: id });
}

export function closeThread(): void {
  update({ thread: null });
  post({ type: "openChannel", channel: null });
}

export function showPane(pane: PaneView): void {
  if (state.thread) post({ type: "openChannel", channel: null });
  update({ pane, thread: null, paneOpen: true });
}

export function sendMessage(channel: string, text: string): void {
  post({
    type: "send",
    channel,
    text,
    files: state.attachments[channel] ?? [],
    quote: state.quotes[channel],
  });
  const view = state.channels[channel];
  update({
    attachments: { ...state.attachments, [channel]: [] },
    quotes: { ...state.quotes, [channel]: undefined },
    // you have read everything above your own message
    channels: view
      ? { ...state.channels, [channel]: { ...view, seenAt: Number.POSITIVE_INFINITY } }
      : state.channels,
  });
}

export const findThread = (id: string): Thread | undefined =>
  state.project?.threads.find((t) => t.id === id);

function receive(message: ToView): void {
  switch (message.type) {
    case "home":
      update({
        screen: "home",
        projects: message.projects,
        folder: message.folder,
        project: null,
        channels: {},
        thread: null,
      });
      break;
    case "blocked":
      update({ screen: "blocked", blockedName: message.name, project: null });
      break;
    case "project": {
      const switched = state.project?.meta.id !== message.state.meta.id;
      const gone = state.thread && !message.state.threads.some((t) => t.id === state.thread);
      update({
        screen: "project",
        project: message.state,
        models: message.models,
        ...(switched ? { attachments: {}, quotes: {}, pane: "threads", paneFull: false } : {}),
        ...(gone || switched ? { thread: null } : {}),
      });
      break;
    }
    case "items":
      update({
        channels: {
          ...state.channels,
          [message.channel]: {
            items: message.items,
            // a reset mid-read keeps the line where it was
            seenAt: state.channels[message.channel]?.seenAt ?? message.seenAt,
          },
        },
      });
      break;
    case "item": {
      const view = state.channels[message.channel];
      if (!view) break;
      const at = view.items.findLastIndex((i) => i.id === message.item.id);
      const items = [...view.items];
      if (at < 0) items.push(message.item);
      else items[at] = message.item;
      update({ channels: { ...state.channels, [message.channel]: { ...view, items } } });
      break;
    }
    case "pet":
      update({ pet: message.pet });
      break;
    case "folder":
      update({ picked: message.path });
      break;
    case "attached": {
      const before = state.attachments[message.channel] ?? [];
      update({
        attachments: {
          ...state.attachments,
          [message.channel]: [...new Set([...before, ...message.files])],
        },
      });
      break;
    }
    case "preview":
      update({ previews: { ...state.previews, [message.path]: message.preview } });
      break;
    case "openChannel":
      if (message.channel === MAIN) closeThread();
      else openThread(message.channel);
      break;
    case "error":
      toast(message.text);
      break;
  }
}

export function connect(): void {
  outside.openUrl = (url) => post({ type: "openUrl", url });
  outside.openFile = (path) => post({ type: "openFile", path });
  outside.copy = copy;
  window.addEventListener("message", (event: MessageEvent<ToView>) => receive(event.data));
  post({ type: "ready" });
}

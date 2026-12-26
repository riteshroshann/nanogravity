import type { WorkApi } from "../tracker/trackers";

export const KINDS = [
  "prompt",
  "reply",
  "thinking",
  "summary",
  "decision",
  "plan",
  "edit",
  "command",
  "action",
  "checkpoint",
  "commit",
  "note",
  "session",
] as const;
export type Kind = (typeof KINDS)[number];

/** one thing that happened; a line in a project's JSONL, never changed once written */
export interface Event {
  /** the same happening always gets the same id, so reading a source twice adds nothing */
  id: string;
  at: number;
  kind: Kind;
  session?: string;
  /** who did it: claude, subagent, antigravity, you, or a commit's author */
  agent?: string;
  model?: string;
  title?: string;
  text?: string;
  /** hash of the full content, when there is more than the text */
  body?: string;
  images?: string[];
  path?: string;
  added?: number;
  removed?: number;
  /** a document or file, with versions that form a tree */
  artifact?: string;
  parent?: string;
  branch?: string;
  /** a commit, or the commit a checkpoint was taken on */
  ref?: string;
  /** another project this changed */
  touches?: string;
}

export interface ProjectFile {
  id: string;
  name: string;
  folders: { path: string; ino: string }[];
  created: number;
  paused: boolean;
  /** the same project under an older name; its events are shown there */
  mergedInto: string | null;
}

export interface ProjectRow {
  id: string;
  name: string;
  folder: string;
  exists: boolean;
  paused: boolean;
  sessions: number;
  last: number;
}

export interface SessionRow {
  id: string;
  project: string;
  title: string;
  agent: string;
  model: string;
  parent: string | null;
  parentEvent: string | null;
  started: number;
  last: number;
  turns: number;
  added: number;
  removed: number;
}

/** an event as the page sees it */
export interface Entry extends Event {
  project: string;
  text: string;
  /** the text was cut for display; ask for the event to get all of it */
  cut: boolean;
}

export type DayRow =
  | {
      type: "session";
      session: SessionRow;
      from: number;
      to: number;
      turns: number;
      added: number;
      removed: number;
      line: string;
    }
  | { type: "event"; entry: Entry }
  | { type: "files"; at: number; paths: { path: string; artifact: string; count: number }[] };

export interface Day {
  day: string;
  rows: DayRow[];
}

export interface Timeline {
  days: Day[];
  /** ask again with this day to get older ones */
  next: string | null;
}

export interface SessionView {
  session: SessionRow;
  entries: Entry[];
  parent: SessionRow | null;
  children: SessionRow[];
}

export interface ArtifactRow {
  id: string;
  project: string;
  kind: "note" | "plan" | "file";
  title: string;
  path: string | null;
  versions: number;
  last: number;
  agent: string;
}

/** something written to be read, not code */
export const isDocument = ({ kind, path }: ArtifactRow): boolean =>
  kind !== "file" || /\.(md|mdx|markdown|txt|rst|typ|tex|html?)$/i.test(path ?? "");

/** a document as a small page: its own title and how it begins */
export interface Paper {
  artifact: ArtifactRow;
  title: string;
  start: string;
}

/** a project at a glance */
export interface Board {
  papers: Paper[];
  /** how many documents there are in all */
  documents: number;
  sessions: { session: SessionRow; line: string; papers: Paper[] }[];
}

export interface Version {
  id: string;
  at: number;
  agent: string;
  session: string | null;
  sessionTitle: string;
  parent: string | null;
  branch: string;
  added: number;
  removed: number;
  kept: boolean;
}

export interface ArtifactView {
  artifact: ArtifactRow;
  versions: Version[];
  /** where a file lives now, if it still does */
  file: string | null;
}

export interface VersionView {
  id: string;
  content: string;
  /** against its parent */
  diff: string;
  /** where it is on disk now, if it is */
  file: string | null;
}

export interface Hit {
  entry: Entry;
  projectName: string;
  sessionTitle: string;
}

export interface Status {
  paused: boolean;
  /** bytes of older history still to read; 0 when caught up */
  remaining: number;
  total: number;
  events: number;
  bytes: number;
  /** the last thing that couldn't be read, if there was one */
  problem: string;
}

export interface Overview {
  projects: ProjectRow[];
  status: Status;
  /** the project of the folder open in this window */
  here: string | null;
}

const COMMON = new Set(
  "a an and are as at be by did do does for from had has have how i in into is it not of on or that the this to was we were what when where which who why with you".split(
    " ",
  ),
);

/** the words in a question worth looking for */
export function keywords(query: string): string[] {
  const words = query.match(/[\p{L}\p{N}_]+/gu) ?? [];
  const rare = words.filter((w) => !COMMON.has(w.toLowerCase()));
  return rare.length ? rare : words;
}

/** what the page and the MCP server can ask the memory */
export interface Api {
  overview(): Overview;
  board(project: string): Board;
  timeline(project: string | null, before: string | null): Timeline;
  decisions(project: string | null): Entry[];
  artifacts(project: string | null): ArtifactRow[];
  session(id: string): SessionView | null;
  event(id: string): Entry | null;
  artifact(project: string, id: string): ArtifactView | null;
  version(id: string): VersionView | null;
  image(project: string, hash: string): string | null;
  search(query: string, project: string | null, limit?: number): Hit[];
  brief(project: string): string;
  saveNote(note: NoteInput): { artifact: string; version: string };
  pack(event: string): { file: string; prompt: string; session: SessionRow | null };
  rename(project: string, name: string): void;
  pauseProject(project: string, paused: boolean): void;
  forget(project: string): void;
  exportProject(project: string, folder: string): string;
  importFolder(folder: string): number;
}

export interface NoteInput {
  project: string;
  /** a new note when empty */
  artifact: string | null;
  title: string;
  content: string;
  parent: string | null;
  branch: string;
  agent: string;
}

/** the worker answers these on top of the memory's own */
export interface Work extends Api, WorkApi {
  folders(folders: string[]): void;
  pause(paused: boolean): void;
  /** keeps a file as it is right now, before something overwrites it */
  keep(file: string): Promise<void>;
  /** earlier work that has to do with a task, short enough to put in a prompt */
  recall(folder: string, task: string): string;
}

/** what only the editor can do, asked for by the page */
export interface Desk {
  /** whether agents can read this memory */
  connected(): boolean;
  openFile(file: string): void;
  openUrl(url: string): void;
  /** a file an item links to, by its path in the project */
  openLinked(project: string, path: string): void;
  copy(text: string): void;
  /** asks where, and writes a picture of the whiteboard there */
  saveImage(kind: "png" | "svg", base64: string): void;
  /** asks where, and saves a document there. False when the owner changes their mind */
  saveDocument(kind: "pdf" | "doc", title: string, html: string): boolean;
  /** opens a new Claude chat that knows everything up to this moment */
  continueFrom(event: string): void;
  /** the same context on the clipboard, for any other agent */
  copyContext(event: string): void;
  openSession(session: string): void;
  /** a new Claude chat about one item: to do it, or to split it up */
  startWork(project: string, item: string, how: "do" | "split"): void;
  /** the tracker shows an item, the memory a document or conversation */
  openIn(page: "artifacts" | "tracker", id: string): void;
  compareFile(version: string): void;
  // these ask first, and answer false or null when the owner changes their mind
  restoreFile(version: string): boolean;
  forget(project: string): boolean;
  exportProject(project: string): string | null;
  importFolder(): number | null;
  connect(): boolean;
}

/** what the page may ask the memory without the editor stepping in */
export const DIRECT = [
  "overview",
  "board",
  "timeline",
  "decisions",
  "artifacts",
  "session",
  "event",
  "artifact",
  "version",
  "image",
  "search",
  "brief",
  "saveNote",
  "rename",
  "pauseProject",
  "pause",
  "work",
  "change",
  "trail",
  "scene",
  "saveScene",
  "takeDrawings",
] as const satisfies (keyof Work)[];

type Answers<T> = {
  [K in keyof T]: T[K] extends (...args: infer A) => infer R
    ? (...args: A) => Promise<Awaited<R>>
    : never;
};
export type Remote = Answers<Work>;
export type PageApi = Answers<Pick<Work, (typeof DIRECT)[number]> & Desk>;
/** the editor's half may answer at once or later */
export type DeskHost = {
  [K in keyof Desk]: (
    ...args: Parameters<Desk[K]>
  ) => ReturnType<Desk[K]> | Promise<ReturnType<Desk[K]>>;
};

export type Ask = { id: number; method: string; args: unknown[] };
export type Answer = { id: number; result?: unknown; error?: string } | { changed: true };
/** what the page hears */
export type News = Answer | { open: string };

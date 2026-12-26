import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { redact } from "../artifacts/redact";
import { digest } from "../artifacts/vault";
import { writeAtomic } from "../engine/store";

export const WHITEBOARD = "whiteboard.excalidraw";
export const DRAWINGS = "drawings";
const MAX = 64_000_000;
const MAX_DRAWING = 20_000;

/** what is on the board, as Excalidraw writes it, and a name for exactly this state of it */
export interface Scene {
  version: string;
  content: string;
  /** what was there couldn't be read, and is kept under this name */
  damaged?: string;
}

/** a save that came too late answers with what is there instead */
export interface Saved extends Scene {
  saved: boolean;
}

interface Element {
  id?: unknown;
  type?: unknown;
  text?: unknown;
  /** the same words without the line breaks its box gave them */
  originalText?: unknown;
  isDeleted?: unknown;
  containerId?: unknown;
  startBinding?: { elementId?: unknown } | null;
  endBinding?: { elementId?: unknown } | null;
}

/** one Excalidraw file per project, and the drawings agents left for it */
export class Whiteboard {
  constructor(private folder: string) {}

  private get file(): string {
    return path.join(this.folder, WHITEBOARD);
  }

  /** as it is on disk, readable or not */
  load(): Scene {
    if ((fs.statSync(this.file, { throwIfNoEntry: false })?.size ?? 0) > MAX)
      throw new Error("This whiteboard has grown too large to open.");
    const content = fs.existsSync(this.file) ? fs.readFileSync(this.file, "utf8") : "";
    return { version: digest(content), content };
  }

  /** a file that can't be read is set aside, never taken for an empty board and drawn over */
  read(): Scene {
    const scene = this.load();
    if (!scene.content.trim() || elements(scene.content)) return scene;
    const damaged = `whiteboard.damaged-${Date.now()}.excalidraw`;
    fs.renameSync(this.file, path.join(this.folder, damaged));
    return { ...this.load(), damaged };
  }

  /** saves over the state it was drawn on, and only that */
  save(base: string, content: string): Saved {
    const now = this.read();
    if (now.version !== base) return { ...now, saved: false };
    if (!elements(content)) throw new Error("That isn't a whiteboard.");
    const kept = withoutSecrets(content);
    // in bytes, as that is what opening it goes by
    if (Buffer.byteLength(kept) > MAX) throw new Error("This whiteboard is too large to save.");
    writeAtomic(this.file, kept);
    return { version: digest(kept), content: "", saved: true };
  }

  /** what is written on it and what points where, for a reader without eyes */
  outline(): string {
    const all = (elements(this.load().content) ?? []).filter((e) => !e.isDeleted);
    const label = new Map<unknown, string>();
    for (const { id, containerId, originalText, text } of all) {
      const said = originalText ?? text;
      if (typeof said === "string") label.set(containerId ?? id, said.replace(/\s+/g, " ").trim());
    }
    const lines = all.flatMap((e) => {
      const said = label.get(e.id);
      if (e.type === "arrow" || e.type === "line") {
        const from = label.get(e.startBinding?.elementId);
        const to = label.get(e.endBinding?.elementId);
        return from && to ? [`${from} -> ${to}${said ? ` (${said})` : ""}`] : [];
      }
      return said && !e.containerId ? [said] : [];
    });
    return redact(lines.join("\n"));
  }

  /** a Mermaid diagram the board turns into shapes the next time it is open */
  leave(mermaid: string): void {
    if (mermaid.length > MAX_DRAWING) throw new Error("That diagram is too long.");
    const folder = path.join(this.folder, DRAWINGS);
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    if (fs.readdirSync(folder).length >= 50)
      throw new Error("There are 50 drawings waiting already. Open the whiteboard first.");
    writeAtomic(path.join(folder, `${Date.now()}-${randomUUID()}.mmd`), redact(mermaid));
  }

  /** hands each drawing to one board only: whoever deletes it has it */
  take(): string[] {
    const folder = path.join(this.folder, DRAWINGS);
    if (!fs.existsSync(folder)) return [];
    return fs
      .readdirSync(folder)
      .filter((name) => name.endsWith(".mmd"))
      .sort()
      .flatMap((name) => {
        const file = path.join(folder, name);
        try {
          const text = fs.readFileSync(file, "utf8").slice(0, MAX_DRAWING);
          fs.unlinkSync(file);
          return [text];
        } catch {
          return []; // another window was first
        }
      });
  }
}

/** the shapes in a file, or null when it isn't a whiteboard */
function elements(content: string): Element[] | null {
  try {
    const { elements } = JSON.parse(content) as { elements?: unknown };
    return Array.isArray(elements) ? elements.filter((e) => typeof e === "object" && e) : null;
  } catch {
    return null;
  }
}

/** links, names and the library hold words too; only pictures are left as they are */
function withoutSecrets(content: string): string {
  let found = false;
  const scene = JSON.parse(content, function (this: Element, key, value) {
    if (typeof value !== "string" || key === "dataURL") return value;
    const kept = redact(value);
    if (kept === value) return value;
    found = true;
    // its box may have broken the same secret over two lines, where nobody would know it
    if (key === "originalText") this.text = kept;
    return kept;
  });
  return found ? JSON.stringify(scene) : content;
}

/** an exported board fills an empty one, and never replaces a drawing */
export function importScene(folder: string, board: Whiteboard): void {
  const given = new Whiteboard(folder).load();
  const now = board.read();
  if (!now.content && elements(given.content)) board.save(now.version, given.content);
}

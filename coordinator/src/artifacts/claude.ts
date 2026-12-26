import path from "node:path";
import { fromHunks, type Hunk } from "./diff";
import { redact } from "./redact";
import type { Event } from "./types";

/** an event with places still as absolute paths and long content still attached */
export interface Raw extends Omit<Event, "path" | "body" | "images"> {
  file?: string;
  /** what the file holds after this change */
  content?: string;
  pictures?: string[];
}

interface Block {
  type: string;
  text?: string;
  thinking?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
  source?: { type: string; data?: string };
}

interface Line {
  type?: string;
  subtype?: string;
  uuid?: string;
  timestamp?: string;
  cwd?: string;
  gitBranch?: string;
  isMeta?: boolean;
  isCompactSummary?: boolean;
  promptSource?: string;
  aiTitle?: string;
  customTitle?: string;
  prUrl?: string;
  prNumber?: number;
  message?: { model?: string; stop_reason?: string; content?: string | Block[] };
  toolUseResult?: unknown;
}

interface FileChange {
  filePath?: string;
  content?: string;
  originalFile?: string | null;
  oldString?: string;
  newString?: string;
  replaceAll?: boolean;
  structuredPatch?: Hunk[];
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");

/** each tag goes with everything up to its end. One pass, as a page of tags that never end is slow */
function unwrapped(text: string): string {
  const tags = [
    ...text.matchAll(
      /<(\/?)(system-reminder|browser_instruction|ide_\w+|local-command-\w+|command-message)>/g,
    ),
  ];
  const ends = new Map<string, number[]>();
  for (const { 0: tag, 1: slash, 2: name = "", index } of tags.toReversed())
    if (slash) {
      const known = ends.get(name) ?? [];
      known.push(index + tag.length);
      ends.set(name, known);
    }
  let kept = "";
  let at = 0;
  for (const { 1: slash, 2: name = "", index } of tags) {
    if (slash || index < at) continue;
    const left = ends.get(name) ?? [];
    while ((left.at(-1) ?? Infinity) <= index) left.pop();
    const end = left.at(-1);
    if (end === undefined) continue;
    kept += text.slice(at, index);
    at = end;
  }
  return kept + text.slice(at);
}

/** what the editor and the harness wrap around a message isn't something anyone said */
const spoken = (text: string): string =>
  unwrapped(text)
    .replace(/<\/?pasted_content\b[^<>]*>/g, "")
    .replace(
      /<command-name>((?:(?!<command-name>)[\s\S])*?)<\/command-name>\s*(?:<command-args>((?:(?!<command-args>)[\s\S])*?)<\/command-args>)?/g,
      (_, name: string, args = "") => `${name} ${args}`.trim(),
    )
    .trim();

const contentText = (content: unknown): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((b: Block) => (b.type === "text" ? (b.text ?? "") : "")).join("\n")
      : "";

/** reads one Claude Code transcript, line by line, into events */
export class ClaudeReader {
  /** tool calls whose result hasn't been read yet, and where each one's line starts */
  private calls = new Map<string, { block: Block; offset: number }>();
  private model = "";
  private asked = "";
  cwd = "";

  constructor(
    readonly session: string,
    private agent: string,
    private fallbackTime: () => number,
  ) {}

  /** reading again from here loses nothing; old unanswered calls are given up on */
  safeOffset(offset: number): number {
    for (const [id, call] of this.calls)
      if (offset - call.offset > 4_000_000) this.calls.delete(id);
    return Math.min(offset, ...[...this.calls.values()].map((c) => c.offset));
  }

  read(line: Line, offset: number): Raw[] {
    if (line.cwd) this.cwd = line.cwd;
    const at = Date.parse(line.timestamp ?? "") || this.fallbackTime();
    const base = { at, session: this.session, agent: this.agent };
    const id = line.uuid ?? "";
    if (line.type === "ai-title" || line.type === "custom-title") {
      const title = line.customTitle ?? line.aiTitle ?? "";
      // a name the owner chose beats a generated one
      const ref = line.customTitle ? "chosen" : "generated";
      return title
        ? [{ ...base, id: `title:${this.session}:${title}`, kind: "session", title, ref }]
        : [];
    }
    if (line.type === "pr-link" && line.prUrl)
      return [
        {
          ...base,
          id: `pr:${this.session}:${line.prUrl}`,
          kind: "action",
          title: `Opened pull request #${line.prNumber ?? ""}`,
          text: line.prUrl,
        },
      ];
    if (!id || (line.type !== "user" && line.type !== "assistant")) return [];
    const content = line.message?.content;
    const blocks: Block[] =
      typeof content === "string" ? [{ type: "text", text: content }] : (content ?? []);
    return line.type === "user"
      ? this.user(line, id, base, blocks)
      : this.assistant(line, id, base, blocks, offset);
  }

  private user(
    line: Line,
    id: string,
    base: Pick<Raw, "at" | "session" | "agent">,
    blocks: Block[],
  ): Raw[] {
    if (line.isCompactSummary)
      return [
        {
          ...base,
          id,
          kind: "summary",
          title: "Conversation summarised",
          text: contentText(blocks),
        },
      ];
    const results = blocks.filter((b) => b.type === "tool_result");
    if (results.length)
      return results.flatMap((b, i) => this.result(b, line.toolUseResult, `${id}:${i}`, base));
    if (line.isMeta || line.promptSource === "system") return [];
    const text = spoken(contentText(blocks));
    const pictures = blocks.flatMap((b) =>
      b.type === "image" && b.source?.data ? [b.source.data] : [],
    );
    if (!text && !pictures.length) return [];
    if (text.startsWith("[Request interrupted"))
      return [{ ...base, id, kind: "action", agent: "you", title: "Stopped the turn" }];
    // whole first: half a secret is no longer recognised as one
    this.asked = redact(text).replace(/\s+/g, " ").slice(0, 120);
    return [
      {
        ...base,
        id,
        kind: "prompt",
        // a subagent is asked by its parent
        agent: this.agent === "subagent" ? "claude" : "you",
        text,
        ...(pictures.length ? { pictures } : {}),
      },
    ];
  }

  private assistant(
    line: Line,
    id: string,
    base: Pick<Raw, "at" | "session" | "agent">,
    blocks: Block[],
    offset: number,
  ): Raw[] {
    const model = line.message?.model;
    if (model && model !== "<synthetic>") this.model = model;
    const said = { ...base, model: this.model };
    const events: Raw[] = [];
    for (const [i, block] of blocks.entries()) {
      if (block.type === "text" && block.text?.trim())
        events.push({ ...said, id: `${id}:${i}`, kind: "reply", text: block.text.trim() });
      if (block.type === "thinking" && block.thinking?.trim())
        events.push({ ...said, id: `${id}:${i}`, kind: "thinking", text: block.thinking.trim() });
      if (block.type === "tool_use" && block.id) {
        this.calls.set(block.id, { block, offset });
        const plan = block.name === "ExitPlanMode" && str(block.input?.plan);
        if (plan)
          events.push({
            ...said,
            id: `${id}:${i}`,
            kind: "plan",
            title: plan.match(/^#+\s*(.+)$/m)?.[1] ?? "Plan",
            text: plan,
            artifact: `plan:${this.session}`,
            branch: "main",
          });
      }
    }
    if (line.message?.stop_reason === "end_turn" && events.some((e) => e.kind === "reply"))
      events.push({
        ...said,
        id: `${id}:end`,
        kind: "checkpoint",
        title: this.asked,
        branch: line.gitBranch,
      });
    return events;
  }

  private result(
    result: Block,
    detail: unknown,
    id: string,
    who: Pick<Raw, "at" | "session" | "agent">,
  ): Raw[] {
    const call = this.calls.get(result.tool_use_id ?? "")?.block;
    this.calls.delete(result.tool_use_id ?? "");
    const input = call?.input ?? {};
    const name = call?.name ?? "";
    const base = { ...who, model: this.model, id };
    const output = contentText(result.content);
    const info = (typeof detail === "object" && detail ? detail : {}) as Record<string, unknown>;

    if (name === "AskUserQuestion" && info.answers)
      return Object.entries(info.answers as Record<string, string>).map(
        ([question, answer], i) => ({
          ...base,
          id: `${id}:${i}`,
          kind: "decision",
          agent: "you",
          title: question,
          text: String(answer),
        }),
      );
    if (name === "ExitPlanMode")
      return [
        {
          ...base,
          kind: "decision",
          agent: "you",
          title: result.is_error ? "Sent the plan back" : "Approved the plan",
          text: result.is_error ? output : "",
        },
      ];
    if (info.filePath && (info.structuredPatch || info.newString) && !result.is_error)
      return [this.change(info as FileChange, base)];
    if (name === "Bash" || name === "PowerShell") {
      const command: Raw = {
        ...base,
        kind: "command",
        title:
          str(input.description) ||
          redact(str(input.command)).split("\n")[0]?.slice(0, 120) ||
          "Command",
        text: `$ ${str(input.command)}\n\n${output}`.trim(),
      };
      const shell = info.bashEditDiff as
        | { files?: { filePath: string; hunks: Hunk[]; deleted?: boolean }[] }
        | undefined;
      const edits = (shell?.files ?? []).map((file, i): Raw => {
        const { text, added, removed } = fromHunks(file.hunks);
        return {
          ...base,
          id: `${id}:${i}`,
          kind: "edit",
          title: file.deleted ? "Deleted" : "Changed by a command",
          file: file.filePath,
          text,
          added,
          removed,
        };
      });
      return [command, ...edits];
    }
    if (!name || name === "TaskStop" || name === "ToolSearch") return [];
    const about = ["description", "file_path", "path", "pattern", "query", "url", "skill"]
      .map((k) => str(input[k]))
      .find(Boolean);
    // what a file or page said can be read again; that it was read is enough
    const looked = ["Read", "Glob", "Grep"].includes(name);
    return [
      {
        ...base,
        kind: "action",
        title:
          `${name.replace(/^mcp__(.+?)__/, "$1: ").replaceAll("_", " ")}${about ? ` ${redact(about)}` : ""}`.slice(
            0,
            200,
          ),
        text: looked ? "" : output,
      },
    ];
  }

  private change(info: FileChange, base: Omit<Raw, "kind">): Raw {
    const { filePath = "", content, originalFile, oldString = "", newString = "" } = info;
    const created = content !== undefined && !originalFile;
    const patch = created
      ? { text: "", added: content.replace(/\n$/, "").split("\n").length, removed: 0 }
      : fromHunks(info.structuredPatch ?? []);
    const after =
      content ??
      (originalFile
        ? info.replaceAll
          ? originalFile.replaceAll(oldString, () => newString)
          : originalFile.replace(oldString, () => newString)
        : undefined);
    return {
      ...base,
      kind: "edit",
      title: created ? "Created" : "Edited",
      file: path.resolve(filePath),
      ...patch,
      content: after,
    };
  }
}

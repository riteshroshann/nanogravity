import {
  createSdkMcpServer,
  type Options,
  type PermissionUpdate,
  type Query,
  query,
  type SDKMessage,
  type SDKUserMessage,
  tool,
} from "@anthropic-ai/claude-agent-sdk";
import type { z } from "zod";
import type { Effort, ModelChoice, ModelOption, PermissionMode, Usage } from "../shared/types";

/** a tool the project hands to one of its sessions */
export interface ProjectTool {
  name: string;
  description: string;
  schema: z.ZodRawShape;
  run: (args: Record<string, unknown>) => Promise<string>;
}

export interface Ask {
  tool: string;
  input: Record<string, unknown>;
  reason: string;
  canRemember: boolean;
  signal: AbortSignal;
}

export type AskReply =
  | { allow: true; input?: Record<string, unknown>; remember?: boolean }
  | { allow: false; message: string };

export interface SessionOptions {
  role: "coordinator" | "thread";
  cwd: string;
  /** real checkout behind a worktree, for project settings */
  configRoot?: string;
  resume: string | null;
  choice: ModelChoice;
  permissionMode: PermissionMode;
  system: string;
  directories: string[];
  tools: ProjectTool[];
  ask: (ask: Ask) => Promise<AskReply>;
  onEvent: (event: SessionEvent) => void;
}

export type SessionEvent =
  | { type: "ready"; sessionId: string }
  | { type: "active" }
  | { type: "text"; id: string; text: string; done: boolean }
  | { type: "drop"; id: string }
  | { type: "tool"; id: string; name: string; input: Record<string, unknown> }
  | { type: "toolResult"; id: string; output: string; failed: boolean }
  | { type: "background"; count: number }
  | { type: "context"; used: number }
  | { type: "compacted" }
  | { type: "models"; models: ModelOption[] }
  | {
      type: "turnEnd";
      /** uuids of the messages this turn answered */
      answered: string[];
      outcome: "done" | "stopped" | "failed";
      text: string;
      usage: Usage;
      window: number;
      /** when a usage limit ended the turn: ms timestamp of the reset */
      resetsAt: number | null;
    }
  | { type: "closed"; error: string | null };

export interface SendOptions {
  /** the owner typed it, or the project composed it */
  from: "owner" | "project" | "report";
  /** false adds context without asking for a reply */
  reply?: boolean;
}

export interface Session {
  send(uuid: string, text: string, options: SendOptions): void;
  interrupt(): Promise<void>;
  setChoice(choice: ModelChoice): Promise<void>;
  setPermissionMode(mode: PermissionMode): Promise<void>;
  close(): void;
}

export type OpenSession = (options: SessionOptions) => Session;

const COORDINATOR_TOOLS = ["Read", "Glob", "Grep", "WebFetch", "WebSearch", "AskUserQuestion"];
// set_status draws the checklist, so the built-in ones would only duplicate it
const REPLACED_TOOLS = ["TodoWrite", "TaskCreate", "TaskUpdate", "TaskList", "TaskGet"];

class Inbox implements AsyncIterable<SDKUserMessage> {
  private queue: SDKUserMessage[] = [];
  private wake: (() => void) | null = null;
  private ended = false;

  push(message: SDKUserMessage): void {
    this.queue.push(message);
    this.wake?.();
  }

  end(): void {
    this.ended = true;
    this.wake?.();
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<SDKUserMessage> {
    while (!this.ended) {
      const next = this.queue.shift();
      if (next) yield next;
      else
        await new Promise<void>((resolve) => {
          this.wake = resolve;
        });
    }
  }
}

export function modelLabel(resolved: string | undefined, fallback: string): string {
  const match = resolved?.match(/^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:$|[^\d])/);
  if (!match?.[1]) return fallback;
  const name = match[1][0]?.toUpperCase() + match[1].slice(1);
  return `${name} ${[match[2], match[3]].filter(Boolean).join(".")}`;
}

function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block) => (block?.type === "text" ? block.text : `[${block?.type ?? "content"}]`))
    .join("\n");
}

/** turns the SDK's message stream into the few events the project cares about */
export class Translator {
  private streaming: { id: string; text: string } | null = null;
  private textIds = new Map<string, string>();
  private model = "";
  private lastError: string | null = null;
  private resetsAt: number | null = null;

  constructor(private emit: (event: SessionEvent) => void) {}

  accept(message: SDKMessage): void {
    switch (message.type) {
      case "system":
        this.system(message);
        break;
      case "stream_event":
        this.partial(message.event);
        break;
      case "assistant":
        this.assistant(message);
        break;
      case "user":
        if (!message.parent_tool_use_id) this.toolResults(message.message.content);
        break;
      case "rate_limit_event": {
        const { status, resetsAt } = message.rate_limit_info;
        this.resetsAt = status === "rejected" && resetsAt ? resetsAt * 1000 : null;
        break;
      }
      case "result":
        this.result(message);
        break;
    }
  }

  private system(message: Extract<SDKMessage, { type: "system" }>): void {
    if (message.subtype === "init") this.emit({ type: "ready", sessionId: message.session_id });
    if (message.subtype === "compact_boundary") this.emit({ type: "compacted" });
    if (message.subtype === "background_tasks_changed") {
      const count = message.tasks.filter((task) => !task.ambient && !task.parent_task_id).length;
      this.emit({ type: "background", count });
    }
  }

  private partial(event: Extract<SDKMessage, { type: "stream_event" }>["event"]): void {
    if (event.type === "message_start") this.emit({ type: "active" });
    if (event.type === "content_block_start" && event.content_block.type === "text")
      this.streaming = { id: crypto.randomUUID(), text: "" };
    if (event.type !== "content_block_delta" || event.delta.type !== "text_delta") return;
    if (!this.streaming) return;
    this.streaming.text += event.delta.text;
    this.emit({ type: "text", ...this.streaming, done: false });
  }

  private assistant(message: Extract<SDKMessage, { type: "assistant" }>): void {
    if (message.parent_tool_use_id) return;
    for (const old of message.supersedes ?? []) {
      const id = this.textIds.get(old);
      if (id) this.emit({ type: "drop", id });
    }
    for (const block of message.message.content) {
      if (block.type === "text") {
        const id = this.streaming?.id ?? crypto.randomUUID();
        this.streaming = null;
        if (message.error) {
          this.lastError = block.text;
          this.emit({ type: "drop", id });
          continue;
        }
        this.textIds.set(message.uuid, id);
        this.emit({ type: "text", id, text: block.text, done: true });
      }
      if (block.type === "tool_use")
        this.emit({
          type: "tool",
          id: block.id,
          name: block.name,
          input: block.input as Record<string, unknown>,
        });
    }
    if (message.error) return;
    this.model = message.message.model;
    const usage = message.message.usage;
    this.emit({
      type: "context",
      used:
        usage.input_tokens +
        (usage.cache_read_input_tokens ?? 0) +
        (usage.cache_creation_input_tokens ?? 0) +
        usage.output_tokens,
    });
  }

  private toolResults(content: unknown): void {
    if (!Array.isArray(content)) return;
    for (const block of content)
      if (block?.type === "tool_result")
        this.emit({
          type: "toolResult",
          id: block.tool_use_id,
          output: resultText(block.content),
          failed: block.is_error === true,
        });
  }

  private result(message: Extract<SDKMessage, { type: "result" }>): void {
    const usage: Usage = { input: 0, output: 0, cached: 0, cost: message.total_cost_usd };
    let window = 0;
    for (const [name, model] of Object.entries(message.modelUsage)) {
      usage.input += model.inputTokens + model.cacheCreationInputTokens;
      usage.output += model.outputTokens;
      usage.cached += model.cacheReadInputTokens;
      if (name === this.model || !window) window = model.contextWindow;
    }
    const stopped = message.terminal_reason?.startsWith("aborted") ?? false;
    const failed = message.subtype !== "success" || message.is_error;
    const errors = message.subtype === "success" ? message.result : message.errors.join("\n");
    const outcome = stopped ? "stopped" : failed ? "failed" : "done";
    this.emit({
      type: "turnEnd",
      answered:
        message.user_message_uuids ??
        (message.user_message_uuid ? [message.user_message_uuid] : []),
      outcome,
      text: outcome === "failed" ? (this.lastError ?? errors) : errors,
      usage,
      window,
      resetsAt: outcome === "failed" ? this.resetsAt : null,
    });
    this.streaming = null;
    this.lastError = null;
  }
}

/** variables from a parent session would make the child think it is nested */
function cleanEnv(): Record<string, string | undefined> {
  if (!process.env.CLAUDECODE) return process.env;
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^CLAUDE/.test(key)));
}

export function claudeSessions(executable: () => string): OpenSession {
  return (options) => {
    const inbox = new Inbox();
    const coordinator = options.role === "coordinator";
    let stderr = "";
    let closed = false;

    const sdkOptions: Options = {
      cwd: options.cwd,
      env: cleanEnv(),
      pathToClaudeCodeExecutable: executable(),
      model: options.choice.model,
      effort: options.choice.effort,
      permissionMode:
        coordinator && options.permissionMode !== "auto" ? "default" : options.permissionMode,
      askWhenAutoModeCannotCheck: true,
      includePartialMessages: true,
      additionalDirectories: options.directories,
      allowedTools: ["mcp__project"],
      strictMcpConfig: coordinator,
      systemPrompt: coordinator
        ? options.system
        : { type: "preset", preset: "claude_code", append: options.system },
      mcpServers: {
        project: createSdkMcpServer({
          name: "project",
          alwaysLoad: true,
          tools: options.tools.map((t) =>
            tool(t.name, t.description, t.schema, async (args) => {
              try {
                return { content: [{ type: "text", text: await t.run(args) }] };
              } catch (error) {
                const text = error instanceof Error ? error.message : String(error);
                return { content: [{ type: "text", text }], isError: true };
              }
            }),
          ),
        }),
      },
      canUseTool: async (name, input, context) => {
        const suggestions = context.suggestions ?? [];
        const reply = await options.ask({
          tool: name,
          input,
          reason: context.decisionReason ?? "",
          canRemember: suggestions.length > 0 && !context.suppressAlwaysAllowRule,
          signal: context.signal,
        });
        if (!reply.allow) return { behavior: "deny", message: reply.message };
        const updatedPermissions: PermissionUpdate[] | undefined = reply.remember
          ? suggestions
          : undefined;
        return { behavior: "allow", updatedInput: reply.input ?? input, updatedPermissions };
      },
      stderr: (data) => {
        stderr = (stderr + data).slice(-2000);
      },
      ...(coordinator ? { tools: COORDINATOR_TOOLS } : { disallowedTools: REPLACED_TOOLS }),
      ...(options.resume ? { resume: options.resume } : {}),
      ...(options.configRoot ? { projectConfigRoot: options.configRoot } : {}),
    };

    const emit = options.onEvent;
    const translator = new Translator(emit);
    const q: Query = query({ prompt: inbox, options: sdkOptions });

    const finish = (error: string | null) => {
      if (closed) return;
      closed = true;
      inbox.end();
      emit({ type: "closed", error });
    };

    void (async () => {
      try {
        for await (const message of q) if (!closed) translator.accept(message);
        finish(null);
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        finish(stderr.trim() ? `${text}\n${stderr.trim()}` : text);
      }
    })();

    q.supportedModels().then(
      (models) =>
        emit({
          type: "models",
          models: models
            .filter((m) => m.value !== "default")
            .map((m) => ({
              value: m.value,
              label: modelLabel(m.resolvedModel, m.displayName),
              efforts: (m.supportedEffortLevels ?? []) as Effort[],
            })),
        }),
      // the list is a nicety; a session that failed to start reports itself
      () => {},
    );

    return {
      send(uuid, text, { from, reply = true }) {
        inbox.push({
          type: "user",
          uuid: uuid as SDKUserMessage["uuid"],
          parent_tool_use_id: null,
          message: { role: "user", content: text },
          ...(from === "owner" ? { origin: { kind: "human" } } : { client_composed: true }),
          ...(from === "report" ? { isSynthetic: true } : {}),
          ...(reply ? {} : { shouldQuery: false }),
        });
      },
      async interrupt() {
        await q.interrupt();
      },
      async setChoice(choice) {
        await q.setModel(choice.model);
        await q.applyFlagSettings({ effortLevel: choice.effort });
      },
      async setPermissionMode(mode) {
        await q.setPermissionMode(coordinator && mode !== "auto" ? "default" : mode);
      },
      close() {
        if (closed) return;
        closed = true;
        inbox.end();
        q.close();
      },
    };
  };
}

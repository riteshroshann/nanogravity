import { z } from "zod";
import type { Effort, Step } from "../shared/types";
import type { ProjectTool } from "./session";

export interface StartRequest {
  title: string;
  brief: string;
  messageIds: string[];
  isolate: boolean;
  folder: string | null;
  model: string | null;
  effort: Effort | null;
}

export interface CoordinatorActions {
  start(request: StartRequest): Promise<string>;
  message(thread: string, text: string, messageIds: string[]): string;
  suggest(threads: { title: string; brief: string }[]): string;
  list(): string;
  read(thread: string): string;
  update(
    thread: string,
    change: { title?: string; state?: "resolved" | "open" | "stopped" },
  ): string;
  remember(note: string): string;
  rewriteMemory(text: string): string;
  stayQuiet(): string;
}

export interface ThreadActions {
  setStatus(line: string, steps: Step[] | null): string;
  shareFile(path: string, title: string): string;
  linkPullRequest(url: string): Promise<string>;
  remember(note: string): string;
}

/** keeps the handler's argument types tied to its schema */
function define<S extends z.ZodRawShape>(
  name: string,
  description: string,
  schema: S,
  run: (args: z.infer<z.ZodObject<S>>) => string | Promise<string>,
): ProjectTool {
  const parser = z.object(schema);
  return { name, description, schema, run: async (args) => run(parser.parse(args)) };
}

const thread = z.string().describe("Thread id, such as t3");
const messageIds = z
  .array(z.string())
  .default([])
  .describe("Ids of the owner's messages to pass along word for word");
const note = z.string().min(1).max(500).describe("One plain sentence");

export function coordinatorTools(actions: CoordinatorActions): ProjectTool[] {
  return [
    define(
      "start_thread",
      "Start a thread: a separate Claude Code session that does one piece of work and reports back.",
      {
        title: z.string().min(1).max(80).describe("Short, says the outcome"),
        brief: z.string().min(1).describe("What the owner's words leave out"),
        message_ids: messageIds,
        isolate: z.boolean().default(false).describe("Work in its own git worktree"),
        folder: z
          .string()
          .optional()
          .describe("Absolute folder to work in, when it isn't the project folder"),
        model: z.enum(["opus", "sonnet", "haiku", "fable"]).optional(),
        effort: z.enum(["low", "medium", "high", "xhigh", "max"]).optional(),
      },
      (a) =>
        actions.start({
          title: a.title,
          brief: a.brief,
          messageIds: a.message_ids,
          isolate: a.isolate,
          folder: a.folder ?? null,
          model: a.model ?? null,
          effort: a.effort ?? null,
        }),
    ),
    define(
      "message_thread",
      "Send a follow-up to an existing thread. Reopens it when it was idle or resolved.",
      { thread, text: z.string().min(1), message_ids: messageIds },
      (a) => actions.message(a.thread, a.text, a.message_ids),
    ),
    define(
      "suggest_threads",
      "Show the owner threads they can start with one click. Nothing runs until they do.",
      {
        threads: z
          .array(z.object({ title: z.string().min(1).max(80), brief: z.string().min(1) }))
          .min(1)
          .max(8),
      },
      (a) => actions.suggest(a.threads),
    ),
    define("list_threads", "List every thread with its state.", {}, () => actions.list()),
    define(
      "read_thread",
      "Read the recent conversation inside a thread when its report isn't enough.",
      { thread },
      (a) => actions.read(a.thread),
    ),
    define(
      "update_thread",
      "Rename, resolve, reopen or stop a thread.",
      {
        thread,
        title: z.string().min(1).max(80).optional(),
        state: z.enum(["resolved", "open", "stopped"]).optional(),
      },
      (a) => actions.update(a.thread, { title: a.title, state: a.state }),
    ),
    define(
      "remember",
      "Save a lasting decision, preference or pitfall to project memory.",
      { note },
      (a) => actions.remember(a.note),
    ),
    define(
      "rewrite_memory",
      "Replace the whole project memory, to correct, shorten or forget something.",
      { text: z.string().max(20000) },
      (a) => actions.rewriteMemory(a.text),
    ),
    define(
      "stay_quiet",
      "Finish without posting, when a report changes nothing for the owner. Write no text with it.",
      {},
      () => actions.stayQuiet(),
    ),
  ];
}

export function threadTools(actions: ThreadActions): ProjectTool[] {
  return [
    define(
      "set_status",
      "Say what is happening now, and keep the checklist current. Pass every step each time.",
      {
        line: z.string().min(1).max(120).describe("Shown beside the thread's title"),
        steps: z
          .array(
            z.object({ text: z.string().min(1), state: z.enum(["pending", "active", "done"]) }),
          )
          .max(20)
          .optional(),
      },
      (a) => actions.setStatus(a.line, a.steps ?? null),
    ),
    define(
      "share_file",
      "Put a file you made in the project's Context tab, where the owner can open it.",
      { path: z.string().min(1), title: z.string().min(1).max(100) },
      (a) => actions.shareFile(a.path, a.title),
    ),
    define(
      "link_pull_request",
      "Attach the GitHub pull request you opened, so its state is tracked.",
      { url: z.string() },
      (a) => actions.linkPullRequest(a.url),
    ),
    define(
      "remember",
      "Save something every later thread should know to project memory.",
      { note },
      (a) => actions.remember(a.note),
    ),
  ];
}

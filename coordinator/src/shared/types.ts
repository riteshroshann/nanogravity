export type Effort = "low" | "medium" | "high" | "xhigh" | "max";
export type PermissionMode = "auto" | "acceptEdits" | "default" | "plan";
export type ColorName =
  "clay" | "amber" | "moss" | "lagoon" | "sky" | "indigo" | "iris" | "rose" | "slate" | "ink";

export interface ModelChoice {
  model: string;
  effort: Effort;
}

export interface ModelOption {
  value: string;
  label: string;
  efforts: Effort[];
}

/** a file or folder the project can read, or something a thread produced */
export interface ContextFile {
  path: string;
  title: string;
  kind: "file" | "folder";
  /** thread id, or null when the owner added it */
  from: string | null;
  at: number;
}

export interface Usage {
  input: number;
  output: number;
  cached: number;
  /** client-side estimate at list price, not a bill */
  cost: number;
}

export interface ContextFill {
  used: number;
  window: number;
}

export interface ProjectMeta {
  id: string;
  name: string;
  color: ColorName;
  /** one of MARKS; projects made before there was a choice have none */
  icon?: string;
  folder: string;
  goal: string;
  instructions: string;
  coordinator: ModelChoice;
  threads: ModelChoice;
  permissionMode: PermissionMode;
  maxParallel: number;
  notifyFinished: boolean;
  resumeAfterLimit: boolean;
  paused: boolean;
  archived: boolean;
  files: ContextFile[];
  sessionId: string | null;
  usage: Usage;
  context: ContextFill | null;
  /** last time the owner looked at the project conversation */
  seenAt: number;
  createdAt: number;
  updatedAt: number;
  nextThread: number;
  /** thread reports the coordinator has not read yet */
  inbox: Report[];
  /** set while a usage limit holds the coordinator back */
  resumeAt: number | null;
}

export interface Report {
  thread: string;
  text: string;
  /** quiet reports wait for the next message instead of waking the coordinator */
  quiet: boolean;
}

export type ThreadStatus = "queued" | "working" | "idle" | "failed" | "resolved";

export interface Step {
  text: string;
  state: "pending" | "active" | "done";
}

export type PullRequestState = "draft" | "open" | "landing" | "merged" | "closed";

export interface PullRequest {
  url: string;
  state: PullRequestState;
}

export interface Thread {
  id: string;
  title: string;
  status: ThreadStatus;
  /** one line on what is happening, written by the thread */
  line: string;
  steps: Step[];
  choice: ModelChoice;
  cwd: string;
  worktree: { path: string; branch: string; repo: string } | null;
  pr: PullRequest | null;
  sessionId: string | null;
  usage: Usage;
  context: ContextFill | null;
  /** approvals and questions nobody has answered */
  pending: number;
  /** background shells and agents that outlive the turn */
  background: number;
  /** messages to deliver once the thread gets a slot */
  outbox: string[];
  /** set while a usage limit holds the thread back */
  resumeAt: number | null;
  createdAt: number;
  updatedAt: number;
  seenAt: number;
  resolvedAt: number | null;
}

export interface Question {
  question: string;
  header: string;
  multiSelect: boolean;
  options: { label: string; description: string }[];
}

export interface ToolEntry {
  id: string;
  name: string;
  summary: string;
  input: string;
  output: string | null;
  state: "running" | "done" | "error";
}

interface ItemBase {
  id: string;
  at: number;
}

export type Item = ItemBase &
  (
    | {
        type: "user";
        text: string;
        files: string[];
        /** true when the coordinator passed the owner's words along */
        forwarded?: boolean;
        /** quoted message this one answers */
        quote?: string;
      }
    | { type: "brief"; text: string }
    | {
        type: "assistant";
        text: string;
        streaming: boolean;
        /** threads whose reports prompted this message */
        about?: string[];
      }
    | { type: "tools"; entries: ToolEntry[] }
    | { type: "started"; threads: string[] }
    | { type: "suggested"; threads: Suggestion[] }
    | {
        type: "approval";
        tool: string;
        summary: string;
        detail: string;
        reason: string;
        canRemember: boolean;
        decision: "allowed" | "remembered" | "denied" | "expired" | null;
      }
    | {
        type: "question";
        questions: Question[];
        answers: Record<string, string> | null;
        expired?: boolean;
      }
    | { type: "notice"; tone: "info" | "error"; text: string }
  );

export type ItemOf<T extends Item["type"]> = Extract<Item, { type: T }>;

export interface Suggestion {
  title: string;
  brief: string;
  startedAs: string | null;
}

export type Group = "waiting" | "review" | "working" | "landing" | "queued" | "idle" | "resolved";

export const GROUPS: { id: Group; label: string }[] = [
  { id: "waiting", label: "Waiting on you" },
  { id: "review", label: "Ready for review" },
  { id: "working", label: "Working" },
  { id: "landing", label: "Landing" },
  { id: "queued", label: "Up next" },
  { id: "idle", label: "Idle" },
  { id: "resolved", label: "Resolved" },
];

export function groupOf(t: Thread): Group {
  if (t.status === "resolved") return "resolved";
  if (t.pending > 0 || t.status === "failed") return "waiting";
  if (t.status === "working" || t.background > 0) return "working";
  if (t.status === "queued") return "queued";
  if (t.pr?.state === "landing") return "landing";
  if (t.pr?.state === "open") return "review";
  return "idle";
}

/** the project conversation; every other channel is a thread id */
export const MAIN = "main";

export interface ProjectState {
  meta: ProjectMeta;
  threads: Thread[];
  /** the coordinator is mid-turn */
  busy: boolean;
  /** approvals and questions waiting in the project conversation itself */
  pending: number;
  memory: string;
}

export interface ProjectCard {
  id: string;
  name: string;
  color: ColorName;
  /** one of MARKS; projects made before there was a choice have none */
  icon?: string;
  folder: string;
  goal: string;
  archived: boolean;
  updatedAt: number;
  waiting: number;
  working: number;
}

export interface Preview {
  kind: "text" | "image" | "other" | "missing";
  body: string;
}

export type SettingsPatch = Partial<
  Pick<
    ProjectMeta,
    | "name"
    | "color"
    | "icon"
    | "goal"
    | "instructions"
    | "coordinator"
    | "threads"
    | "permissionMode"
    | "maxParallel"
    | "notifyFinished"
    | "resumeAfterLimit"
  >
>;

export interface NewProject {
  name: string;
  goal: string;
  folder: string;
  color: ColorName;
  /** one of MARKS; projects made before there was a choice have none */
  icon?: string;
}

/** everyone who can keep you company, in the order you choose from */
export const ANIMALS = {
  snow: "White wolf",
  wolf: "Gray wolf",
  fox: "Fox",
  corgi: "Corgi",
  volt: "Volt the spark gecko",
  polar: "Polar bear",
  bear: "Brown bear",
  panda: "Panda",
  redpanda: "Red panda",
  capybara: "Capybara",
  cat: "Cat",
  tiger: "Tiger",
  lion: "Lion",
  elephant: "Elephant",
  deer: "Deer",
  rabbit: "Rabbit",
  hedgehog: "Hedgehog",
  owl: "Owl",
  duck: "Duckling",
  penguin: "Penguin",
  frog: "Frog",
  turtle: "Turtle",
  axolotl: "Axolotl",
  whale: "Whale",
};
export type Species = keyof typeof ANIMALS;
/** who keeps you company above the message box */
export type Companion = Species | "none";
export const COMPANIONS = [...Object.keys(ANIMALS), "none"] as Companion[];
export const COMPANION_NAMES: Record<Companion, string> = { ...ANIMALS, none: "None" };
/** what it does all day: act out the work, or something of its own */
export type Habit = "auto" | "calm" | "play" | "sleep";
export const HABITS: { value: Habit; label: string }[] = [
  { value: "auto", label: "Follows the work" },
  { value: "calm", label: "Calm" },
  { value: "play", label: "Playful" },
  { value: "sleep", label: "Asleep" },
];
/** the parts of a companion you can choose */
export interface Pet {
  animal: Companion;
  habit: Habit;
}

export type ToHost =
  | { type: "ready" }
  | { type: "home" }
  | { type: "createProject"; project: NewProject }
  | { type: "openProject"; id: string }
  | { type: "pickFolder" }
  | { type: "openChannel"; channel: string | null }
  | { type: "seen"; channel: string }
  | { type: "send"; channel: string; text: string; files: string[]; quote?: string }
  | { type: "stop"; channel: string }
  | { type: "approve"; channel: string; item: string; decision: "allow" | "remember" | "deny" }
  | { type: "answer"; channel: string; item: string; answers: Record<string, string> }
  | { type: "startSuggestion"; item: string; index: number | null }
  | {
      type: "thread";
      id: string;
      action: "resolve" | "reopen" | "retry" | "delete" | "openInTerminal" | "openFolder";
    }
  | { type: "renameThread"; id: string; title: string }
  | { type: "threadModel"; id: string; choice: ModelChoice }
  | { type: "settings"; patch: SettingsPatch }
  | { type: "memory"; text: string }
  | { type: "pause"; paused: boolean }
  | { type: "archiveProject"; id: string; archived: boolean }
  | { type: "deleteProject"; id: string }
  | { type: "restartCoordinator" }
  | { type: "pet"; pet: Partial<Pet> }
  | { type: "attach"; channel: string }
  | { type: "pasteImage"; channel: string; name: string; data: string }
  | { type: "addContext"; kind: "file" | "folder" }
  | { type: "removeContext"; path: string }
  | { type: "preview"; path: string }
  | { type: "openFile"; path: string }
  | { type: "openUrl"; url: string }
  | { type: "copy"; text: string };

export type ToView =
  | { type: "home"; projects: ProjectCard[]; folder: string }
  | { type: "blocked"; name: string }
  | { type: "project"; state: ProjectState; models: ModelOption[] }
  | { type: "items"; channel: string; items: Item[]; seenAt: number }
  | { type: "item"; channel: string; item: Item }
  | { type: "folder"; path: string }
  | { type: "pet"; pet: Pet }
  | { type: "attached"; channel: string; files: string[] }
  | { type: "preview"; path: string; preview: Preview }
  | { type: "openChannel"; channel: string }
  | { type: "error"; text: string };

export const DEFAULT_MODELS: ModelOption[] = ["opus", "sonnet", "haiku"].map((value) => ({
  value,
  label: value[0]?.toUpperCase() + value.slice(1),
  efforts: ["low", "medium", "high", "xhigh", "max"],
}));

export const emptyUsage = (): Usage => ({ input: 0, output: 0, cached: 0, cost: 0 });

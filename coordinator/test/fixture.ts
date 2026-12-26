import {
  emptyUsage,
  type Item,
  type ProjectState,
  type Step,
  type Thread,
  type ToView,
} from "../src/shared/types";

const MIN = 60_000;
const HOUR = 60 * MIN;
const now = Date.now();
const steps = (done: number, texts: string[]): Step[] =>
  texts.map((text, i) => ({ text, state: i < done ? "done" : i === done ? "active" : "pending" }));

const thread = (id: string, title: string, over: Partial<Thread>): Thread => ({
  id,
  title,
  status: "idle",
  line: "",
  steps: [],
  choice: { model: "sonnet", effort: "medium" },
  cwd: "C:\\work\\ais",
  worktree: null,
  pr: null,
  sessionId: "s",
  usage: { input: 81_000, output: 24_000, cached: 1_400_000, cost: 1.42 },
  context: { used: 88_000, window: 200_000 },
  pending: 0,
  background: 0,
  outbox: [],
  resumeAt: null,
  createdAt: now - 9 * HOUR,
  updatedAt: now - 20 * HOUR,
  seenAt: now,
  resolvedAt: null,
  ...over,
});

const threads: Thread[] = [
  thread("t1", "Build six safety measurement repos", {
    line: "All six built, waiting on two answers",
    updatedAt: now - 8 * MIN,
    steps: steps(8, [
      "edge-safety-bench: preregistration, harness, 16 tests, smoke test on a local model, README",
      "safety-neuro-quantum (private): protocol, search strings, reference checker, paper skeleton",
      "CI green on all six, no secrets in any history",
      "Every quick start run from a fresh clone",
      "Final table and ranking",
      "Literature review",
      "Issues filed",
      "Links checked",
    ]),
  }),
  thread("t2", "Update Obsidian with six repos", {
    status: "working",
    line: "Linking notes to each repo",
    updatedAt: now - 2 * MIN,
    steps: steps(2, [
      "Read the vault",
      "Write the notes",
      "Link them",
      "Check nothing else changed",
    ]),
  }),
  thread("t3", "Tidy the nanoswarm GitHub repo", {
    line: "Asking before deleting old branches",
    pending: 1,
    status: "working",
    updatedAt: now - 5 * MIN,
    seenAt: now - HOUR,
    worktree: {
      path: "C:\\w\\t3",
      branch: "thread/tidy-the-nanoswarm-repo-t3",
      repo: "C:\\work\\ais",
    },
  }),
  thread("t4", "Fix flaky tokenizer test", {
    line: "12 tests pass, pull request is up",
    pr: { url: "https://github.com/a/b/pull/12", state: "open" },
    updatedAt: now - 3 * HOUR,
    seenAt: now - 5 * HOUR,
  }),
  thread("t5", "Get swarm study into Nature", {
    line: "Paper rewritten: formal theory, 14 new refs, 216-word abstract",
  }),
  thread("t6", "Plan a publishable swarm research project", {
    line: "Free options for sycophancy pilot and scaled-down flagship study",
    updatedAt: now - 120 * HOUR,
  }),
  thread("t7", "Benchmark the small models overnight", { status: "queued" }),
  thread("t8", "Collect reading list", { status: "resolved", updatedAt: now - 200 * HOUR }),
];

const file = (path: string, title: string, from: string | null, hours: number) => ({
  path,
  title,
  kind: "file" as const,
  from,
  at: now - hours * HOUR,
});

export const project: ProjectState = {
  busy: false,
  pending: 0,
  memory:
    "- Every repo is public except safety-neuro-quantum\n- Commit and push every small step\n",
  threads,
  meta: {
    id: "ais",
    name: "ais",
    color: "clay",
    folder: "C:\\Users\\ritesh\\Desktop\\AI Alignment",
    goal: "Six small repos that measure when a safety result stops being true",
    instructions: "Run the tests before you call work done, and paste the summary line.",
    coordinator: { model: "opus", effort: "low" },
    threads: { model: "sonnet", effort: "medium" },
    permissionMode: "auto",
    maxParallel: 3,
    notifyFinished: true,
    resumeAfterLimit: true,
    paused: false,
    archived: false,
    files: [
      file("nature.md", "Nature plan: the colleague effect", "t5", 24),
      file("playbook.md", "Swarm research playbook", "t6", 120),
      file("code.md", "Acyclic Labs: public code analysis", "t6", 121),
      file("brief.md", "Multi-agent frontier research brief", "t6", 122),
      file(
        "C:\\Users\\ritesh\\Desktop\\swarm-paper-draft-v3.pdf",
        "swarm-paper-draft-v3.pdf",
        null,
        30,
      ),
    ],
    sessionId: "x",
    usage: { input: 40_000, output: 9_000, cached: 700_000, cost: 0.61 },
    context: { used: 61_000, window: 200_000 },
    seenAt: now - 30 * MIN,
    createdAt: now,
    updatedAt: now,
    nextThread: 9,
    inbox: [],
    resumeAt: null,
  },
};

let n = 0;
const at = (minutes: number) => ({ id: `i${n++}`, at: now - minutes * MIN });

const main: Item[] = [
  {
    ...at(300),
    type: "user",
    text: "Build the six safety repos, all public except the neuro quantum one.",
    files: [],
  },
  {
    ...at(299),
    type: "assistant",
    text: "One thread takes all six, so the shared parts stay consistent.",
    streaming: false,
  },
  { ...at(299), type: "started", threads: ["t1"] },
  {
    ...at(60),
    type: "assistant",
    streaming: false,
    about: ["t1"],
    text: "All six repos are built and pushed.\n\n**Needs you**\n\n1. **nanoprobe:** which published probe should it replicate? I recommend option A in [the notes](https://example.com), on Qwen3-1.7B. It needs your OK for a 4.08 GB download.\n2. **attribution-gap:** should the full run start? It takes about 6.5 hours and doesn’t need the GPU. Fill in “My prediction” in its [PREREG.md](PREREG.md) first.\n\nYour laptop’s GPU is also stuck at 210 of 3,105 MHz while plugged in, so check its power or silent mode before any GPU run.",
  },
  { ...at(40), type: "user", text: "Obsidian updated?", files: [] },
  {
    ...at(39),
    type: "assistant",
    text: "Not yet. The six repos are finished, so I’m starting the Obsidian update now.",
    streaming: false,
  },
  { ...at(39), type: "started", threads: ["t2"] },
  {
    ...at(8),
    type: "assistant",
    streaming: false,
    about: ["t2"],
    text: "Your Obsidian vault is now updated with all six repos, and your existing text is unchanged. Start with the note `05 Research/AI safety/When a safety measurement stops being true`, which also lists four things you can already write about.\n\nTwo decisions are still yours: which probe nanoprobe should replicate, and whether to start the 6.5-hour attribution-gap run.",
  },
];

const inThread: Item[] = [
  {
    ...at(300),
    type: "user",
    forwarded: true,
    files: [],
    text: "Make sure to have substantial amount of work in each one of those repos. First of all, create those repos and create the readmes and everything, and then every small thing you commit and push.",
  },
  {
    ...at(300),
    type: "user",
    forwarded: true,
    files: [],
    text: "Sure, all these 6 repos are public.",
  },
  {
    ...at(300),
    type: "user",
    forwarded: true,
    files: ["C:\\notes\\plan.md"],
    text: "The quantum safety neuro quantum thing, keep that as private.",
  },
  {
    ...at(300),
    type: "brief",
    text: "Create six repositories under `AI Alignment`. Each needs a README, tests and CI.",
  },
  {
    ...at(180),
    type: "tools",
    entries: [
      {
        id: "a",
        name: "Bash",
        summary: "Run the test suites",
        input: "just check",
        output: "61 passed",
        state: "done",
      },
      {
        id: "b",
        name: "Read",
        summary: "Read PREREG.md",
        input: "PREREG.md",
        output: "…",
        state: "done",
      },
      {
        id: "c",
        name: "Bash",
        summary: "Push all six",
        input: "git push",
        output: "rejected",
        state: "error",
      },
    ],
  },
  {
    ...at(20),
    type: "assistant",
    streaming: false,
    text: "All six repos are built, and I need two answers from you: **which probe should nanoprobe replicate, and may I download 4.08 GB for it?** I recommend option A in [the notebook](notes.ipynb), a published probe on Qwen3-1.7B.\n\n| Repo | Tests | CI |\n|---|---|---|\n| edge-safety-bench | 16 | green |\n| nanoprobe | 9 | green |",
  },
];

const waiting: Item[] = [
  { ...at(30), type: "brief", text: "Tidy the repo." },
  {
    ...at(29),
    type: "tools",
    entries: [
      {
        id: "a",
        name: "Bash",
        summary: "List merged branches",
        input: "git branch --merged",
        output: "old-ui",
        state: "done",
      },
    ],
  },
  {
    ...at(28),
    type: "question",
    answers: null,
    questions: [
      {
        header: "License",
        multiSelect: false,
        question: "Which license should the repo use?",
        options: [
          { label: "MIT", description: "Short and permissive" },
          { label: "Apache 2.0", description: "Permissive, with a patent grant" },
        ],
      },
    ],
  },
  {
    ...at(27),
    type: "approval",
    tool: "Bash",
    summary: "Delete merged branches",
    detail: "git push origin --delete old-ui old-docs",
    reason: "Deletes branches on the remote",
    canRemember: true,
    decision: null,
  },
];

const suggested: Item[] = [
  {
    ...at(3),
    type: "user",
    text: "What could we do next? Propose, don’t start.",
    files: [],
    quote: "All six repos are built and pushed.",
  },
  { ...at(2), type: "assistant", text: "Two pieces stand on their own.", streaming: false },
  {
    ...at(2),
    type: "suggested",
    threads: [
      { title: "Write the launch post", brief: "Draft it.", startedAs: null },
      { title: "Add a results page", brief: "Build it.", startedAs: null },
    ],
  },
  {
    ...at(1),
    type: "notice",
    tone: "error",
    text: "You reached your usage limit. This continues by itself after it resets, Sat 2:30 PM.",
  },
];

const models = [
  { value: "opus", label: "Opus 5.6", efforts: ["low", "medium", "high", "xhigh", "max"] as const },
  {
    value: "sonnet",
    label: "Sonnet 5.6",
    efforts: ["low", "medium", "high", "xhigh", "max"] as const,
  },
  {
    value: "haiku",
    label: "Haiku 5.5",
    efforts: ["low", "medium", "high", "xhigh", "max"] as const,
  },
].map((m) => ({ ...m, efforts: [...m.efforts] }));

const previews: ToView[] = project.meta.files.map((f) => ({
  type: "preview",
  path: f.path,
  preview: {
    kind: "text",
    body: `${f.title}\n\nDirection. Keep the finding you already have and make it general: a language model that is told it has colleagues writes different code, every test still passes, and the pieces no longer fit. The finding is surprising, it has a clean causal test, and it matters to everyone who evaluates AI agents alone and then deploys them together.`,
  },
}));

const open: ToView[] = [
  { type: "pet", pet: { animal: "wolf", habit: "auto" } },
  { type: "project", state: project, models },
  { type: "items", channel: "main", items: main, seenAt: now - 30 * MIN },
  ...previews,
];
const fresh: ProjectState = {
  ...project,
  threads: [],
  meta: {
    ...project.meta,
    name: "Payments API",
    color: "sky",
    icon: "sparkle",
    files: [],
    usage: emptyUsage(),
    context: null,
  },
};

/** every screen worth looking at: the messages that produce it, then what to click */
export const scenes: Record<string, { messages: ToView[]; click?: string[] }> = {
  threads: { messages: open },
  thread: {
    messages: [
      ...open,
      { type: "openChannel", channel: "t1" },
      { type: "items", channel: "t1", items: inThread, seenAt: now },
    ],
  },
  waiting: {
    messages: [
      { type: "project", state: { ...project, busy: true }, models },
      { type: "items", channel: "main", items: suggested, seenAt: now },
      { type: "openChannel", channel: "t3" },
      { type: "items", channel: "t3", items: waiting, seenAt: now },
    ],
  },
  context: { messages: open, click: ["Context"] },
  settings: { messages: open, click: ["Settings"] },
  empty: {
    messages: [
      { type: "project", state: fresh, models },
      { type: "items", channel: "main", items: [], seenAt: now },
    ],
  },
  first: { messages: [{ type: "home", projects: [], folder: "C:\\Users\\ritesh\\Desktop\\cric" }] },
  home: {
    messages: [
      {
        type: "home",
        folder: "",
        projects: [
          {
            id: "a",
            name: "ais",
            color: "clay",
            folder: "x",
            goal: project.meta.goal,
            archived: false,
            updatedAt: now,
            waiting: 1,
            working: 2,
          },
          {
            id: "b",
            name: "Acyclic",
            color: "rose",
            icon: "orbit",
            folder: "C:\\work\\swarm",
            goal: "",
            archived: false,
            updatedAt: now - 20 * HOUR,
            waiting: 0,
            working: 0,
          },
          {
            id: "c",
            name: "cric",
            color: "moss",
            icon: "gamepad",
            folder: "C:\\work\\cric",
            goal: "Ball-by-ball model",
            archived: true,
            updatedAt: now - 90 * HOUR,
            waiting: 0,
            working: 0,
          },
        ],
      },
    ],
  },
};

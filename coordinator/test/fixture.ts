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
  cwd: "C:\\work\\kite",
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
  thread("t1", "Measure six kinds of kite line", {
    line: "All six measured, waiting on two answers",
    updatedAt: now - 8 * MIN,
    steps: steps(8, [
      "Rig: one frame, one spring scale, 16 tests, a dry run indoors",
      "Protocol: how long to hang each weight, and when to stop",
      "Tests green on all six",
      "Every script run from a fresh clone",
      "Final table and ranking",
      "What others measured",
      "Issues filed",
      "Links checked",
    ]),
  }),
  thread("t2", "Write the notes for six lines", {
    status: "working",
    line: "Linking notes to each line",
    updatedAt: now - 2 * MIN,
    steps: steps(2, [
      "Read the old notes",
      "Write the notes",
      "Link them",
      "Check nothing else changed",
    ]),
  }),
  thread("t3", "Tidy the kite repo", {
    line: "Asking before deleting old branches",
    pending: 1,
    status: "working",
    updatedAt: now - 5 * MIN,
    seenAt: now - HOUR,
    worktree: {
      path: "C:\\w\\t3",
      branch: "thread/tidy-the-kite-repo-t3",
      repo: "C:\\work\\kite",
    },
  }),
  thread("t4", "Fix the flaky wind test", {
    line: "12 tests pass, pull request is up",
    pr: { url: "https://github.com/a/b/pull/12", state: "open" },
    updatedAt: now - 3 * HOUR,
    seenAt: now - 5 * HOUR,
  }),
  thread("t5", "Write up the tail study", {
    line: "Second draft: shorter, with two new figures",
  }),
  thread("t6", "Plan a summer of test flights", {
    line: "Three beaches that are free, and one that needs a permit",
    updatedAt: now - 120 * HOUR,
  }),
  thread("t7", "Run the wind model overnight", { status: "queued" }),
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
  memory: "- Lines are measured dry\n- Commit every small step\n",
  threads,
  meta: {
    id: "kite",
    name: "kite",
    color: "clay",
    folder: "C:\\work\\kite",
    goal: "A kite that flies itself in light wind",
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
      file("tails.md", "What a longer tail does", "t5", 24),
      file("flying.md", "How we fly", "t6", 120),
      file("sails.md", "Sails others have made", "t6", 121),
      file("brief.md", "The brief", "t6", 122),
      file("C:\\work\\tail-study-draft-3.pdf", "tail-study-draft-3.pdf", null, 30),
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
    text: "Measure the six lines, and keep the raw numbers.",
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
    text: "All six lines are measured.\n\n**Needs you**\n\n1. **Dyneema:** which knot should it be tested with? I recommend the bowline in [the notes](https://example.com). It needs another 4 hours of hanging.\n2. **Nylon:** should the long run start? It takes about 6.5 hours. Fill in “My guess” in [GUESS.md](GUESS.md) first.\n\nThe spring scale also reads 40 g with nothing on it, so set it to zero before any run.",
  },
  { ...at(40), type: "user", text: "Notes updated?", files: [] },
  {
    ...at(39),
    type: "assistant",
    text: "Not yet. The six lines are finished, so I’m starting the notes now.",
    streaming: false,
  },
  { ...at(39), type: "started", threads: ["t2"] },
  {
    ...at(8),
    type: "assistant",
    streaming: false,
    about: ["t2"],
    text: "The notes now cover all six lines, and what you had written is unchanged. Start with `Lines/Which one to fly`, which also lists four things worth trying next.\n\nTwo decisions are still yours: which knot to test, and whether to start the 6.5-hour run.",
  },
];

const inThread: Item[] = [
  {
    ...at(300),
    type: "user",
    forwarded: true,
    files: [],
    text: "Make a folder for each line first, with a short readme in each. Then measure them one at a time, and commit after every one.",
  },
  {
    ...at(300),
    type: "user",
    forwarded: true,
    files: [],
    text: "Yes, use the same weights for all six.",
  },
  {
    ...at(300),
    type: "user",
    forwarded: true,
    files: ["C:\\notes\\plan.md"],
    text: "Leave the old nylon one out, it is worn.",
  },
  {
    ...at(300),
    type: "brief",
    text: "Measure six lines under `lines/`. Each needs a readme, its numbers and a test.",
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
        summary: "Read GUESS.md",
        input: "GUESS.md",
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
    text: "All six lines are measured, and I need two answers from you: **which knot should Dyneema be tested with, and may it hang for another 4 hours?** I recommend the bowline in [the notebook](notes.ipynb).\n\n| Line | Tests | Breaks at |\n|---|---|---|\n| Dyneema | 16 | 45 kg |\n| Nylon | 9 | 11 kg |",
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
    quote: "All six lines are measured.",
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
    body: `${f.title}\n\nA longer tail steadies a kite until the wind drops, and then it only weighs it down. The turn comes sooner than expected, it shows in every one of the six lines, and it is easy to try again on any beach.`,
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
    name: "A second kite",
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
  first: { messages: [{ type: "home", projects: [], folder: "C:\\work\\boat" }] },
  home: {
    messages: [
      {
        type: "home",
        folder: "",
        projects: [
          {
            id: "a",
            name: "kite",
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
            name: "Lighthouse",
            color: "rose",
            icon: "orbit",
            folder: "C:\\work\\lighthouse",
            goal: "",
            archived: false,
            updatedAt: now - 20 * HOUR,
            waiting: 0,
            working: 0,
          },
          {
            id: "c",
            name: "tides",
            color: "moss",
            icon: "gamepad",
            folder: "C:\\work\\tides",
            goal: "When the beach is wide enough",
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

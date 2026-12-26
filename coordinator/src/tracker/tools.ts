import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { contain } from "../engine/prompts";
import { matcher } from "./query";
import type { Tracker } from "./tracker";
import type { Trackers } from "./trackers";
import {
  currentCycle,
  dayOf,
  type Edit,
  type Item,
  type Link,
  type Moment,
  PRIORITIES,
  STATES,
  TYPES,
} from "./types";

const LIMIT = 24_000;
const SHOWN = 150;

const say = (text: string) => ({
  content: [{ type: "text" as const, text: contain(text).slice(0, LIMIT) }],
});

/** set in, so no line of it can pass for one of the tracker's own */
const quoted = (text: string): string => text.trim().replace(/^/gm, "  ");
const flat = (text: string): string => text.replace(/\s+/g, " ").trim();

const line = (i: Item): string =>
  [
    `${i.key} [${i.state}] ${flat(i.title)}`,
    i.type !== "task" && i.type,
    i.priority !== "none" && i.priority,
    i.labels.length && i.labels.map((l) => `#${flat(l)}`).join(" "),
    i.due && `due ${i.due}`,
    i.assignee && `for ${flat(i.assignee)}`,
    i.gate && "needs the owner's approval",
  ]
    .filter(Boolean)
    .join(" · ");

const Task = z.object({
  key: z
    .string()
    .optional()
    .describe("The item to change, such as NANO-4. Leave out for a new one."),
  ref: z
    .string()
    .optional()
    .describe("A name for a new item, so later ones in this call can point at it."),
  title: z.string().optional(),
  body: z.string().optional().describe("Markdown: what it is, and how to tell that it is done."),
  type: z.enum(TYPES).optional(),
  state: z.enum(STATES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  labels: z.array(z.string()).optional(),
  parent: z.string().nullable().optional().describe("Key or ref of the item this is a part of."),
  cycle: z.string().nullable().optional().describe("Name of a cycle, or current."),
  start: z.string().nullable().optional().describe("2026-12-31"),
  due: z.string().nullable().optional().describe("2026-12-31"),
  estimate: z.number().nullable().optional(),
  blockedBy: z.array(z.string()).optional().describe("Keys or refs of what has to come first."),
  related: z.array(z.string()).optional(),
  links: z
    .array(z.object({ title: z.string(), to: z.string() }))
    .optional()
    .describe("Web addresses, or files as paths in the project."),
  assignee: z.string().optional().describe("you is the owner; claude is Claude."),
  gate: z
    .boolean()
    .optional()
    .describe("The owner has to approve it before it counts as done. Can be set, not lifted."),
  comment: z.string().optional().describe("Progress, a finding or a decision, kept with the item."),
});
type Task = z.infer<typeof Task>;

/** lets an agent plan and keep up the work of the project it runs in */
export function addTools(
  server: McpServer,
  trackers: Trackers,
  /** the project this runs in, which is the only one there is to it */
  here: () => string,
): void {
  const agent = (): string =>
    (server.server.getClientVersion()?.name ?? "agent").replace(/-code$/, "");

  server.registerTool(
    "tasks",
    {
      description:
        "The project's tracker: tasks, bugs, epics, ideas and notes, with cycles. Narrow it with words and filters such as state:todo,doing type:bug label:ui priority:high cycle:current is:blocked is:overdue due:<2026-12-31; a minus in front means not.",
      inputSchema: { query: z.string().default("is:open") },
      annotations: { readOnlyHint: true },
    },
    ({ query }) => {
      const tracker = trackers.current(here());
      const [items, cycles] = [tracker.all(), tracker.allCycles()];
      const found = items
        .filter(matcher(query, { items, cycles }))
        .sort((a, b) => STATES.indexOf(a.state) - STATES.indexOf(b.state) || a.order - b.order);
      const now = currentCycle(cycles);
      return say(
        [
          now && `Current cycle: ${flat(now.name)}, until ${now.end}. ${flat(now.goal)}`.trim(),
          found.slice(0, SHOWN).map(line).join("\n") ||
            (items.length ? "Nothing matches." : "The tracker is empty."),
          found.length > SHOWN && `${found.length - SHOWN} more. Narrow the query to see them.`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      );
    },
  );

  server.registerTool(
    "task",
    {
      description:
        "One item of the tracker in full: its text, parts, what it waits for, comments and history.",
      inputSchema: { key: z.string() },
      annotations: { readOnlyHint: true },
    },
    ({ key }) => {
      const id = here();
      const tracker = trackers.current(id);
      const item = named(tracker, key);
      const all = tracker.all();
      const list = (title: string, items: (Item | undefined)[]) => {
        const there = items.filter((i) => i !== undefined);
        return there.length ? `${title}:\n${there.map(line).join("\n")}` : "";
      };
      const { moments, mentions } = trackers.trail(id, item.id);
      return say(
        [
          line(item),
          `Made by ${item.by} on ${dayOf(item.created)}`,
          item.body && `Text:\n${quoted(item.body)}`,
          list("Part of", [item.parent ? tracker.item(item.parent) : undefined]),
          list(
            "Parts",
            all.filter((i) => i.parent === item.id),
          ),
          list(
            "Waits for",
            item.blockedBy.map((i) => tracker.item(i)),
          ),
          list(
            "Holds up",
            all.filter((i) => i.blockedBy.includes(item.id)),
          ),
          list(
            "Related",
            item.related.map((i) => tracker.item(i)),
          ),
          item.links.map((l) => `Link: ${flat(l.title)} ${flat(l.to)}`).join("\n"),
          moments.slice(-40).map(told).filter(Boolean).join("\n"),
          mentions.length &&
            `Comes up in:\n${mentions.map((m) => `${m.kind} ${flat(m.title)} (${dayOf(m.at)})`).join("\n")}`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      );
    },
  );

  server.registerTool(
    "save_tasks",
    {
      description:
        "Add items to the tracker or change them, several at once. To split work up, give each part the item's key as its parent, and say with blockedBy what has to come first. While working on an item, set it to doing, comment on what you find, and set it to done once it is checked. Leave out what doesn't change.",
      inputSchema: { tasks: z.array(Task).min(1).max(60) },
    },
    ({ tasks }) => {
      const tracker = trackers.of(here());
      const refs = new Map<string, string>();
      const saved: string[] = [];
      for (const task of tasks)
        try {
          const id = save(tracker, task, refs, agent());
          if (task.ref) refs.set(task.ref, id);
          saved.push(line(tracker.item(id) as Item));
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          throw new Error(
            `${task.key ?? task.title ?? "An item"} wasn't saved: ${reason}${saved.length ? `\nSaved before it:\n${saved.join("\n")}` : ""}`,
          );
        }
      return say(`Saved:\n${saved.join("\n")}`);
    },
  );

  server.registerTool(
    "save_cycle",
    {
      description:
        "Add a cycle (a sprint) or change the one with that name. Put items in it with save_tasks.",
      inputSchema: {
        name: z.string(),
        goal: z.string().optional(),
        start: z.string().optional().describe("2026-12-31"),
        end: z.string().optional().describe("2026-12-31"),
      },
    },
    ({ name, ...set }) => {
      const tracker = trackers.of(here());
      // "current" is how to find one, not what to call it
      const known = cycleOf(tracker, name);
      if (!known && name === "current") throw new Error("No cycle is under way. Give it a name.");
      tracker.agent(agent(), [{ on: "cycle", target: known, set: known ? set : { name, ...set } }]);
      return say(`Saved ${name}.`);
    },
  );

  server.registerTool(
    "whiteboard",
    {
      description: "What is written on the project's whiteboard, and which boxes point at which.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    () => say(trackers.whiteboard(here()).outline() || "Nothing is written on the whiteboard."),
  );

  server.registerTool(
    "draw",
    {
      description:
        "Put a diagram on the project's whiteboard, written in Mermaid. Flowcharts become shapes the owner can move and edit. It appears beside what is there.",
      inputSchema: { mermaid: z.string().min(1).max(20_000) },
    },
    ({ mermaid }) => {
      trackers.whiteboard(here()).leave(mermaid);
      return say("Drawn. It shows on the whiteboard as soon as that is open.");
    },
  );
}

function named(tracker: Tracker, key: string): Item {
  const item = tracker.find(key);
  if (!item) throw new Error(`There is no ${key} in this project.`);
  return item;
}

function cycleOf(tracker: Tracker, name: string): string | undefined {
  const cycles = tracker.allCycles();
  const wanted = name.trim().toLowerCase();
  return (
    cycles.find((c) => c.name.toLowerCase() === wanted) ??
    (wanted === "current" ? currentCycle(cycles) : undefined)
  )?.id;
}

function save(tracker: Tracker, task: Task, refs: Map<string, string>, by: string): string {
  const { key, ref, comment, parent, cycle, blockedBy, related, links, ...set } = task;
  const at = (name: string) => refs.get(name) ?? named(tracker, name).id;
  const fields: Record<string, unknown> = { ...set };
  if (parent !== undefined) fields.parent = parent && at(parent);
  if (blockedBy) fields.blockedBy = blockedBy.map(at);
  if (related) fields.related = related.map(at);
  if (links) fields.links = links satisfies Link[];
  if (cycle !== undefined) {
    fields.cycle = cycle && cycleOf(tracker, cycle);
    if (cycle && !fields.cycle) throw new Error(`There is no cycle called ${cycle}.`);
  }
  const edit: Edit = { on: "item", target: key ? named(tracker, key).id : undefined, set: fields };
  const id = tracker.agent(by, [edit]).targets[0] ?? edit.target;
  if (!id) throw new Error("There was nothing to save.");
  if (comment) tracker.agent(by, [{ on: "comment", set: { item: id, text: comment } }]);
  return id;
}

/** a moment of an item's history in a line, as an agent reads it */
function told({ at, by, text, fields }: Moment): string {
  const when = `[${dayOf(at)}] ${by}`;
  if (text !== undefined) return `${when}:\n${quoted(text)}`;
  const changes = (fields ?? []).flatMap(({ name, to }) =>
    typeof to === "string" && name !== "body" && !["parent", "cycle"].includes(name)
      ? [`${name} is now ${flat(to) || "empty"}`]
      : [],
  );
  return changes.length ? `${when}: ${changes.join(", ")}` : "";
}

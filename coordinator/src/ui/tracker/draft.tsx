import { useRef, useState } from "preact/hooks";
import type { Fields } from "../../tracker/types";
import {
  Label,
  PRIORITY_NAMES,
  PriorityMark,
  STATE_NAMES,
  StateMark,
  TYPE_NAMES,
  TypeMark,
  Who,
} from "./bits";
import {
  assigneeOptions,
  beside,
  cycleOptions,
  type Option,
  pick,
  priorityOptions,
  stateOptions,
  typeOptions,
} from "./picker";
import { act, labelsOf, put, state } from "./store";

/** a new item: a title is enough */
export function Draft({ start }: { start: Partial<Fields> }) {
  const [item, setItem] = useState<Partial<Fields>>({ type: "task", state: "todo", ...start });
  const title = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLTextAreaElement>(null);
  const before = useRef(document.activeElement as HTMLElement | null);
  const close = () => {
    put({ draft: null });
    before.current?.focus();
  };
  const save = async () => {
    if (!title.current?.value.trim()) return title.current?.focus();
    const set = { ...item, title: title.current.value, body: body.current?.value ?? "" };
    const [made] = await act([{ on: "item", set }]);
    if (!made) return;
    close();
    document.querySelector<HTMLElement>(`[data-item="${CSS.escape(made)}"]`)?.focus();
  };
  const field = (name: keyof Fields, title: string, options: Option[]) => (event: Event) =>
    pick({
      title,
      options,
      from: beside(event),
      choose: (id) => setItem({ ...item, [name]: id || (name === "cycle" ? null : "") }),
    });
  const labels = item.labels ?? [];
  return (
    <div
      class="veil shaded"
      onPointerDown={(e) => e.target === e.currentTarget && !title.current?.value && close()}
    >
      <div
        class="draft"
        role="dialog"
        aria-label="New item"
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") close();
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) void save();
        }}
      >
        <input
          ref={(input) => {
            if (input && !title.current) input.focus();
            title.current = input;
          }}
          class="draft-title"
          maxLength={300}
          placeholder="Title"
          aria-label="Title"
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.ctrlKey && !event.metaKey) void save();
          }}
        />
        <textarea
          ref={body}
          rows={4}
          placeholder="What it is, and how to tell that it is done"
          aria-label="Description"
        />
        <div class="draft-fields">
          <button
            type="button"
            class="chip"
            onClick={field("state", "State", stateOptions(item.state))}
          >
            <StateMark state={item.state ?? "todo"} /> {STATE_NAMES[item.state ?? "todo"]}
          </button>
          <button
            type="button"
            class="chip"
            onClick={field("type", "Type", typeOptions(item.type))}
          >
            <TypeMark type={item.type ?? "task"} /> {TYPE_NAMES[item.type ?? "task"]}
          </button>
          <button
            type="button"
            class="chip"
            onClick={field("priority", "Priority", priorityOptions(item.priority))}
          >
            <PriorityMark priority={item.priority ?? "none"} />
            {item.priority && item.priority !== "none" ? PRIORITY_NAMES[item.priority] : "Priority"}
          </button>
          <button
            type="button"
            class="chip"
            onClick={field("assignee", "Assign to", assigneeOptions(item.assignee ?? ""))}
          >
            {item.assignee ? <Who name={item.assignee} /> : "Assignee"}
          </button>
          <button
            type="button"
            class="chip"
            onClick={(event) => {
              let chosen = labels;
              const keep = (next: string[]) => {
                chosen = next;
                setItem((now) => ({ ...now, labels: next }));
              };
              pick({
                title: "Labels",
                many: true,
                from: beside(event),
                options: labelsOf(state.work?.items ?? []).map((l) => ({
                  id: l,
                  label: l,
                  on: labels.includes(l),
                })),
                choose: (l, on) => keep(on ? [...chosen, l] : chosen.filter((x) => x !== l)),
                make: (l) => keep([...chosen, l]),
              });
            }}
          >
            {labels.length ? labels.map((l) => <Label key={l} name={l} />) : "Labels"}
          </button>
          {(state.work?.cycles.length ?? 0) > 0 && (
            <button
              type="button"
              class="chip"
              onClick={field("cycle", "Cycle", cycleOptions(item.cycle))}
            >
              {state.work?.cycles.find((c) => c.id === item.cycle)?.name ?? "Cycle"}
            </button>
          )}
          <span class="spacer" />
          <button type="button" class="button quiet" onClick={close}>
            Cancel
          </button>
          <button type="button" class="button primary" onClick={() => void save()}>
            Add
          </button>
        </div>
      </div>
    </div>
  );
}

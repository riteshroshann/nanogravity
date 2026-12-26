import type { ComponentChildren } from "preact";
import { useRef, useState } from "preact/hooks";
import type { Fields } from "../../tracker/types";
import { Icon } from "../icons";
import { keepFocus, onVeil } from "../menu";
import {
  Label,
  PRIORITY_NAMES,
  PriorityMark,
  STATE_NAMES,
  StateMark,
  TYPE_NAMES,
  TypeMark,
  Who,
  whose,
} from "./bits";
import { useFocus } from "./fields";
import {
  assigneeOptions,
  beside,
  cycleOptions,
  type Option,
  pick,
  pickLabels,
  priorityOptions,
  stateOptions,
  typeOptions,
} from "./picker";
import { act, put, state } from "./store";

/** a new item: a title is enough */
export function Draft({ start }: { start: Partial<Fields> }) {
  const { unsent } = state;
  const [item, setItem] = useState<Partial<Fields>>({
    type: "task",
    state: "todo",
    ...unsent,
    ...start,
  });
  const title = useFocus<HTMLInputElement>();
  const busy = useRef(false);
  const body = useRef<HTMLTextAreaElement>(null);
  const before = useRef(document.activeElement as HTMLElement | null);
  const written = () => ({
    ...item,
    title: title.current?.value ?? "",
    body: body.current?.value ?? "",
  });
  const close = (keep: Partial<Fields> = {}) => {
    put({ draft: null, unsent: keep });
    before.current?.focus();
  };
  const leave = () => close(written().title || written().body ? written() : {});
  const save = async () => {
    const set = written();
    if (!set.title.trim()) return title.current?.focus();
    if (busy.current) return;
    busy.current = true;
    const away = (set.type === "idea" || set.type === "note") && state.view !== "ideas";
    const [made] = await act([{ on: "item", set }], away ? "Kept in Ideas" : undefined);
    busy.current = false;
    if (!made) return;
    close();
    document.querySelector<HTMLElement>(`[data-item="${CSS.escape(made)}"]`)?.focus();
  };
  const field = (name: keyof Fields, title: string, options: Option[]) => (event: Event) =>
    pick({
      title,
      options,
      from: beside(event),
      choose: (id) => setItem((now) => ({ ...now, [name]: id || (name === "cycle" ? null : "") })),
    });
  const labels = item.labels ?? [];
  const chooseLabels = (event: Event) =>
    pickLabels(
      labels,
      (change) => setItem((now) => ({ ...now, labels: change(now.labels ?? []) })),
      beside(event),
    );
  const type = item.type ?? "task";
  const at = item.state ?? "todo";
  const priority = item.priority ?? "none";
  const cycle = state.work?.cycles.find((c) => c.id === item.cycle);
  return (
    <div class="veil shaded" onMouseDown={(e) => onVeil(e, leave)}>
      <div
        class="draft"
        role="dialog"
        aria-modal="true"
        aria-label="New item"
        onKeyDown={(event) => {
          event.stopPropagation();
          keepFocus(event);
          if (event.isComposing) return;
          if (event.key === "Escape") leave();
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) void save();
        }}
      >
        <input
          ref={title}
          dir="auto"
          class="draft-title"
          maxLength={300}
          placeholder="Title"
          aria-label="Title"
          defaultValue={unsent.title}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.isComposing) return;
            if (!event.ctrlKey && !event.metaKey) void save();
          }}
        />
        <textarea
          ref={body}
          dir="auto"
          rows={4}
          placeholder="What it is, and how to tell that it is done"
          aria-label="Description"
          defaultValue={unsent.body}
        />
        <div class="chips">
          <Chip name="State" onClick={field("state", "State", stateOptions(at))}>
            <StateMark state={at} /> {STATE_NAMES[at]}
          </Chip>
          <Chip name="Type" onClick={field("type", "Type", typeOptions(type))}>
            <TypeMark type={type} /> {TYPE_NAMES[type]}
          </Chip>
          <Chip
            name="Priority"
            unset={priority === "none"}
            onClick={field("priority", "Priority", priorityOptions(priority))}
          >
            <PriorityMark priority={priority} />
            {priority === "none" ? "Priority" : PRIORITY_NAMES[priority]}
          </Chip>
          <Chip
            name="Assignee"
            unset={!item.assignee}
            onClick={field("assignee", "Assignee", assigneeOptions(item.assignee ?? ""))}
          >
            {item.assignee ? <Who name={item.assignee} beside /> : <Icon name="person" />}
            {item.assignee ? whose(item.assignee) : "Assignee"}
          </Chip>
          <Chip name="Labels" unset={!labels.length} onClick={chooseLabels}>
            {labels.length ? (
              labels.map((l) => <Label key={l} name={l} />)
            ) : (
              <>
                <Icon name="tag" /> Labels
              </>
            )}
          </Chip>
          {(state.work?.cycles.length ?? 0) > 0 && (
            <Chip
              name="Cycle"
              unset={!cycle}
              onClick={field("cycle", "Cycle", cycleOptions(item.cycle))}
            >
              <Icon name="cycle" /> <span class="clip">{cycle?.name ?? "Cycle"}</span>
            </Chip>
          )}
        </div>
        <footer>
          <button type="button" class="button quiet" onClick={() => close()}>
            Cancel
          </button>
          <button type="button" class="button primary" onClick={() => void save()}>
            Add item
          </button>
        </footer>
      </div>
    </div>
  );
}

function Chip({
  name,
  unset,
  onClick,
  children,
}: {
  name: string;
  unset?: boolean;
  onClick: (event: Event) => void;
  children: ComponentChildren;
}) {
  return (
    <button
      type="button"
      class={`chip ${unset ? "unset" : ""}`}
      title={name}
      aria-haspopup="dialog"
      onClick={onClick}
    >
      {children}
    </button>
  );
}

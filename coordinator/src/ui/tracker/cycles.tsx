import { useState } from "preact/hooks";
import { burndown, progress } from "../../tracker/stats";
import { addDays, type Cycle, currentCycle, dayOf, daysBetween, isWork } from "../../tracker/types";
import { Menu } from "../menu";
import { Bar, dayName, Nothing } from "./bits";
import { QuickAdd } from "./board";
import { Burndown } from "./charts";
import { Group } from "./list";
import { act, isOpen, type Shown, state } from "./store";

const about = (cycle: Cycle, today: string): string => {
  const left = daysBetween(today, cycle.end);
  if (cycle.end < today) return `Ended ${dayName(cycle.end)}`;
  if (cycle.start > today) return `Starts ${dayName(cycle.start)}`;
  return left === 0 ? "Last day" : `${left} ${left === 1 ? "day" : "days"} left`;
};

/** planning: what is in each cycle, and what waits for one. Rows move between them */
export function Cycles({ shown }: { shown: Shown }) {
  const [editing, setEditing] = useState<Cycle | "new" | null>(null);
  const today = dayOf();
  const { cycles, items: everything } = shown.work;
  const now = currentCycle(cycles, today);
  const coming = cycles.filter((c) => c.start > today);
  const over = cycles.filter((c) => c.end < today).toReversed();
  const waiting = shown.items.filter((i) => !i.cycle && isOpen(i) && isWork(i));

  const section = (cycle: Cycle) => {
    const mine = everything.filter((i) => i.cycle === cycle.id);
    const { done, total } = progress(mine);
    return (
      <Group
        key={cycle.id}
        title={cycle.name}
        items={shown.items.filter((i) => i.cycle === cycle.id)}
        into={{ cycle: cycle.id }}
        shown={shown}
        closed={cycle.end < today}
        top={
          cycle === now &&
          total > 0 && (
            <div class="cycle-now">
              {cycle.goal && <p>{cycle.goal}</p>}
              <Burndown cycle={cycle} days={burndown(cycle, everything, today)} />
            </div>
          )
        }
        about={
          <>
            <span class="muted small">{about(cycle, today)}</span>
            <span class="spacer" />
            <Bar done={done} total={total} label={`${cycle.name}, done`} />
            <span class="muted small share">
              {done} of {total}
            </span>
            <Menu
              label={`Options for ${cycle.name}`}
              align="end"
              entries={[
                { label: "Edit", run: () => setEditing(cycle) },
                {
                  label: "Remove",
                  danger: true,
                  run: () =>
                    void act(
                      [
                        ...mine.map((i) => ({
                          on: "item" as const,
                          target: i.id,
                          set: { cycle: null },
                        })),
                        { on: "cycle", target: cycle.id, set: { removed: true } },
                      ],
                      `${cycle.name} is removed. Its items are kept.`,
                    ),
                },
              ]}
            />
          </>
        }
      >
        <QuickAdd fields={{ cycle: cycle.id, state: "todo" }} />
      </Group>
    );
  };

  return (
    <div class="tracker-page">
      <div class="page-head">
        <p class="muted">
          {now
            ? "Drag items between cycles. What isn't done when one ends moves to the next."
            : "A cycle is a week or two of work with a goal."}
        </p>
        <button type="button" class="button" onClick={() => setEditing("new")}>
          New cycle
        </button>
      </div>
      {editing && (
        <CycleForm
          key={editing === "new" ? "new" : editing.id}
          cycle={editing === "new" ? null : editing}
          after={cycles.at(-1)?.end ?? null}
          onDone={() => setEditing(null)}
        />
      )}
      {now && section(now)}
      {coming.map(section)}
      {(waiting.length > 0 || cycles.length > 0) && (
        <Group title="Not in a cycle" items={waiting} into={{ cycle: null }} shown={shown}>
          <QuickAdd fields={{}} />
        </Group>
      )}
      {over.map(section)}
      {!cycles.length && !waiting.length && !editing && (
        <Nothing title={state.query ? "Nothing matches" : "No cycles yet"} />
      )}
    </div>
  );
}

function CycleForm({
  cycle,
  after,
  onDone,
}: {
  cycle: Cycle | null;
  after: string | null;
  onDone: () => void;
}) {
  const today = dayOf();
  const first = after && after >= today ? addDays(after, 1) : today;
  const [start, setStart] = useState(cycle?.start ?? first);
  const [end, setEnd] = useState(cycle?.end ?? addDays(first, 13));
  const save = (event: SubmitEvent) => {
    event.preventDefault();
    const given = new FormData(event.currentTarget as HTMLFormElement);
    void act([
      {
        on: "cycle",
        target: cycle?.id,
        set: { name: given.get("name"), goal: given.get("goal"), start, end },
      },
    ]).then((made) => made.length && onDone());
  };
  return (
    <form class="cycle-form" onSubmit={save} onKeyDown={(e) => e.key === "Escape" && onDone()}>
      <label>
        Name
        <input
          ref={(input) => {
            if (input && !input.dataset.met) {
              input.dataset.met = "yes";
              input.focus();
            }
          }}
          name="name"
          required
          maxLength={120}
          defaultValue={cycle?.name ?? ""}
        />
      </label>
      <label>
        Starts
        <input
          type="date"
          required
          value={start}
          onInput={(e) => {
            const next = e.currentTarget.value;
            // it keeps its length
            if (next && start) setEnd(addDays(next, daysBetween(start, end)));
            setStart(next);
          }}
        />
      </label>
      <label>
        Ends
        <input
          type="date"
          required
          min={start}
          value={end}
          onInput={(e) => setEnd(e.currentTarget.value)}
        />
      </label>
      <label class="wide">
        Goal
        <input name="goal" maxLength={2000} defaultValue={cycle?.goal ?? ""} />
      </label>
      <span class="form-end">
        <button type="button" class="button quiet" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" class="button primary">
          {cycle ? "Save" : "Add cycle"}
        </button>
      </span>
    </form>
  );
}

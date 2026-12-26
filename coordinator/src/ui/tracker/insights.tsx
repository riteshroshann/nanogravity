import { now, pace, progress, unit, weeks } from "../../tracker/stats";
import { isFinished } from "../../tracker/types";
import { Bar, NewButton, Nothing } from "./bits";
import { Flow } from "./charts";
import { put, type Shown } from "./store";

export function Insights({ shown }: { shown: Shown }) {
  const { items } = shown;
  if (!items.length)
    return (
      <Nothing title="Nothing to measure yet">
        <NewButton />
      </Nothing>
    );
  const at = now(items);
  const days = pace(items);
  const epics = items
    .filter((i) => shown.parts.has(i.id) && !isFinished(i.state))
    .map((i) => ({ item: i, ...progress(shown.parts.get(i.id) ?? []) }))
    .sort((a, b) => b.done / b.total - a.done / a.total);
  const go = (query: string) => put({ view: "list", query });
  const figures = [
    { label: "Open", value: at.open, query: "is:open" },
    { label: "In progress", value: at.doing, query: "state:doing" },
    { label: "Waiting for you", value: at.waiting, query: "is:waiting" },
    { label: "Overdue", value: at.overdue, query: "is:overdue" },
  ];
  return (
    <div class="tracker-page insights">
      <div class="figures">
        {figures.map((f) => (
          <button type="button" key={f.label} onClick={() => go(f.query)}>
            <strong>{f.value}</strong>
            <span>{f.label}</span>
          </button>
        ))}
        <div>
          <strong>{at.done}</strong>
          <span>Done in 7 days</span>
        </div>
        <div title="The middle of how long items took once they were begun">
          <strong>{days === null ? "–" : days < 1 ? "<1" : Math.round(days)}</strong>
          <span>Days to finish</span>
        </div>
      </div>
      <h2>Twelve weeks</h2>
      <Flow weeks={weeks(items, 12)} />
      {epics.length > 0 && (
        <>
          <h2>Under way</h2>
          <div class="under-way">
            {epics.slice(0, 20).map(({ item, done, total }) => (
              <button type="button" key={item.id} onClick={() => put({ open: item.id })}>
                <span class="key">{item.key}</span>
                <span class="clip">{item.title}</span>
                <Bar done={done} total={total} label={`${item.title}, done`} />
                <span class="muted small share">
                  {done} of {total}
                  {unit(shown.parts.get(item.id) ?? [])}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

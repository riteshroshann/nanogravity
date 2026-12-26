import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { addDays, dayOf, daysBetween, type Item, isWork } from "../../tracker/types";
import { NewButton, Nothing, StateMark } from "./bits";
import { current, put, type Shown, set, state } from "./store";

const ROW = 40;
/** however short, a bar can still be grabbed */
const LEAST = 24;
/** about how wide a letter on a bar is */
const LETTER = 6;
const ZOOMS = { Weeks: 26, Months: 9, Quarters: 3.4 } as const;
type Zoom = keyof typeof ZOOMS;

/** when an item runs; a single date is a day of its own */
const span = (i: Item): { from: string; to: string } | null => {
  const from = i.start ?? i.due;
  const to = i.due ?? i.start;
  return from && to ? { from, to } : null;
};

const months = (from: string, to: string): string[] => {
  const list: string[] = [];
  for (let at = `${from.slice(0, 7)}-01`; at <= to; at = `${addDays(at, 32).slice(0, 7)}-01`)
    list.push(at);
  return list;
};

export function Roadmap({ shown }: { shown: Shown }) {
  const [zoom, setZoom] = useState<Zoom>("Months");
  const scroller = useRef<HTMLDivElement>(null);
  const today = dayOf();
  const px = ZOOMS[zoom];
  const work = shown.items.filter(isWork);
  // an item's parts come right under it
  const timed = work.filter((i) => span(i) && i.state !== "cancelled");
  const starts = (i: Item) => span(i)?.from ?? "";
  const there = new Set(timed.map((i) => i.id));
  const under = (parent: string | null, seen: Set<string>): Item[] =>
    timed
      .filter((i) => (parent ? i.parent === parent : !i.parent || !there.has(i.parent)))
      .sort((a, b) => starts(a).localeCompare(starts(b)))
      .flatMap((i) => {
        if (seen.has(i.id)) return [];
        seen.add(i.id);
        return [i, ...under(i.id, seen)];
      });
  const rows = under(null, new Set());
  const loose = work.filter((i) => !span(i) && i.type === "epic" && i.state !== "cancelled");
  const [first, last] = [
    rows.map(starts).concat(today).sort()[0] ?? today,
    rows
      .map((i) => span(i)?.to ?? today)
      .concat(today)
      .sort()
      .at(-1) ?? today,
  ];
  const from = `${addDays(first, -14).slice(0, 7)}-01`;
  const to = addDays(last, 75);
  const x = (day: string) => daysBetween(from, day) * px;
  const width = x(to);
  const row = new Map(rows.map((i, n) => [i.id, n]));

  // opens around today
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const names = box.querySelector<HTMLElement>(".roadmap-names")?.offsetWidth ?? 0;
    const room = box.clientWidth - names;
    // from the first of the month nearest to a third before today, so its name isn't cut
    const before = Math.max(15, Math.round(room / 3 / px));
    const month = `${addDays(today, 15 - before).slice(0, 7)}-01`;
    box.scrollLeft = Math.max(x(month), x(today) - room * 0.75);
  }, [zoom, rows.length > 0]);

  if (!rows.length && !loose.length)
    return (
      <Nothing title={state.query ? "Nothing matches" : "Nothing has dates yet"}>
        <p>Give an item a start or a due date, and it shows here.</p>
        <NewButton />
      </Nothing>
    );
  return (
    <div class="roadmap">
      <div class="roadmap-head">
        <span class="segments">
          {(Object.keys(ZOOMS) as Zoom[]).map((z) => (
            <button type="button" key={z} aria-pressed={zoom === z} onClick={() => setZoom(z)}>
              {z}
            </button>
          ))}
        </span>
        {loose.length > 0 && (
          <span class="muted small">
            {loose.length} {loose.length === 1 ? "epic has" : "epics have"} no dates
          </span>
        )}
      </div>
      <div class="roadmap-scroll" ref={scroller}>
        <div class="roadmap-sheet" style={{ width: `${width + 260}px` }}>
          <div class="roadmap-months">
            <span class="roadmap-corner" />
            <span class="roadmap-dates" style={{ width: `${width}px` }}>
              {months(from, to).map((m, i) => (
                <span
                  key={m}
                  style={{ width: `${x(`${addDays(m, 32).slice(0, 7)}-01`) - x(m)}px` }}
                >
                  <b>
                    {new Date(`${m}T12:00`).toLocaleDateString([], {
                      month: zoom === "Quarters" ? "short" : "long",
                      ...(i === 0 || m.slice(5, 7) === "01" ? { year: "numeric" } : {}),
                    })}
                  </b>
                </span>
              ))}
            </span>
          </div>
          <div class="roadmap-body">
            <div class="roadmap-names">
              {rows.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  class={item.parent && there.has(item.parent) ? "part" : ""}
                  onClick={() => put({ open: item.id })}
                >
                  <StateMark state={item.state} />
                  <span class="clip">{item.title}</span>
                </button>
              ))}
              {loose.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  class="undated"
                  onClick={() => put({ open: item.id })}
                >
                  <StateMark state={item.state} />
                  <span class="clip">{item.title}</span>
                </button>
              ))}
            </div>
            <div
              class="roadmap-time"
              style={{ width: `${width}px`, minHeight: `${(rows.length + loose.length) * ROW}px` }}
            >
              {months(from, to).map((m) => (
                <i key={m} class="month-line" style={{ left: `${x(m)}px` }} />
              ))}
              <i class="today-line" style={{ left: `${x(today) + px / 2}px` }} />
              <Ties rows={rows} row={row} x={x} px={px} />
              {rows.map((item, n) => (
                <Stretch key={item.id} item={item} top={n * ROW} x={x} px={px} />
              ))}
              {loose.map((item, n) => (
                <button
                  type="button"
                  key={item.id}
                  class="give-dates"
                  style={{ top: `${(rows.length + n) * ROW}px`, left: `${x(today)}px` }}
                  onClick={() => void set([item], { start: today, due: addDays(today, 27) })}
                >
                  Start today, for four weeks
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** what has to come first, drawn from its end to the start of what waits */
function Ties({
  rows,
  row,
  x,
  px,
}: {
  rows: Item[];
  row: Map<string, number>;
  x: (day: string) => number;
  px: number;
}) {
  const byId = new Map(rows.map((i) => [i.id, i]));
  const paths = rows.flatMap((item) =>
    item.blockedBy.flatMap((id) => {
      const first = byId.get(id);
      const [a, b] = [first && span(first), span(item)];
      const [up, down] = [row.get(id), row.get(item.id)];
      if (!a || !b || up === undefined || down === undefined) return [];
      const [x1, y1] = [Math.max(x(a.to) + px, x(a.from) + LEAST), up * ROW + ROW / 2];
      const [x2, y2] = [x(b.from), down * ROW + ROW / 2];
      const out = Math.max(x1 + 10, Math.min(x1 + 10, x2 - 10));
      const way =
        x2 - 10 >= out
          ? `M${x1} ${y1}H${out}V${y2}H${x2 - 2}`
          : `M${x1} ${y1}H${out}V${y2 - Math.sign(y2 - y1) * (ROW / 2)}H${x2 - 10}V${y2}H${x2 - 2}`;
      return [{ key: `${id} ${item.id}`, way, late: b.from <= a.to }];
    }),
  );
  return (
    <svg class="ties" width="100%" height="100%" aria-hidden="true">
      <defs>
        <marker
          id="tip"
          viewBox="0 0 6 6"
          refX="5"
          refY="3"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path d="M0 0 6 3 0 6Z" />
        </marker>
      </defs>
      {paths.map((p) => (
        <path key={p.key} class={p.late ? "late" : ""} d={p.way} marker-end="url(#tip)" />
      ))}
    </svg>
  );
}

/** an item's time, which moves as a whole or by either end */
function Stretch({
  item,
  top,
  x,
  px,
}: {
  item: Item;
  top: number;
  x: (day: string) => number;
  px: number;
}) {
  const [shift, setShift] = useState<{ from: number; to: number } | null>(null);
  const grip = useRef<{ at: number; end: "from" | "to" | "both" } | null>(null);
  const time = span(item);
  if (!time) return null;
  const from = addDays(time.from, shift?.from ?? 0);
  const to = addDays(time.to, shift?.to ?? 0);
  const width = Math.max(LEAST, x(to) - x(from) + px);
  const move = (days: { from: number; to: number }) => {
    // several quick steps each go on from the one before
    const time = span(current(item.id) ?? item);
    if (!time) return;
    const next = { start: addDays(time.from, days.from), due: addDays(time.to, days.to) };
    if (next.start <= next.due) void set([item], next);
  };
  return (
    <div
      class={`stretch ${item.state} ${shift ? "moving" : ""} ${width < Math.min(220, item.title.length * LETTER + 22) ? "short" : ""}`}
      style={{
        top: `${top + 7}px`,
        left: `${x(from)}px`,
        width: `${width}px`,
      }}
      data-item={item.id}
      role="button"
      tabIndex={0}
      aria-label={`${item.title}, ${from} to ${to}. Alt and arrows move it, Shift and arrows change its end`}
      title={`${item.title}\n${from} to ${to}`}
      onPointerDown={(event) => {
        if (event.button) return;
        const box = event.currentTarget.getBoundingClientRect();
        const edge = Math.min(10, box.width / 4);
        grip.current = {
          at: event.clientX,
          end:
            event.clientX - box.left < edge
              ? "from"
              : box.right - event.clientX < edge
                ? "to"
                : "both",
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (!grip.current) return;
        const days = Math.round((event.clientX - grip.current.at) / px);
        const { end } = grip.current;
        const length = daysBetween(time.from, time.to);
        if (!days && !shift) return;
        setShift({
          from: end === "to" ? 0 : end === "from" ? Math.min(days, length) : days,
          to: end === "from" ? 0 : end === "to" ? Math.max(days, -length) : days,
        });
      }}
      onPointerUp={() => {
        if (!grip.current) return;
        grip.current = null;
        if (!shift) return put({ open: item.id });
        if (shift.from || shift.to) move(shift);
        setShift(null);
      }}
      onPointerCancel={() => {
        grip.current = null;
        setShift(null);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && grip.current) {
          event.stopPropagation();
          grip.current = null;
          return setShift(null);
        }
        const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
        if (!step || !(event.altKey || event.shiftKey)) return;
        event.preventDefault();
        event.stopPropagation();
        move(event.altKey ? { from: step, to: step } : { from: 0, to: step });
      }}
    >
      <span class="clip">{item.title}</span>
    </div>
  );
}

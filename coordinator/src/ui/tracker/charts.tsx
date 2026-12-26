import { useState } from "preact/hooks";
import type { Week } from "../../tracker/stats";
import { type Cycle, daysBetween } from "../../tracker/types";
import { dayName } from "./bits";

const W = 720;

/** a line of what is left against an even pace */
export function Burndown({
  cycle,
  days,
  unit,
}: {
  cycle: Cycle;
  days: { day: string; left: number }[];
  unit: string;
}) {
  const [at, setAt] = useState<number | null>(null);
  const H = 120;
  const length = Math.max(1, daysBetween(cycle.start, cycle.end));
  const top = Math.max(1, ...days.map((d) => d.left));
  const x = (i: number) => 6 + (i / length) * (W - 12);
  const y = (left: number) => 8 + (1 - left / top) * (H - 16);
  const last = days.at(-1);
  const shown = at === null ? last : days[at];
  const index = at ?? days.length - 1;
  return (
    <figure class="chart">
      <figcaption>
        <strong>
          {shown?.left ?? 0}
          {unit} left
        </strong>
        <span class="muted"> {at === null ? "today" : shown && dayName(shown.day)}</span>
        <span class="legend">
          <i class="ideal" /> Even pace
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Work left in ${cycle.name}: ${days.map((d) => `${d.day} ${d.left}`).join(", ")}`}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const i = Math.round(((event.clientX - box.left) / box.width) * length);
          setAt(Math.max(0, Math.min(days.length - 1, i)));
        }}
        onPointerLeave={() => setAt(null)}
      >
        <line class="base" x1="0" x2={W} y1={H - 8} y2={H - 8} />
        <line class="ideal" x1={x(0)} y1={y(top)} x2={x(length)} y2={y(0)} />
        <polyline class="line" points={days.map((d, i) => `${x(i)},${y(d.left)}`).join(" ")} />
        {shown && <circle class="spot" cx={x(index)} cy={y(shown.left)} r="4.5" />}
      </svg>
      <div class="axis">
        <span>{dayName(cycle.start)}</span>
        <span>{dayName(cycle.end)}</span>
      </div>
    </figure>
  );
}

/** what came in and what got done, week by week */
export function Flow({ weeks }: { weeks: Week[] }) {
  const [at, setAt] = useState<number | null>(null);
  const H = 168;
  const top = Math.max(4, ...weeks.flatMap((w) => [w.made, w.done]));
  const step = W / weeks.length;
  const bar = Math.min(16, step / 2 - 6);
  const tall = (n: number) => (n / top) * (H - 12);
  const shown = weeks[at ?? weeks.length - 1];
  const round = (x: number, n: number) => {
    const h = tall(n);
    const r = Math.min(4, h, bar / 2);
    return `M${x} ${H}V${H - h + r}q0 ${-r} ${r} ${-r}h${bar - 2 * r}q${r} 0 ${r} ${r}V${H}Z`;
  };
  return (
    <figure class="chart">
      <figcaption>
        <span class="legend first">
          <i class="made" /> Added <strong>{shown?.made}</strong>
          <i class="done" /> Done <strong>{shown?.done}</strong>
        </span>
        <span class="muted">
          {at === null || at === weeks.length - 1
            ? "this week"
            : `week of ${dayName(shown?.start ?? "")}`}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Added and done each week: ${weeks.map((w) => `${w.start} ${w.made} and ${w.done}`).join(", ")}`}
        onPointerLeave={() => setAt(null)}
      >
        {[0.5, 1].map((share) => (
          <line
            key={share}
            class="grid"
            x1="0"
            x2={W}
            y1={H - tall(top * share)}
            y2={H - tall(top * share)}
          />
        ))}
        {weeks.map((w, i) => (
          <g key={w.start} class={at === null || at === i ? "" : "dim"}>
            {w.made > 0 && <path class="made" d={round(i * step + step / 2 - bar - 1, w.made)} />}
            {w.done > 0 && <path class="done" d={round(i * step + step / 2 + 1, w.done)} />}
            <rect
              class="reach"
              x={i * step}
              y="0"
              width={step}
              height={H}
              onPointerEnter={() => setAt(i)}
            />
          </g>
        ))}
        <line class="base" x1="0" x2={W} y1={H - 0.5} y2={H - 0.5} />
      </svg>
      <div class="axis">
        <span>{dayName(weeks[0]?.start ?? "")}</span>
        <span>This week</span>
      </div>
    </figure>
  );
}

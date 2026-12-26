import { h } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import { COLORS, HUES, MARKS, shapesOf } from "../shared/marks";
import type { ColorName } from "../shared/types";
import { calm } from "./motion";

const hues = document.createElement("style");
hues.textContent = COLORS.map((c) => `[data-color="${c}"]{--hue:${HUES[c]}}`).join("");
document.head.prepend(hues);

/** a project's own drawing; `drawn` traces it, line by line */
export function ProjectMark({
  icon,
  size = 16,
  drawn = false,
}: {
  icon: string | undefined;
  size?: number;
  drawn?: boolean;
}) {
  return (
    <svg
      class={`icon mark ${drawn ? "drawn" : ""}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      style={{ strokeWidth: size > 20 ? 1.4 : 1.8 }}
      aria-hidden="true"
    >
      {shapesOf(icon).map(([tag, attributes], i) =>
        h(tag, { ...attributes, key: i, pathLength: 1, style: { "--i": i } }),
      )}
    </svg>
  );
}

/** the big one: it answers a new icon by drawing it, and a new colour by taking it on */
export function MarkTile({ icon }: { icon: string }) {
  const tile = useRef<HTMLSpanElement>(null);
  const shown = useRef(icon);
  const changed = shown.current !== icon;
  useLayoutEffect(() => {
    if (shown.current === icon) return;
    shown.current = icon;
    if (!calm())
      tile.current?.animate([{ transform: "scale(0.94)" }, { transform: "none" }], {
        duration: 420,
        easing: "cubic-bezier(0.34, 1.7, 0.5, 1)",
      });
  }, [icon]);
  // a new key starts the drawing again
  return (
    <span ref={tile} class="mark-tile">
      <ProjectMark key={icon} icon={icon} size={34} drawn={changed || shown.current === icon} />
    </span>
  );
}

const COLUMNS = 10;

/** one choice out of a grid: arrows move it, and what marks the choice glides there */
function Grid<T extends string>({
  label,
  class: extra,
  options,
  value,
  onPick,
  children,
}: {
  label: string;
  class: string;
  options: T[];
  value: T;
  onPick: (value: T) => void;
  children: (value: T) => preact.ComponentChildren;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const at = Math.max(0, options.indexOf(value));
  const move = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLUMNS, ArrowUp: -COLUMNS }[event.key];
    const next = step === undefined ? undefined : options[at + step];
    if (step !== undefined) event.preventDefault();
    if (!next) return;
    onPick(next);
    grid.current?.querySelectorAll<HTMLElement>("button")[at + (step ?? 0)]?.focus();
  };
  const place = `translate(${(at % COLUMNS) * 100}%, ${Math.floor(at / COLUMNS) * 100}%)`;
  return (
    <div ref={grid} class={`picker ${extra}`} role="radiogroup" aria-label={label} onKeyDown={move}>
      <span class="picked" style={{ transform: place }} />
      {options.map((option) => (
        <button
          type="button"
          key={option}
          role="radio"
          aria-checked={option === value}
          aria-label={option}
          title={option}
          tabIndex={option === value ? 0 : -1}
          onClick={() => onPick(option)}
        >
          {children(option)}
        </button>
      ))}
    </div>
  );
}

export const MarkPicker = (props: { value: string; onPick: (icon: string) => void }) => (
  <Grid label="Icon" class="marks" options={MARKS.map((m) => m.id)} {...props}>
    {(id) => <ProjectMark icon={id} size={19} />}
  </Grid>
);

export const ColorPicker = (props: { value: ColorName; onPick: (color: ColorName) => void }) => (
  <Grid label="Colour" class="colors" options={COLORS} {...props}>
    {(color) => <span class="dot" data-color={color} />}
  </Grid>
);

import type { JSX } from "preact";

const PATHS = {
  back: "M10 3 5 8l5 5",
  forward: "m6 3 5 5-5 5",
  down: "m4 6 4 4 4-4",
  arrowDown: "M8 3v10m-4-4 4 4 4-4",
  send: "M8 13V3M4 7l4-4 4 4",
  plus: "M8 3v10M3 8h10",
  close: "m4 4 8 8m0-8-8 8",
  check: "m3.5 8.5 3 3 6-7",
  search: "M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10Zm3.6-1.4L14 14",
  filter: "M2.5 4h11M4.5 8h7M6.5 12h3",
  bell: "M4 7a4 4 0 0 1 8 0c0 3 1.5 4 1.5 4h-11S4 10 4 7Zm2.5 6.5a1.6 1.6 0 0 0 3 0",
  bellOff:
    "M4.3 5.4A4 4 0 0 0 4 7c0 3-1.5 4-1.5 4H11m1.7-1.5C12.3 9 12 8.2 12 7a4 4 0 0 0-5.7-3.6M6.5 13.5a1.6 1.6 0 0 0 3 0M2.5 2.5l11 11",
  gear: "M8 10.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4ZM6.9 1.8h2.2l.4 1.7 1.2.7 1.7-.5 1.1 1.9-1.3 1.2v1.4l1.3 1.2-1.1 1.9-1.7-.5-1.2.7-.4 1.7H6.9l-.4-1.7-1.2-.7-1.7.5-1.1-1.9 1.3-1.2V6.8L2.5 5.6l1.1-1.9 1.7.5 1.2-.7Z",
  threads: "M2.5 2.5h11v11h-11ZM5 5.5h.01M7 5.5h4M5 8h.01M7 8h4M5 10.5h.01M7 10.5h4",
  book: "M8 4C6.5 2.9 4.5 2.7 2 3v9.5c2.5-.3 4.5-.1 6 1 1.5-1.1 3.5-1.3 6-1V3c-2.5-.3-4.5-.1-6 1Zm0 0v9.5",
  bubble: "M8 13.5a5.5 5.5 0 1 0-4.9-3L2.5 13.5l3-.6c.8.4 1.6.6 2.5.6Z",
  panel: "M2 3h12v10H2ZM9.5 3v10",
  expand: "M9.5 2.5h4v4M13.5 2.5l-4.5 4.5M6.5 13.5h-4v-4M2.5 13.5 7 9",
  shrink: "M13 7H9V3M9 7l4.5-4.5M3 9h4v4M7 9l-4.5 4.5",
  copy: "M5.5 5.5h8v8h-8ZM10.5 5.5v-3h-8v8h3",
  reply: "M6 3 2 7l4 4M2 7h7a5 5 0 0 1 5 5v1",
  file: "M4 2h5l3.5 3.5V14H4ZM9 2v3.5h3.5",
  folder: "M2 4h4l1.5 1.5H14V13H2Z",
  branch:
    "M4.5 5.5v5M4.5 5.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm0 8a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm7-7a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm0 0c0 2.5-3 2.5-5 3",
  pause: "M5.5 3.5v9M10.5 3.5v9",
  alert: "M8 5v3.5M8 11h.01M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12Z",
  layers: "M8 2 14 5 8 8 2 5ZM2 8l6 3 6-3M2 11l6 3 6-3",
  note: "M3 2.5h10v7L9.500 13.500H3ZM13 9.500H9.500v4M5.500 5.500h5M5.500 8h3",
  commit: "M8 10.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5ZM1.500 8h4M10.500 8h4",
  link: "M6.5 9.5l3-3M7 4.5l1.2-1.2a3.18 3.18 0 0 1 4.5 4.5L11.5 9M9 11.5l-1.2 1.2a3.18 3.18 0 0 1-4.5-4.5L4.5 7",
  bug: "M8 5.5a3 3 0 0 1 3 3v1.5a3 3 0 0 1-6 0V8.5a3 3 0 0 1 3-3ZM6 5.8 4.5 3.5M10 5.8l1.5-2.3M5 9H2.5M13.5 9H11M5.3 11.5l-2 1.5M10.7 11.5l2 1.5",
  task: "M4.5 2.5h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM5.5 8.2l1.8 1.8 3.2-3.6",
  edit: "m10.5 3 2.5 2.5L6 12.5l-3 .5.5-3Z",
  person:
    "M8 8a2.75 2.75 0 1 0 0-5.5A2.75 2.75 0 0 0 8 8ZM3 13.5c.4-2.3 2.4-3.5 5-3.5s4.6 1.2 5 3.5",
  tag: "M2.5 3.5v4l6 6 5-5-6-6h-4a1 1 0 0 0-1 1ZM5.5 5.5h.01",
  cycle: "M13 8a5 5 0 1 1-1.5-3.6M12.5 2v2.800H9.700",
  bulb: "M6 11.5h4M6.5 13.5h3M6 11.5c0-1.5-2-2.3-2-5a4 4 0 0 1 8 0c0 2.7-2 3.5-2 5",
  epic: "M9 2 4 9h3.5L7 14l5-7H8.5Z",
  calendar:
    "M4 3.5h8a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 12V5A1.5 1.5 0 0 1 4 3.5ZM2.5 6.5h11M5.5 2v2.5M10.5 2v2.5",
  gauge: "M3.5 12.5a6 6 0 1 1 9 0M8 9l2.5-3",
  lock: "M4 7.5h8v6H4ZM5.5 7.5V5a2.5 2.5 0 0 1 5 0v2.5",
  hand: "M4 2.5h8M4 13.5h8M5 2.5c0 3 6 4 6 5.5s-6 2.5-6 5.5M11 2.5c0 3-6 4-6 5.5s6 2.5 6 5.5",
  external: "M9.5 2.5h4v4M13.5 2.5 7.5 8.5M11.5 9.5v4h-9v-9h4",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg class="icon" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export function More() {
  return (
    <svg class="icon solid" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="3.5" cy="8" r="1.2" />
      <circle cx="8" cy="8" r="1.2" />
      <circle cx="12.5" cy="8" r="1.2" />
    </svg>
  );
}

const STRANDS = ["M5.2 8c3 0 2.6-4.5 5.6-4.5", "M5.2 8c3 0 2.6 4.5 5.6 4.5"];

/** the coordinator at work: a pulse leaves the coordinator and reaches its threads */
export function WorkingMark() {
  return (
    <svg class="icon working-mark" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="3.5" cy="8" r="1.7" class="knot" />
      {STRANDS.map((d, i) => (
        <g key={d} class={`strand strand-${i}`}>
          <path d={d} class="strand-track" />
          <path d={d} class="strand-pulse" pathLength={1} />
          <circle cx="12.5" cy={i ? 12.5 : 3.5} r="1.7" class="knot" />
        </g>
      ))}
    </svg>
  );
}

interface IconButtonProps extends Omit<JSX.IntrinsicElements["button"], "icon" | "size"> {
  icon: IconName;
  label: string;
  size?: number;
}

export function IconButton({ icon, label, size, class: extra, ...rest }: IconButtonProps) {
  return (
    <button
      type="button"
      class={`icon-button ${extra ?? ""}`}
      aria-label={label}
      title={label}
      {...rest}
    >
      <Icon name={icon} size={size} />
    </button>
  );
}

import { clamp, fitting, glide, type Moving, reach, resist, spring, unresist } from "./physics";

interface Kept {
  /** the point of the picture in the middle of the pane, as a part of its size */
  x: number;
  y: number;
  scale: number;
}
interface Editor {
  postMessage(message: unknown): void;
  getState(): Kept | undefined;
  setState(state: Kept | undefined): void;
}
declare function acquireVsCodeApi(): Editor;

const AIR = 24;
const MOST = 20;
const STEP = 1.5;
/** a throw glides on; a wheel's click or an arrow key moves and is done */
const THROW = 4;
const NUDGE = 14;

const editor = acquireVsCodeApi();
const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const stage = find("stage");
const picture = find<HTMLImageElement>("picture");
const bar = find("bar");
const level = find<HTMLButtonElement>("level");
const less = find<HTMLButtonElement>("less");
const more = find<HTMLButtonElement>("more");
const calm = matchMedia("(prefers-reduced-motion: reduce)");

let size: [number, number] = [0, 0];
let pane: [number, number] = [innerWidth, innerHeight];
/** the middle of the picture, from the middle of the pane */
let x: Moving = { at: 0, speed: 0 };
let y: Moving = { at: 0, speed: 0 };
let zoom: Moving = { at: 0, speed: 0 };
/** where the zoom is going, and the point that stays put meanwhile */
let goal: number | null = null;
let anchor = { x: 0, y: 0 };
/** the part of the picture at that point, in its own pixels */
let pin = { x: 0, y: 0 };
let friction = THROW;
let frame = 0;
let last = 0;

const fit = () => fitting(size, pane, AIR);
const scale = () => Math.exp(zoom.at);
const edgeX = () => reach(size[0], scale(), pane[0]);
const edgeY = () => reach(size[1], scale(), pane[1]);
const fitted = () => Math.abs((goal ?? zoom.at) - Math.log(fit())) < 0.002;

function paint(): void {
  picture.style.transform = `translate(-50%, -50%) translate(${x.at}px, ${y.at}px) scale(${scale()})`;
  stage.classList.toggle("loose", edgeX() > 0 || edgeY() > 0);
  if (!said) level.textContent = `${Math.round(Math.exp(goal ?? zoom.at) * 100)}%`;
  less.disabled = fitted();
  more.disabled = (goal ?? zoom.at) >= Math.log(MOST) - 0.002;
  level.title = fitted() && fit() < 1 ? "Actual size (1)" : "Fit (0)";
}

/** what costs a repaint waits until nothing moves: sharpness, the hairline, the squares behind */
function rest(): void {
  cancelAnimationFrame(frame);
  frame = 0;
  paint();
  picture.classList.remove("moving");
  picture.classList.toggle("dots", scale() >= 3);
  picture.style.setProperty("--one", `${1 / scale()}px`);
  const [w, h] = [size[0] * scale(), size[1] * scale()];
  editor.setState(fitted() ? undefined : { x: 0.5 - x.at / w, y: 0.5 - y.at / h, scale: scale() });
}

/** one zoom keeps one pin, so an edge that nudges it on the way leaves no trace */
function aim(at: { x: number; y: number }): void {
  if (goal !== null && at.x === anchor.x && at.y === anchor.y) return;
  anchor = at;
  pin = { x: (at.x - x.at) / scale(), y: (at.y - y.at) / scale() };
}

/** the scale changes and the anchor stays; edges that come closer take the picture with them */
function rescale(to: number): void {
  const [outX, outY] = [Math.abs(x.at) - edgeX(), Math.abs(y.at) - edgeY()];
  zoom.at = to;
  const hold = (point: number, part: number, edge: number, out: number) => {
    const most = edge + Math.max(0, out) * 0.85;
    return clamp(point - part * scale(), -most, most);
  };
  x = { at: hold(anchor.x, pin.x, edgeX(), outX), speed: 0 };
  y = { at: hold(anchor.y, pin.y, edgeY(), outY), speed: 0 };
}

function tick(now: number): void {
  // a slow machine skips frames, never time
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (goal !== null) {
    const next = spring(zoom, goal, dt, 0.28);
    const there = Math.abs(next.at - goal) < 0.0005 && Math.abs(next.speed) < 0.01;
    rescale(there ? goal : next.at);
    zoom.speed = there ? 0 : next.speed;
    if (there) goal = null;
  } else if (!held.size) {
    x = glide(x, edgeX(), dt, friction);
    y = glide(y, edgeY(), dt, friction);
  }
  const over = Math.abs(x.at) > edgeX() || Math.abs(y.at) > edgeY();
  if (goal === null && (held.size || (!x.speed && !y.speed && !over))) {
    rest();
    return;
  }
  paint();
  frame = requestAnimationFrame(tick);
}

function move(): void {
  if (!size[0]) return;
  picture.classList.add("moving");
  if (calm.matches) {
    if (goal !== null) rescale(goal);
    goal = null;
    const still = (at: number, edge: number) => ({ at: clamp(at, -edge, edge), speed: 0 });
    if (!held.size) [x, y] = [still(x.at, edgeX()), still(y.at, edgeY())];
    rest();
    return;
  }
  if (frame) return;
  last = performance.now();
  frame = requestAnimationFrame(tick);
}

const limit = (z: number) => clamp(z, Math.log(fit()), Math.log(MOST));
function zoomTo(to: number, at = { x: 0, y: 0 }): void {
  if (!size[0]) return;
  clearTimeout(back);
  aim(at);
  goal = limit(Math.log(to));
  move();
}
const zoomBy = (by: number, at?: { x: number; y: number }) =>
  zoomTo(Math.exp(goal ?? zoom.at) * by, at);
/** all of it, or life size; something small enough to fit at life size gets closer instead */
const toggle = (at?: { x: number; y: number }) =>
  zoomTo(fitted() ? (fit() < 0.9 ? 1 : fit() * 2.5) : fit(), at);

const from = (e: MouseEvent) => ({ x: e.clientX - pane[0] / 2, y: e.clientY - pane[1] / 2 });

// fingers and the mouse

const held = new Map<number, { x: number; y: number }>();
let trail: { x: number; y: number; t: number }[] = [];
let hand = { x: 0, y: 0 };
let spread = 0;
const middle = () => {
  const all = [...held.values()];
  const sum = all.reduce((a, b) => ({ x: a.x + b.x, y: a.y + b.y }), { x: 0, y: 0 });
  return { x: sum.x / all.length, y: sum.y / all.length };
};
const apart = () => {
  const [a, b] = [...held.values()];
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
};
/** takes hold of the picture where it is now, moving or not */
function grip(): void {
  const at = middle();
  hand = {
    x: unresist(x.at, edgeX(), pane[0]) - at.x,
    y: unresist(y.at, edgeY(), pane[1]) - at.y,
  };
  spread = apart();
  trail = [];
}

stage.addEventListener("pointerdown", (e) => {
  if (!size[0] || e.button > 1) return;
  e.preventDefault();
  focus();
  stage.setPointerCapture(e.pointerId);
  held.set(e.pointerId, from(e));
  goal = null;
  x.speed = y.speed = zoom.speed = 0;
  stage.classList.add("held");
  grip();
});
stage.addEventListener("pointermove", (e) => {
  if (!held.has(e.pointerId)) return;
  held.set(e.pointerId, from(e));
  const at = middle();
  if (held.size > 1 && spread) {
    aim(at);
    rescale(limit(zoom.at + Math.log(apart() / spread)));
    spread = apart();
  }
  x.at = resist(hand.x + at.x, edgeX(), pane[0]);
  y.at = resist(hand.y + at.y, edgeY(), pane[1]);
  if (held.size > 1) grip();
  trail = [...trail.filter((p) => e.timeStamp - p.t < 80), { x: x.at, y: y.at, t: e.timeStamp }];
  move();
});
function release(e: PointerEvent): void {
  if (!held.delete(e.pointerId)) return;
  if (held.size) {
    grip();
    return;
  }
  stage.classList.remove("held");
  const [first, end] = [trail[0], trail.at(-1)];
  // a hand that stopped before letting go throws nothing
  if (first && end && end.t > first.t && e.timeStamp - end.t < 50) {
    x.speed = ((end.x - first.x) / (end.t - first.t)) * 1000;
    y.speed = ((end.y - first.y) / (end.t - first.t)) * 1000;
  }
  friction = THROW;
  move();
}
stage.addEventListener("pointerup", release);
stage.addEventListener("pointercancel", release);
stage.addEventListener("dblclick", (e) => toggle(from(e)));

let back: ReturnType<typeof setTimeout> | undefined;
addEventListener(
  "wheel",
  (e: WheelEvent) => {
    e.preventDefault();
    if (!size[0] || held.size) return;
    // a pinch on a trackpad comes as a wheel with ctrl
    if (e.ctrlKey || e.metaKey) {
      const now = goal ?? zoom.at;
      const by = -clamp(e.deltaY, -60, 60) * 0.0075;
      const past = now + by !== limit(now + by);
      aim(from(e));
      goal = clamp(now + by * (past ? 0.3 : 1), limit(-99) - 0.2, limit(99) + 0.2);
      clearTimeout(back);
      back = setTimeout(() => {
        if (goal === null) goal = zoom.at;
        goal = limit(goal);
        move();
      }, 140);
      return move();
    }
    const sideways = e.shiftKey && !e.deltaX;
    const [dx, dy] = sideways ? [e.deltaY, 0] : [e.deltaX, e.deltaY];
    if (goal !== null) return;
    // a mouse wheel jumps a whole step at a time, so the step is glided; a trackpad is smooth already
    if (Math.max(Math.abs(dx), Math.abs(dy)) >= 80 && !calm.matches) return push(-dx, -dy);
    x = { at: clamp(x.at - dx, -edgeX(), edgeX()), speed: 0 };
    y = { at: clamp(y.at - dy, -edgeY(), edgeY()), speed: 0 };
    move();
  },
  { passive: false },
);

/** moves it this far, smoothly, on top of what it was still going to move */
function push(dx: number, dy: number): void {
  const add = (now: Moving, by: number, edge: number): Moving => {
    if (calm.matches) return { at: now.at + by, speed: 0 };
    const left = friction === NUDGE ? now.speed / NUDGE : 0;
    return { at: now.at, speed: (clamp(now.at + left + by, -edge, edge) - now.at) * NUDGE };
  };
  [x, y] = [add(x, dx, edgeX()), add(y, dy, edgeY())];
  friction = NUDGE;
  move();
}

// on the document, and stopped there, so the editor doesn't zoom its own window as well
document.addEventListener("keydown", (e) => {
  if (e.altKey) return;
  const arrows: Record<string, [number, number]> = {
    ArrowLeft: [120, 0],
    ArrowRight: [-120, 0],
    ArrowUp: [0, 120],
    ArrowDown: [0, -120],
  };
  const arrow = e.ctrlKey || e.metaKey ? undefined : arrows[e.key];
  if (arrow) push(...arrow);
  else if (e.key === "+" || e.key === "=") zoomBy(STEP);
  else if (e.key === "-" || e.key === "_") zoomBy(1 / STEP);
  else if (e.key === "0") zoomTo(fit());
  else if (e.key === "1" && !e.ctrlKey && !e.metaKey) zoomTo(1);
  else return;
  e.preventDefault();
  e.stopPropagation();
  wake();
});

// the bar: there when the pointer is, gone when it rests

let sleep: ReturnType<typeof setTimeout> | undefined;
function wake(): void {
  bar.classList.add("awake");
  clearTimeout(sleep);
  sleep = setTimeout(() => bar.classList.remove("awake"), 1800);
}
addEventListener("pointermove", wake);
addEventListener("pointerdown", wake);
document.documentElement.addEventListener("pointerleave", () => {
  clearTimeout(sleep);
  bar.classList.remove("awake");
});
less.addEventListener("click", () => zoomBy(1 / STEP));
more.addEventListener("click", () => zoomBy(STEP));
level.addEventListener("click", () => toggle());
document
  .getElementById("download")
  ?.addEventListener("click", () => editor.postMessage({ type: "download" }));
for (const button of document.querySelectorAll(".as-text"))
  button.addEventListener("click", () => editor.postMessage({ type: "text" }));

let said: ReturnType<typeof setTimeout> | undefined;
function say(words: string): void {
  clearTimeout(said);
  level.textContent = words;
  said = setTimeout(() => {
    said = undefined;
    paint();
  }, 1400);
  wake();
}

document.addEventListener("copy", async (e) => {
  if (!size[0]) return;
  e.preventDefault();
  try {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = size;
    canvas.getContext("2d")?.drawImage(picture, 0, 0, ...size);
    const blob = new Promise<Blob>((done, fail) =>
      canvas.toBlob((b) => (b ? done(b) : fail(new Error("too large"))), "image/png"),
    );
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    say("Copied");
  } catch {
    say("Can't copy");
  }
});

// the picture itself

function place(kept: Kept | undefined): void {
  goal = null;
  const to = kept && Number.isFinite(kept.scale) ? limit(Math.log(kept.scale)) : Math.log(fit());
  zoom = { at: to, speed: 0 };
  const put = (part: number, length: number, edge: number): Moving => ({
    at: clamp((0.5 - part) * length * scale() || 0, -edge, edge),
    speed: 0,
  });
  x = put(kept?.x ?? 0.5, size[0], edgeX());
  y = put(kept?.y ?? 0.5, size[1], edgeY());
  rest();
}

/** loads it out of sight first, so a file that changes never blinks */
function show(src: string): void {
  const next = new Image();
  next.onload = () => {
    if (src !== wanted) return;
    // a drawing may come without a size of its own
    const now: [number, number] = [next.naturalWidth || 512, next.naturalHeight || 512];
    const same = now[0] === size[0] && now[1] === size[1];
    const first = !size[0];
    size = now;
    picture.src = src;
    picture.style.width = `${now[0]}px`;
    picture.style.height = `${now[1]}px`;
    find("measure").textContent = `${now[0]} × ${now[1]}`;
    document.body.dataset.state = "ready";
    if (!same) place(first ? editor.getState() : undefined);
    if (first) wake();
  };
  // half a file is what a program still writing leaves; what was there stays until it's whole
  next.onerror = () => {
    if (src === wanted && !size[0]) document.body.dataset.state = "broken";
  };
  next.src = src;
}
let wanted = document.body.dataset.src ?? "";
if (wanted) show(wanted);
addEventListener("message", ({ data }) => {
  if (data?.type !== "src" || typeof data.src !== "string") return;
  wanted = data.src;
  show(wanted);
});

addEventListener("resize", () => {
  const was = fitted();
  pane = [innerWidth, innerHeight];
  if (!size[0]) return;
  if (was) return place(undefined);
  zoom.at = limit(zoom.at);
  if (goal !== null) goal = limit(goal);
  x.at = clamp(x.at, -edgeX(), edgeX());
  y.at = clamp(y.at, -edgeY(), edgeY());
  if (!frame) rest();
});

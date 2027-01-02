// nanogravity's companion, living on top of Goose's message box.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { CLIPS, HEIGHT, lasts, type Pose, SIGN_SIZE, SIGNS, type Sign, type Species, STRIDE, WIDTH } from "./pet/art";
import { type Memory, type Mood, next } from "./pet/brain";
import { sheets } from "./pet/sheets" with { type: "macro" };

import { ANIMALS, HABITS, type Habit } from "./pet/species";
import { nano, useNano, visible } from "./state";

const SHEETS = sheets();
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const source = (species: Species, pose: Pose) => `data:image/png;base64,${SHEETS[species][pose]}`;

const STILL: Record<Mood, Pose> = {
  idle: "sit",
  thinking: "think",
  executing: "stand",
  waiting: "sit",
  done: "sit",
  calm: "sit",
  play: "stand",
  sleep: "sleep",
};

/** one drawn pixel on the screen, which makes it about as tall as a line of text */
const SIZE = 0.75;

interface PetProps {
  species: Species;
  mood: Mood;
  /** the last turn ended well, so its end is worth a hop */
  proud: boolean;
}

/**
 * Lives on top of the message box and acts out what the conversation is doing.
 * Movement and frames run as compositor animations; code only runs between acts.
 */
function Animal({ species, mood, proud }: PetProps) {
  const lane = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLButtonElement>(null);
  const sign = useRef<HTMLSpanElement>(null);
  const control = useRef<{ feel: (mood: Mood) => void; greet: () => void } | null>(null);

  useEffect(() => {
    const [track, view, holder] = [lane.current, body.current, sign.current];
    const bubble = holder?.querySelector("canvas");
    if (!track || !view || !holder || !bubble) return;
    const films = new Map<Pose, HTMLImageElement>();
    for (const pose of Object.keys(CLIPS) as Pose[]) {
      const film = new Image();
      film.alt = "";
      film.src = source(species, pose);
      film.style.height = `${CLIPS[pose].frames * HEIGHT * SIZE}px`;
      film.hidden = true;
      films.set(pose, film);
    }
    view.replaceChildren(...films.values());

    const memory: Memory = { mood: "idle", at: 0.12, turn: 0, quiet: 0 };
    let timer: ReturnType<typeof setTimeout> | undefined;
    let facing = 1;
    let film: HTMLImageElement | undefined;
    let playing: Animation | undefined;
    let shown: Sign | undefined;
    let journey: { from: number; to: number; animation: Animation } | null = null;

    const play = (pose: Pose) => {
      playing?.cancel();
      if (film) film.hidden = true;
      film = films.get(pose);
      if (!film) return;
      film.hidden = false;
      if (calm()) return;
      const { frames } = CLIPS[pose];
      playing = film.animate([{ transform: "none" }, { transform: `translateY(${-frames * HEIGHT * SIZE}px)` }], {
        duration: lasts(pose),
        easing: `steps(${frames})`,
        iterations: Number.POSITIVE_INFINITY,
      });
    };

    const show = (kind: Sign | undefined) => {
      // beside the ear, whichever way it faces
      holder.style.left = `${(facing > 0 ? WIDTH - SIGN_SIZE - 2 : 2) * SIZE}px`;
      if (kind === shown) return;
      shown = kind;
      bubble.classList.toggle("on", kind !== undefined);
      if (!kind) return;
      const { color, frames } = SIGNS[kind];
      bubble.width = SIGN_SIZE * frames.length;
      bubble.height = SIGN_SIZE;
      bubble.style.width = `${bubble.width * SIZE}px`;
      const pen = bubble.getContext("2d");
      if (pen) pen.fillStyle = getComputedStyle(track).getPropertyValue(`--${color}`).trim();
      for (const [n, frame] of frames.entries())
        for (const [y, row] of frame.entries())
          for (const [x, key] of [...row].entries()) if (key === "X") pen?.fillRect(n * SIGN_SIZE + x, y, 1, 1);
      for (const animation of bubble.getAnimations()) animation.cancel();
      if (!calm())
        bubble.animate([{ transform: "none" }, { transform: `translateX(${-bubble.width * SIZE}px)` }], {
          duration: frames.length * 420,
          easing: `steps(${frames.length})`,
          iterations: Number.POSITIVE_INFINITY,
        });
    };

    const place = (share: number) => {
      memory.at = share;
      track.style.transform = `translateX(${share * 100}%)`;
    };

    const face = (way: number) => {
      facing = way;
      view.style.transform = `scaleX(${way})`;
    };

    /** stops where it is, even halfway across */
    const halt = () => {
      clearTimeout(timer);
      if (!journey) return;
      const { from, to, animation } = journey;
      place(from + (to - from) * (animation.effect?.getComputedTiming().progress ?? 1));
      animation.cancel();
      journey = null;
    };

    const perform = () => {
      const { mood } = memory;
      const act = next(memory, Math.random);
      if (calm()) {
        play(STILL[mood]);
        show(act.sign);
        return;
      }
      const width = track.offsetWidth;
      const stride = (STRIDE[act.pose] ?? 0) * SIZE;
      let { pose, ms } = act;
      if (act.to !== undefined && stride && width) {
        const from = memory.at;
        const way = act.to < from ? -1 : 1;
        const room = (way < 0 ? from : 1 - from) * width;
        // whole strides only, so its paws are under it when it stops
        const steps = Math.min(
          Math.floor(room / stride),
          Math.max(1, Math.round((Math.abs(act.to - from) * width) / stride)),
        );
        if (steps) {
          face(way);
          const to = Math.min(1, Math.max(0, from + (way * steps * stride) / width));
          ms = steps * lasts(pose);
          journey = {
            from,
            to,
            animation: track.animate(
              [{ transform: `translateX(${from * 100}%)` }, { transform: `translateX(${to * 100}%)` }],
              { duration: ms, fill: "forwards" },
            ),
          };
        }
      }
      if (act.to !== undefined && !journey) [pose, ms] = ["stand", 900];
      play(pose);
      show(act.sign);
      timer = setTimeout(() => {
        halt();
        memory.turn++;
        memory.quiet = mood === "idle" || mood === "calm" ? memory.quiet + ms : 0;
        if (mood === "done") Object.assign(memory, { mood: "idle", turn: 0 });
        perform();
      }, ms);
    };

    const feel = (to: Mood) => {
      if (to === memory.mood) return;
      halt();
      Object.assign(memory, { mood: to, turn: 0, quiet: 0 });
      perform();
    };

    place(memory.at);
    perform();
    control.current = {
      feel,
      greet: () => {
        // it has better things to do while there is work
        if (memory.mood === "idle") feel("done");
      },
    };
    return () => {
      halt();
      playing?.cancel();
      control.current = null;
    };
  }, [species]);

  const before = useRef<Mood>("idle");
  useEffect(() => {
    const worked = before.current === "thinking" || before.current === "executing";
    const to = mood === "idle" && worked && proud ? "done" : mood;
    // steps follow each other quickly, and an animal that twitches at each one is tiring
    const settle = setTimeout(
      () => {
        before.current = mood;
        control.current?.feel(to);
      },
      mood === "waiting" ? 0 : 350,
    );
    return () => clearTimeout(settle);
  }, [mood, species]);

  return (
    <div className="pet-lane" aria-hidden="true">
      <div className="pet-track" ref={lane}>
        <button type="button" className="pet" tabIndex={-1} ref={body} onClick={() => control.current?.greet()} />
        <span className="pet-sign" ref={sign}>
          <canvas />
        </span>
      </div>
    </div>
  );
}

// --- who it is, and where it stands ------------------------------------------------------------

export type Companion = Species | "none";
type Choice = { animal: Companion; habit: Habit };
const KEY = "nano-pet";
const listeners = new Set<() => void>();
let choice: Choice = { animal: "snow", habit: "auto" };

const isCompanion = (name: unknown): name is Companion =>
  name === "none" || (typeof name === "string" && name in ANIMALS);
function take(from: { animal?: unknown; habit?: unknown } | null) {
  choice = {
    animal: isCompanion(from?.animal) ? from.animal : choice.animal,
    habit: HABITS.find((h) => h.value === from?.habit)?.value ?? choice.habit,
  };
  for (const run of listeners) run();
}
export function choosePet(next: Partial<Choice>) {
  take({ ...choice, ...next });
  localStorage.setItem(KEY, JSON.stringify(choice));
}
// until you choose one here, it is the one from Antigravity
const saved = localStorage.getItem(KEY);
if (saved) take(JSON.parse(saved));
else nano.pet().then(take, () => {});

export const usePet = () =>
  useSyncExternalStore(
    (run) => {
      listeners.add(run);
      return () => listeners.delete(run);
    },
    () => choice,
  );
export const petFace = (species: Species) => `url("${source(species, "sit")}")`;

const petHost = document.createElement("div");
petHost.id = "nano-pet";
export function placePet(card: HTMLElement | null) {
  const home = card?.parentElement;
  if (home && petHost.parentElement !== home) home.append(petHost);
}

const working = (): Mood => {
  if (visible(".goose-message-tool .animate-pulse")) return "executing";
  return "thinking";
};

export function Pet() {
  const { animal, habit } = usePet();
  const state = useNano();
  if (animal === "none") return null;
  const mood = habit !== "auto" ? habit : state.working ? working() : "idle";
  return createPortal(<Animal species={animal} mood={mood} proud />, petHost);
}

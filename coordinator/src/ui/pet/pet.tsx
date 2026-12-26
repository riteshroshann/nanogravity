import { useEffect, useRef } from "preact/hooks";
import { calm } from "../motion";
import { HEIGHT, SIGN_SIZE, SIGNS, type Sign, type Species, WIDTH } from "./art";
import { type Memory, type Mood, next } from "./brain";
import { between, CLIPS, LEVEL, type Move, type Pose, STRIDE } from "./rig";
import { sheets } from "./sheets" with { type: "macro" };

const SHEETS = sheets();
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

/** one drawn pixel, in whole screen pixels so edges stay sharp at any zoom */
const unit = (): number => Math.max(1, Math.round(devicePixelRatio)) / devicePixelRatio;

/** a still picture, for choosing one */
export function Portrait({ species }: { species: Species }) {
  return <span class="portrait" style={{ backgroundImage: `url(${source(species, "sit")})` }} />;
}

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
export function Pet({ species, mood, proud }: PetProps) {
  const lane = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLButtonElement>(null);
  const sign = useRef<HTMLSpanElement>(null);
  const control = useRef<{ feel: (mood: Mood) => void; greet: () => void } | null>(null);

  useEffect(() => {
    const [track, view, holder] = [lane.current, body.current, sign.current];
    const bubble = holder?.querySelector("canvas");
    if (!track || !view || !holder || !bubble) return;
    const size = unit();
    track.style.setProperty("--px", `${size}px`);
    const films = new Map<Pose, HTMLImageElement>();
    for (const pose of Object.keys(CLIPS) as Pose[]) {
      const film = new Image();
      film.alt = "";
      film.src = source(species, pose);
      film.style.height = `${CLIPS[pose].frames * HEIGHT * size}px`;
      film.hidden = true;
      films.set(pose, film);
    }
    view.replaceChildren(...films.values());

    const memory: Memory = { mood: "idle", at: 0.12, turn: 0, quiet: 0 };
    let timer: ReturnType<typeof setTimeout> | undefined;
    let facing = 1;
    let pose: Pose = "sit";
    let film: HTMLImageElement | undefined;
    let playing: Animation | undefined;
    let shown: Sign | undefined;
    let changing = false;
    let gone = false;
    let journey: { from: number; to: number; animation: Animation } | null = null;

    const play = (to: Pose, { once = false, backwards = false } = {}) => {
      const next = films.get(to);
      if (!next) return;
      playing?.cancel();
      if (film) film.hidden = true;
      film = next;
      film.hidden = false;
      const { frames, pace } = CLIPS[to];
      if (calm()) return;
      playing = film.animate(
        [{ transform: "none" }, { transform: `translateY(${-(frames - 1) * HEIGHT * size}px)` }],
        {
          duration: frames * pace,
          // every frame gets its turn and the last one is held, so one clip hands over to the next
          easing: `steps(${frames}, jump-none)`,
          iterations: once ? 1 : Number.POSITIVE_INFINITY,
          direction: backwards ? "reverse" : "normal",
          fill: "forwards",
        },
      );
    };

    const show = (kind: Sign | undefined, pose: Pose) => {
      // beside the ear, wherever the head is
      const scale = size * 1.5;
      const x = LEVEL[pose] === 1 ? 76 : 86;
      holder.style.left = `${(facing > 0 ? x : WIDTH - x) * size - (facing > 0 ? 0 : SIGN_SIZE * scale)}px`;
      holder.style.bottom = `${(LEVEL[pose] === 2 ? 22 : 45) * size}px`;
      if (kind === shown) return;
      shown = kind;
      bubble.classList.toggle("on", kind !== undefined);
      if (!kind) return;
      const { color, frames } = SIGNS[kind];
      bubble.width = SIGN_SIZE * frames.length;
      bubble.height = SIGN_SIZE;
      bubble.style.width = `${bubble.width * scale}px`;
      const pen = bubble.getContext("2d");
      if (pen) pen.fillStyle = getComputedStyle(track).getPropertyValue(`--${color}`).trim();
      for (const [n, frame] of frames.entries())
        for (const [y, row] of frame.entries())
          for (const [x, key] of [...row].entries())
            if (key === "X") pen?.fillRect(n * SIGN_SIZE + x, y, 1, 1);
      for (const animation of bubble.getAnimations()) animation.cancel();
      if (!calm())
        bubble.animate(
          [{ transform: "none" }, { transform: `translateX(${-bubble.width * scale}px)` }],
          {
            duration: frames.length * 420,
            easing: `steps(${frames.length})`,
            iterations: Number.POSITIVE_INFINITY,
          },
        );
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

    /** plays clips one after another; a change of mood waits until they are done */
    const change = async (moves: Move[]) => {
      changing = true;
      for (const move of moves) {
        play(move.pose, { once: true, backwards: move.backwards });
        await playing?.finished.catch(() => {});
        if (gone) return;
      }
      changing = false;
    };

    const start = async () => {
      const act = next(memory, Math.random);
      const { mood, turn } = memory;
      if (calm()) {
        play(STILL[mood]);
        show(act.sign, STILL[mood]);
        return;
      }
      const stride = (STRIDE[act.pose] ?? 0) * size;
      const width = track.offsetWidth;
      let steps = 0;
      let way = facing;
      if (act.to !== undefined && stride && width) {
        way = act.to < memory.at ? -1 : 1;
        const room = (way < 0 ? memory.at : 1 - memory.at) * width;
        steps = Math.min(
          Math.floor(room / stride),
          Math.max(1, Math.round((Math.abs(act.to - memory.at) * width) / stride)),
        );
      }
      const goal: Pose = act.to !== undefined && !steps ? "stand" : act.pose;
      const turning = steps > 0 && way !== facing;
      const lead = between(pose, turning ? "stand" : goal);
      if (lead.length || turning) show(undefined, pose);
      await change(lead);
      if (turning && !gone) {
        await change([{ pose: "turn", backwards: false }]);
        if (gone) return;
        face(way);
        await change([{ pose: "turn", backwards: true }, ...between("stand", goal)]);
      }
      if (gone) return;
      pose = goal;
      // something else came up while it was getting there
      if (memory.mood !== mood || memory.turn !== turn) return perform();
      play(goal);
      show(act.sign, goal);
      let ms = act.ms || 900;
      if (steps) {
        const { frames, pace } = CLIPS[goal];
        const from = memory.at;
        const to = Math.min(1, Math.max(0, from + (way * steps * stride) / width));
        ms = steps * frames * pace;
        journey = {
          from,
          to,
          animation: track.animate(
            [
              { transform: `translateX(${from * 100}%)` },
              { transform: `translateX(${to * 100}%)` },
            ],
            { duration: ms, fill: "forwards" },
          ),
        };
      }
      timer = setTimeout(() => {
        halt();
        memory.turn++;
        memory.quiet = mood === "idle" || mood === "calm" ? memory.quiet + ms : 0;
        if (mood === "done") Object.assign(memory, { mood: "idle", turn: 0 });
        perform();
      }, ms);
    };
    const perform = () => void start();

    const feel = (to: Mood) => {
      if (to === memory.mood) return;
      halt();
      Object.assign(memory, { mood: to, turn: 0, quiet: 0 });
      if (!changing) perform();
    };

    place(memory.at);
    play("sit");
    perform();
    control.current = {
      feel,
      greet: () => {
        // it has better things to do while there is work
        if (memory.mood === "idle") feel("done");
      },
    };
    return () => {
      gone = true;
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
    <div class="pet-lane" aria-hidden="true">
      <div class="pet-track" ref={lane}>
        <button
          type="button"
          class="pet"
          tabIndex={-1}
          ref={body}
          onClick={() => control.current?.greet()}
        />
        <span class="pet-sign" ref={sign}>
          <canvas />
        </span>
      </div>
    </div>
  );
}

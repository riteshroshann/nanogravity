import type { ComponentChildren, RefObject } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";

const EASE = "cubic-bezier(0.23, 1, 0.32, 1)";
const RISE: Keyframe = { transform: "translateY(8px)" };
const GLIDE = "cubic-bezier(0.77, 0, 0.175, 1)";

export const calm = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** fades something in from a nearby position; with reduced motion it only fades */
export function arrive(node: Element | null, from: Keyframe = RISE, delay = 0): void {
  node?.animate([calm() ? { opacity: 0 } : { opacity: 0, ...from }, {}], {
    duration: 240,
    delay,
    easing: EASE,
    fill: "backwards",
  });
}

/** plays once when the element first appears, and only if it is news */
export function useArrive(node: RefObject<Element | null>, news: boolean, from?: Keyframe): void {
  useLayoutEffect(() => {
    if (news) arrive(node.current, from);
  }, []);
}

/** text or a mark that changes in place: the new one arrives, the first one is just there */
export function Swap({
  id,
  from = "translateY(5px)",
  class: extra = "",
  children,
}: {
  id: string;
  from?: string;
  class?: string;
  children: ComponentChildren;
}) {
  const node = useRef<HTMLSpanElement>(null);
  const shown = useRef(id);
  useLayoutEffect(() => {
    if (shown.current === id) return;
    shown.current = id;
    arrive(node.current, { transform: from });
  }, [id]);
  return (
    <span ref={node} class={`swap ${extra}`}>
      {children}
    </span>
  );
}

/**
 * Children marked data-flip glide to their new place when `order` changes. One that also
 * changed data-group lifts above the rest, so its text never tangles with what it passes.
 * A change of `scope`, such as a new search, moves them without animation.
 */
export function useGlide(
  scroller: RefObject<HTMLElement | null>,
  order: string,
  scope: string,
): void {
  const places = useRef(new Map<string, { top: number; group: string }>());
  const last = useRef({ order, scope });
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const changed = last.current.scope === scope && last.current.order !== order;
    const now: typeof places.current = new Map();
    for (const node of box.querySelectorAll<HTMLElement>("[data-flip]")) {
      const { flip = "", group = "" } = node.dataset;
      // offsetTop ignores glides still in progress, so this is where it rests
      const top = node.offsetTop;
      now.set(flip, { top, group });
      if (!changed) continue;
      const before = places.current.get(flip);
      // newcomers wait until the others have made room
      if (!before) arrive(node, undefined, 180);
      else if (Math.abs(before.top - top) > 1 && !calm())
        glide(node, before.top - top, before.group !== group);
    }
    last.current = { order, scope };
    places.current = now;
  });
}

function glide(node: HTMLElement, from: number, lifted: boolean): void {
  if (lifted) node.classList.add("lifted");
  const motion = node.animate([{ transform: `translateY(${from}px)` }, {}], {
    duration: lifted ? 420 : 320,
    easing: GLIDE,
  });
  motion.onfinish = () => node.classList.remove("lifted");
}

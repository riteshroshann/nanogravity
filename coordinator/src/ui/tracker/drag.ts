import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import {
  draggable,
  dropTargetForElements,
  monitorForElements,
} from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import {
  attachClosestEdge,
  type Edge,
  extractClosestEdge,
} from "@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge";
import type { RefObject } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Fields, Item } from "../../tracker/types";
import { act, between, set, state } from "./store";

/** a place items can be dropped: what it makes of them, and what it holds now */
interface Zone {
  set: Partial<Fields>;
  list: Item[];
  /** it has an order of its own, so an item only joins it */
  sorted?: boolean;
}

/** an item that can be picked up, and others dropped above or below it */
export function useDraggable(item: Item): {
  ref: RefObject<HTMLDivElement | null>;
  lifted: boolean;
  edge: Edge | null;
} {
  const ref = useRef<HTMLDivElement>(null);
  const [lifted, setLifted] = useState(false);
  const [edge, setEdge] = useState<Edge | null>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    return combine(
      draggable({
        element,
        getInitialData: () => ({ item: item.id }),
        onDragStart: () => setLifted(true),
        onDrop: () => setLifted(false),
      }),
      dropTargetForElements({
        element,
        canDrop: ({ source }) => typeof source.data.item === "string",
        getData: ({ input }) =>
          attachClosestEdge({ over: item.id }, { element, input, allowedEdges: ["top", "bottom"] }),
        onDrag: ({ self, source }) =>
          setEdge(source.data.item === item.id ? null : extractClosestEdge(self.data)),
        onDragLeave: () => setEdge(null),
        onDrop: () => setEdge(null),
      }),
    );
  }, [item.id]);
  return { ref, lifted, edge };
}

/** a column or section */
export function useZone(zone: Zone): { ref: RefObject<HTMLElement | null>; over: boolean } {
  const ref = useRef<HTMLElement>(null);
  const [over, setOver] = useState(false);
  const latest = useRef(zone);
  latest.current = zone;
  useEffect(() => {
    if (!ref.current) return;
    return dropTargetForElements({
      element: ref.current,
      canDrop: ({ source }) => typeof source.data.item === "string",
      getData: () => ({ zone: latest }),
      onDragEnter: () => setOver(true),
      onDragLeave: () => setOver(false),
      onDrop: () => setOver(false),
    });
  }, []);
  return { ref, over };
}

/** one listener for the whole page: what was dropped, where, and between which two */
export const listenForDrops = (): (() => void) =>
  monitorForElements({
    onDrop: ({ source, location }) => {
      const moved = state.work?.items.find((i) => i.id === source.data.item);
      const targets = location.current.dropTargets;
      const zone = (targets.find((t) => t.data.zone)?.data.zone as RefObject<Zone> | undefined)
        ?.current;
      if (!moved || !zone) return;
      if (zone.sorted) return void (moved.state !== zone.set.state && set([moved], zone.set));
      const others = zone.list.filter((i) => i.id !== moved.id);
      const card = targets.find((t) => t.data.over);
      const on = card ? others.findIndex((i) => i.id === card.data.over) : -1;
      if (card?.data.over === moved.id) return;
      const at =
        on < 0 ? others.length : on + (card && extractClosestEdge(card.data) === "bottom" ? 1 : 0);
      void act(between(zone.list, moved, at, zone.set));
    },
  });

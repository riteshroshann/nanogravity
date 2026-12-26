import { type Item, STATES } from "../../tracker/types";
import { Icon } from "../icons";
import { rest } from "./fields";
import { choose, itemOptions, pick } from "./picker";
import { act, between, focusItem, next, put, set, state, undo, VIEW_NAMES, VIEWS } from "./store";

export const KEYS: [keys: string, does: string][] = [
  ["Ctrl K", "Find or do anything"],
  ["C", "New item"],
  ["/", "Search"],
  ["1 to 6", "Switch view"],
  ["Arrows", "Move between items"],
  ["Enter", "Open"],
  ["S", "Set state"],
  ["P", "Set priority"],
  ["A", "Assign"],
  ["L", "Labels"],
  ["Alt arrows", "Move the item"],
  ["Delete", "Remove"],
  ["Ctrl Z", "Undo"],
  ["Esc", "Close"],
];

export function palette(): void {
  pick({
    title: "Find an item, or do something",
    options: [
      { id: "new", label: "New item", mark: <Icon name="plus" />, hint: "C" },
      ...VIEWS.map((v, i) => ({
        id: `view:${v}`,
        mark: <Icon name="forward" />,
        label: `Go to ${VIEW_NAMES[v]}`,
        hint: String(i + 1),
      })),
      { id: "undo", label: "Undo", mark: <Icon name="reply" />, hint: "Ctrl Z" },
      { id: "help", label: "Keyboard shortcuts", mark: <Icon name="book" />, hint: "?" },
      ...itemOptions(state.work?.items ?? []),
    ],
    choose: (id) => {
      const view = VIEWS.find((v) => id === `view:${v}`);
      if (view) put({ view });
      else if (id === "new") put({ draft: {} });
      else if (id === "undo") void undo();
      else if (id === "help") put({ help: true });
      else put({ open: id });
    },
  });
}

const focused = (): HTMLElement | null =>
  (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-item]") ?? null;

/** the item a key is about: the one with focus, or else the one that is open */
const target = (): Item | undefined => {
  const id = focused()?.dataset.item ?? next ?? state.open;
  return state.work?.items.find((i) => i.id === id);
};

/** the nearest item in a direction, as the eye would find it, whatever the view */
function step(key: string): void {
  const all = [...document.querySelectorAll<HTMLElement>(".tracker-main [data-item]")];
  const from = focused();
  if (!from) {
    all[0]?.focus();
    return;
  }
  const a = from.getBoundingClientRect();
  const across = key === "ArrowLeft" || key === "ArrowRight";
  const sign = key === "ArrowRight" || key === "ArrowDown" ? 1 : -1;
  let best: { element: HTMLElement; far: number } | null = null;
  for (const element of all) {
    if (element === from) continue;
    const b = element.getBoundingClientRect();
    const [x, y] = [b.left - a.left, b.top - a.top];
    const [ahead, aside] = across ? [x * sign, Math.abs(y)] : [y * sign, Math.abs(x)];
    if (ahead < 4) continue;
    const far = ahead + aside * (across ? 0.5 : 8);
    if (!best || far < best.far) best = { element, far };
  }
  best?.element.focus();
  best?.element.scrollIntoView({ block: "nearest", inline: "nearest" });
}

/** moves an item among its neighbours, or to the column beside */
function shift(item: Item, key: string): void {
  if (key === "ArrowLeft" || key === "ArrowRight") {
    const beside = STATES[STATES.indexOf(item.state) + (key === "ArrowRight" ? 1 : -1)];
    // off the board is no place to move to
    if (!beside || (beside === "cancelled" && state.view === "board")) return;
    void set([item], { state: beside });
    focusItem(item.id);
    return;
  }
  const box = (
    focused() ?? document.querySelector(`[data-item="${CSS.escape(item.id)}"]`)
  )?.closest("section, .tracker-page");
  // what is done stands by when it was, not by hand
  if (item.state === "done" && box?.matches(".column")) return;
  const ids = [...(box?.querySelectorAll<HTMLElement>("[data-item]") ?? [])].map(
    (e) => e.dataset.item,
  );
  const list = ids.flatMap((id) => state.work?.items.find((i) => i.id === id) ?? []);
  const at = list.findIndex((i) => i.id === item.id) + (key === "ArrowDown" ? 1 : -1);
  if (at < 0 || at >= list.length) return;
  void act(between(list, item, at, {}));
  focusItem(item.id);
}

/** closes the item at the side, and goes back to where it was opened from */
export function closeItem(): void {
  const { open } = state;
  put({ open: null });
  focusItem(open ?? undefined);
}

/** removes an item, and goes on to the one after it */
export function remove(item: Item): void {
  const ids = [...document.querySelectorAll<HTMLElement>(".tracker-main [data-item]")].map(
    (e) => e.dataset.item,
  );
  const at = ids.indexOf(item.id);
  if (state.open === item.id) put({ open: null });
  void set([item], { removed: true }, `${item.key} is removed. Ctrl+Z brings it back.`);
  focusItem(ids[at + 1] ?? ids[at - 1]);
}

export function onKey(event: KeyboardEvent) {
  const { key } = event;
  const control = event.ctrlKey || event.metaKey;
  const from = event.target as HTMLElement;
  // a menu or a dialog has keys of its own, and nothing behind it moves
  if (event.isComposing || state.help || state.draft || state.pick || from.closest("[role=dialog]"))
    return;
  const typing = from.matches("input, textarea, select");
  const plain = !control && !event.altKey;
  const does = (run: () => void) => {
    event.preventDefault();
    run();
  };
  const search = () => document.querySelector<HTMLInputElement>(".memory-search input")?.select();
  if (control && !event.altKey && key.toLowerCase() === "k") return does(palette);
  if (control && !event.altKey && key.toLowerCase() === "f") return does(search);
  if (key === "Escape") {
    if (typing) return rest(from);
    return state.open ? closeItem() : undefined;
  }
  if (typing) return;
  if (control && !event.shiftKey && key.toLowerCase() === "z") return does(() => void undo());
  const item = target();
  if (event.altKey && !control && item && key.startsWith("Arrow"))
    return does(() => shift(item, key));
  if (!plain) return;
  if (key.startsWith("Arrow") && (focused() || document.activeElement === document.body))
    return does(() => step(key));
  if (key === "/") return does(search);
  if (key === "?") return does(() => put({ help: true }));
  const view = VIEWS[Number(key) - 1];
  if (view) return does(() => put({ view }));
  const letter = key.toLowerCase();
  if (letter === "c") return does(() => put({ draft: {} }));
  if (!item) return;
  if ((key === "Enter" || key === " ") && focused() === document.activeElement)
    return does(() => {
      put({ open: item.id });
      requestAnimationFrame(() => document.querySelector<HTMLElement>(".detail")?.focus());
    });
  if (letter === "s") return does(() => choose(item, "state"));
  if (letter === "p") return does(() => choose(item, "priority"));
  if (letter === "a") return does(() => choose(item, "assignee"));
  if (letter === "l") return does(() => choose(item, "labels"));
  if (key === "Delete" && focused() === document.activeElement) return does(() => remove(item));
}

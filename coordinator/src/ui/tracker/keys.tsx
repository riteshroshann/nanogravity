import { type Item, STATES } from "../../tracker/types";
import { Icon } from "../icons";
import { choose, itemOptions, pick } from "./picker";
import { act, between, put, set, state, undo, VIEWS } from "./store";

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

const NAMES = ["Board", "List", "Cycles", "Roadmap", "Ideas", "Insights"];

export function palette(): void {
  pick({
    title: "Find an item, or do something",
    options: [
      { id: "new", label: "New item", mark: <Icon name="plus" />, hint: "C" },
      ...VIEWS.map((v, i) => ({
        id: `view:${v}`,
        mark: <Icon name="forward" />,
        label: `Go to ${NAMES[i]}`,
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
  const id = focused()?.dataset.item ?? state.open;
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
    const next = STATES[STATES.indexOf(item.state) + (key === "ArrowRight" ? 1 : -1)];
    if (next) void set([item], { state: next }).then(() => again(item.id));
    return;
  }
  const box = focused()?.closest("section, .tracker-page");
  const ids = [...(box?.querySelectorAll<HTMLElement>("[data-item]") ?? [])].map(
    (e) => e.dataset.item,
  );
  const list = ids.flatMap((id) => state.work?.items.find((i) => i.id === id) ?? []);
  const at = list.findIndex((i) => i.id === item.id) + (key === "ArrowDown" ? 1 : -1);
  if (at < 0 || at >= list.length) return;
  void act(between(list, item, at, {})).then(() => again(item.id));
}

const again = (id: string): void => {
  requestAnimationFrame(() =>
    document.querySelector<HTMLElement>(`.tracker-main [data-item="${CSS.escape(id)}"]`)?.focus(),
  );
};

export function onKey(event: KeyboardEvent) {
  const { key } = event;
  const control = event.ctrlKey || event.metaKey;
  const typing = (event.target as HTMLElement).matches("input, textarea, select");
  const plain = !control && !event.altKey;
  const does = (run: () => void) => {
    event.preventDefault();
    run();
  };
  const search = () => document.querySelector<HTMLInputElement>(".memory-search input")?.select();
  if (control && !event.altKey && key.toLowerCase() === "k") return does(palette);
  if (control && !event.altKey && key.toLowerCase() === "f") return does(search);
  if (key === "Escape") {
    if (typing) return (event.target as HTMLElement).blur();
    if (state.help) return put({ help: false });
    const { open } = state;
    if (open) {
      put({ open: null });
      again(open);
    }
    return;
  }
  if (typing) return;
  if (control && key.toLowerCase() === "z") return does(() => void undo());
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
    return does(() => put({ open: item.id }));
  if (letter === "s") return does(() => choose(item, "state"));
  if (letter === "p") return does(() => choose(item, "priority"));
  if (letter === "a") return does(() => choose(item, "assignee"));
  if (letter === "l") return does(() => choose(item, "labels"));
  if (key === "Delete")
    return does(() => {
      if (state.open === item.id) put({ open: null });
      void set([item], { removed: true }, `${item.key} is removed. Ctrl+Z brings it back.`);
    });
}

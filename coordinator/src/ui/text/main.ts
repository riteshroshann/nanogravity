import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  SearchQuery,
  search,
  setSearchQuery,
} from "@codemirror/search";
import { Annotation, EditorSelection, EditorState, Transaction } from "@codemirror/state";
import { drawSelection, EditorView, keymap, runScopeHandlers } from "@codemirror/view";
import { paper } from "../artifacts/paper";
import { render } from "../markdown";
import { changed, connect, editor } from "../paper";
import { type Finder, FRONT, readable } from "./look";
import { difference, type Hand, read, write } from "./words";

const svg = (path: string) =>
  `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${path}"/></svg>`;
const button = (id: string, label: string, path: string, key = "") =>
  `<button id="${id}" title="${label}${key && ` (${key})`}" aria-label="${label}">${svg(path)}</button>`;
const root = document.getElementById("root") as HTMLElement;
root.innerHTML = `
<div id="desk"></div>
<div id="bar" role="toolbar" aria-label="Document">
  <span id="looks">
    ${button("heading", "Heading", "M4 3.5v9M12 3.5v9M4 8h8")}
    ${button("bold", "Bold", "M5 3.5h3.7a2.2 2.2 0 0 1 0 4.4H5zM5 7.9h4.3a2.3 2.3 0 0 1 0 4.6H5z", "Ctrl+B")}
    ${button("italic", "Italic", "M6.5 3.5h5M4.5 12.5h5M9.5 3.5l-3 9", "Ctrl+I")}
    ${button("list", "List", "M6.5 4.5h7M6.5 8h7M6.5 11.5h7M3 4.5h.01M3 8h.01M3 11.5h.01")}
    ${button("tasks", "Checklist", "m2.5 4.7 1.2 1.2 2-2.4M2.5 10.7l1.2 1.2 2-2.4M8 5h5.5M8 11h5.5")}
    ${button("link", "Link", "M7 9a2.5 2.5 0 0 0 3.6 0l2-2A2.5 2.5 0 0 0 9 3.4l-.8.8M9 7a2.5 2.5 0 0 0-3.6 0l-2 2A2.5 2.5 0 0 0 7 12.6l.8-.800", "Ctrl+K")}
    <i></i>
  </span>
  ${button("download", "Download", "M8 2.5v7.5M4.8 7 8 10.2 11.2 7M3 13.2h10")}
  ${button("source", "Open as text", "M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5")}
</div>`;
const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const bar = find("bar");

let opened: Uint8Array = new Uint8Array();
let hand: Hand = { wide: false, mark: false, ends: "\n" };
let touched = false;
let view: EditorView | null = null;
let name = "";
let near = "";
const plain = () => !/\.(md|markdown)$/i.test(name);

/** pictures beside the document are shown; one from the web would tell its owner who reads this */
const picture: Finder = (src) => {
  if (src.startsWith("data:image/")) return src;
  if (!near || /^[a-z][a-z\d+.-]*:|^\/\//i.test(src)) return null;
  const at = new URL(src.replace(/^\//, ""), near);
  return at.origin === new URL(near).origin ? at.href : null;
};

/** a version from disk isn't a change of yours */
const fromDisk = Annotation.define<boolean>();

/** bold and the like: put around what is chosen, or taken away again */
function around(sign: string): boolean {
  if (!view || view.state.readOnly || plain()) return false;
  const { state } = view;
  const n = sign.length;
  view.dispatch(
    state.changeByRange(({ from, to }) => {
      const has = (a: number, b: number) =>
        a >= 0 && state.sliceDoc(a, a + n) === sign && state.sliceDoc(b, b + n) === sign;
      if (has(from - n, to))
        return {
          changes: [
            { from: from - n, to: from },
            { from: to, to: to + n },
          ],
          range: EditorSelection.range(from - n, to - n),
        };
      return {
        changes: [
          { from, insert: sign },
          { from: to, insert: sign },
        ],
        range: EditorSelection.range(from + n, to + n),
      };
    }),
    { userEvent: "input" },
  );
  return true;
}

/** gives every chosen line what `next` says it should begin with */
function begin(next: (line: string) => string): void {
  if (!view) return;
  const { state } = view;
  const { from, to } = state.selection.main;
  const changes = [];
  const last = state.doc.lineAt(to).number;
  for (let n = state.doc.lineAt(from).number; n <= last; n++) {
    const line = state.doc.line(n);
    if (!line.text.trim() && last > n) continue;
    const change = difference(line.text, next(line.text));
    changes.push({ ...change, from: line.from + change.from, to: line.from + change.to });
  }
  const set = state.changes(changes);
  view.dispatch({ changes: set, selection: state.selection.map(set, 1), userEvent: "input" });
}

const BEGINS = /^(\s*)(?:#{1,6} |[-*+] (?:\[[ xX]\] )?|\d+[.)] )?/;
const as = (sign: string) => (line: string) => {
  const was = BEGINS.exec(line)?.[0] ?? "";
  const space = /^\s*/.exec(line)?.[0] ?? "";
  return space + (was.slice(space.length) === sign ? "" : sign) + line.slice(was.length);
};
/** a heading, a smaller one, a smaller one still, and back to a line */
const heading = (line: string) => {
  const deep = /^(#{1,6}) /.exec(line)?.[1]?.length ?? 0;
  return (deep < 3 ? `${"#".repeat(deep + 1)} ` : "") + line.replace(BEGINS, "");
};

function link(): boolean {
  if (!view || view.state.readOnly || plain()) return false;
  const { from, to } = view.state.selection.main;
  const words = view.state.sliceDoc(from, to);
  const address = /^https?:\/\/\S+$/.test(words);
  const insert = address ? `[](${words})` : `[${words}]()`;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + (address ? 1 : insert.length - 1) },
    userEvent: "input",
  });
  return true;
}

/** the editor's own way of finding, in the shape every document here has */
function finder(of: EditorView) {
  const dom = document.createElement("form");
  dom.id = "find";
  dom.role = "search";
  dom.innerHTML = `<input id="words" main-field="true" placeholder="Find" aria-label="Find" spellcheck="false"><span id="found" aria-live="polite"></span>
  ${button("before", "Previous", "m4 10 4-4 4 4", "Shift+Enter")}${button("after", "Next", "m4 6 4 4 4-4", "Enter")}${button("close", "Close", "m4 4 8 8m0-8-8 8", "Esc")}`;
  const input = dom.querySelector("input") as HTMLInputElement;
  const found = dom.querySelector("span") as HTMLElement;
  input.value = getSearchQuery(of.state).search;
  const count = () => {
    const query = getSearchQuery(of.state);
    found.textContent = "";
    if (!query.search) return;
    const { from } = of.state.selection.main;
    let all = 0;
    let now = 0;
    const walk = query.getCursor(of.state);
    for (let one = walk.next(); !one.done && all < 1000; one = walk.next()) {
      all++;
      if (one.value.from === from) now = all;
    }
    found.textContent = all ? `${now || 1} of ${all === 1000 ? "1000+" : all}` : "None";
  };
  input.oninput = () => {
    const query = new SearchQuery({ search: input.value, literal: true });
    const { from } = of.state.selection.main;
    // findNext would choose what is in the field, and the next letter would replace it
    let one = query.valid ? query.getCursor(of.state, from).next() : null;
    if (one?.done) one = query.getCursor(of.state).next();
    of.dispatch({
      effects: setSearchQuery.of(query),
      ...(one && !one.done
        ? { selection: { anchor: one.value.from, head: one.value.to }, scrollIntoView: true }
        : {}),
    });
    count();
  };
  const go = (way: typeof findNext) => {
    way(of);
    count();
  };
  for (const one of dom.querySelectorAll("button")) one.type = "button";
  const press = (id: string, use: () => void) => {
    (dom.querySelector(`#${id}`) as HTMLButtonElement).onclick = use;
  };
  press("before", () => go(findPrevious));
  press("after", () => go(findNext));
  press("close", () => closeSearchPanel(of));
  dom.onsubmit = (e) => e.preventDefault();
  dom.onkeydown = (e) => {
    if (e.key === "Escape") {
      closeSearchPanel(of);
      of.focus();
    } else if (e.key === "Enter") go(e.shiftKey ? findPrevious : findNext);
    else return;
    e.preventDefault();
  };
  return { dom, top: true, mount: () => input.select() };
}

function follow(event: MouseEvent, of: EditorView): boolean {
  const at = (event.target as Element).closest<HTMLElement>("[data-href]");
  if (!at || !(event.ctrlKey || event.metaKey || of.state.readOnly)) return false;
  editor.postMessage({ type: "link", href: at.dataset.href });
  event.preventDefault();
  return true;
}

function start(text: string, readonly: boolean): EditorView {
  const state = EditorState.create({
    doc: text,
    extensions: [
      history(),
      drawSelection(),
      EditorView.lineWrapping,
      EditorState.readOnly.of(readonly),
      EditorView.editable.of(!readonly),
      EditorView.contentAttributes.of({ spellcheck: "true", "aria-label": "Document" }),
      search({ createPanel: finder }),
      plain() ? [] : [markdown({ base: markdownLanguage }), readable(picture)],
      keymap.of([
        { key: "Mod-b", run: () => around("**") },
        { key: "Mod-i", run: () => around("*") },
        { key: "Mod-k", run: link },
        { key: "Mod-f", run: openSearchPanel },
        { key: "Escape", run: closeSearchPanel },
        ...historyKeymap,
        ...defaultKeymap,
        indentWithTab,
      ]),
      EditorView.domEventHandlers({ mousedown: follow }),
      EditorView.updateListener.of((update) => {
        if (!update.docChanged || update.transactions.some((t) => t.annotation(fromDisk))) return;
        touched = true;
        changed();
      }),
    ],
  });
  return new EditorView({ state, parent: find("desk") });
}

async function open(bytes: Uint8Array, readonly: boolean, from?: { name: string; near: string }) {
  const { text, hand: its } = read(bytes);
  opened = bytes;
  hand = its;
  touched = false;
  if (view && view.state.readOnly === readonly) {
    view.dispatch({
      changes: difference(view.state.doc.toString(), text),
      annotations: [fromDisk.of(true), Transaction.addToHistory.of(false)],
    });
    return;
  }
  ({ name, near } = from ?? { name: "", near: "" });
  document.body.classList.toggle("plain", plain());
  document.body.classList.toggle("readonly", readonly);
  view?.destroy();
  view = start(text, readonly);
  const { scrollDOM } = view;
  const kept = editor.getState() as { top?: number } | undefined;
  if (kept?.top) requestAnimationFrame(() => scrollDOM.scrollTo(0, kept.top ?? 0));
  let soon: ReturnType<typeof setTimeout> | undefined;
  scrollDOM.addEventListener("scroll", () => {
    clearTimeout(soon);
    soon = setTimeout(() => editor.setState({ top: scrollDOM.scrollTop }), 200);
  });
}

const save = async (): Promise<Uint8Array> =>
  touched && view ? write(view.state.doc.toString(), hand) : opened;

/** the document as a page of its own, with its pictures inside */
async function print(kind: "pdf" | "doc"): Promise<string> {
  const text = (view?.state.doc.toString() ?? "").replace(plain() ? "" : FRONT, "");
  const inside = new Map<string, string>();
  if (!plain()) {
    const wanted = new Set<string>();
    render(text, true, (src) => {
      wanted.add(src);
      return null;
    });
    await Promise.all(
      [...wanted].map(async (src) => {
        const at = picture(src);
        const blob =
          at &&
          (await fetch(at).then(
            (r) => (r.ok ? r.blob() : null),
            () => null,
          ));
        if (!blob) return;
        inside.set(
          src,
          await new Promise<string>((done) => {
            const reader = new FileReader();
            reader.onload = () => done(String(reader.result));
            reader.readAsDataURL(blob);
          }),
        );
      }),
    );
  }
  return paper(kind, name, text, (src) => inside.get(src) ?? null);
}

const on = (id: string, use: () => unknown) => {
  const one = find(id);
  // the text keeps what is chosen in it
  one.onmousedown = (e) => e.preventDefault();
  one.onclick = () => {
    use();
    if (one.closest("#looks")) view?.focus();
  };
};
on("heading", () => begin(heading));
on("bold", () => around("**"));
on("italic", () => around("*"));
on("list", () => begin(as("- ")));
on("tasks", () => begin(as("- [ ] ")));
on("link", link);
on("download", () => editor.postMessage({ type: "download" }));
on("source", () => editor.postMessage({ type: "text" }));

// after ticking a box or using the bar the keys still mean the text
document.body.addEventListener("keydown", (e) => {
  const at = e.target as Element;
  if (
    view &&
    !e.defaultPrevented &&
    !at.closest(".cm-editor") &&
    runScopeHandlers(view, e, "editor")
  )
    e.preventDefault();
});
// what was used here isn't also a shortcut of the editor around it
document.body.addEventListener("keydown", (e) => e.defaultPrevented && e.stopPropagation());

let sleep: ReturnType<typeof setTimeout> | undefined;
function wake(): void {
  bar.classList.add("awake");
  clearTimeout(sleep);
  sleep = setTimeout(() => bar.classList.remove("awake"), 1800);
}
addEventListener("pointermove", wake);
addEventListener("pointerdown", wake);

connect({ open, save, print });

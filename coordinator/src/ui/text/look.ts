import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Range, StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { render } from "../markdown";
import { typeset } from "../math";

/** Markdown as it will be read. The marks are only out of sight, and come back where the cursor is,
 * so the file's own text is what is edited and nothing else in it is ever rewritten. */

/** where a picture is, or nothing when it isn't on this machine */
export type Finder = (src: string) => string | null;

class Drawn extends WidgetType {
  constructor(
    private html: string,
    private kind: string,
    private whole: boolean,
  ) {
    super();
  }
  override eq(other: Drawn): boolean {
    return other.html === this.html && other.kind === this.kind;
  }
  override toDOM(): HTMLElement {
    const box = document.createElement(this.whole ? "div" : "span");
    box.className = this.kind;
    // what comes here was cleaned by render, or drawn by KaTeX
    box.innerHTML = this.html;
    return box;
  }
  override ignoreEvent(): boolean {
    return false;
  }
}

class Picture extends WidgetType {
  constructor(
    private src: string | null,
    private alt: string,
  ) {
    super();
  }
  override eq(other: Picture): boolean {
    return other.src === this.src && other.alt === this.alt;
  }
  override toDOM(view: EditorView): HTMLElement {
    const missing = document.createElement("span");
    missing.className = "missing";
    missing.textContent = this.alt || "picture";
    if (!this.src) return missing;
    const img = document.createElement("img");
    img.alt = this.alt;
    img.onload = () => view.requestMeasure();
    img.onerror = () => img.replaceWith(missing);
    img.src = this.src;
    return img;
  }
  override ignoreEvent(): boolean {
    return false;
  }
}

/** what stands before a line of a list: a dot, a number or a box to tick */
class Mark extends WidgetType {
  constructor(
    private text: string,
    private ticked: boolean | null,
  ) {
    super();
  }
  override eq(other: Mark): boolean {
    return other.text === this.text && other.ticked === this.ticked;
  }
  override toDOM(view: EditorView): HTMLElement {
    const mark = document.createElement("span");
    mark.className = "mark";
    if (this.ticked === null) {
      mark.textContent = this.text;
      return mark;
    }
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = this.ticked;
    box.disabled = view.state.readOnly;
    box.setAttribute("aria-label", this.ticked ? "Done" : "Not done");
    box.onmousedown = (e) => e.preventDefault();
    box.onclick = (e) => {
      e.preventDefault();
      const line = view.state.doc.lineAt(view.posAtDOM(mark));
      const at = line.text.search(/\[[ xX]\]/);
      if (at >= 0)
        view.dispatch({
          changes: {
            from: line.from + at + 1,
            to: line.from + at + 2,
            insert: this.ticked ? " " : "x",
          },
          userEvent: "input",
        });
    };
    mark.append(box);
    return mark;
  }
  override ignoreEvent(): boolean {
    return true;
  }
}

const hidden = Decoration.replace({});
const styled = (name: string) => Decoration.mark({ class: name });
const INLINE: Record<string, Decoration> = {
  StrongEmphasis: styled("strong"),
  Emphasis: styled("em"),
  Strikethrough: styled("gone"),
  InlineCode: styled("code"),
};
/** money isn't maths: a closing $ has no space before it and no digit after */
const MATHS = /\$\$([\s\S]+?)\$\$|\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/g;
/** what a file says about itself before it begins; a rule above ordinary words isn't that */
export const FRONT = /^---\n(?=[\w-]+:)[\s\S]*?\n---(?=\n|$)/;

/** what is drawn as a block of its own: its source, where it is, and how it is drawn */
interface Block {
  from: number;
  to: number;
  source: string;
  maths: boolean;
}
const html = new Map<string, string>();
/** the same table is drawn once, however often it is looked at */
function drawn({ source, maths }: Block, find: Finder): string {
  const known = html.get(source);
  if (known !== undefined) return known;
  const made = maths
    ? typeset(source.replace(/^\$\$|\$\$$/g, "").trim(), true)
    : render(source, true, find);
  if (html.size > 500) html.clear();
  html.set(source, made);
  return made;
}

function blockAt(doc: EditorState["doc"], node: SyntaxNode): Block | null {
  const { name, from, to } = node;
  if (node.parent?.name !== "Document") return null;
  const maths = name === "Paragraph" && doc.sliceString(from, from + 2) === "$$";
  if (!maths && name !== "Table" && name !== "HTMLBlock") return null;
  const source = doc.sliceString(from, to);
  if (maths && !/^\$\$(?:(?!\$\$)[\s\S])+\$\$$/.test(source)) return null;
  return { from: doc.lineAt(from).from, to: doc.lineAt(to).to, source, maths };
}

const chosen = (state: EditorState, here: boolean) => (from: number, to: number) =>
  here && state.selection.ranges.some((r) => r.from <= to && r.to >= from);
const frontOf = ({ doc }: EditorState) => FRONT.exec(doc.sliceString(0, 20_000))?.[0].length ?? 0;

/** blocks change how tall the page is, so all of them are known, on screen or not */
function blocks(state: EditorState, here: boolean, find: Finder): DecorationSet {
  const out: Range<Decoration>[] = [];
  const touched = chosen(state, here);
  const front = frontOf(state);
  for (let node = syntaxTree(state).topNode.firstChild; node; node = node.nextSibling) {
    const block = node.from >= front && blockAt(state.doc, node);
    if (!block || touched(block.from, block.to)) continue;
    const made = drawn(block, find);
    if (!made.trim()) continue;
    const widget = new Drawn(made, block.maths ? "drawn" : "drawn prose", true);
    out.push(Decoration.replace({ widget, block: true }).range(block.from, block.to));
  }
  return Decoration.set(out);
}

/** everything else, for the part that is on screen */
function look(
  state: EditorState,
  here: boolean,
  find: Finder,
  start: number,
  end: number,
): DecorationSet {
  const { doc } = state;
  const out: Range<Decoration>[] = [];
  const add = (deco: Decoration, from: number, to = from) => {
    // what is only hidden or swapped may not reach over a line's end
    if (to > from && !deco.spec.class && doc.lineAt(from).to < to) return;
    if (to > from || deco.spec.class || deco.spec.attributes) out.push(deco.range(from, to));
  };
  const touched = chosen(state, here);
  const lineTouched = (at: number) => {
    const line = doc.lineAt(at);
    return touched(line.from, line.to);
  };
  const lines = (from: number, to: number, name: string) => {
    const last = doc.lineAt(to).number;
    const until = Math.min(last, doc.lineAt(end).number);
    const since = Math.max(doc.lineAt(from).number, doc.lineAt(start).number);
    for (let n = since; n <= until; n++) {
      const ends = `${n === doc.lineAt(from).number ? " first" : ""}${n === last ? " last" : ""}`;
      add(Decoration.line({ class: name + ends }), doc.line(n).from);
    }
  };
  /** a mark and the space after it */
  const withSpace = (to: number) => (doc.sliceString(to, to + 1) === " " ? to + 1 : to);
  const front = frontOf(state);
  if (front) lines(0, front, "front");

  syntaxTree(state).iterate({
    from: start,
    to: end,
    enter: (ref) => {
      const { name, from, to } = ref;
      if (name === "Document") return;
      if (from < front) return false;
      const { node } = ref;
      const { parent } = node;
      const heading = /^(?:ATX|Setext)Heading(\d)$/.exec(name);
      if (heading) return lines(from, to, `h${heading[1]}`);
      const inline = INLINE[name];
      if (inline) return add(inline, from, to);
      switch (name) {
        case "HeaderMark":
          if (!lineTouched(from)) add(hidden, from, withSpace(to));
          return;
        case "EmphasisMark":
        case "StrikethroughMark":
        case "CodeMark":
          if (parent && !touched(parent.from, parent.to)) add(hidden, from, to);
          return;
        case "Escape":
          if (!touched(from, to)) add(hidden, from, from + 1);
          return;
        case "Link": {
          const [, close] = node.getChildren("LinkMark");
          const href = node.getChild("URL");
          const attributes = { "data-href": href ? doc.sliceString(href.from, href.to) : "" };
          add(Decoration.mark({ class: "link", attributes }), from, to);
          if (close && !touched(from, to)) {
            add(hidden, from, from + 1);
            add(hidden, close.from, to);
          }
          return;
        }
        case "Autolink":
          if (!touched(from, to)) {
            add(hidden, from, from + 1);
            add(hidden, to - 1, to);
          }
          return;
        case "URL":
          if (parent?.name !== "Link" && parent?.name !== "Image")
            add(
              Decoration.mark({
                class: "link",
                attributes: { "data-href": doc.sliceString(from, to) },
              }),
              from,
              to,
            );
          return;
        case "Image": {
          if (touched(from, to)) return;
          const src = node.getChild("URL");
          const alt = /^!\[([^\]]*)/.exec(doc.sliceString(from, to))?.[1] ?? "";
          const where = src && find(doc.sliceString(src.from, src.to).replace(/^<|>$/g, ""));
          add(Decoration.replace({ widget: new Picture(where, alt) }), from, to);
          return false;
        }
        case "HorizontalRule":
          if (!lineTouched(from))
            add(Decoration.replace({ widget: new Drawn("", "rule", false) }), from, to);
          return false;
        case "FencedCode":
        case "CodeBlock": {
          lines(from, to, "listing");
          if (name === "FencedCode" && !touched(from, to))
            for (const mark of node.getChildren("CodeMark"))
              add(hidden, mark.from, doc.lineAt(mark.from).to);
          return false;
        }
        case "Blockquote":
          if (parent?.name !== "Blockquote") lines(from, to, "quote");
          return;
        case "QuoteMark":
          if (!lineTouched(from)) add(hidden, from, withSpace(to));
          return;
        case "ListItem": {
          let depth = 0;
          for (let up: SyntaxNode | null = node; up; up = up.parent)
            if (up.name === "ListItem") depth++;
          const mark = node.getChild("ListMark");
          const first = doc.lineAt(from);
          const last = doc.lineAt(to).number;
          for (let n = first.number; n <= last; n++) {
            const line = doc.line(n);
            // a line of a list inside this one is that list's own
            const inner = syntaxTree(state).resolveInner(
              line.from + (/^\s*/.exec(line.text)?.[0].length ?? 0),
              1,
            );
            let its: SyntaxNode | null = inner;
            while (its && its.name !== "ListItem") its = its.parent;
            if (its?.from !== from || inner.name === "CodeText") continue;
            const start = n === first.number;
            const style = `--deep:${depth}`;
            add(
              Decoration.line({ class: start ? "item" : "more", attributes: { style } }),
              line.from,
            );
            if (!start) {
              const space = /^\s*/.exec(line.text)?.[0].length ?? 0;
              if (!touched(line.from, line.to)) add(hidden, line.from, line.from + space);
            }
          }
          if (!mark) return;
          const task = /^ \[([ xX])\] /.exec(doc.sliceString(mark.to, mark.to + 5));
          const end = task ? mark.to + 5 : withSpace(mark.to);
          if (touched(first.from, end - 1)) return;
          const sign = doc.sliceString(mark.from, mark.to);
          const widget = new Mark(/\d/.test(sign) ? sign : "\u2022", task ? task[1] !== " " : null);
          // inside a quote the line begins with the quote's own mark
          const before = doc.sliceString(first.from, mark.from);
          add(Decoration.replace({ widget }), /^\s*$/.test(before) ? first.from : mark.from, end);
          return;
        }
        case "Table":
        case "HTMLBlock": {
          const block = blockAt(doc, node);
          const shown = block && !touched(block.from, block.to) && drawn(block, find).trim();
          if (!shown) lines(from, to, "source");
          return false;
        }
        case "CommentBlock":
        case "LinkReference":
          lines(from, to, "source");
          return false;
        case "HTMLTag":
        case "Comment":
          return add(styled("faint"), from, to);
        case "Paragraph": {
          const block = blockAt(doc, node);
          if (block) return !touched(block.from, block.to) ? false : undefined;
          for (const found of doc.sliceString(from, to).matchAll(MATHS)) {
            const at = from + found.index;
            const after = at + found[0].length;
            const within = syntaxTree(state).resolveInner(at, 1).name;
            if (within === "InlineCode" || touched(at, after)) continue;
            const [, apart, along] = found;
            if (found[0].includes("\n")) continue;
            const made = typeset((apart ?? along ?? "").trim());
            add(Decoration.replace({ widget: new Drawn(made, "maths", false) }), at, after);
          }
        }
      }
    },
  });
  return Decoration.set(out, true);
}

const focus = StateEffect.define<boolean>();

export function readable(find: Finder) {
  const field = StateField.define<{ here: boolean; set: DecorationSet }>({
    create: (state) => ({ here: false, set: blocks(state, false, find) }),
    update(was, tr) {
      let { here } = was;
      for (const effect of tr.effects) if (effect.is(focus)) here = effect.value;
      const same =
        here === was.here &&
        !tr.docChanged &&
        !tr.selection &&
        syntaxTree(tr.state) === syntaxTree(tr.startState);
      return same ? was : { here, set: blocks(tr.state, here, find) };
    },
    provide: (f) => EditorView.decorations.from(f, ({ set }) => set),
  });
  const seen = ({ state, viewport }: EditorView) =>
    look(state, state.field(field).here, find, viewport.from, viewport.to);
  const rest = ViewPlugin.define(
    (view) => ({
      set: seen(view),
      update({ view: now, viewportChanged, state, startState }: ViewUpdate) {
        // the blocks are worked out again whenever anything that matters here has changed
        if (viewportChanged || state.field(field) !== startState.field(field)) this.set = seen(now);
      },
    }),
    { decorations: ({ set }) => set },
  );
  return [field, rest, EditorView.focusChangeEffect.of((_, now) => focus.of(now))];
}

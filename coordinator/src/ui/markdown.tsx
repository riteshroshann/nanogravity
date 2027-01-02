import DOMPurify from "dompurify";
import { Marked } from "marked";
import { memo } from "preact/compat";
import { useEffect, useMemo, useRef } from "preact/hooks";
import { dollars, plainMath, typeset } from "./math";
import { calm } from "./motion";
import { outside } from "./outside";
import { advance, mend } from "./stream";

// links are handled below, so nothing in a message can navigate the panel
DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  // the only thing to tick in a text is a finished line of its list, never a field to type in
  if (node.tagName === "INPUT") {
    node.setAttribute("type", "checkbox");
    node.setAttribute("disabled", "");
    node.setAttribute("aria-label", node.hasAttribute("checked") ? "Done" : "Not done");
  }
  if (node.tagName !== "A") return;
  node.setAttribute("data-href", node.getAttribute("href") ?? "");
  node.setAttribute("href", "#");
});

const marked = new Marked({ gfm: true, extensions: dollars });

/** maths goes in after cleaning, so a page never needs to be allowed styles or classes of its own */
function setMath(html: string, notes: boolean): string {
  const template = document.createElement("template");
  template.innerHTML = html;
  for (const held of template.content.querySelectorAll<HTMLElement>("[data-tex]"))
    held.outerHTML = typeset(held.textContent ?? "", held.dataset.tex === "block");
  if (notes) {
    const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    while (walker.nextNode()) texts.push(walker.currentNode as Text);
    for (const text of texts) {
      if (text.parentElement?.closest("code, pre, a, [role=math]")) continue;
      const parts = plainMath(text.data);
      if (parts.every((part) => typeof part === "string")) continue;
      const line = document.createElement("template");
      for (const part of parts)
        if (typeof part === "string") line.content.append(part);
        else line.content.append(fragment(typeset(part.tex, false, part.source)));
      text.replaceWith(line.content);
    }
  }
  return template.innerHTML;
}

function fragment(html: string): DocumentFragment {
  const template = document.createElement("template");
  template.innerHTML = html;
  return template.content;
}

/** a message keeps the line breaks its writer typed; a document flows, as its lines were only wrapped */
export function render(
  text: string,
  page = false,
  picture?: (src: string) => string | null,
): string {
  const html = marked.parse(text, { async: false, breaks: !page });
  const clean = DOMPurify.sanitize(html, {
    FORBID_TAGS: [
      ...["style", "form", "video", "audio", "svg", "math", "button", "picture", "source"],
      ...(picture ? [] : ["img"]),
    ],
    FORBID_ATTR: ["style", "id", "class", "srcset", "background"],
  });
  const whole = picture ? withPictures(clean, picture) : clean;
  return page || whole.includes("data-tex") ? setMath(whole, page) : whole;
}

/** each picture from where the page says it is; its words stand in for one it can't have */
function withPictures(html: string, picture: (src: string) => string | null): string {
  const template = document.createElement("template");
  template.innerHTML = html;
  for (const img of template.content.querySelectorAll("img")) {
    const src = picture(img.getAttribute("src") ?? "");
    if (src) img.setAttribute("src", src);
    else img.replaceWith(img.alt);
  }
  return template.innerHTML;
}

function onClick(event: MouseEvent): void {
  const target = event.target as HTMLElement;
  const link = target.closest("a");
  if (link) {
    event.preventDefault();
    const href = link.dataset.href ?? "";
    if (/^https?:\/\//.test(href)) outside.openUrl(href);
    else if (href && !href.startsWith("#")) outside.openFile(href);
    return;
  }
  const code = target.closest("pre");
  if (code && !window.getSelection()?.toString()) outside.copy(code.textContent ?? "");
}

export const Markdown = memo(({ text, page }: { text: string; page?: boolean }) => {
  const html = useMemo(() => render(text, page), [text, page]);
  return (
    <div class="prose" dir="auto" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
  );
});

const FADE = 320;

/** wraps the words that just arrived so they fade in, picking up where the last render left off */
function fadeTail(root: HTMLElement, births: { from: number; at: number }[], now: number): void {
  const first = births[0]?.from ?? Number.POSITIVE_INFINITY;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: { node: Text; start: number }[] = [];
  let offset = 0;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (offset + node.length > first) nodes.push({ node, start: offset });
    offset += node.length;
  }
  for (const { node, start } of nodes) {
    const pieces = births
      .map((birth, i) => ({
        at: birth.at,
        from: Math.max(0, birth.from - start),
        to: Math.min(node.length, (births[i + 1]?.from ?? offset) - start),
      }))
      .filter((p) => p.to > p.from);
    const text = node.data;
    const parts: Node[] = [document.createTextNode(text.slice(0, pieces[0]?.from ?? 0))];
    for (const piece of pieces) {
      const span = document.createElement("span");
      span.className = "fresh-words";
      span.style.animationDelay = `${piece.at - now}ms`;
      span.textContent = text.slice(piece.from, piece.to);
      parts.push(span);
    }
    node.replaceWith(...parts);
  }
}

/**
 * Text while it is being written. It flows at an even pace however unevenly it comes in,
 * and only blocks that changed are touched, so what you are reading or selecting stays put.
 */
export function LiveMarkdown({
  text,
  writing,
  start,
  onDone,
}: {
  text: string;
  writing: boolean;
  /** how much was already on screen */
  start: number;
  onDone: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const latest = useRef({ text, writing, onDone, changed: 0 });
  if (latest.current.text !== text) latest.current.changed = performance.now();
  Object.assign(latest.current, { text, writing, onDone });

  useEffect(() => {
    const box = root.current;
    if (!box) return;
    const blocks: string[] = [];
    let births: { from: number; at: number }[] = [];
    let shown = start;
    let length = 0;
    let next = 0;
    let frame = 0;

    const draw = (now: number) => {
      const template = document.createElement("template");
      template.innerHTML = render(mend(latest.current.text.slice(0, shown)));
      const fresh = [...template.content.children] as HTMLElement[];
      births = births.filter((b) => now - b.at < FADE);
      const total = fresh.reduce((sum, el) => sum + (el.textContent?.length ?? 0), 0);
      if (total > length && !calm()) births.push({ from: length, at: now });
      length = total;
      let offset = 0;
      for (const [i, el] of fresh.entries()) {
        const html = el.outerHTML;
        const size = el.textContent?.length ?? 0;
        const old = box.children[i];
        const fading = old?.querySelector(".fresh-words");
        if (blocks[i] !== html || fading) {
          const local = births
            .map((b) => ({ at: b.at, from: b.from - offset }))
            .filter((b, j, all) => b.from < size && (all[j + 1]?.from ?? size) > 0);
          if (local.length) fadeTail(el, local, now);
          if (old) old.replaceWith(el);
          else box.append(el);
          blocks[i] = html;
        }
        offset += size;
      }
      while (box.children.length > fresh.length) box.lastElementChild?.remove();
      blocks.length = fresh.length;
    };

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (now < next) return;
      const { text: all, writing: more, onDone: done, changed } = latest.current;
      // a pause means the last word is whole, even with more to come
      const paused = !more || now - changed > 250;
      const to = calm() ? all.length : advance(all, Math.min(shown, all.length), paused);
      if (to !== shown || births.length) {
        shown = to;
        draw(now);
        // long messages take longer to draw, so they are drawn less often
        next = now + Math.max(32, (performance.now() - now) * 3);
      } else if (!more && shown === all.length) {
        cancelAnimationFrame(frame);
        done();
      }
    };
    if (start) {
      draw(-FADE);
      births = [];
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return <div class="prose" onClick={onClick} ref={root} />;
}

// Marks up Goose's own conversation and message box so the stylesheet can draw them as nanogravity does:
// attributes only, which React leaves alone.
import { baseName, contextShare, splitTool } from "./logic";
import { typeInto, visible } from "./state";

const VERBS = [
  "Thinking",
  "Pondering",
  "Elucidating",
  "Deliberating",
  "Noodling",
  "Percolating",
  "Simmering",
  "Tinkering",
];
const HINTS = ["Ask for anything…", "Queue another message…"] as const;
const verbAt = () => VERBS[Math.floor(Date.now() / 6000) % VERBS.length];

function mark(el: Element, name: string, value: string) {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}

const opened = new WeakSet<Element>();
/** tool calls and their sections start open, once; what you close stays closed */
function unfold(button: HTMLButtonElement) {
  if (opened.has(button)) return;
  opened.add(button);
  if (!button.nextElementSibling) button.click();
}

const measured = new WeakMap<Element, number>(); // measuring is slow, so only when the text changed
const SECTIONS: Record<string, string> = { "Tool Details": "IN", Output: "OUT" };

function tools() {
  let budget = 24; // a long chat opens over a few frames
  for (const tool of document.querySelectorAll<HTMLElement>(".goose-message-tool")) {
    const head = tool.querySelector<HTMLButtonElement>(":scope>div>div>button");
    const label = head?.querySelector(".truncate.flex-1");
    if (!head || !label) continue;
    const [name, rest] = splitTool(label.textContent ?? "");
    mark(label, "data-name", name);
    mark(label, "data-rest", rest);
    if (!opened.has(head)) {
      if (!budget--) return;
      unfold(head);
    }
    for (const section of tool.querySelectorAll<HTMLElement>(":scope>div>div>div .border-t")) {
      const button = section.querySelector<HTMLButtonElement>(":scope>div>button");
      const kind = SECTIONS[button?.textContent?.trim() ?? ""];
      if (!button || !kind) continue;
      mark(section, "data-io", kind);
      unfold(button);
      const shown = button.nextElementSibling;
      const size = shown?.textContent?.length ?? 0;
      if (shown && measured.get(section) !== size) {
        measured.set(section, size);
        section.toggleAttribute("data-tall", shown.scrollHeight > 62);
      }
    }
  }
}

function footer(card: HTMLElement) {
  const bar = card.querySelector(".flex.flex-row.items-center.gap-2");
  if (!bar) return;
  let cost = "";
  for (const item of bar.children) {
    const has = (selector: string) => item.matches(selector) || !!item.querySelector(selector);
    const text = item.textContent ?? "";
    let part = "";
    if (/gm-|n-slash|n-more/.test(item.className)) continue;
    if (has(".lucide-folder-dot")) {
      part = "folder";
      mark(item, "data-name", baseName(text.trim()));
    } else if (has(".lucide-bot")) part = "model";
    else if (has(".lucide-puzzle")) part = "extensions";
    else if (has(".lucide-bug")) part = "diagnostics";
    else if (has("[data-testid=live-voice-button], .lucide-audio-lines, .lucide-mic")) part = "voice";
    else if (has(".lucide-arrow-up")) part = "send";
    else if (has(".font-mono") && text.includes("$")) {
      part = "cost";
      cost = text.replace(/\s/g, "");
    } else if (has(".font-mono") && text.includes("/")) {
      part = "context";
      const share = contextShare(text);
      item.toggleAttribute("data-full", share >= 70);
      (item as HTMLElement).style.setProperty("--share", `${share}%`);
      mark(item, "title", `${text.trim()} tokens${cost ? ` · ${cost}` : ""}`);
    } else if (item.matches("button") && has("svg:not(.lucide)"))
      part = item.getAttribute("data-slot") === "tooltip-trigger" ? "attach" : "stop";
    if (part) mark(item, "data-part", part);
  }
}

const slash = document.createElement("button");
slash.type = "button";
slash.className = "n-slash";
slash.title = "Commands";
slash.setAttribute("aria-label", "Commands");
slash.addEventListener("click", () => typeInto("/"));

const more = document.createElement("button");
more.type = "button";
more.className = "n-more";
more.title = "More";
more.setAttribute("aria-label", "More");
function showMore(card: Element | null, on: boolean) {
  card?.toggleAttribute("data-more", on);
  more.setAttribute("aria-expanded", String(on));
}
more.addEventListener("click", () => {
  const card = more.closest("[data-composer]");
  showMore(card, !card?.hasAttribute("data-more"));
});
// back to writing puts the extra buttons away
document.addEventListener("focusin", (e) => {
  const at = e.target as Element;
  if (at.matches("[data-composer] textarea")) showMore(at.closest("[data-composer]"), false);
});

export function dress(card: HTMLElement | null) {
  document.documentElement.dataset.nano = /^#\/(launcher|standalone-app)/.test(location.hash) ? "bare" : "app";
  tools();
  const waiting = visible("[data-testid=loading-indicator]");
  if (waiting) {
    const text = waiting.textContent?.trim() ?? "";
    mark(
      waiting,
      "data-says",
      /working|thinking/.test(text)
        ? `${verbAt()}…`
        : text.replace(/^(goose is )?(\w)/, (_, _who, c: string) => c.toUpperCase()),
    );
  }
  for (const bubble of document.querySelectorAll<HTMLElement>(".user-message-bubble:not([data-long])"))
    if (bubble.clientHeight) mark(bubble, "data-long", String(bubble.scrollHeight > bubble.clientHeight + 4));
  if (!card) return;
  mark(card, "data-composer", "");
  if (card.parentElement) mark(card.parentElement, "data-holds", "composer");
  const home = card.closest(".items-center.justify-center.px-6");
  if (home) mark(home, "data-holds", "home");
  footer(card);
  const bar = card.querySelector(".flex.flex-row.items-center.gap-2");
  if (bar && slash.parentElement !== bar) {
    bar.append(more, slash);
    showMore(card, false);
  }
  const box = card.querySelector("textarea");
  const ask = waiting ? HINTS[1] : HINTS[0];
  if (box && box.placeholder !== ask && /navigate messages|…$/.test(box.placeholder)) box.placeholder = ask;
}

// a long message or output opens with a click, and closes with another; selecting text is not a click
document.addEventListener("click", (e) => {
  const at = e.target as Element;
  if (!e.isTrusted || getSelection()?.toString() || at.closest("a")) return;
  at.closest(".user-message-bubble[data-long=true], [data-io]")?.toggleAttribute("data-open");
});

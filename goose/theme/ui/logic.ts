// The parts that only compute: no page, no Goose, so the tests can run them directly.
import type { IconName } from "./icons";

export type Entry = { name: string; dir: boolean };
export type Tab = { hash: string; title: string; chat?: string };
export type Mark = "changed" | "new" | "ignored";
export type Listing = Record<string, Entry[]>; // by folder, relative to the root; "" is the root
export type Row = Entry & { path: string; depth: number };
export type Hit = { key: string; icon: IconName; name: string; detail: string; run: () => void };

export const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
export const chatPath = (id: string) => `/pair?${new URLSearchParams({ resumeSessionId: id })}`;

/** git's answer as marks by path, with every folder above a change marked too */
export function marks(status: string[], prefix: string): Map<string, Mark> {
  const found = new Map<string, Mark>();
  for (const line of status) {
    const full = line.slice(3).replace(/\/$/, "");
    if (!full.startsWith(prefix)) continue;
    const path = full.slice(prefix.length);
    const mark: Mark = line.startsWith("!!") ? "ignored" : line.startsWith("??") ? "new" : "changed";
    found.set(path, mark);
    if (mark === "ignored") continue;
    const parts = path.split("/");
    while (parts.pop() && parts.length) {
      const above = parts.join("/");
      if (found.get(above) !== "changed") found.set(above, mark);
    }
  }
  return found;
}

export function rows(listing: Listing, open: Set<string>, at = "", depth = 0): Row[] {
  return (listing[at] ?? []).flatMap((entry) => {
    const path = at ? `${at}/${entry.name}` : entry.name;
    const row = { ...entry, path, depth };
    return entry.dir && open.has(path) ? [row, ...rows(listing, open, path, depth + 1)] : [row];
  });
}

export const markOf = (found: Map<string, Mark>, path: string): Mark | undefined => {
  const own = found.get(path);
  if (own) return own;
  // anything inside an ignored or a new folder is one too
  const parts = path.split("/");
  while (parts.pop() && parts.length) {
    const above = found.get(parts.join("/"));
    if (above === "ignored") return above;
  }
};

/** best first: a match in the name beats one in the folder, and an early match beats a late one */
export function rank(hits: Hit[], query: string): Hit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return hits
    .flatMap((hit) => {
      const [name, all] = [hit.name.toLowerCase(), `${hit.name} ${hit.detail}`.toLowerCase()];
      if (!words.every((w) => all.includes(w))) return [];
      const at = words[0] ? name.indexOf(words[0]) : 0;
      return [{ hit, score: at < 0 ? 1000 : at }];
    })
    .sort((a, b) => a.score - b.score)
    .slice(0, 60)
    .map(({ hit }) => hit);
}

/** "Shell command: ls -la" becomes what ran, and on what */
export function splitTool(label: string): [string, string] {
  const colon = label.indexOf(": ");
  const [name, rest] = colon > 0 && colon < 40 ? [label.slice(0, colon), label.slice(colon + 2)] : [label, ""];
  if (name === "Shell command") return ["Shell", rest];
  return [name, rest];
}

const amount = (text: string) => Number.parseFloat(text) * (/m$/i.test(text) ? 1e6 : /k$/i.test(text) ? 1e3 : 1);
/** "23k / 1M" as a percentage */
export function contextShare(text: string): number {
  const [used = 0, all = 0] = text.split("/").map((t) => amount(t.trim()));
  return all > 0 ? Math.min(100, Math.round((used / all) * 1000) / 10) : 0;
}

/** the tabs after moving to `chat`; a page's own tab only lasts while you are on it */
export function openTab(tabs: Tab[], chat: string, title: string): Tab[] {
  return tabs.some((t) => t.chat === chat) ? tabs : [...tabs, { hash: chatPath(chat), title, chat }];
}
/** where to go when the tab you are on closes: its right neighbour, else its left, else a new chat */
export function neighbour(tabs: Tab[], chat: string): string {
  const at = tabs.findIndex((t) => t.chat === chat);
  return (tabs[at + 1] ?? tabs[at - 1])?.hash ?? "/";
}

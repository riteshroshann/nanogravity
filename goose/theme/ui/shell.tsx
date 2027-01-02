// The frame around Goose: title bar, tab strip, sidebar and quick open, laid out as in nanogravity.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Explorer } from "./explorer";
import { Icon, type IconName } from "./icons";
import { Launcher } from "./launcher";
import { baseName, chatPath, type Hit, rank } from "./logic";
import { Preview } from "./preview";
import { closeTab, electron, folder, go, nano, now, pageName, set, useNano, type View } from "./state";

const host = (id: string) => {
  const node = document.createElement("div");
  node.id = id;
  return node;
};
const tabHost = host("nano-tabs");
const sideHost = host("nano-side");
const paneHost = host("nano-pane");

const append = (parent: Element | null | undefined, node: HTMLElement) => {
  if (parent && node.parentElement !== parent) parent.append(node);
};
const MAIN = ".flex-row>.flex-shrink-0.h-full.p-2+.flex-1.overflow-hidden";

export function placeShell() {
  // with the sidebar shut that neighbour is gone, but the tabs still mark the spot
  const main = document.querySelector(MAIN) ?? (tabHost.isConnected ? tabHost.parentElement : null);
  main?.classList.add("nano-main");
  main?.parentElement?.classList.add("nano-frame");
  document.documentElement.toggleAttribute("data-nano-file", !!now().open);
  append(main, tabHost);
  append(main?.parentElement, paneHost);
  append(document.querySelector(".flex-row>.flex-shrink-0.h-full.p-2 .outline-none.flex.flex-col.h-full"), sideHost);
  sideHost.parentElement?.classList.add("nano-nav");
}

const toggleSidebar = () => {
  if (now().path === "/settings") return go(now().tabs.at(-1)?.hash ?? "/");
  document.querySelector<HTMLButtonElement>(".absolute.pl-4.ml-1\\.5>button")?.click();
};
const openFolder = async () => {
  const { canceled, filePaths } = await electron.directoryChooser();
  if (!canceled && filePaths[0]) electron.createChatWindow({ dir: filePaths[0] });
};

export function Tool(props: { icon: IconName; label: string; onClick: (e: React.MouseEvent) => void; on?: boolean }) {
  return (
    <button
      type="button"
      className={`n-tool${props.on ? " is-on" : ""}`}
      title={props.label}
      aria-label={props.label}
      aria-pressed={props.on}
      onClick={props.onClick}
    >
      <Icon name={props.icon} />
    </button>
  );
}

export function Shell() {
  const state = useNano();
  const [finding, setFinding] = useState(false);
  const here = state.tabs.find((t) => t.chat === state.chat && state.chat);
  const title = here?.title ?? pageName(state.path);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.metaKey || e.key.toLowerCase() !== "p") return;
      e.preventDefault();
      setFinding((was) => !was);
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <>
      <header className="n-titlebar">
        <Tool icon="sidebar" label="Toggle sidebar (Ctrl+B)" onClick={toggleSidebar} />
        <Tool icon="search" label="Go to a chat or file (Ctrl+P)" onClick={() => setFinding(true)} />
        <Tool icon="openFolder" label="Open folder in new window" onClick={openFolder} />
        <Tool icon="terminal" label="Open a terminal in this folder" onClick={() => nano.terminal(folder())} />
        <Tool icon="gear" label="Settings (Ctrl+,)" on={state.path === "/settings"} onClick={() => go("/settings")} />
        <Launcher />
        <span className="n-title">{title}</span>
      </header>
      {createPortal(<Tabs title={title} />, tabHost)}
      {createPortal(<Side />, sideHost)}
      {createPortal(<Preview />, paneHost)}
      {finding && <QuickOpen close={() => setFinding(false)} />}
    </>
  );
}

function Tabs({ title }: { title: string }) {
  const { tabs, chat, hash } = useNano();
  const shown = chat ? tabs : [...tabs, { hash, title, chat: undefined }];
  const active = useRef<HTMLDivElement>(null);
  useEffect(() => {
    active.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [hash]);
  return shown.map((tab) => {
    const on = chat ? tab.chat === chat : !tab.chat;
    return (
      <div key={tab.chat ?? "page"} className={`n-tab${on ? " is-on" : ""}`} ref={on ? active : undefined}>
        <button
          type="button"
          className="n-tab-name"
          title={tab.title}
          onClick={() => !on && go(tab.hash)}
          onAuxClick={(e) => e.button === 1 && closeTab(tab)}
        >
          {tab.title}
        </button>
        <button type="button" className="n-tab-close" aria-label={`Close ${tab.title}`} onClick={() => closeTab(tab)}>
          <Icon name="close" size={13} />
        </button>
      </div>
    );
  });
}

const PLACES: { icon: IconName; label: string; path: string }[] = [
  { icon: "recipes", label: "Recipes", path: "/recipes" },
  { icon: "skills", label: "Skills", path: "/skills" },
  { icon: "scheduler", label: "Scheduler", path: "/schedules" },
  { icon: "extensions", label: "Extensions", path: "/extensions" },
  { icon: "apps", label: "Apps", path: "/apps" },
];

function Side() {
  const { view, path } = useNano();
  const place = PLACES.find((p) => p.path === path);
  const show = (next: View) => {
    localStorage.setItem("nano-view", next);
    set({ view: next });
  };
  useEffect(() => {
    document.documentElement.dataset.nanoView = view;
  }, [view]);
  return (
    <>
      <nav className="n-nav" aria-label="Views">
        <Tool
          icon="menu"
          label="Menu"
          onClick={(e) => {
            const at = e.currentTarget.getBoundingClientRect();
            const zoom = window.outerWidth / window.innerWidth; // the native menu counts unzoomed pixels
            nano.menu(at.left * zoom, (at.bottom + 4) * zoom);
          }}
        />
        <Tool icon="files" label="Explorer" on={!place && view === "explorer"} onClick={() => show("explorer")} />
        <Tool icon="chats" label="Chats" on={!place && view === "chats"} onClick={() => show("chats")} />
        {PLACES.map((p) => (
          <Tool key={p.path} icon={p.icon} label={p.label} on={p === place} onClick={() => go(p.path)} />
        ))}
      </nav>
      {view === "explorer" ? (
        <Explorer />
      ) : (
        <div className="n-side-title">
          <h2>Chats</h2>
          <Tool icon="history" label="History" onClick={() => go("/sessions")} />
          <Tool icon="add" label="New chat (Ctrl+T)" onClick={() => go("/")} />
        </div>
      )}
    </>
  );
}

function QuickOpen({ close }: { close: () => void }) {
  const { chats } = useNano();
  const [query, setQuery] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const [at, setAt] = useState(0);
  const root = useMemo(() => folder(), []);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    nano.files(root).then(setFiles, () => {});
  }, [root]);

  const hits = useMemo(() => {
    const all: Hit[] = [
      ...chats.map((c) => ({
        key: c.id,
        icon: "chats" as const,
        name: c.title,
        detail: baseName(c.cwd),
        run: () => go(chatPath(c.id)),
      })),
      ...files.map((f) => ({
        key: f,
        icon: "file" as const,
        name: baseName(f),
        detail: f.split("/").slice(0, -1).join("/"),
        run: () => set({ open: `${root}/${f}` }),
      })),
    ];
    return rank(all, query);
  }, [chats, files, query, root]);
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: "nearest" });
  }, [at]);

  const pick = (hit?: Hit) => {
    hit?.run();
    if (hit) close();
  };
  return (
    <>
      <div className="n-catcher" onPointerDown={close} />
      <div className="n-quick" role="dialog" aria-label="Go to">
        <input
          autoFocus
          value={query}
          placeholder="Go to a chat or file"
          aria-label="Go to a chat or file"
          onChange={(e) => {
            setQuery(e.target.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
            else if (e.key === "Enter") pick(hits[at]);
            else if (e.key === "ArrowDown") setAt(Math.min(at + 1, hits.length - 1));
            else if (e.key === "ArrowUp") setAt(Math.max(at - 1, 0));
            else return;
            e.preventDefault();
          }}
        />
        <div className="n-quick-list" ref={list}>
          {hits.map((hit, i) => (
            <button
              type="button"
              key={hit.key}
              className={i === at ? "is-on" : ""}
              onPointerMove={() => setAt(i)}
              onClick={() => pick(hit)}
            >
              <Icon name={hit.icon} />
              <span>{hit.name}</span>
              <small>{hit.detail}</small>
            </button>
          ))}
          {!hits.length && <p>Nothing found</p>}
        </div>
      </div>
    </>
  );
}

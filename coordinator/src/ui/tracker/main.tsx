import { render } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { FIELDS } from "../../tracker/query";
import { RULES, type Rule } from "../../tracker/types";
import { ask, attempt, connect, onChange } from "../artifacts/api";
import { Icon } from "../icons";
import { keepFocus, Menu, onVeil, Popover } from "../menu";
import { outside } from "../outside";
import { Toast, useToast } from "../toast";
import { NewButton, Nothing } from "./bits";
import { Board } from "./board";
import { Cycles } from "./cycles";
import { Draft } from "./draft";
import { listenForDrops } from "./drag";
import { Settled, useFocus } from "./fields";
import { Ideas } from "./ideas";
import { Insights } from "./insights";
import { Detail } from "./item";
import { KEYS, onKey } from "./keys";
import { List } from "./list";
import { Picker } from "./picker";
import { Roadmap } from "./roadmap";
import { act, load, put, type Shown, state, useShown, useStore, VIEW_NAMES, VIEWS } from "./store";

const PAGES = { list: List, cycles: Cycles, roadmap: Roadmap, ideas: Ideas, insights: Insights };

const QUICK = [
  ["Waiting for you", "is:waiting"],
  ["Overdue", "is:overdue"],
  ["Blocked", "is:blocked"],
  ["Current cycle", "cycle:current"],
  ["Given to Claude", "assignee:claude is:open"],
] as const;

const RULE_NAMES: Record<Rule, string> = {
  start: "An item starts when one of its parts does",
  finish: "An item finishes when all its parts have",
  commits: "Commits that name an item begin it, and “fixes” finishes it",
  carry: "What a cycle leaves behind moves to the next",
};

function Search() {
  const { work, query } = useStore();
  const saved = work?.views ?? [];
  const known = saved.find((v) => v.query === query);
  return (
    <label class="search memory-search">
      <Icon name="search" />
      <input
        type="search"
        value={query}
        placeholder="Search, or state:todo"
        aria-label="Search"
        title={Object.entries(FIELDS)
          .map(([name, values]) => `${name}: ${values.join(", ")}`)
          .join("\n")}
        onInput={(event) => put({ query: event.currentTarget.value })}
        onKeyDown={(event) => {
          if (event.key === "Escape") put({ query: "" });
          if (event.isComposing || (event.key !== "ArrowDown" && event.key !== "Enter")) return;
          event.preventDefault();
          document.querySelector<HTMLElement>(".tracker-main [data-item]")?.focus();
        }}
      />
      <Menu
        label="Saved searches"
        align="end"
        trigger={<Icon name="filter" />}
        entries={[
          query ? { label: "Everything", run: () => put({ query: "" }) } : null,
          ...QUICK.map(([label, value]) => ({
            label,
            checked: query === value,
            run: () => put({ query: value }),
          })),
          ...saved.map((v) => ({
            label: v.name,
            checked: known === v,
            run: () => put({ query: v.query }),
          })),
          query && !known && !QUICK.some(([, value]) => value === query)
            ? {
                label: "Save this search",
                run: () =>
                  void act(
                    [{ on: "view", set: { name: query.slice(0, 80), query } }],
                    "Saved. It is in this menu now.",
                  ),
              }
            : null,
          known
            ? {
                label: "Forget this search",
                danger: true,
                run: () => void act([{ on: "view", target: known.id, set: { removed: true } }]),
              }
            : null,
        ]}
      />
    </label>
  );
}

function Settings({
  connected,
  onConnect,
}: {
  connected: boolean;
  onConnect: (on: boolean) => void;
}) {
  const { work } = useStore();
  if (!work) return null;
  return (
    <Popover label="Settings" trigger={<Icon name="gear" />} align="end">
      {(close) => (
        <div class="settings-box">
          {RULES.map((rule) => (
            <label key={rule}>
              <input
                type="checkbox"
                checked={work.rules.includes(rule)}
                onChange={(event) =>
                  void act([
                    {
                      on: "project",
                      set: {
                        rules: event.currentTarget.checked
                          ? [...work.rules, rule]
                          : work.rules.filter((r) => r !== rule),
                      },
                    },
                  ])
                }
              />
              {RULE_NAMES[rule]}
            </label>
          ))}
          <label class="key-field" for="key">
            Keys start with
            <Settled
              id="key"
              value={work.key}
              required
              maxLength={8}
              pattern="[A-Za-z][A-Za-z0-9]*"
              onSettle={(key) => void act([{ on: "project", set: { key: key.toUpperCase() } }])}
            />
          </label>
          <button
            type="button"
            class="menu-item"
            onClick={async () => {
              close();
              const on = await attempt(ask.connect(), (now) =>
                now ? "Connected. New chats can use it." : connected ? "Disconnected" : null,
              );
              if (on !== undefined) onConnect(on);
            }}
          >
            {connected ? "Stop agents using this" : "Let agents use this"}
          </button>
          <button
            type="button"
            class="menu-item"
            onClick={() => {
              close();
              put({ help: true });
            }}
          >
            Keyboard shortcuts
          </button>
        </div>
      )}
    </Popover>
  );
}

function Help() {
  const box = useFocus<HTMLDivElement>();
  const before = useRef(document.activeElement as HTMLElement | null);
  const close = () => {
    put({ help: false });
    before.current?.focus();
  };
  return (
    <div class="veil shaded" onMouseDown={(e) => onVeil(e, close)}>
      <div
        ref={box}
        class="help"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        tabIndex={-1}
        onKeyDown={(event) => {
          event.stopPropagation();
          keepFocus(event);
          if (event.key === "Escape" || event.key === "?") close();
        }}
      >
        <h2>Keyboard shortcuts</h2>
        <dl>
          {KEYS.map(([keys, does]) => (
            <div key={keys}>
              <dt>
                <kbd>{keys}</kbd>
              </dt>
              <dd>{does}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

function Page({ shown }: { shown: Shown }) {
  const { view, open, work } = useStore();
  const item = open ? shown.byId.get(open) : undefined;
  const empty = !work?.items.length && view === "board";
  const View = view === "board" ? null : PAGES[view];
  const page = useRef<HTMLDivElement>(null);
  // the panel takes room, and the card it is about shouldn't be what it covers
  useLayoutEffect(() => {
    if (item)
      page.current
        ?.querySelector(`.item-card[data-item="${CSS.escape(item.id)}"]`)
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [item?.id]);
  return (
    <div class="tracker-main">
      <div ref={page} class={view === "board" ? "board-scroll" : "scroller"} key={view}>
        {empty ? (
          <Nothing title="What are you working on?">
            <p>Add the first item, or ask Claude to plan it with you.</p>
            <NewButton />
          </Nothing>
        ) : View ? (
          <View shown={shown} />
        ) : (
          <Board shown={shown} />
        )}
      </div>
      {item && <Detail key={item.id} item={item} shown={shown} />}
    </div>
  );
}

function Loaded() {
  const { work, view, query } = useStore();
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    void attempt(ask.connected()).then((on) => setConnected(on ?? false));
  }, []);
  if (!work) return null;
  return (
    <>
      <header class="memory-header">
        <h1 class="clip">{work.name}</h1>
        <span class="spacer" />
        <span class="memory-tabs">
          {VIEWS.map((v) => (
            <button
              type="button"
              key={v}
              class="tab"
              aria-pressed={view === v}
              onClick={() => put({ view: v })}
            >
              {VIEW_NAMES[v]}
            </button>
          ))}
        </span>
        <Search />
        <Settings connected={connected} onConnect={setConnected} />
        <button
          type="button"
          class="icon-button"
          aria-label="New item"
          title="New item (C)"
          onClick={() => put({ draft: {} })}
        >
          <Icon name="plus" />
        </button>
      </header>
      <Body query={query} />
    </>
  );
}

function Body({ query }: { query: string }) {
  const shown = useShown(state.work as NonNullable<typeof state.work>, query);
  return <Page shown={shown} />;
}

function App() {
  const { work, problem, pick, draft, help } = useStore();
  const [toast, tell] = useToast();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    connect(tell, (open) => put({ open }));
    // a link in an item leads to a file in its project, whatever else it says
    outside.openFile = (link) => {
      const file = link.replace(/(?::|#L)\d+$/, "").replaceAll("%20", " ");
      void attempt(ask.openLinked(state.work?.project ?? "", file));
    };
    void load().then(() => setReady(true));
    const off = [onChange(() => void load()), listenForDrops()];
    window.addEventListener("keydown", onKey);
    return () => {
      for (const stop of off) stop();
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  return (
    <div class="memory tracker">
      {work ? (
        <Loaded />
      ) : problem ? (
        <Nothing title="The tracker didn't open">
          <p>{problem}</p>
          <button type="button" class="button" onClick={() => void load()}>
            Try again
          </button>
        </Nothing>
      ) : (
        ready && (
          <Nothing title="No project open">
            <p>Open a project folder, and its tracker is here. Temporary folders are not kept.</p>
          </Nothing>
        )
      )}
      {draft && <Draft start={draft} />}
      {help && <Help />}
      {pick && <Picker key={pick.title} pick={pick} />}
      <Toast text={toast} />
    </div>
  );
}

const root = document.getElementById("root");
if (root) render(<App />, root);

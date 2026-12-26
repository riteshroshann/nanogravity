import { render } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Overview, ProjectRow } from "../../artifacts/types";
import { HUES } from "../../shared/marks";
import { Icon } from "../icons";
import { Menu } from "../menu";
import { Toast } from "../toast";
import { ask, attempt, connect, useAnswer } from "./api";
import { Board } from "./board";
import { Document, NewNote } from "./document";
import { back, enter, go, place, type Tab, usePlace } from "./nav";
import { Search } from "./search";
import { Session } from "./session";
import { Brief, Decisions, Library, Timeline } from "./timeline";

const TABS: { id: Tab; label: string }[] = [
  { id: "board", label: "Overview" },
  { id: "timeline", label: "Timeline" },
  { id: "decisions", label: "Decisions" },
  { id: "library", label: "Files" },
];

interface TitleProps {
  project: ProjectRow;
  overview: Overview;
  connected: boolean;
  onConnect: (connected: boolean) => void;
}

function Title({ project, overview: { status }, connected, onConnect }: TitleProps) {
  const [naming, setNaming] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.select(), [naming]);
  const rename = (name: string) => {
    setNaming(false);
    if (name.trim() && name !== project.name) void attempt(ask.rename(project.id, name));
  };
  if (naming)
    return (
      <input
        ref={field}
        class="rename"
        value={project.name}
        maxLength={80}
        aria-label="Project name"
        onBlur={(event) => rename(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") rename(event.currentTarget.value);
          if (event.key === "Escape") setNaming(false);
        }}
      />
    );
  return (
    <>
      <h1 class="clip" title={project.folder}>
        {project.name}
      </h1>
      <Menu
        label="Project options"
        entries={[
          { label: "Brief for agents", run: () => go({ tab: "brief", query: "" }) },
          { label: "Rename", run: () => setNaming(true) },
          {
            label: project.paused ? "Resume keeping" : "Stop keeping",
            run: () => attempt(ask.pauseProject(project.id, !project.paused)),
          },
          { label: "Export", run: () => attempt(ask.exportProject(project.id)) },
          {
            label: "Forget",
            danger: true,
            run: () =>
              attempt(ask.forget(project.id), (done) =>
                done ? `${project.name} is forgotten` : null,
              ),
          },
          {
            label: status.paused ? "Resume Artifacts" : "Pause Artifacts",
            run: () => attempt(ask.pause(!status.paused)),
          },
          {
            label: connected ? "Stop agents using this" : "Let agents use this",
            run: async () => {
              const now = await attempt(ask.connect(), (on) =>
                on ? "Connected. New chats can use it." : connected ? "Disconnected" : null,
              );
              if (now !== undefined) onConnect(now);
            },
          },
          {
            label: "Import a folder",
            run: () =>
              attempt(ask.importFolder(), (count) =>
                count === null
                  ? null
                  : count
                    ? `${count} moments added`
                    : "Everything in it was here already",
              ),
          },
        ]}
      />
      {project.paused && <span class="muted small">Not keeping anything</span>}
    </>
  );
}

/** what it is doing, said only when that isn't simply keeping */
function Keeping({ status }: { status: Overview["status"] }) {
  if (status.paused) return <span class="muted small">Paused</span>;
  if (!status.total || !status.remaining) return null;
  const read = 1 - status.remaining / status.total;
  return <span class="muted small">Reading earlier work, {Math.floor(read * 100)}%</span>;
}

/** another page asked for one thing, as session:… or document:… */
function openNamed(name: string): void {
  const [type, id] = [name.slice(0, name.indexOf(":")), name.slice(name.indexOf(":") + 1)];
  const { project } = place;
  if (type === "session") go({ query: "", open: [{ type, id }] });
  if (type === "document" && project) go({ query: "", open: [{ type, project, id }] });
}

function App() {
  const { project, tab, open, query } = usePlace();
  const [toast, setToast] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const overview = useAnswer(() => ask.overview(), "overview");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    connect((text) => {
      clearTimeout(timer.current);
      setToast(text);
      timer.current = setTimeout(() => setToast(null), 5000);
    }, openNamed);
    void attempt(ask.connected()).then((on) => setConnected(on ?? false));
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "f" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        search.current?.select();
      }
      const typing = (event.target as HTMLElement).matches("input, textarea");
      if (event.key === "Escape" && !typing && place.open.length) back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // only ever the project of the folder that is open
  const here = overview?.here ?? null;
  const current = overview?.projects.find((p) => p.id === here) ?? null;
  useLayoutEffect(() => {
    if (here) enter(here);
  }, [here]);

  if (!overview) return null;
  const top = open.at(-1);
  return (
    <div class="memory" data-color="sky" style={{ "--hue": HUES.sky }}>
      {!current ? (
        <div class="empty">
          <h2>No project open</h2>
          <p>Open a folder, and Artifacts shows what was done in it.</p>
        </div>
      ) : project !== current.id ? null : top && !query ? (
        top.type === "session" ? (
          <Session key={top.id} id={top.id} event={top.event} here={here} />
        ) : top.type === "document" ? (
          <Document
            key={top.id}
            project={top.project}
            id={top.id}
            version={top.version}
            name={current.name}
          />
        ) : (
          <NewNote project={top.project} name={current.name} />
        )
      ) : (
        <>
          <header class="memory-header">
            <Title
              key={current.id}
              project={current}
              overview={overview}
              connected={connected}
              onConnect={setConnected}
            />
            <Keeping status={overview.status} />
            <span class="spacer" />
            <span class="memory-tabs">
              {TABS.map((t) => (
                <button
                  type="button"
                  key={t.id}
                  class="tab"
                  aria-pressed={!query && tab === t.id}
                  onClick={() => go({ tab: t.id, query: "" })}
                >
                  {t.label}
                </button>
              ))}
            </span>
            <label class="search memory-search">
              <Icon name="search" />
              <input
                ref={search}
                type="search"
                value={query}
                placeholder="Search this project"
                aria-label="Search this project"
                onInput={(event) => go({ query: event.currentTarget.value })}
                onKeyDown={(event) => event.key === "Escape" && go({ query: "" })}
              />
            </label>
          </header>
          <div class="scroller" key={query ? "search" : tab}>
            <div class="memory-page">
              {query ? (
                <Search project={current.id} />
              ) : tab === "board" ? (
                <Board project={current.id} />
              ) : tab === "timeline" ? (
                <Timeline project={current.id} />
              ) : tab === "decisions" ? (
                <Decisions project={current.id} />
              ) : tab === "library" ? (
                <Library project={current.id} />
              ) : (
                <Brief project={current.id} />
              )}
            </div>
          </div>
        </>
      )}
      <Toast text={toast} />
    </div>
  );
}

const root = document.getElementById("root");
if (root) render(<App />, root);

import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { ProjectRow } from "../../artifacts/types";
import { HUES } from "../../shared/marks";
import { IconButton } from "../icons";
import { Menu, Popover } from "../menu";
import { Toast } from "../toast";
import { ask, attempt, connect, useAnswer } from "./api";
import { Document, NewNote } from "./document";
import { back, go, openProject, place, type Tab, usePlace } from "./nav";
import { Search } from "./search";
import { Session } from "./session";
import { Sidebar } from "./sidebar";
import { Activity, Brief, Decisions, Library, Timeline } from "./timeline";

const TABS: { id: Tab; label: string }[] = [
  { id: "timeline", label: "Timeline" },
  { id: "decisions", label: "Decisions" },
  { id: "library", label: "Notes and files" },
  { id: "brief", label: "Brief" },
];

function Title({ project, projects }: { project: ProjectRow; projects: ProjectRow[] }) {
  const [naming, setNaming] = useState(false);
  const [joining, setJoining] = useState(false);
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
          { label: "Rename", run: () => setNaming(true) },
          {
            label: project.paused ? "Resume keeping" : "Stop keeping",
            run: () => attempt(ask.pauseProject(project.id, !project.paused)),
          },
          { label: "Export", run: () => attempt(ask.exportProject(project.id)) },
          { label: "Join into another project", run: () => setJoining(true) },
          {
            label: "Forget",
            danger: true,
            run: () =>
              attempt(ask.forget(project.id), (done) => {
                if (done) openProject(null);
                return done ? `${project.name} is forgotten` : null;
              }),
          },
        ]}
      />
      {project.paused && <span class="muted small">Not keeping anything</span>}
      {joining && (
        <Popover label="Choose the project to join" trigger="Choose a project" class="button">
          {(close) =>
            projects
              .filter((p) => p.id !== project.id)
              .map((p) => (
                <button
                  type="button"
                  key={p.id}
                  class="menu-item clip"
                  onClick={() => {
                    close();
                    setJoining(false);
                    void attempt(ask.merge(project.id, p.id), (done) => {
                      if (done) openProject(p.id);
                      return done ? "Joined" : null;
                    });
                  }}
                >
                  {p.name}
                </button>
              ))
          }
        </Popover>
      )}
    </>
  );
}

function App() {
  const { project, tab, open, query, sidebar } = usePlace();
  const [toast, setToast] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const overview = useAnswer(() => ask.overview(), "overview");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    connect((text) => {
      clearTimeout(timer.current);
      setToast(text);
      timer.current = setTimeout(() => setToast(null), 5000);
    }, openProject);
    void attempt(ask.landing()).then((landing) => {
      if (!landing) return;
      setConnected(landing.connected);
      if (landing.project) openProject(landing.project);
    });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "f" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        go({ sidebar: true });
        requestAnimationFrame(() =>
          document.querySelector<HTMLInputElement>(".memory-search input")?.select(),
        );
      }
      const typing = (event.target as HTMLElement).matches("input, textarea");
      if (event.key === "Escape" && !typing && place.open.length) back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const names = new Map(overview?.projects.map((p) => [p.id, p.name]));
  const current = overview?.projects.find((p) => p.id === project) ?? null;
  const top = open.at(-1);
  const seen = `${project} ${tab}`;
  return (
    <div
      class={`memory ${sidebar ? "with-sidebar" : ""}`}
      data-color="sky"
      style={{ "--hue": HUES.sky }}
    >
      {sidebar && <Sidebar overview={overview} connected={connected} onConnect={setConnected} />}
      <main class="memory-main">
        {top && !query ? (
          top.type === "session" ? (
            <Session
              key={top.id}
              id={top.id}
              event={top.event}
              here={overview?.here ?? null}
              names={names}
            />
          ) : top.type === "document" ? (
            <Document
              key={top.id}
              project={top.project}
              id={top.id}
              version={top.version}
              name={names.get(top.project) ?? ""}
            />
          ) : (
            <NewNote project={top.project} name={names.get(top.project) ?? ""} />
          )
        ) : (
          <>
            <header class="memory-header">
              {!sidebar && (
                <IconButton
                  icon="sidebar"
                  label="Show the list"
                  onClick={() => go({ sidebar: true })}
                />
              )}
              {query ? (
                <h1 class="clip">Search</h1>
              ) : current ? (
                <Title key={current.id} project={current} projects={overview?.projects ?? []} />
              ) : (
                <h1>Everything</h1>
              )}
              <span class="spacer" />
              <span class="memory-tabs">
                {!query &&
                  TABS.filter((t) => project || t.id !== "brief").map((t) => (
                    <button
                      type="button"
                      key={t.id}
                      class="tab"
                      aria-pressed={tab === t.id}
                      onClick={() => go({ tab: t.id })}
                    >
                      {t.label}
                    </button>
                  ))}
              </span>
            </header>
            <div class="scroller" key={query ? "search" : seen}>
              <div class="memory-page">
                {query ? (
                  <Search project={project} name={current?.name ?? "This project"} />
                ) : (
                  <>
                    {tab === "timeline" && <Activity project={project} />}
                    {tab === "timeline" && <Timeline project={project} names={names} />}
                    {tab === "decisions" && <Decisions project={project} names={names} />}
                    {tab === "library" && <Library project={project} />}
                    {tab === "brief" && project && <Brief project={project} />}
                  </>
                )}
              </div>
            </div>
          </>
        )}
      </main>
      <Toast text={toast} />
    </div>
  );
}

const root = document.getElementById("root");
if (root) render(<App />, root);

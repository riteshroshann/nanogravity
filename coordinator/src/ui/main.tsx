import { render } from "preact";
import { useEffect } from "preact/hooks";
import { groupOf, MAIN } from "../shared/types";
import { MainComposer } from "./composer";
import { Conversation } from "./conversation";
import { Home } from "./home";
import { IconButton } from "./icons";
import { ProjectMark } from "./marks";
import { Menu } from "./menu";
import { Pane } from "./pane";
import { closeThread, connect, post, showPane, state, update, useStore } from "./store";
import { Toast } from "./toast";

function Splitter() {
  const move = (clientX: number) =>
    update({ split: Math.min(0.7, Math.max(0.28, clientX / window.innerWidth)) });
  return (
    <div
      class="splitter"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize panes"
      aria-valuenow={Math.round(state.split * 100)}
      aria-valuemin={28}
      aria-valuemax={70}
      tabIndex={0}
      onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) move(event.clientX);
      }}
      onDblClick={() => update({ split: 0.42 })}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") move((state.split - 0.03) * window.innerWidth);
        if (event.key === "ArrowRight") move((state.split + 0.03) * window.innerWidth);
      }}
    />
  );
}

function ProjectView() {
  const { project, paneOpen, paneFull, split } = useStore();
  if (!project) return null;
  const { meta, threads, busy } = project;
  const waiting = threads.some((t) => groupOf(t) === "waiting");
  return (
    <div
      class={`project ${paneOpen ? "with-pane" : ""} ${paneFull ? "pane-full" : ""}`}
      data-color={meta.color}
      style={{ "--split": `${split * 100}%` }}
    >
      <main class="main">
        <header class="project-header">
          <button
            type="button"
            class="tile"
            aria-label="All projects"
            title="All projects"
            onClick={() => post({ type: "home" })}
          >
            <ProjectMark icon={meta.icon} />
          </button>
          <h1 class="clip">{meta.name}</h1>
          <Menu
            label="Project options"
            entries={[
              { label: "All projects", run: () => post({ type: "home" }) },
              { label: "Settings", run: () => showPane("settings") },
              {
                label: meta.paused ? "Resume project" : "Pause project",
                run: () => post({ type: "pause", paused: !meta.paused }),
              },
              {
                label: "Archive project",
                run: () => post({ type: "archiveProject", id: meta.id, archived: true }),
              },
            ]}
          />
          <span class="spacer" />
          <IconButton
            icon={meta.notifyFinished ? "bell" : "bellOff"}
            label={
              meta.notifyFinished
                ? "Notifying you when threads finish"
                : "Quiet: only telling you when something needs you"
            }
            aria-pressed={meta.notifyFinished}
            onClick={() =>
              post({ type: "settings", patch: { notifyFinished: !meta.notifyFinished } })
            }
          />
          <IconButton icon="gear" label="Settings" onClick={() => showPane("settings")} />
          {!paneOpen && (
            <span class="dotted">
              <IconButton
                icon="panel"
                label="Show threads"
                onClick={() => update({ paneOpen: true })}
              />
              {waiting && (
                <span class="unread" role="img" aria-label="A thread is waiting on you" />
              )}
            </span>
          )}
        </header>
        <Conversation
          channel={MAIN}
          busy={busy}
          empty={
            <div class="empty">
              <span class="tile large">
                <ProjectMark icon={meta.icon} size={26} />
              </span>
              <h2>What should we work on?</h2>
              <p>
                Paste a bug, a list of tasks or a rough idea. Quick questions get answered here, and
                real work becomes threads.
              </p>
            </div>
          }
        />
        <MainComposer />
      </main>
      {paneOpen && !paneFull && <Splitter />}
      {paneOpen && <Pane />}
    </div>
  );
}

function App() {
  const { screen, toast, blockedName } = useStore();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && state.thread) closeThread();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      {screen === "home" && <Home />}
      {screen === "project" && <ProjectView />}
      {screen === "blocked" && (
        <main class="home">
          <div class="empty">
            <h2>{blockedName} is open in another window</h2>
            <p>A project runs in one window at a time, so its threads never collide.</p>
            <button type="button" class="button primary" onClick={() => post({ type: "home" })}>
              All projects
            </button>
          </div>
        </main>
      )}
      <Toast text={toast} />
    </>
  );
}

const root = document.getElementById("root");
if (root) render(<App />, root);
connect();

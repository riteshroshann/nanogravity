import { useEffect, useRef, useState } from "preact/hooks";
import { COLORS, DEFAULT_MARK, suggestMark } from "../shared/marks";
import type { ProjectCard } from "../shared/types";
import { age, baseName, plural } from "./format";
import { Icon } from "./icons";
import { ColorPicker, MarkPicker, MarkTile, ProjectMark } from "./marks";
import { Menu } from "./menu";
import { post, useStore } from "./store";

function NewProject({ onCancel }: { onCancel: (() => void) | null }) {
  const { folder, picked, projects } = useStore();
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [color, setColor] = useState(COLORS[(projects.length * 3) % COLORS.length] ?? "clay");
  const [chosen, setChosen] = useState<string | null>(null);
  const icon = chosen ?? suggestMark(name) ?? DEFAULT_MARK;
  const field = useRef<HTMLInputElement>(null);
  const place = picked ?? folder;
  useEffect(() => field.current?.focus(), []);
  useEffect(() => {
    if (!onCancel) return;
    const leave = (event: KeyboardEvent) => event.key === "Escape" && onCancel();
    window.addEventListener("keydown", leave);
    return () => window.removeEventListener("keydown", leave);
  }, [onCancel]);
  const ready = name.trim() !== "" && place !== "";
  return (
    <form
      class="new-project"
      data-color={color}
      onSubmit={(event) => {
        event.preventDefault();
        if (ready)
          post({ type: "createProject", project: { name, goal, folder: place, color, icon } });
      }}
    >
      <MarkTile icon={icon} />
      <div class="naming">
        <input
          ref={field}
          class="name"
          type="text"
          maxLength={60}
          value={name}
          aria-label="Name"
          placeholder="Name your project"
          onInput={(event) => setName(event.currentTarget.value)}
        />
        <input
          type="text"
          maxLength={8000}
          value={goal}
          aria-label="Goal, optional"
          placeholder="What should it achieve?"
          onInput={(event) => setGoal(event.currentTarget.value)}
        />
      </div>
      <div class="look">
        <MarkPicker value={icon} onPick={setChosen} />
        <ColorPicker value={color} onPick={setColor} />
      </div>
      <footer>
        <button
          type="button"
          class="folder-button"
          title={place}
          onClick={() => post({ type: "pickFolder" })}
        >
          <Icon name="folder" />
          <span class="clip">{place ? baseName(place) : "Choose a folder"}</span>
        </button>
        <span class="spacer" />
        {onCancel && (
          <button type="button" class="button quiet" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" class="button primary" disabled={!ready}>
          Create
        </button>
      </footer>
    </form>
  );
}

function Row({ project }: { project: ProjectCard }) {
  const status = project.waiting
    ? `${project.waiting} waiting on you`
    : project.working
      ? `${plural(project.working, "thread")} working`
      : age(project.updatedAt);
  return (
    <div class="project-row" data-color={project.color}>
      <button
        type="button"
        class="project-main"
        onClick={() => post({ type: "openProject", id: project.id })}
      >
        <span class="tile">
          <ProjectMark icon={project.icon} />
        </span>
        <span class="thread-text">
          <span class="clip">{project.name}</span>
          <span class="thread-line clip">{project.goal || baseName(project.folder)}</span>
        </span>
        <span class={`thread-age ${project.waiting ? "attention" : ""}`}>{status}</span>
      </button>
      <Menu
        label={`Options for ${project.name}`}
        align="end"
        entries={[
          {
            label: project.archived ? "Unarchive" : "Archive",
            run: () =>
              post({ type: "archiveProject", id: project.id, archived: !project.archived }),
          },
          {
            label: "Delete",
            danger: true,
            run: () => post({ type: "deleteProject", id: project.id }),
          },
        ]}
      />
    </div>
  );
}

export function Home() {
  const { projects } = useStore();
  const [creating, setCreating] = useState(false);
  if (creating || !projects.length)
    return (
      <main class="home">
        <NewProject onCancel={projects.length ? () => setCreating(false) : null} />
      </main>
    );
  const active = projects.filter((p) => !p.archived);
  const archived = projects.filter((p) => p.archived);
  return (
    <main class="home">
      <div class="home-list">
        <div class="section-head">
          <h1>Projects</h1>
          <button type="button" class="button primary" onClick={() => setCreating(true)}>
            New project
          </button>
        </div>
        {active.map((p) => (
          <Row key={p.id} project={p} />
        ))}
        {!active.length && <p class="muted">Everything is archived.</p>}
        {archived.length > 0 && (
          <details class="archived">
            <summary>Archived · {archived.length}</summary>
            {archived.map((p) => (
              <Row key={p.id} project={p} />
            ))}
          </details>
        )}
      </div>
    </main>
  );
}

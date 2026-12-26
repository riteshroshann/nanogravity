import type { Overview } from "../../artifacts/types";
import { age, tokens } from "../format";
import { Icon, IconButton } from "../icons";
import { Menu } from "../menu";
import { ask, attempt } from "./api";
import { go, openProject, usePlace } from "./nav";
import { size } from "./words";

function Keeping({
  overview: { status },
  connected,
  onConnect,
}: {
  overview: Overview;
  connected: boolean;
  onConnect: (connected: boolean) => void;
}) {
  const read = status.total ? 1 - status.remaining / status.total : 1;
  return (
    <footer class={`keeping ${status.paused ? "paused" : ""}`}>
      <span class="keeping-text">
        <span>
          {status.paused
            ? "Paused"
            : read < 1
              ? `Reading earlier work, ${Math.floor(read * 100)}%`
              : "Keeping everything"}
        </span>
        {read < 1 && !status.paused ? (
          <progress max={1} value={read} aria-label="Earlier work read" />
        ) : (
          <span class="muted">
            {tokens(status.events)} moments{status.bytes ? `, ${size(status.bytes)}` : ""}, only on
            this machine
          </span>
        )}
      </span>
      <Menu
        label="Memory options"
        align="end"
        entries={[
          {
            label: status.paused ? "Resume" : "Pause",
            run: () => attempt(ask.pause(!status.paused)),
          },
          {
            label: connected ? "Stop agents reading this" : "Let agents read this",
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
    </footer>
  );
}

export function Sidebar(props: {
  overview: Overview | null;
  connected: boolean;
  onConnect: (connected: boolean) => void;
}) {
  const { project, query } = usePlace();
  const { overview } = props;
  return (
    <nav class="memory-sidebar" aria-label="Projects">
      <div class="memory-search">
        <label class="search">
          <Icon name="search" />
          <input
            type="search"
            value={query}
            placeholder="Search everything"
            aria-label="Search"
            onInput={(event) => go({ query: event.currentTarget.value })}
            onKeyDown={(event) => event.key === "Escape" && go({ query: "" })}
          />
        </label>
        <IconButton icon="sidebar" label="Hide the list" onClick={() => go({ sidebar: false })} />
      </div>
      <div class="memory-projects">
        <button
          type="button"
          class="memory-project"
          aria-current={project === null}
          onClick={() => openProject(null)}
        >
          <Icon name="layers" />
          <span class="clip">Everything</span>
        </button>
        {overview?.projects.map((p) => (
          <button
            type="button"
            key={p.id}
            class="memory-project"
            aria-current={project === p.id}
            title={p.exists ? p.folder : `${p.folder}, which isn't there any more`}
            onClick={() => openProject(p.id)}
          >
            <Icon name={p.paused ? "pause" : "folder"} />
            <span class="clip">{p.name}</span>
            <span class="memory-age">{p.id === overview.here ? "open" : age(p.last)}</span>
          </button>
        ))}
      </div>
      {overview && (
        <Keeping overview={overview} connected={props.connected} onConnect={props.onConnect} />
      )}
    </nav>
  );
}

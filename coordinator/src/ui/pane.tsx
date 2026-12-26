import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { type ContextFile, GROUPS, type Group, groupOf, type Thread } from "../shared/types";
import { Composer } from "./composer";
import { Checklist, Conversation } from "./conversation";
import { age, baseName, plural } from "./format";
import { Icon, IconButton } from "./icons";
import { Menu } from "./menu";
import { threadMood } from "./mood";
import { Swap, useArrive, useGlide } from "./motion";
import { Settings } from "./settings";
import { StatusMark } from "./status";
import { closeThread, copy, openThread, post, showPane, update, useStore } from "./store";

const PULL_REQUEST = {
  draft: "Draft pull request",
  open: "Pull request ready for review",
  landing: "Pull request is landing",
  merged: "Pull request merged",
  closed: "Pull request closed",
};

function Paper({ file }: { file: ContextFile }) {
  const { previews } = useStore();
  const preview = previews[file.path];
  useEffect(() => {
    post({ type: "preview", path: file.path });
  }, [file.path, file.at]);
  return (
    <span class="paper" aria-hidden="true">
      {preview?.kind === "image" && <img src={preview.body} alt="" />}
      {preview?.kind === "text" && <span class="paper-text">{preview.body}</span>}
      {(preview?.kind === "other" || preview?.kind === "missing") && (
        <span class="paper-kind">
          <Icon name={file.kind} size={18} />
          {preview.kind === "missing" ? "Moved or deleted" : preview.body}
        </span>
      )}
    </span>
  );
}

function Artifacts({ files }: { files: ContextFile[] }) {
  const [open, setOpen] = useState(true);
  if (!files.length) return null;
  return (
    <section>
      <button
        type="button"
        class={`group-title ${open ? "" : "closed"}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Artifacts <Icon name="down" size={12} />
      </button>
      {open && (
        <div class="shelf">
          {files.slice(0, 8).map((file) => (
            <button
              type="button"
              class="artifact"
              key={file.path}
              title={file.path}
              onClick={() => post({ type: "openFile", path: file.path })}
            >
              <span class="stack">
                <Paper file={file} />
              </span>
              <span class="artifact-foot">
                <span class="clip">{file.title}</span>
                <span class="muted">{age(file.at)}</span>
              </span>
            </button>
          ))}
          <button type="button" class="artifact all" onClick={() => showPane("context")}>
            View all
            <Icon name="forward" />
          </button>
        </div>
      )}
    </section>
  );
}

function threadLine(thread: Thread): string {
  if (thread.pending) return "Needs your answer";
  if (thread.status === "failed") return "Stopped with a problem";
  if (thread.resumeAt)
    return `Continues ${new Date(thread.resumeAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}, after your limit resets`;
  if (thread.status === "queued") return "Starts when a running thread finishes";
  return thread.line;
}

function ThreadRow({ thread, files }: { thread: Thread; files: ContextFile[] }) {
  const latest = files.filter((f) => f.from === thread.id).sort((a, b) => b.at - a.at)[0];
  const done = thread.steps.filter((s) => s.state === "done").length;
  const unread = thread.updatedAt > thread.seenAt && thread.status !== "queued";
  const line = threadLine(thread);
  return (
    <div class="thread-row" data-flip={thread.id} data-group={groupOf(thread)}>
      <button type="button" class="thread-main" onClick={() => openThread(thread.id)}>
        <StatusMark thread={thread} />
        <span class="thread-text">
          <span class="thread-title">
            <span class="clip">{thread.title}</span>
            {thread.worktree && <Icon name="branch" size={14} />}
            {unread && <span class="unread" role="img" aria-label="Unread" />}
          </span>
          {line && (
            <Swap class="thread-line clip" id={line}>
              {line}
            </Swap>
          )}
        </span>
        <span class="thread-age">
          {thread.steps.length > 0 && thread.status === "working" ? (
            <Swap id={`${done}`}>{`${done}/${thread.steps.length}`}</Swap>
          ) : (
            age(thread.updatedAt)
          )}
        </span>
      </button>
      {latest && (
        <button
          type="button"
          class="thread-file"
          title={latest.path}
          aria-label={`Open ${latest.title}`}
          onClick={() => post({ type: "openFile", path: latest.path })}
        >
          <Paper file={latest} />
        </button>
      )}
    </div>
  );
}

/** rows glide to their new group when a thread changes state */
function GlidingList(props: { order: string; scope: string; children: ComponentChildren }) {
  const scroller = useRef<HTMLDivElement>(null);
  useGlide(scroller, props.order, props.scope);
  return (
    <div class="scroller padded" ref={scroller}>
      {props.children}
    </div>
  );
}

/** threads at work update every few seconds, so they keep the order they started in */
const inOrder = (group: Group, threads: Thread[]): Thread[] =>
  threads.sort((a, b) =>
    group === "working" ? b.createdAt - a.createdAt : b.updatedAt - a.updatedAt,
  );

function ThreadList() {
  const { project } = useStore();
  const [query, setQuery] = useState("");
  const [only, setOnly] = useState<Group | null>(null);
  const [closed, setClosed] = useState<Set<Group>>(new Set(["resolved"]));
  if (!project) return null;
  const { threads, meta } = project;
  const made = meta.files.filter((f) => f.from).sort((a, b) => b.at - a.at);

  if (!threads.length)
    return (
      <div class="empty">
        <Icon name="threads" size={24} />
        <h2>No threads yet</h2>
        <p>
          Describe some work in the conversation. Each piece becomes a thread here, with its own
          progress and results.
        </p>
      </div>
    );

  const words = query.trim().toLowerCase();
  const matches = threads.filter((t) => `${t.title} ${t.line}`.toLowerCase().includes(words));
  const groups = GROUPS.filter((g) => !only || g.id === only)
    .map((g) => ({
      ...g,
      threads: inOrder(
        g.id,
        matches.filter((t) => groupOf(t) === g.id),
      ),
    }))
    .filter((g) => g.threads.length);

  const toggle = (id: Group) => {
    const next = new Set(closed);
    if (!next.delete(id)) next.add(id);
    setClosed(next);
  };

  return (
    <div class="pane-body">
      <div class="search-row">
        <label class="search">
          <Icon name="search" />
          <input
            type="search"
            placeholder="Search threads"
            aria-label="Search threads"
            value={query}
            onInput={(event) => setQuery(event.currentTarget.value)}
          />
        </label>
        <Menu
          label={only ? `Showing ${GROUPS.find((g) => g.id === only)?.label}` : "Filter threads"}
          class={`icon-button ${only ? "on" : ""}`}
          align="end"
          trigger={<Icon name="filter" />}
          entries={[
            { label: "All threads", checked: !only, run: () => setOnly(null) },
            ...GROUPS.map((g) => ({
              label: g.label,
              checked: only === g.id,
              run: () => setOnly(g.id),
            })),
          ]}
        />
      </div>
      <GlidingList
        order={groups.map((g) => `${g.id}:${g.threads.map((t) => t.id)}`).join() + made.length}
        scope={`${words}/${only}/${[...closed]}`}
      >
        {!words && !only && <Artifacts files={made} />}
        {groups.map((group) => {
          const open = words !== "" || only !== null || !closed.has(group.id);
          return (
            <section key={group.id}>
              <button
                type="button"
                data-flip={group.id}
                class={`group-title ${open ? "" : "closed"} ${group.id === "waiting" ? "attention" : ""}`}
                aria-expanded={open}
                onClick={() => toggle(group.id)}
              >
                {group.label} · {group.threads.length} <Icon name="down" size={12} />
              </button>
              {open &&
                group.threads.map((t) => <ThreadRow key={t.id} thread={t} files={meta.files} />)}
            </section>
          );
        })}
        {!groups.length && <p class="muted nothing">No threads match.</p>}
      </GlidingList>
    </div>
  );
}

function ThreadHeader({ thread }: { thread: Thread }) {
  const [renaming, setRenaming] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (renaming) field.current?.select();
  }, [renaming]);
  const save = () => {
    setRenaming(false);
    const title = field.current?.value.trim();
    if (title && title !== thread.title) post({ type: "renameThread", id: thread.id, title });
  };
  const act = (
    action: "resolve" | "reopen" | "retry" | "delete" | "openInTerminal" | "openFolder",
  ) => post({ type: "thread", id: thread.id, action });
  return (
    <header class="thread-header">
      <IconButton icon="back" label="All threads" onClick={closeThread} />
      {renaming ? (
        <input
          ref={field}
          class="rename"
          aria-label="Thread title"
          defaultValue={thread.title}
          maxLength={80}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === "Enter") save();
            if (event.key === "Escape") {
              event.stopPropagation();
              setRenaming(false);
            }
          }}
        />
      ) : (
        <h2 class="clip" onDblClick={() => setRenaming(true)}>
          {thread.title}
        </h2>
      )}
      <StatusMark thread={thread} />
      {thread.worktree && (
        <button
          type="button"
          class="branch"
          title={`Works in its own copy at ${thread.worktree.path}. Click to copy the branch name.`}
          onClick={() => thread.worktree && copy(thread.worktree.branch)}
        >
          <Icon name="branch" size={14} />
          <span class="clip">{thread.worktree.branch}</span>
        </button>
      )}
      <span class="spacer" />
      <Menu
        label="Thread options"
        align="end"
        entries={[
          { label: "Rename", run: () => setRenaming(true) },
          thread.status === "resolved"
            ? { label: "Reopen", run: () => act("reopen") }
            : { label: "Mark as resolved", run: () => act("resolve") },
          thread.sessionId
            ? { label: "Open in a terminal", run: () => act("openInTerminal") }
            : null,
          { label: "Open its folder", run: () => act("openFolder") },
          { label: "Delete", danger: true, run: () => act("delete") },
        ]}
      />
    </header>
  );
}

function ThreadView({ thread }: { thread: Thread }) {
  const { channels } = useStore();
  const { pr } = thread;
  return (
    <div class="pane-body">
      <ThreadHeader thread={thread} />
      <Conversation
        channel={thread.id}
        busy={thread.status === "working"}
        lead={<Checklist steps={thread.steps} live={thread.status === "working"} />}
      />
      {pr && (
        <button type="button" class="strip" onClick={() => post({ type: "openUrl", url: pr.url })}>
          <Icon name="branch" />
          <span class="clip">{PULL_REQUEST[pr.state]}</span>
          <Icon name="external" size={14} />
        </button>
      )}
      {thread.background > 0 && thread.status !== "working" && (
        <p class="strip">{plural(thread.background, "task")} still running in the background</p>
      )}
      {thread.status === "failed" && (
        <div class="strip">
          <span class="clip">This thread stopped before it finished.</span>
          <button
            type="button"
            class="button primary"
            onClick={() => post({ type: "thread", id: thread.id, action: "retry" })}
          >
            Continue
          </button>
        </div>
      )}
      <Composer
        channel={thread.id}
        placeholder="Reply in thread"
        busy={thread.status === "working"}
        choice={thread.choice}
        onChoice={(choice) => post({ type: "threadModel", id: thread.id, choice })}
        context={thread.context}
        mood={threadMood(thread, channels[thread.id]?.items ?? [])}
      />
    </div>
  );
}

function ContextTab() {
  const { project } = useStore();
  const files = useMemo(
    () => [...(project?.meta.files ?? [])].sort((a, b) => b.at - a.at),
    [project?.meta.files],
  );
  if (!project) return null;
  const mine = files.filter((f) => !f.from);
  const made = files.filter((f) => f.from);
  const row = (file: ContextFile) => (
    <div class="file-row" key={file.path}>
      <button
        type="button"
        class="file-main"
        title={file.path}
        onClick={() => post({ type: "openFile", path: file.path })}
      >
        <Icon name={file.kind} />
        <span class="clip">{file.title}</span>
        <span class="muted clip">{file.from ? baseName(file.path) : file.path}</span>
        <span class="thread-age">{age(file.at)}</span>
      </button>
      <Menu
        label={`Options for ${file.title}`}
        align="end"
        entries={[
          { label: "Open", run: () => post({ type: "openFile", path: file.path }) },
          { label: "Copy path", run: () => copy(file.path) },
          file.from
            ? { label: "Go to thread", run: () => file.from && openThread(file.from) }
            : null,
          {
            label: "Remove from project",
            run: () => post({ type: "removeContext", path: file.path }),
          },
        ]}
      />
    </div>
  );
  return (
    <div class="pane-body">
      <div class="scroller padded">
        <section>
          <div class="section-head">
            <h2>Added by you</h2>
            <button
              type="button"
              class="button"
              onClick={() => post({ type: "addContext", kind: "file" })}
            >
              Add files
            </button>
            <button
              type="button"
              class="button"
              onClick={() => post({ type: "addContext", kind: "folder" })}
            >
              Add folder
            </button>
          </div>
          {mine.length ? (
            mine.map(row)
          ) : (
            <p class="muted">
              Every thread already sees {baseName(project.meta.folder)}. Add anything outside it
              that they should read.
            </p>
          )}
        </section>
        <section>
          <div class="section-head">
            <h2>Made by threads</h2>
          </div>
          {made.length ? (
            made.map(row)
          ) : (
            <p class="muted">Reports, plans and other files that threads share appear here.</p>
          )}
        </section>
      </div>
    </div>
  );
}

/** a thread opens from the right and the list comes back from the left */
function Slide({ from, children }: { from: number; children: ComponentChildren }) {
  const node = useRef<HTMLDivElement>(null);
  useArrive(node, from !== 0, { transform: `translateX(${from}px)` });
  return (
    <div class="pane-body" ref={node}>
      {children}
    </div>
  );
}

export function Pane() {
  const { project, pane, thread, paneFull } = useStore();
  const before = useRef(thread);
  useEffect(() => {
    before.current = thread;
  }, [thread]);
  if (!project) return null;
  const open = project.threads.find((t) => t.id === thread);
  const waiting = project.threads.filter((t) => groupOf(t) === "waiting").length;
  return (
    <aside class="pane" aria-label="Project overview">
      <nav class="tabs">
        <button
          type="button"
          class="tab"
          aria-pressed={pane === "threads"}
          onClick={() => showPane("threads")}
        >
          <Icon name="threads" />
          Threads
          {waiting > 0 && pane !== "threads" && (
            <span class="unread" role="img" aria-label={`${waiting} waiting on you`} />
          )}
        </button>
        <button
          type="button"
          class="tab"
          aria-pressed={pane === "context"}
          onClick={() => showPane("context")}
        >
          <Icon name="book" />
          Context
        </button>
        <button
          type="button"
          class="tab"
          aria-pressed={pane === "settings"}
          onClick={() => showPane("settings")}
        >
          <Icon name="gear" />
          Settings
        </button>
        <span class="spacer" />
        <IconButton
          icon={paneFull ? "shrink" : "expand"}
          label={paneFull ? "Show the conversation too" : "Fill the window"}
          class="only-wide"
          onClick={() => update({ paneFull: !paneFull })}
        />
        <IconButton
          icon="panel"
          label="Back to the conversation"
          onClick={() => update({ paneOpen: false, paneFull: false })}
        />
      </nav>
      {open ? (
        <Slide key={open.id} from={before.current === thread ? 0 : 14}>
          <ThreadView thread={open} />
        </Slide>
      ) : pane === "threads" ? (
        <Slide key="threads" from={before.current ? -14 : 0}>
          <ThreadList />
        </Slide>
      ) : pane === "context" ? (
        <ContextTab />
      ) : (
        <Settings key={project.meta.id} />
      )}
    </aside>
  );
}

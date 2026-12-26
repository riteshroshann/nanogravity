import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { ArtifactView, Version } from "../../artifacts/types";
import { plural } from "../format";
import { Icon, IconButton } from "../icons";
import { Markdown } from "../markdown";
import { Menu } from "../menu";
import { ask, attempt, copy, useAnswer } from "./api";
import { Diff } from "./diff";
import { back, go, place, show } from "./nav";
import { paper } from "./paper";
import { clock, dayOf, lines, when, who } from "./words";

/** writing on the left, how it reads on the right */
function Editor({
  start,
  onSave,
  onCancel,
}: {
  start: string;
  onSave: (text: string) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [text, setText] = useState(start);
  const [saving, setSaving] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  useEffect(() => field.current?.focus(), []);
  const ready = text.trim() !== "" && text !== start && !saving;
  const save = async () => {
    if (!ready) return;
    setSaving(true);
    if (!(await onSave(text))) setSaving(false);
  };
  return (
    <form
      class="editor"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && ["s", "Enter"].includes(event.key)) {
          event.preventDefault();
          void save();
        }
        if (event.key === "Escape" && text === start) {
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <div class="editor-sides">
        <textarea
          ref={field}
          value={text}
          spellcheck
          aria-label="Note, in Markdown"
          placeholder={"# Title\n\nWhat should every later session know?"}
          onInput={(event) => setText(event.currentTarget.value)}
          onScroll={({ currentTarget: from }) => {
            const to = preview.current;
            const room = from.scrollHeight - from.clientHeight;
            if (to && room > 0)
              to.scrollTop = (from.scrollTop / room) * (to.scrollHeight - to.clientHeight);
          }}
        />
        <div class="editor-preview" ref={preview}>
          {text.trim() ? (
            <Markdown text={text} page />
          ) : (
            <p class="muted">It shows here as you write.</p>
          )}
        </div>
      </div>
      <footer>
        <span class="muted small">Saving keeps a new version. The old one stays.</span>
        <span class="spacer" />
        <button type="button" class="button quiet" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" class="button primary" disabled={!ready}>
          Save
        </button>
      </footer>
    </form>
  );
}

const titleOf = (text: string): string =>
  (text.match(/^#+\s*(.+)$/m)?.[1] ?? text.trim().split("\n")[0] ?? "").slice(0, 80);

export function NewNote({ project, name }: { project: string; name: string }) {
  return (
    <>
      <header class="opened">
        <IconButton icon="back" label="Back" onClick={back} />
        <div class="opened-text">
          <h1>New note</h1>
          <p class="muted small clip">{name}</p>
        </div>
      </header>
      <Editor
        start=""
        onCancel={back}
        onSave={async (content) => {
          const saved = await attempt(
            ask.saveNote({
              project,
              artifact: null,
              title: titleOf(content),
              content,
              parent: null,
              branch: "main",
              agent: "you",
            }),
          );
          if (saved)
            go({
              open: [...place.open.slice(0, -1), { type: "document", project, id: saved.artifact }],
            });
          return Boolean(saved);
        }}
      />
    </>
  );
}

/**
 * The versions as a line, newest first. A branch has a lane of its own, which runs down to the
 * version it left from and bends into it.
 */
function History({
  view,
  shown,
  onPick,
}: {
  view: ArtifactView;
  shown: Version;
  onPick: (version: Version) => void;
}) {
  const names = [...new Set(view.versions.map((v) => v.branch))];
  const lane = (branch: string) => Math.min(names.indexOf(branch), 4);
  const rows = view.versions.toReversed();
  const lanes = names.map((name) => {
    const last = rows.findLastIndex((v) => v.branch === name);
    const parent = rows.findIndex((v) => v.id === rows[last]?.parent);
    return {
      at: lane(name),
      first: rows.findIndex((v) => v.branch === name),
      last: Math.max(last, parent),
      bends: parent > last ? lane(rows[parent]?.branch ?? name) : null,
    };
  });
  const same = (a: Version, b?: Version) => b !== undefined && dayOf(a.at) === dayOf(b.at);
  return (
    <aside class="history" aria-label="Versions">
      <h2>{plural(rows.length, "version")}</h2>
      {rows.map((v, i) => (
        <button
          type="button"
          key={v.id}
          class="version"
          aria-current={v.id === shown.id}
          style={{ "--lane": lane(v.branch), "--lanes": Math.min(names.length, 5) }}
          onClick={() => onPick(v)}
        >
          {lanes
            .filter((l) => i >= l.first && i <= l.last && l.first !== l.last)
            .map((l) => (
              <i
                key={l.at}
                class={`rail ${i === l.first ? "starts" : ""} ${i === l.last ? "ends" : ""} ${i === l.last && l.bends !== null ? "bends" : ""}`}
                style={{ "--at": l.at, "--to": i === l.last ? (l.bends ?? l.at) : l.at }}
              />
            ))}
          <i class="version-stop" />
          <span class="version-text">
            <span>{same(v, rows[i - 1]) ? clock(v.at) : when(v.at)}</span>
            <span class="muted small clip">
              {[
                v.branch !== "main" && rows[i - 1]?.branch !== v.branch ? v.branch : "",
                who(v.agent),
                lines(v),
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
        </button>
      ))}
    </aside>
  );
}

export function Document({
  project,
  id,
  version,
  name,
}: {
  project: string;
  id: string;
  version?: string;
  name: string;
}) {
  const view = useAnswer(() => ask.artifact(project, id), `document ${project} ${id}`);
  const [picked, setPicked] = useState<string | null>(version ?? null);
  const [changes, setChanges] = useState(false);
  const [editing, setEditing] = useState(false);
  const shown = view?.versions.find((v) => v.id === picked) ?? view?.versions.at(-1);
  const content = useAnswer(
    () => (shown ? ask.version(shown.id) : Promise.resolve(null)),
    `version ${shown?.id}`,
    false,
  );
  const prose = view?.artifact.kind !== "file" || /\.mdx?$/i.test(view.artifact.title);
  const body = useMemo(() => {
    if (!content || !shown) return null;
    if (changes || (!content.content && content.diff))
      return content.diff ? (
        <Diff text={content.diff} />
      ) : (
        <p class="muted">This is the first version, so there is nothing to compare it with.</p>
      );
    if (!content.content)
      return (
        <p class="muted">
          The contents of this version weren't kept, because it was too large or held a secret.
        </p>
      );
    return prose ? (
      <Markdown text={content.content} page />
    ) : (
      <pre class="code">{content.content}</pre>
    );
  }, [content, changes, prose, shown]);

  if (!view || !shown) return null;
  const { artifact, versions, file } = view;
  const newest = versions.at(-1);
  const latest = shown.id === newest?.id;
  const note = artifact.kind !== "file";
  const tip = versions.findLast((v) => v.branch === shown.branch)?.id === shown.id;

  const save = async (text: string, parent: Version, branch: string) => {
    const saved = await attempt(
      ask.saveNote({
        project,
        artifact: id,
        title: titleOf(text),
        content: text,
        parent: parent.id,
        branch,
        agent: "you",
      }),
    );
    if (!saved) return false;
    setEditing(false);
    setChanges(false);
    setPicked(saved.version);
    return true;
  };
  const download = async (kind: "pdf" | "doc") => {
    // a note is Markdown, whatever its title ends in
    const title = note ? `${artifact.title}.md` : artifact.title;
    // what paper() refuses is said the same way as what the editor refuses
    const work = async () =>
      ask.saveDocument(kind, title, paper(kind, title, content?.content ?? ""));
    await attempt(work(), (saved) => (saved ? "Saved" : null));
  };
  // carrying on from an old version starts a branch, so neither line is lost
  const branch = tip ? shown.branch : `branch ${new Set(versions.map((v) => v.branch)).size + 1}`;

  return (
    <>
      <header class="opened">
        <IconButton icon="back" label="Back" onClick={back} />
        <div class="opened-text">
          <h1 class="clip">{artifact.title}</h1>
          <p class="muted small clip">
            {[name, artifact.path !== artifact.title && artifact.path].filter(Boolean).join(" · ")}
          </p>
        </div>
        {!editing && (
          <>
            {note && (
              <button
                type="button"
                class={`button ${latest ? "primary" : ""}`}
                disabled={!content}
                onClick={() => setEditing(true)}
              >
                {tip ? "Edit" : "Branch from here"}
              </button>
            )}
            {note && !latest && content && newest && (
              <button
                type="button"
                class="button primary"
                onClick={() => save(content.content, newest, newest.branch)}
              >
                Bring back
              </button>
            )}
            {file && !latest && content?.content && (
              <button
                type="button"
                class="button primary"
                onClick={() =>
                  attempt(ask.restoreFile(shown.id), (done) => (done ? "Put back" : null))
                }
              >
                Put back
              </button>
            )}
            {content?.content && (
              <Menu
                label="Download"
                align="end"
                trigger="Download"
                class="button"
                entries={[
                  { label: "PDF", run: () => download("pdf") },
                  { label: "Word", run: () => download("doc") },
                ]}
              />
            )}
            <Menu
              label="Document options"
              align="end"
              entries={[
                file ? { label: "Open the file", run: () => attempt(ask.openFile(file)) } : null,
                file && content?.content
                  ? {
                      label: "Compare with the file now",
                      run: () => attempt(ask.compareFile(shown.id)),
                    }
                  : null,
                content?.content
                  ? { label: "Copy this version", run: () => copy(content.content) }
                  : null,
                {
                  label: "Copy for another agent",
                  run: () =>
                    attempt(ask.copyContext(shown.id), () => "Copied. Paste it to any agent."),
                },
              ]}
            />
          </>
        )}
      </header>
      {editing && content ? (
        <Editor
          start={content.content}
          onCancel={() => setEditing(false)}
          onSave={(text) => save(text, shown, branch)}
        />
      ) : (
        <div class="document">
          <div class="scroller">
            <div class="document-body">
              <div class="document-head">
                <fieldset class="segments" aria-label="How to show it">
                  <button type="button" aria-pressed={!changes} onClick={() => setChanges(false)}>
                    Contents
                  </button>
                  <button type="button" aria-pressed={changes} onClick={() => setChanges(true)}>
                    Changes
                  </button>
                </fieldset>
                {shown.session && (
                  <button
                    type="button"
                    class="text-button small clip"
                    onClick={() =>
                      show({ type: "session", id: shown.session as string, event: shown.id })
                    }
                  >
                    <Icon name="bubble" size={13} /> {shown.sessionTitle || "Where it changed"}
                  </button>
                )}
                {versions.length === 1 && (
                  <span class="muted small clip">
                    {when(shown.at)} · {who(shown.agent)}
                  </span>
                )}
              </div>
              {body}
            </div>
          </div>
          {versions.length > 1 && (
            <History view={view} shown={shown} onPick={(v) => setPicked(v.id)} />
          )}
        </div>
      )}
    </>
  );
}

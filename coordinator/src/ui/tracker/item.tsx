import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { type Item, isFinished, type Moment, type State, type Trail } from "../../tracker/types";
import { ask, attempt, copy } from "../artifacts/api";
import { who } from "../artifacts/words";
import { age, moment } from "../format";
import { Icon, IconButton, type IconName } from "../icons";
import { Markdown } from "../markdown";
import { Menu } from "../menu";
import { outside } from "../outside";
import {
  Bar,
  Label,
  PRIORITY_NAMES,
  PriorityMark,
  STATE_NAMES,
  StateMark,
  TYPE_NAMES,
  TypeMark,
  Who,
} from "./bits";
import { QuickAdd } from "./board";
import { beside, choose, itemOptions, pick } from "./picker";
import { act, put, type Shown, set, state } from "./store";

/** everything about one item, beside the rest */
export function Detail({ item, shown }: { item: Item; shown: Shown }) {
  const parts = shown.parts.get(item.id) ?? [];
  const parent = item.parent ? shown.byId.get(item.parent) : undefined;
  const project = shown.work.project;
  const work = (how: "do" | "split") => void attempt(ask.startWork(project, item.id, how));
  const panel = useRef<HTMLElement>(null);
  const remove = () => {
    put({ open: null });
    void set([item], { removed: true }, `${item.key} is removed. Ctrl+Z brings it back.`);
  };
  return (
    <aside ref={panel} class="detail" aria-label={item.key}>
      <header>
        {parent && (
          <button
            type="button"
            class="text-button key"
            onClick={() => put({ open: parent.id })}
            title={parent.title}
          >
            {parent.key}
          </button>
        )}
        {parent && <span class="muted">/</span>}
        <button type="button" class="text-button key" title="Copy" onClick={() => copy(item.key)}>
          {item.key}
        </button>
        <span class="spacer" />
        {!isFinished(item.state) && (
          <button type="button" class="button" onClick={() => work("do")}>
            Give it to Claude
          </button>
        )}
        <Menu
          label="More"
          align="end"
          entries={[
            { label: "Let Claude split it up", run: () => work("split") },
            { label: "Copy a branch name", run: () => copy(branchName(item)) },
            { label: "Remove", danger: true, run: remove },
          ]}
        />
        <button
          type="button"
          class="icon-button"
          aria-label="Close"
          title="Close (Esc)"
          onClick={() => put({ open: null })}
        >
          <Icon name="close" />
        </button>
      </header>
      <div class="detail-body">
        <Title key={`t${item.id}`} item={item} />
        {item.gate && item.state === "review" && <Approval item={item} />}
        <Body key={`b${item.id}`} item={item} />
        <Fields item={item} shown={shown} />
        {(parts.length > 0 || item.type === "epic") && (
          <Section
            title="Parts"
            about={
              <>
                <Bar
                  done={parts.filter((i) => isFinished(i.state)).length}
                  total={parts.length}
                  label="Parts done"
                />
                <span class="muted small share">
                  {parts.filter((i) => isFinished(i.state)).length} of {parts.length}
                </span>
              </>
            }
          >
            {parts.map((i) => (
              <Line key={i.id} item={i} />
            ))}
            <QuickAdd fields={{ parent: item.id, state: "todo", cycle: item.cycle }} />
          </Section>
        )}
        {parts.length === 0 && item.type !== "epic" && (
          <QuickAdd
            label="Add a part"
            fields={{ parent: item.id, state: "todo", cycle: item.cycle }}
          />
        )}
        <Ties item={item} shown={shown} />
        <Links item={item} />
        <History item={item} shown={shown} />
      </div>
    </aside>
  );
}

const branchName = (item: Item): string =>
  `${item.key.toLowerCase()}-${item.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40)
    .replace(/-$/, "")}`;

function Section({
  title,
  about,
  children,
}: {
  title: string;
  about?: ComponentChildren;
  children: ComponentChildren;
}) {
  return (
    <section class="detail-section">
      <h3>
        {title}
        {about}
      </h3>
      {children}
    </section>
  );
}

function Title({ item }: { item: Item }) {
  const save = (field: HTMLTextAreaElement) => {
    const title = field.value.replace(/\s+/g, " ").trim();
    if (title && title !== item.title) void set([item], { title });
    else field.value = item.title;
  };
  return (
    <textarea
      class="detail-title"
      rows={1}
      maxLength={300}
      aria-label="Title"
      value={item.title}
      onBlur={(event) => save(event.currentTarget)}
      onKeyDown={(event) => {
        if (event.key === "Escape") event.currentTarget.value = item.title;
        if (event.key !== "Enter" && event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.blur();
      }}
    />
  );
}

function Body({ item }: { item: Item }) {
  const [editing, setEditing] = useState(false);
  const cancelled = useRef(false);
  if (!editing && !item.body)
    return (
      <button type="button" class="detail-text unwritten" onClick={() => setEditing(true)}>
        Add a description
      </button>
    );
  if (!editing)
    return (
      <div
        class="detail-text"
        onClick={(event) => {
          // a link in it is for following, and marked text for copying
          if ((event.target as HTMLElement).closest("a") || getSelection()?.toString()) return;
          setEditing(true);
        }}
      >
        <Markdown text={item.body} page />
        <IconButton
          icon="edit"
          size={14}
          label="Edit the description"
          onClick={() => setEditing(true)}
        />
      </div>
    );
  return (
    <textarea
      class="detail-edit"
      ref={(field) => {
        if (!field || field.dataset.met) return;
        field.dataset.met = "yes";
        field.focus();
        field.setSelectionRange(field.value.length, field.value.length);
      }}
      aria-label="Description"
      placeholder="What it is, and how to tell that it is done. Markdown works."
      defaultValue={item.body}
      onBlur={(event) => {
        const body = event.currentTarget.value;
        if (!cancelled.current && body !== item.body) void set([item], { body });
        cancelled.current = false;
        setEditing(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") cancelled.current = true;
        if (event.key !== "Escape" && !(event.key === "Enter" && (event.ctrlKey || event.metaKey)))
          return;
        event.stopPropagation();
        event.currentTarget.blur();
      }}
    />
  );
}

/** an agent stops here, and only the owner goes on */
function Approval({ item }: { item: Item }) {
  const [reason, setReason] = useState<string | null>(null);
  const sendBack = () =>
    void act(
      [
        ...(reason?.trim()
          ? [{ on: "comment" as const, set: { item: item.id, text: reason } }]
          : []),
        { on: "item", target: item.id, set: { state: "doing" } },
      ],
      `${item.key} is back in progress`,
    );
  return (
    <div class="approval">
      <p>
        <strong>Ready for you to check.</strong> It counts as done once you approve it.
      </p>
      {reason !== null && (
        <textarea
          rows={2}
          ref={(field) => field?.focus()}
          aria-label="What still has to change"
          placeholder="What still has to change?"
          value={reason}
          onInput={(event) => setReason(event.currentTarget.value)}
        />
      )}
      <span>
        <button
          type="button"
          class="button"
          onClick={() => (reason === null ? setReason("") : sendBack())}
        >
          Send back
        </button>
        <button
          type="button"
          class="button primary"
          onClick={() => void set([item], { state: "done" }, `${item.key} is approved`)}
        >
          Approve
        </button>
      </span>
    </div>
  );
}

function Fields({ item, shown }: { item: Item; shown: Shown }) {
  const cycle = item.cycle ? shown.cycles.get(item.cycle) : undefined;
  const field = (name: string, value: ComponentChildren, open: (from: DOMRect) => void) => (
    <>
      <dt>{name}</dt>
      <dd>
        <button type="button" onClick={(event) => open(beside(event))}>
          <span class="unseen">{name}: </span>
          {value}
        </button>
      </dd>
    </>
  );
  const none = <span class="muted">None</span>;
  const date = (name: string, key: "start" | "due") => (
    <>
      <dt>{name}</dt>
      <dd>
        <input
          type="date"
          class={item[key] ? "" : "unset"}
          aria-label={name}
          value={item[key] ?? ""}
          min={key === "due" ? (item.start ?? undefined) : undefined}
          onChange={(event) => void set([item], { [key]: event.currentTarget.value || null })}
        />
      </dd>
    </>
  );
  return (
    <dl class="fields">
      {field(
        "State",
        <>
          <StateMark state={item.state} /> {STATE_NAMES[item.state]}
        </>,
        (from) => choose(item, "state", from),
      )}
      {field(
        "Priority",
        item.priority === "none" ? (
          none
        ) : (
          <>
            <PriorityMark priority={item.priority} /> {PRIORITY_NAMES[item.priority]}
          </>
        ),
        (from) => choose(item, "priority", from),
      )}
      {field(
        "Assignee",
        item.assignee ? (
          <>
            <Who name={item.assignee} /> {who(item.assignee)}
          </>
        ) : (
          none
        ),
        (from) => choose(item, "assignee", from),
      )}
      {field(
        "Labels",
        item.labels.length ? item.labels.map((l) => <Label key={l} name={l} />) : none,
        (from) => choose(item, "labels", from),
      )}
      {field(
        "Cycle",
        cycle ? (
          <>
            <Icon name="cycle" /> <span class="clip">{cycle.name}</span>
          </>
        ) : (
          none
        ),
        (from) => choose(item, "cycle", from),
      )}
      {field(
        "Type",
        <>
          <TypeMark type={item.type} /> {TYPE_NAMES[item.type]}
        </>,
        (from) => choose(item, "type", from),
      )}
      {date("Start", "start")}
      {date("Due", "due")}
      <dt>Estimate</dt>
      <dd>
        <input
          type="number"
          min={0}
          max={1000}
          step="any"
          placeholder="None"
          aria-label="Estimate"
          value={item.estimate ?? ""}
          onChange={(event) => {
            const { value } = event.currentTarget;
            void set([item], { estimate: value === "" ? null : Number(value) });
          }}
        />
      </dd>
      <dt>Approval</dt>
      <dd>
        <button
          type="button"
          role="switch"
          aria-checked={item.gate}
          title="Agents take it as far as review, and you finish it"
          onClick={() => void set([item], { gate: !item.gate })}
        >
          {item.gate ? "Only you finish it" : <span class="muted">Not needed</span>}
        </button>
      </dd>
    </dl>
  );
}

function Line({ item, onRemove }: { item: Item; onRemove?: () => void }) {
  return (
    <div class="line">
      <button
        type="button"
        class="icon-button"
        aria-label={`${STATE_NAMES[item.state]}. Change`}
        onClick={(event) => choose(item, "state", beside(event))}
      >
        <StateMark state={item.state} />
      </button>
      <button type="button" class="line-open" onClick={() => put({ open: item.id })}>
        <span class={`clip ${isFinished(item.state) ? "muted" : ""}`}>{item.title}</span>
        <span class="key">{item.key}</span>
      </button>
      {onRemove && (
        <button type="button" class="icon-button line-end" aria-label="Untie" onClick={onRemove}>
          <Icon name="close" size={14} />
        </button>
      )}
    </div>
  );
}

/** what it waits for, what waits for it, and what it has to do with */
function Ties({ item, shown }: { item: Item; shown: Shown }) {
  const all = shown.work.items;
  const others = all.filter((i) => i.id !== item.id);
  const at = (ids: string[]) => ids.flatMap((id) => shown.byId.get(id) ?? []);
  const holds = all.filter((i) => i.blockedBy.includes(item.id));
  const linked = [
    ...new Set([
      ...item.related,
      ...all.filter((i) => i.related.includes(item.id)).map((i) => i.id),
    ]),
  ];
  const tie = (field: "blockedBy" | "related", title: string, from: DOMRect) => {
    let ids = item[field];
    pick({
      title,
      many: true,
      from,
      options: itemOptions(others, ids),
      choose: (id, on) => {
        ids = on ? [...ids, id] : ids.filter((i) => i !== id);
        void set([item], { [field]: ids });
      },
    });
  };
  const list = (title: string, items: Item[], remove?: (i: Item) => void) =>
    items.length > 0 && (
      <Section title={title}>
        {items.map((i) => (
          <Line key={i.id} item={i} onRemove={remove && (() => remove(i))} />
        ))}
      </Section>
    );
  const without = (field: "blockedBy" | "related") => (i: Item) =>
    void set([item], { [field]: item[field].filter((id) => id !== i.id) });
  return (
    <>
      {list("Waits for", at(item.blockedBy), without("blockedBy"))}
      {list("Holds up", holds)}
      {list("Related", at(linked), (i) =>
        item.related.includes(i.id)
          ? without("related")(i)
          : void set([i], { related: i.related.filter((id) => id !== item.id) }),
      )}
      <div class="tie-row">
        <button
          type="button"
          class="quick-add"
          onClick={(e) =>
            pick({
              title: "Part of",
              from: beside(e),
              options: [
                { id: "", label: "Nothing", on: !item.parent },
                ...itemOptions(others, item.parent ? [item.parent] : []),
              ],
              choose: (id) => void set([item], { parent: id || null }),
            })
          }
        >
          Part of…
        </button>
        <button
          type="button"
          class="quick-add"
          onClick={(e) => tie("blockedBy", "Waits for", beside(e))}
        >
          Waits for…
        </button>
        <button
          type="button"
          class="quick-add"
          onClick={(e) => tie("related", "Related to", beside(e))}
        >
          Related to…
        </button>
      </div>
    </>
  );
}

function Links({ item }: { item: Item }) {
  const [adding, setAdding] = useState(false);
  const web = (to: string) => /^https?:/i.test(to);
  return (
    <Section
      title="Links"
      about={
        <button
          type="button"
          class="icon-button"
          aria-label="Add a link"
          title="Add a link"
          onClick={() => setAdding(true)}
        >
          <Icon name="plus" size={14} />
        </button>
      }
    >
      {item.links.map((link, n) => (
        <div class="line" key={`${link.to} ${n}`}>
          <button
            type="button"
            class="line-open"
            title={link.to}
            onClick={() =>
              web(link.to)
                ? outside.openUrl(link.to)
                : void attempt(ask.openLinked(state.work?.project ?? "", link.to))
            }
          >
            <Icon name={web(link.to) ? "link" : "file"} size={14} />
            <span class="clip">{link.title || link.to}</span>
          </button>
          <button
            type="button"
            class="icon-button line-end"
            aria-label={`Remove ${link.title || link.to}`}
            onClick={() => void set([item], { links: item.links.filter((_, i) => i !== n) })}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
      {adding && (
        <input
          class="quick-field"
          ref={(field) => field?.focus()}
          placeholder="https://… or src/file.ts"
          aria-label="Web address or file"
          onBlur={() => setAdding(false)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              setAdding(false);
            }
            const to = event.currentTarget.value.trim();
            if (event.key !== "Enter" || !to) return;
            setAdding(false);
            void set([item], { links: [...item.links, { title: "", to }] });
          }}
        />
      )}
    </Section>
  );
}

const MENTION: Record<string, IconName> = { session: "bubble", commit: "commit", document: "note" };

function History({ item, shown }: { item: Item; shown: Shown }) {
  const [trail, setTrail] = useState<Trail | null>(null);
  const [all, setAll] = useState(false);
  const { project } = shown.work;
  useEffect(() => {
    let current = true;
    void attempt(ask.trail(project, item.id)).then((t) => current && t && setTrail(t));
    return () => {
      current = false;
    };
  }, [project, item.id, item.updated]);
  if (!trail) return null;
  const told = trail.moments.filter(
    (m) => m.text !== undefined || !m.fields?.length || line(m, shown),
  );
  const moments = all ? told : told.slice(-12);
  return (
    <>
      {trail.mentions.length > 0 && (
        <Section title="Comes up in">
          {trail.mentions.map((m) => (
            <div class="line" key={m.id}>
              <button
                type="button"
                class="line-open"
                onClick={() =>
                  m.kind === "commit"
                    ? copy(m.id)
                    : void attempt(ask.openIn("artifacts", `${m.kind}:${m.id}`))
                }
                title={m.kind === "commit" ? "Copy the commit's hash" : "Open in Artifacts"}
              >
                <Icon name={MENTION[m.kind] ?? "note"} size={14} />
                <span class="clip">{m.title}</span>
                <time class="muted small">{age(m.at)}</time>
              </button>
            </div>
          ))}
        </Section>
      )}
      <Section title="Activity">
        {moments.length < told.length && (
          <button type="button" class="text-button more" onClick={() => setAll(true)}>
            Show {told.length - moments.length} earlier
          </button>
        )}
        <ol class="moments">
          {moments.map((m) =>
            m.text === undefined ? (
              <li key={m.id}>
                <span>
                  <strong>{by(m.by)}</strong> {m.fields?.length ? line(m, shown) : "made this"}
                </span>
                <time title={moment(m.at)}>{age(m.at)}</time>
              </li>
            ) : (
              <li key={m.id} class="said">
                <span class="said-by">
                  <strong>{by(m.by)}</strong>
                  <time title={moment(m.at)}>{age(m.at)}</time>
                  <Menu
                    label="Comment options"
                    align="end"
                    entries={[
                      { label: "Copy", run: () => copy(m.text ?? "") },
                      {
                        label: "Remove",
                        danger: true,
                        run: () =>
                          void act(
                            [{ on: "comment", target: m.id, set: { removed: true } }],
                            "Comment removed",
                          ).then(() => ask.trail(project, item.id).then(setTrail)),
                      },
                    ]}
                  />
                </span>
                <Markdown text={m.text} />
              </li>
            ),
          )}
        </ol>
        <CommentBox key={item.id} item={item} />
      </Section>
    </>
  );
}

function CommentBox({ item }: { item: Item }) {
  const [text, setText] = useState("");
  const send = () => {
    if (!text.trim()) return;
    void act([{ on: "comment", set: { item: item.id, text } }]);
    setText("");
  };
  return (
    <div class="comment-box">
      <textarea
        rows={1}
        placeholder="Comment"
        aria-label="Comment"
        value={text}
        onInput={(event) => setText(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
          event.preventDefault();
          send();
        }}
      />
      <button
        type="button"
        class="icon-button"
        aria-label="Send"
        title="Send (Ctrl+Enter)"
        disabled={!text.trim()}
        onClick={send}
      >
        <Icon name="send" />
      </button>
    </div>
  );
}

const by = (name: string): string =>
  name === "rule" ? "The tracker" : name === "git" ? "A commit" : who(name) || "Someone";

/** what a change did, as the end of a sentence; empty when it isn't worth one */
function line({ fields }: Moment, shown: Shown): string {
  const title = (id: unknown) => shown.byId.get(String(id))?.key ?? "something removed";
  const said = (fields ?? []).flatMap(({ name, from, to }): string[] => {
    switch (name) {
      case "state":
        return [`moved it to ${STATE_NAMES[to as State].toLowerCase()}`];
      case "title":
        return ["changed the title"];
      case "body":
        return ["wrote the description"];
      case "priority":
        return [`set priority to ${PRIORITY_NAMES[to as "none"].toLowerCase()}`];
      case "type":
        return [`made it ${to === "epic" || to === "idea" ? "an" : "a"} ${to}`];
      case "assignee":
        return [to ? `gave it to ${who(String(to))}` : "took it off everyone"];
      case "gate":
        return [to ? "asked for approval" : "lifted the approval"];
      case "parent":
        return [to ? `made it part of ${title(to)}` : "took it out of its parent"];
      case "cycle":
        return [
          to
            ? `moved it to ${shown.cycles.get(String(to))?.name ?? "a cycle"}`
            : "took it out of its cycle",
        ];
      case "start":
      case "due":
        return [to ? `set the ${name} date to ${to}` : `cleared the ${name} date`];
      case "estimate":
        return [to === null ? "cleared the estimate" : `estimated ${to}`];
      case "removed":
        return [to ? "removed it" : "brought it back"];
      default: {
        const [before, after] = [from, to].map((v) => (Array.isArray(v) ? v : []));
        if (name === "links") return ["changed the links"];
        const names = (list: unknown[]) =>
          list.map((v) => (name === "labels" ? String(v) : title(v))).join(", ");
        const added = after?.filter((v) => !before?.includes(v)) ?? [];
        const gone = before?.filter((v) => !after?.includes(v)) ?? [];
        const what = name === "labels" ? "label" : name === "blockedBy" ? "wait for" : "tie to";
        return [
          ...(added.length ? [`added the ${what} ${names(added)}`] : []),
          ...(gone.length ? [`removed the ${what} ${names(gone)}`] : []),
        ];
      }
    }
  });
  return said.join(", ");
}

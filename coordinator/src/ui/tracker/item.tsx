import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import {
  type Item,
  isFinished,
  type Mention,
  type Moment,
  type State,
  type Trail,
} from "../../tracker/types";
import { ask, attempt, copy } from "../artifacts/api";
import { who } from "../artifacts/words";
import { age, moment } from "../format";
import { Icon, IconButton, type IconName } from "../icons";
import { Markdown } from "../markdown";
import { Menu } from "../menu";
import { outside } from "../outside";
import {
  Bar,
  dayName,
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
import { Day, rest, Settled, useFocus, words } from "./fields";
import { closeItem, remove } from "./keys";
import { beside, choose, itemOptions, pick, toggled } from "./picker";
import { act, current, put, type Shown, set, state } from "./store";

/** everything about one item, beside the rest */
export function Detail({ item, shown }: { item: Item; shown: Shown }) {
  const parts = shown.parts.get(item.id) ?? [];
  const parent = item.parent ? shown.byId.get(item.parent) : undefined;
  const project = shown.work.project;
  const work = (how: "do" | "split") => void attempt(ask.startWork(project, item.id, how));
  return (
    <aside class="detail" aria-label={`${item.key}, ${item.title}`} tabIndex={-1}>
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
            { label: "Remove", danger: true, run: () => remove(item) },
          ]}
        />
        <button
          type="button"
          class="icon-button"
          aria-label="Close"
          title="Close (Esc)"
          onClick={closeItem}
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
          </Section>
        )}
        <QuickAdd
          label="Add a part"
          fields={{ parent: item.id, state: "todo", cycle: item.cycle }}
        />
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
  const field = useRef<HTMLTextAreaElement>(null);
  const opened = useRef(item.title);
  // someone else's change shows, but never over words being typed
  useEffect(() => {
    if (field.current && field.current !== document.activeElement) field.current.value = item.title;
  }, [item.title]);
  const save = (field: HTMLTextAreaElement) => {
    const title = field.value.replace(/\s+/g, " ").trim();
    const theirs = current(item.id)?.title ?? item.title;
    if (!title || title === opened.current) field.value = theirs;
    else if (title !== theirs)
      void set(
        [item],
        { title },
        theirs === opened.current
          ? undefined
          : `Someone else had just called it “${theirs}”. Ctrl+Z brings that back.`,
      );
  };
  return (
    <textarea
      class="detail-title"
      dir="auto"
      rows={1}
      maxLength={300}
      aria-label="Title"
      defaultValue={item.title}
      ref={field}
      onFocus={(event) => {
        opened.current = event.currentTarget.value;
      }}
      onBlur={(event) => save(event.currentTarget)}
      onKeyDown={(event) => {
        if (event.isComposing) return;
        if (event.key === "Escape") event.currentTarget.value = opened.current;
        if (event.key !== "Enter" && event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        rest(event.currentTarget);
      }}
    />
  );
}

function Body({ item }: { item: Item }) {
  /** what it said when the writing began */
  const [opened, setOpened] = useState<string | null>(null);
  const edit = () => setOpened(item.body);
  if (opened !== null) return <Editor item={item} opened={opened} onDone={() => setOpened(null)} />;
  if (!item.body)
    return (
      <button type="button" class="detail-text unwritten" onClick={edit}>
        Add a description
      </button>
    );
  return (
    <div
      class="detail-text"
      onClick={(event) => {
        // a link in it is for following, and marked text for copying
        if ((event.target as HTMLElement).closest("a") || getSelection()?.toString()) return;
        edit();
      }}
    >
      <Markdown text={item.body} page />
      <IconButton icon="edit" size={14} label="Edit the description" onClick={edit} />
    </div>
  );
}

function Editor({ item, opened, onDone }: { item: Item; opened: string; onDone: () => void }) {
  const field = useFocus<HTMLTextAreaElement>();
  const save = (body: string) => {
    const theirs = current(item.id)?.body ?? opened;
    if (body !== opened && theirs === opened) void set([item], { body });
    // neither of two people's words is worth less than the other's
    else if (body !== opened && theirs !== body)
      void set(
        [item],
        { body: `${body}\n\n---\n\n${theirs}` },
        "Someone else changed this while you wrote, so both texts are kept.",
      );
    onDone();
  };
  return (
    <textarea
      class="detail-edit"
      dir="auto"
      ref={field}
      aria-label="Description"
      placeholder="What it is, and how to tell that it is done. Markdown works."
      defaultValue={opened}
      onFocus={(event) => event.currentTarget.setSelectionRange(opened.length, opened.length)}
      onBlur={(event) => save(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.isComposing) return;
        if (event.key !== "Escape" && !(event.key === "Enter" && (event.ctrlKey || event.metaKey)))
          return;
        event.stopPropagation();
        rest(event.currentTarget);
      }}
    />
  );
}

/** an agent stops here, and only the owner goes on */
function Approval({ item }: { item: Item }) {
  const [reason, setReason] = useState<string | null>(null);
  const field = useFocus<HTMLTextAreaElement>(reason !== null);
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
          ref={field}
          dir="auto"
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

const Unset = ({ icon }: { icon: IconName }) => (
  <>
    <Icon name={icon} /> <span class="muted">None</span>
  </>
);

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
  const date = (name: string, key: "start" | "due") => (
    <>
      <dt>{name}</dt>
      <dd>
        <Day
          name={name}
          value={item[key] ?? ""}
          onSettle={(day) => void set([item], { [key]: day || null })}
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
        <>
          <PriorityMark priority={item.priority} />
          <span class={item.priority === "none" ? "muted" : ""}>
            {item.priority === "none" ? "None" : PRIORITY_NAMES[item.priority]}
          </span>
        </>,
        (from) => choose(item, "priority", from),
      )}
      {field(
        "Assignee",
        item.assignee ? (
          <>
            <Who name={item.assignee} beside /> {who(item.assignee)}
          </>
        ) : (
          <Unset icon="person" />
        ),
        (from) => choose(item, "assignee", from),
      )}
      {field(
        "Labels",
        item.labels.length ? (
          item.labels.map((l) => <Label key={l} name={l} />)
        ) : (
          <Unset icon="tag" />
        ),
        (from) => choose(item, "labels", from),
      )}
      {field(
        "Cycle",
        cycle ? (
          <>
            <Icon name="cycle" /> <span class="clip">{cycle.name}</span>
          </>
        ) : (
          <Unset icon="cycle" />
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
      <dd class="with-icon">
        <Icon name="gauge" />
        <Settled
          type="number"
          min={0}
          max={1000}
          step="any"
          placeholder="None"
          aria-label="Estimate"
          value={String(item.estimate ?? "")}
          onSettle={(n) => void set([item], { estimate: n === "" ? null : Number(n) })}
        />
      </dd>
      <dt>Approval</dt>
      <dd>
        <button
          type="button"
          role="switch"
          aria-checked={item.gate}
          aria-label="Only you finish it"
          title="Agents take it as far as review, and you finish it"
          onClick={() => void set([item], { gate: !item.gate })}
        >
          <Icon name="lock" />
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
    pick({
      about: item.id,
      title,
      many: true,
      from,
      options: itemOptions(others, item[field]),
      choose: (id, on) => {
        const now = current(item.id);
        if (now) void set([now], { [field]: toggled(id, on)(now[field]) });
      },
    });
  };
  const list = (title: string, items: Item[], untie?: (i: Item) => void) =>
    items.length > 0 && (
      <Section title={title}>
        {items.map((i) => (
          <Line key={i.id} item={i} onRemove={untie && (() => untie(i))} />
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
              about: item.id,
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
  const field = useFocus<HTMLInputElement>(adding);
  const mine = `link ${item.id}`;
  const opener = useRef<HTMLButtonElement>(null);
  const done = () => {
    setAdding(false);
    opener.current?.focus();
  };
  const web = (to: string) => /^https?:/i.test(to);
  return (
    <Section
      title="Links"
      about={
        <button
          type="button"
          class="icon-button"
          ref={opener}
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
          ref={field}
          placeholder="https://… or src/file.ts"
          aria-label="Web address or file"
          defaultValue={words.get(mine)}
          onInput={(event) => words.set(mine, event.currentTarget.value)}
          onBlur={() => setAdding(false)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              done();
            }
            const to = event.currentTarget.value.trim();
            if (event.key !== "Enter" || !to) return;
            words.delete(mine);
            done();
            void set([item], { links: [...item.links, { title: "", to }] });
          }}
        />
      )}
    </Section>
  );
}

const MENTION: Record<Mention["kind"], IconName> = {
  session: "bubble",
  commit: "commit",
  document: "note",
};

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
                <Icon name={MENTION[m.kind]} size={14} />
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
                          ),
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
  const mine = `comment ${item.id}`;
  const [text, setText] = useState(words.get(mine) ?? "");
  const field = useRef<HTMLTextAreaElement>(null);
  const write = (next: string) => {
    words.set(mine, next);
    setText(next);
  };
  const send = async () => {
    if (!text.trim()) return;
    write("");
    field.current?.focus();
    const made = await act([{ on: "comment", set: { item: item.id, text } }]);
    if (!made.length && !words.get(mine)) write(text);
  };
  return (
    <div class="comment-box">
      <textarea
        ref={field}
        dir="auto"
        rows={1}
        placeholder="Comment"
        aria-label="Comment"
        value={text}
        onInput={(event) => write(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
          event.preventDefault();
          void send();
        }}
      />
      <button
        type="button"
        class="icon-button"
        aria-label="Send"
        title="Send (Ctrl+Enter)"
        disabled={!text.trim()}
        onClick={() => void send()}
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
        return [to ? `set the ${name} date to ${dayName(String(to))}` : `cleared the ${name} date`];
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

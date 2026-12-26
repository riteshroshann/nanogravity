import type { ComponentChildren } from "preact";
import { memo } from "preact/compat";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Item, ItemOf, Step, Thread, ToolEntry } from "../shared/types";
import { groupOf, MAIN } from "../shared/types";
import { baseName, elapsed, moment, plural } from "./format";
import { Icon, IconButton, WorkingMark } from "./icons";
import { LiveMarkdown, Markdown } from "./markdown";
import { arrive, calm, Swap, useArrive } from "./motion";
import { StatusMark } from "./status";
import { copy, findThread, openThread, post, state, update, useStore } from "./store";

const HOUR = 3_600_000;

interface DividerProps {
  children: ComponentChildren;
  fresh?: boolean;
  news: boolean;
}

function Divider({ children, fresh, news }: DividerProps) {
  const node = useRef<HTMLDivElement>(null);
  useArrive(node, news, { clipPath: "inset(0 50%)" });
  return (
    <div ref={node} class={`divider ${fresh ? "fresh" : ""}`}>
      <span class="wave" />
      <span>{children}</span>
      <span class="wave" />
    </div>
  );
}

function MessageTools({ item, channel }: { item: ItemOf<"user" | "assistant">; channel: string }) {
  return (
    <div class="message-tools">
      <span>{moment(item.at)}</span>
      <IconButton
        icon="reply"
        label="Reply to this"
        size={14}
        onClick={() =>
          update({ quotes: { ...state.quotes, [channel]: item.text.trim().slice(0, 400) } })
        }
      />
      <IconButton icon="copy" label="Copy message" size={14} onClick={() => copy(item.text)} />
    </div>
  );
}

function UserMessage({ item, channel }: { item: ItemOf<"user">; channel: string }) {
  return (
    <div class="user-message">
      <div class="bubble">
        {item.quote && <blockquote>{item.quote}</blockquote>}
        <p>{item.text}</p>
        {item.files.map((file) => (
          <button
            type="button"
            class="file-link"
            key={file}
            title={file}
            onClick={() => post({ type: "openFile", path: file })}
          >
            <Icon name="file" size={14} />
            <span class="clip">{baseName(file)}</span>
          </button>
        ))}
      </div>
      <MessageTools item={item} channel={channel} />
    </div>
  );
}

function Brief({ text }: { text: string }) {
  return (
    <details class="brief">
      <summary>
        <Icon name="forward" size={12} />
        Brief from the coordinator
      </summary>
      <Markdown text={text} />
    </details>
  );
}

interface AssistantProps {
  item: ItemOf<"assistant">;
  channel: string;
  news: boolean;
}

function AssistantMessage({ item, channel, news }: AssistantProps) {
  const [live, setLive] = useState(news || item.streaming);
  const start = useRef(news ? 0 : item.text.length);
  const chips = useRef<HTMLDivElement>(null);
  useArrive(chips, news);
  const about = (item.about ?? []).map(findThread).filter((t) => t !== undefined);
  return (
    <div class="assistant-message">
      {about.length > 0 && (
        <div class="about" ref={chips}>
          {about.map((thread) => (
            <button
              type="button"
              class="about-thread"
              key={thread.id}
              onClick={() => openThread(thread.id)}
            >
              <span class="clip">{thread.title}</span>
            </button>
          ))}
          <span class="about-count">
            <Icon name="bubble" size={14} />
            {plural(about.length, "thread")}
          </span>
        </div>
      )}
      {live ? (
        <LiveMarkdown
          text={item.text}
          writing={item.streaming}
          start={start.current}
          onDone={() => setLive(false)}
        />
      ) : (
        <Markdown text={item.text} />
      )}
      {!live && <MessageTools item={item} channel={channel} />}
    </div>
  );
}

function ToolRow({ entry }: { entry: ToolEntry }) {
  return (
    <details class={`tool ${entry.state}`}>
      <summary>
        <span class="clip">{entry.summary}</span>
        {entry.state === "error" && <span class="tool-state">Didn’t finish</span>}
      </summary>
      {entry.input && <pre>{entry.input}</pre>}
      {entry.output && <pre class="output">{entry.output}</pre>}
    </details>
  );
}

const Tools = memo(({ item }: { item: ItemOf<"tools"> }) => {
  const running = item.entries.findLast((e) => e.state === "running");
  const [only] = item.entries;
  if (item.entries.length === 1 && only)
    return (
      <div class={`tools ${running ? "running" : ""}`}>
        <ToolRow entry={only} />
      </div>
    );
  return (
    <details class={`tools ${running ? "running" : ""}`}>
      <summary>
        <Icon name="forward" size={12} />
        <Swap class="clip" id={running?.id ?? "done"}>
          {running?.summary ?? `${item.entries.length} steps`}
        </Swap>
      </summary>
      <div class="tool-list">
        {item.entries.map((entry) => (
          <ToolRow key={entry.id} entry={entry} />
        ))}
      </div>
    </details>
  );
});

/** the curve draws down from the message, then the thread lands at its end */
function ThreadChip({ thread, news, place }: { thread: Thread; news: boolean; place: number }) {
  const node = useRef<HTMLButtonElement>(null);
  const group = groupOf(thread);
  useLayoutEffect(() => {
    if (!news || !node.current) return;
    const delay = place * 70;
    node.current.animate([{ clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0)" }], {
      pseudoElement: "::before",
      duration: calm() ? 0 : 260,
      delay,
      easing: "cubic-bezier(0.77, 0, 0.175, 1)",
      fill: "backwards",
    });
    for (const part of node.current.children)
      arrive(part, { transform: "translateX(-6px)" }, delay + 150);
  }, []);
  return (
    <button type="button" class="thread-chip" ref={node} onClick={() => openThread(thread.id)}>
      <StatusMark thread={thread} />
      <span class="clip">{thread.title}</span>
      {group === "working" && thread.line && (
        <Swap class="chip-line clip live" id={thread.line}>
          {thread.line}
        </Swap>
      )}
      {group === "waiting" && <span class="chip-line attention">Waiting on you</span>}
    </button>
  );
}

function StartedThreads({ item, news }: { item: ItemOf<"started">; news: boolean }) {
  const drawn = useRef(false);
  useEffect(() => {
    drawn.current = true;
  }, []);
  const threads = item.threads.map(findThread).filter((t) => t !== undefined);
  if (!threads.length) return <p class="muted small">This thread was deleted.</p>;
  return (
    <div class="started">
      {threads.map((thread, i) => (
        <ThreadChip
          key={thread.id}
          thread={thread}
          news={news || drawn.current}
          place={drawn.current ? 0 : i}
        />
      ))}
    </div>
  );
}

function Suggested({ item }: { item: ItemOf<"suggested"> }) {
  const left = item.threads.filter((t) => !t.startedAs).length;
  return (
    <section class="card" aria-label="Suggested threads">
      <h3>Suggested threads</h3>
      {item.threads.map((suggestion, index) => (
        <div class="suggestion" key={suggestion.title}>
          <details>
            <summary>{suggestion.title}</summary>
            <Markdown text={suggestion.brief} />
          </details>
          {suggestion.startedAs ? (
            <button
              type="button"
              class="button quiet"
              onClick={() => suggestion.startedAs && openThread(suggestion.startedAs)}
            >
              Open
            </button>
          ) : (
            <button
              type="button"
              class="button"
              onClick={() => post({ type: "startSuggestion", item: item.id, index })}
            >
              Start
            </button>
          )}
        </div>
      ))}
      {left > 1 && (
        <div class="card-actions">
          <button
            type="button"
            class="button primary"
            onClick={() => post({ type: "startSuggestion", item: item.id, index: null })}
          >
            Start all {left}
          </button>
        </div>
      )}
    </section>
  );
}

const DECISIONS = {
  remembered: "Always allowed",
  denied: "Denied",
  expired: "No longer needed",
};

function Approval({ item, channel }: { item: ItemOf<"approval">; channel: string }) {
  const decide = (decision: "allow" | "remember" | "deny") =>
    post({ type: "approve", channel, item: item.id, decision });
  // the tool row above already shows that it ran
  if (item.decision === "allowed") return null;
  if (item.decision)
    return (
      <details class="tool settled">
        <summary>
          <span class="clip">{item.summary}</span>
          <span class="tool-state">{DECISIONS[item.decision]}</span>
        </summary>
        <pre>{item.detail}</pre>
      </details>
    );
  return (
    <section class="card attention-card" aria-label="Approval needed">
      <h3>{item.summary}</h3>
      <pre>{item.detail}</pre>
      {item.reason && <p class="muted small">{item.reason}</p>}
      <div class="card-actions">
        <button type="button" class="button quiet" onClick={() => decide("deny")}>
          Deny
        </button>
        {item.canRemember && (
          <button type="button" class="button" onClick={() => decide("remember")}>
            Always allow
          </button>
        )}
        <button type="button" class="button primary" onClick={() => decide("allow")}>
          Allow once
        </button>
      </div>
    </section>
  );
}

function QuestionCard({ item, channel }: { item: ItemOf<"question">; channel: string }) {
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string>>({});
  if (item.answers || item.expired)
    return (
      <div class="answered">
        {item.questions.map((q) => (
          <p key={q.question}>
            <span class="muted">{q.question}</span>
            <strong>{item.answers?.[q.question] ?? "Not answered"}</strong>
          </p>
        ))}
      </div>
    );
  const answerTo = (question: string): string =>
    [...(picked[question] ?? []), other[question]?.trim() ?? ""].filter(Boolean).join(", ");
  const complete = item.questions.every((q) => answerTo(q.question));
  return (
    <section class="card attention-card" aria-label="Question for you">
      {item.questions.map((q) => {
        const chosen = picked[q.question] ?? [];
        const toggle = (label: string) => {
          const next = q.multiSelect
            ? chosen.includes(label)
              ? chosen.filter((c) => c !== label)
              : [...chosen, label]
            : [label];
          setPicked({ ...picked, [q.question]: next });
          if (!q.multiSelect) setOther({ ...other, [q.question]: "" });
        };
        return (
          <fieldset key={q.question}>
            <legend>{q.question}</legend>
            {q.options.map((option) => (
              <button
                type="button"
                class="option"
                key={option.label}
                aria-pressed={chosen.includes(option.label)}
                onClick={() => toggle(option.label)}
              >
                <strong>{option.label}</strong>
                {option.description && <span class="muted">{option.description}</span>}
              </button>
            ))}
            <input
              type="text"
              placeholder="Or write your own answer"
              aria-label={`Your own answer to: ${q.question}`}
              value={other[q.question] ?? ""}
              onInput={(event) => {
                setOther({ ...other, [q.question]: event.currentTarget.value });
                if (!q.multiSelect) setPicked({ ...picked, [q.question]: [] });
              }}
            />
          </fieldset>
        );
      })}
      <div class="card-actions">
        <button
          type="button"
          class="button primary"
          disabled={!complete}
          onClick={() =>
            post({
              type: "answer",
              channel,
              item: item.id,
              answers: Object.fromEntries(
                item.questions.map((q) => [q.question, answerTo(q.question)]),
              ),
            })
          }
        >
          Answer
        </button>
      </div>
    </section>
  );
}

export function Checklist({ steps, live }: { steps: Step[]; live: boolean }) {
  const [all, setAll] = useState(false);
  if (!steps.length) return null;
  const shown = all ? steps : steps.slice(0, 5);
  const hidden = steps.length - 5;
  return (
    <section class={`checklist ${live ? "live" : ""}`} aria-label="Checklist">
      <ul>
        {shown.map((step) => (
          <li key={step.text} class={step.state}>
            <span class="step-mark">
              <Icon name="check" size={10} />
            </span>
            <span>
              <span class="step-text">{step.text}</span>
            </span>
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <button type="button" class="text-button" onClick={() => setAll(!all)}>
          {all ? "Show less" : `Show ${hidden} more`}
        </button>
      )}
    </section>
  );
}

function ItemView({ item, channel, news }: { item: Item; channel: string; news: boolean }) {
  switch (item.type) {
    case "user":
      return <UserMessage item={item} channel={channel} />;
    case "brief":
      return <Brief text={item.text} />;
    case "assistant":
      return <AssistantMessage item={item} channel={channel} news={news} />;
    case "tools":
      return <Tools item={item} />;
    case "started":
      return <StartedThreads item={item} news={news} />;
    case "suggested":
      return <Suggested item={item} />;
    case "approval":
      return <Approval item={item} channel={channel} />;
    case "question":
      return <QuestionCard item={item} channel={channel} />;
    case "notice":
      return (
        <p class={`notice ${item.tone}`}>
          {item.tone === "error" && <Icon name="alert" size={14} />}
          <span>{item.text}</span>
        </p>
      );
  }
}

/** words and thread chips bring their own entrance */
const ENTRANCE: Partial<Record<Item["type"], Keyframe | null>> = {
  assistant: null,
  started: null,
  user: { transform: "translateY(12px) scale(0.97)", transformOrigin: "100% 100%" },
  approval: { transform: "translateY(10px) scale(0.98)" },
  question: { transform: "translateY(10px) scale(0.98)" },
};

function ItemRow({ item, channel, news }: { item: Item; channel: string; news: boolean }) {
  const node = useRef<HTMLDivElement>(null);
  const from = ENTRANCE[item.type];
  useArrive(node, news && from !== null, from ?? undefined);
  return (
    <div ref={node}>
      <ItemView item={item} channel={channel} news={news} />
    </div>
  );
}

/** always holds its line, so starting and stopping never moves the text */
function Working({ on, label }: { on: boolean; label: string }) {
  const began = useRef(0);
  const mounted = useRef(false);
  const [now, setNow] = useState(0);
  useEffect(() => {
    // a turn already running when you arrive has no honest start time to count from
    began.current = on && mounted.current ? Date.now() : 0;
    mounted.current = true;
    setNow(Date.now());
    if (!on) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [on]);
  const spent = began.current ? now - began.current : 0;
  return (
    <div class={`working-line ${on ? "on" : ""}`}>
      <WorkingMark />
      <span role="status">{on && label && <span class="thinking">{label}</span>}</span>
      {on && spent >= 4000 && (
        <span class="spent" aria-hidden="true">
          {elapsed(spent)}
        </span>
      )}
    </div>
  );
}

const isForwarded = (item: Item | undefined): boolean =>
  item?.type === "user" && item.forwarded === true;

interface ConversationProps {
  channel: string;
  busy: boolean;
  empty?: ComponentChildren;
  /** shown after the opening messages */
  lead?: ComponentChildren;
}

export function Conversation({ channel, busy, empty, lead }: ConversationProps) {
  const { channels } = useStore();
  const view = channels[channel];
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const lastTop = useRef(0);
  const gliding = useRef(0);
  /** what was here when you arrived; anything else is news and gets an entrance */
  const known = useRef<{ channel: string; ids: Set<string> } | null>(null);
  const [away, setAway] = useState(false);
  const [limit, setLimit] = useState(200);
  const items = view?.items ?? [];
  if (view && known.current?.channel !== channel)
    known.current = { channel, ids: new Set(items.map((i) => i.id)) };

  const toBottom = (smooth = false) =>
    scroller.current?.scrollTo({
      top: scroller.current.scrollHeight,
      behavior: smooth ? "smooth" : "auto",
    });

  /** eases to the end instead of jumping a line at a time */
  const follow = () => {
    cancelAnimationFrame(gliding.current);
    const box = scroller.current;
    if (!box || !pinned.current) return;
    const left = box.scrollHeight - box.clientHeight - box.scrollTop;
    if (left < 1) return;
    if (calm() || left > box.clientHeight) return toBottom();
    box.scrollTop += Math.max(1, left * 0.22);
    gliding.current = requestAnimationFrame(follow);
  };

  useLayoutEffect(() => {
    pinned.current = true;
    setLimit(200);
    toBottom();
  }, [channel, view === undefined]);

  // follow new text only while you are already at the end
  useEffect(() => {
    if (!content.current) return;
    const observer = new ResizeObserver(() => {
      if (pinned.current) follow();
    });
    observer.observe(content.current);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(gliding.current);
    };
  }, []);

  const last = items.at(-1);
  useEffect(() => {
    if (!view) return;
    const seen = () => {
      if (document.hasFocus()) post({ type: "seen", channel });
    };
    const timer = setTimeout(seen, 400);
    window.addEventListener("focus", seen);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", seen);
    };
  }, [channel, items.length, view === undefined]);

  const onScroll = () => {
    const box = scroller.current;
    if (!box) return;
    const gap = box.scrollHeight - box.scrollTop - box.clientHeight;
    // text can outrun the glide, so only moving up means you want to stay where you are
    if (gap < 60) pinned.current = true;
    else if (box.scrollTop < lastTop.current - 1) pinned.current = false;
    lastTop.current = box.scrollTop;
    setAway(gap > 240);
  };

  const start = Math.max(0, items.length - limit);
  const shown = items.slice(start);
  const seenAt = view?.seenAt ?? Number.POSITIVE_INFINITY;
  const firstNew = shown.findIndex((i) => i.at > seenAt && i.type !== "brief");
  const openers = shown.findIndex((i) => i.type !== "user" && i.type !== "brief");
  const asking =
    (last?.type === "approval" && !last.decision) ||
    (last?.type === "question" && !last.answers && !last.expired);
  const thinking = !(
    (last?.type === "assistant" && last.streaming) ||
    (last?.type === "tools" && last.entries.some((e) => e.state === "running"))
  );

  return (
    <div class="conversation">
      <div
        class="scroller"
        ref={scroller}
        onScroll={onScroll}
        onClickCapture={(event) => {
          // opening details should grow downwards, away from what you clicked
          if ((event.target as Element).closest("summary")) pinned.current = false;
        }}
      >
        <div class="content" ref={content} aria-live="polite">
          {start > 0 && (
            <button type="button" class="text-button" onClick={() => setLimit(limit + 200)}>
              Show earlier messages
            </button>
          )}
          {view && !items.length && empty}
          {shown.map((item, i) => {
            const before = shown[i - 1];
            const endOfForwarded = isForwarded(before) && !isForwarded(item);
            const gap = before && item.at - before.at > HOUR;
            const news = known.current?.ids.has(item.id) === false;
            return (
              <div class="row" key={item.id}>
                {endOfForwarded && channel !== MAIN && (
                  <p class="forwarded">
                    {plural(shown.slice(0, i).filter(isForwarded).length, "message")} forwarded from
                    the project
                  </p>
                )}
                {i === openers && lead}
                {i === firstNew && i > 0 ? (
                  <Divider fresh news={news}>
                    New
                  </Divider>
                ) : (
                  gap && <Divider news={news}>{moment(item.at)}</Divider>
                )}
                <ItemRow item={item} channel={channel} news={news} />
              </div>
            );
          })}
          {openers === -1 && lead}
          {(busy || items.length > 0) && (
            <Working on={busy && !asking} label={thinking ? "Thinking" : ""} />
          )}
        </div>
      </div>
      {away && (
        <IconButton
          icon="arrowDown"
          label="Go to the latest message"
          class="to-bottom"
          onClick={() => toBottom(true)}
        />
      )}
    </div>
  );
}

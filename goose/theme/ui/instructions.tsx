// Standing instructions for the chat box: a searchable list to switch on and off, with a hover
// preview and a small form for your own. The ones switched on are written to Goose's
// GOOSE_MOIM_MESSAGE_TEXT config key, which the Top Of Mind extension adds to every turn,
// so they reach the model without showing up in the chat. The list itself is kept in
// GLACIER_INSTRUCTIONS in the same config, so it follows the kit to other machines.
import type React from "react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Check, Glyph, instrHost, rpc, useDismiss, whenReady } from "./mode";

type Instruction = { id: string; title: string; description: string; content: string; custom?: boolean };
type Saved = { active: string[]; custom: Instruction[] };

const BUILT_IN: Instruction[] = [
  {
    id: "concise",
    title: "Be concise",
    description: "Keep responses short and to the point",
    content:
      "Provide brief, focused responses. Avoid unnecessary elaboration unless specifically requested. Get to the point quickly.",
  },
  {
    id: "calm",
    title: "Calm formatting",
    description: "Short plain paragraphs, little decoration",
    content:
      "Write in short, plain paragraphs. Use headings, bold, lists and tables only when they truly help the reader. Never stack many of them; no walls of text.",
  },
  {
    id: "code-examples",
    title: "Include code examples",
    description: "Always include relevant code snippets",
    content:
      "When explaining technical concepts, always include working code examples that demonstrate the concept. Use appropriate syntax highlighting.",
  },
  {
    id: "explain-reasoning",
    title: "Explain your reasoning",
    description: "Walk through your thought process step by step",
    content:
      "Before providing a solution, explain the reasoning behind your approach. Break down complex problems into smaller steps.",
  },
  {
    id: "typescript",
    title: "Prefer TypeScript",
    description: "Use TypeScript over JavaScript when possible",
    content:
      "Write all code examples in TypeScript with proper type annotations. Include interfaces and type definitions.",
  },
  {
    id: "accessibility",
    title: "Consider accessibility",
    description: "Ensure solutions are accessible to all users",
    content:
      "Include ARIA attributes, semantic HTML, keyboard navigation support, and screen reader considerations in all UI-related code.",
  },
];

const KEY = "GLACIER_INSTRUCTIONS";
const MOIM = "GOOSE_MOIM_MESSAGE_TEXT";

let saved: Saved = { active: ["concise", "calm"], custom: [] };
let loaded = false;
const listeners = new Set<() => void>();
const notify = () => {
  for (const run of listeners) run();
};
const subscribe = (run: () => void) => {
  listeners.add(run);
  return () => listeners.delete(run);
};

const all = () => [...BUILT_IN, ...saved.custom];

function compose(): string {
  const on = all().filter((i) => saved.active.includes(i.id));
  if (on.length === 0) return "";
  return [
    "Standing instructions from the user. Follow them in every reply:",
    ...on.map((i) => `- ${i.title}: ${i.content || i.description}`),
  ].join("\n");
}

function persist() {
  rpc("_goose/unstable/config/upsert", { key: KEY, value: saved, isSecret: false }).catch(() => {});
  const text = compose();
  if (text) rpc("_goose/unstable/config/upsert", { key: MOIM, value: text, isSecret: false }).catch(() => {});
  else rpc("_goose/unstable/config/remove", { key: MOIM, isSecret: false }).catch(() => {});
}

function update(next: Saved) {
  saved = next;
  notify();
  persist();
}

const isSaved = (value: unknown): value is Saved =>
  !!value &&
  typeof value === "object" &&
  Array.isArray((value as Saved).active) &&
  Array.isArray((value as Saved).custom);

whenReady(() => {
  rpc("_goose/unstable/config/read", { key: KEY, isSecret: false })
    .then((result) => {
      const value = (result as { value?: unknown } | undefined)?.value;
      if (isSaved(value)) saved = value;
    })
    .catch(() => {})
    .finally(() => {
      loaded = true;
      notify();
      persist(); // keeps the per-turn text in step with the list, including the defaults
    });
});

const toggle = (id: string) =>
  update({
    ...saved,
    active: saved.active.includes(id) ? saved.active.filter((a) => a !== id) : [...saved.active, id],
  });

const remove = (id: string) =>
  update({ active: saved.active.filter((a) => a !== id), custom: saved.custom.filter((c) => c.id !== id) });

const create = (draft: Omit<Instruction, "id" | "custom">) => {
  const id = `custom-${Date.now().toString(36)}`;
  update({ active: [...saved.active, id], custom: [...saved.custom, { ...draft, id, custom: true }] });
};

// --- icons -----------------------------------------------------------------------------------

function ListIcon() {
  return (
    <Glyph>
      <path d="m3 7 2 2 4-4" />
      <path d="m3 17 2 2 4-4" />
      <path d="M13 6h8" />
      <path d="M13 12h8" />
      <path d="M13 18h8" />
    </Glyph>
  );
}

function SearchIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" strokeLinecap="round" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <path d="M12 5v14M5 12h14" strokeLinecap="round" />
    </svg>
  );
}

function CrossIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      aria-hidden="true"
    >
      <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
    </svg>
  );
}

// --- the picker ------------------------------------------------------------------------------

type Preview = { item: Instruction; top: number; left: number };

const WIDTH = 320;

export function InstructionsPicker() {
  const ready = useSyncExternalStore(subscribe, () => loaded);
  const state = useSyncExternalStore(subscribe, () => saved);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"list" | "new">("list");
  const [query, setQuery] = useState("");
  const [hot, setHot] = useState(0);
  const [preview, setPreview] = useState<Preview | null>(null);
  const chip = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const hoverTimer = useRef<number | undefined>(undefined);

  const close = () => {
    setOpen(false);
    setView("list");
    setQuery("");
    setPreview(null);
  };
  useDismiss(open, close, [chip, panel]);

  useEffect(() => {
    if (open && view === "list") search.current?.focus();
  }, [open, view]);

  if (!ready) return null;
  const items = [...BUILT_IN, ...state.custom];
  const needle = query.trim().toLowerCase();
  const shown = needle ? items.filter((i) => `${i.title} ${i.description}`.toLowerCase().includes(needle)) : items;
  const count = state.active.length;
  const anchor = open ? chip.current?.getBoundingClientRect() : undefined;
  const left = anchor ? Math.max(8, Math.min(anchor.left - 8, window.innerWidth - WIDTH - 8)) : 0;

  const showPreview = (item: Instruction, row: HTMLElement) => {
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => {
      const r = row.getBoundingClientRect();
      const room = window.innerWidth - (left + WIDTH);
      setPreview({ item, top: r.top, left: room > 280 ? left + WIDTH + 8 : left - 268 });
    }, 300);
  };
  const hidePreview = () => {
    window.clearTimeout(hoverTimer.current);
    setPreview(null);
  };

  const onKey = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHot((h) => Math.min(h + 1, shown.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHot((h) => Math.max(h - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = shown[hot];
      if (item) toggle(item.id);
    }
  };

  return (
    <>
      {createPortal(
        <button
          ref={chip}
          type="button"
          className="gm-chip"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={`Instructions, ${count} on`}
          title={count ? `${count} instruction${count === 1 ? "" : "s"} on` : "Instructions"}
          onClick={() => (open ? close() : setOpen(true))}
        >
          <ListIcon />
          {count > 0 && <span className="gm-count">{count}</span>}
        </button>,
        instrHost,
      )}
      {anchor && (
        <div
          ref={panel}
          role="dialog"
          aria-label="Instructions"
          className="gm-instr"
          style={{ width: WIDTH, left, bottom: window.innerHeight - anchor.top + 10 }}
        >
          {view === "list" ? (
            <>
              <div className="gm-search">
                <SearchIcon />
                <input
                  ref={search}
                  value={query}
                  placeholder="Search instructions"
                  aria-label="Search instructions"
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setHot(0);
                  }}
                  onKeyDown={onKey}
                />
              </div>
              <div className="gm-list" role="listbox" aria-multiselectable="true" onPointerLeave={hidePreview}>
                {shown.length === 0 ? (
                  <div className="gm-empty">No instructions found</div>
                ) : (
                  <>
                    <div className="gm-group">Instructions</div>
                    {shown.map((item, index) => {
                      const on = state.active.includes(item.id);
                      return (
                        <div
                          key={item.id}
                          role="option"
                          aria-selected={on}
                          tabIndex={-1}
                          className={`gm-irow${index === hot ? " is-hot" : ""}`}
                          onPointerEnter={(e) => {
                            setHot(index);
                            showPreview(item, e.currentTarget);
                          }}
                          onClick={() => toggle(item.id)}
                          onKeyDown={() => {}}
                        >
                          <span className="gm-box" aria-hidden="true">
                            {on && (
                              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5">
                                <path d="m5 12.5 4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                            )}
                          </span>
                          <span className="gm-itext">
                            <span className="gm-ititle">{item.title}</span>
                            <span className="gm-idesc">{item.description}</span>
                          </span>
                          {item.custom && (
                            <button
                              type="button"
                              className="gm-remove"
                              aria-label={`Delete ${item.title}`}
                              title="Delete"
                              onClick={(e) => {
                                e.stopPropagation();
                                hidePreview();
                                remove(item.id);
                              }}
                            >
                              <CrossIcon />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </>
                )}
              </div>
              <div className="gm-foot">
                <button
                  type="button"
                  className="gm-new"
                  onClick={() => {
                    hidePreview();
                    setView("new");
                  }}
                >
                  <PlusIcon />
                  New instruction
                </button>
              </div>
            </>
          ) : (
            <NewInstruction
              onCancel={() => setView("list")}
              onCreate={(draft) => {
                create(draft);
                setView("list");
              }}
            />
          )}
        </div>
      )}
      {open && preview && (
        <div className="gm-preview" style={{ top: preview.top, left: preview.left }} aria-hidden="true">
          <div className="gm-ptitle">
            {preview.item.title}
            {state.active.includes(preview.item.id) && <Check />}
          </div>
          <div className="gm-pdesc">{preview.item.description}</div>
          {preview.item.content && <div className="gm-pcontent">{preview.item.content}</div>}
          {preview.item.custom && <div className="gm-pnote">Your instruction</div>}
        </div>
      )}
    </>
  );
}

function NewInstruction({
  onCancel,
  onCreate,
}: {
  onCancel: () => void;
  onCreate: (draft: Omit<Instruction, "id" | "custom">) => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [content, setContent] = useState("");
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  const valid = title.trim() && description.trim();

  return (
    <form
      className="gm-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        onCreate({ title: title.trim(), description: description.trim(), content: content.trim() });
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <div className="gm-form-head">New instruction</div>
      <label>
        Title
        <input ref={first} value={title} placeholder="Be concise" onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label>
        Description
        <input
          value={description}
          placeholder="Keep responses short and to the point"
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <label>
        Full instruction <span className="gm-optional">optional</span>
        <textarea
          rows={4}
          value={content}
          placeholder="What the model should do, in your words"
          onChange={(e) => setContent(e.target.value)}
        />
      </label>
      <div className="gm-form-actions">
        <button type="button" className="gm-btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="gm-btn primary" disabled={!valid}>
          Create
        </button>
      </div>
    </form>
  );
}

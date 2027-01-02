// Chat bar pickers: the permission mode (Auto, Smart, Manual, Plan) and one model button that also
// holds thinking effort. Goose keeps these per chat and only exposes defaults in Settings, so this
// rides Goose's own backend socket: it saves the defaults, and before each prompt it sets the chat.
import type React from "react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import provider from "../../provider.json";

type Mode = "auto" | "smart_approve" | "approve" | "chat";

const MODES: { id: Mode; label: string; detail: string }[] = [
  { id: "auto", label: "Auto", detail: "Runs every action without asking" },
  { id: "smart_approve", label: "Smart", detail: "Asks before risky actions" },
  { id: "approve", label: "Manual", detail: "Asks before every action" },
  { id: "chat", label: "Plan", detail: "Talks only, no tools or edits" },
];

const isMode = (value: unknown): value is Mode => MODES.some((m) => m.id === value);

type Effort = "off" | "low" | "medium" | "high" | "max";

const EFFORTS: { id: Effort; label: string; detail: string }[] = [
  { id: "off", label: "Off", detail: "No extended thinking" },
  { id: "low", label: "Low", detail: "Quick answers, light reasoning" },
  { id: "medium", label: "Medium", detail: "Balanced speed and depth" },
  { id: "high", label: "High", detail: "Deeper reasoning, slower" },
  { id: "max", label: "Max", detail: "Deepest reasoning, slowest" },
];

const isEffort = (value: unknown): value is Effort => EFFORTS.some((e) => e.id === value);

const PROVIDER = provider.name;
const MODELS = provider.models.map((m) => m.name);
const isModel = (value: unknown): value is string => typeof value === "string" && MODELS.includes(value);

// the four kept at the top of the menu; everything else sits under More models
const FEATURED: { id: string; detail: string }[] = [
  { id: "claude-fable-5-2", detail: "Most capable, for the hardest problems" },
  { id: "claude-opus-5-5", detail: "For complex work and everyday tasks" },
  { id: "claude-sonnet-5-5", detail: "Fast and capable for most tasks" },
  { id: "claude-haiku-5-5", detail: "Fastest, for quick answers" },
].filter((f) => MODELS.includes(f.id));
const MORE = MODELS.filter((id) => !FEATURED.some((f) => f.id === id));

// claude-opus-5-5 -> Opus 5.5, claude-haiku-4-5-20251001 -> Haiku 4.5
export function modelName(id: string): string {
  const [family = id, ...version] = id
    .replace(/^claude-/, "")
    .replace(/-\d{8}$/, "")
    .split("-");
  return `${family.charAt(0).toUpperCase()}${family.slice(1)}${version.length ? ` ${version.join(".")}` : ""}`;
}

// --- the socket tap -------------------------------------------------------------------------

type Message = {
  id?: unknown;
  method?: unknown;
  params?: { sessionId?: unknown; key?: unknown; value?: unknown };
  result?: unknown;
  error?: { message?: string };
};
type Waiter = { resolve: (result: unknown) => void; reject: (error: Error) => void };

const NativeSocket = window.WebSocket;
const OWN = "glacier-"; // prefix of our request ids, so replies can be kept away from Goose's client
const HOLD_MS = 1500; // longest a prompt waits for its mode change before going out anyway

let socket: WebSocket | null = null;
let ready = false;
let seq = 0;
let mode: Mode | null = null;
let effort: Effort | null = null;
let model: string | null = null;
const replies = new Map<string, Waiter>();
const applied = new Map<string, Mode>(); // the mode each chat was last set to on this socket
const appliedEffort = new Map<string, Effort>(); // likewise for thinking effort
const appliedModel = new Map<string, string>(); // and for the model
const subscribers = new Set<() => void>();
const readyHandlers: (() => void)[] = [];

// runs now if Goose's socket is up, and again whenever it reconnects
export function whenReady(run: () => void) {
  readyHandlers.push(run);
  if (ready) run();
}

const notifyAll = () => {
  for (const notify of subscribers) notify();
};

function setLocal(next: Mode) {
  if (mode === next) return;
  mode = next;
  notifyAll();
}

function setLocalEffort(next: Effort) {
  if (effort === next) return;
  effort = next;
  notifyAll();
}

function setLocalModel(next: string) {
  if (model === next) return;
  model = next;
  notifyAll();
}

// until the config answers, the model Goose shows in its own (hidden) button is the best guess
export function seedModel(shown: string | null | undefined) {
  if (!model && isModel(shown)) setLocalModel(shown);
}

const sendRaw = (ws: WebSocket, data: string) => NativeSocket.prototype.send.call(ws, data);

export function rpc(method: string, params: object): Promise<unknown> {
  const ws = socket;
  if (!ws || !ready || ws.readyState !== NativeSocket.OPEN) return Promise.reject(new Error("Goose is not connected"));
  const id = `${OWN}${++seq}`;
  return new Promise((resolve, reject) => {
    replies.set(id, { resolve, reject });
    sendRaw(ws, JSON.stringify({ jsonrpc: "2.0", id, method, params }));
  });
}

const setChatEffort = (chat: string, value: Effort) =>
  rpc("session/set_config_option", { sessionId: chat, configId: "thinking_effort", value }).then(() =>
    appliedEffort.set(chat, value),
  );

const setChatModel = (chat: string, value: string) =>
  rpc("session/set_config_option", { sessionId: chat, configId: "provider", value: PROVIDER })
    .then(() => rpc("session/set_config_option", { sessionId: chat, configId: "model", value }))
    .then(() => appliedModel.set(chat, value));

function parse(data: string): Message | null {
  try {
    return JSON.parse(data) as Message;
  } catch {
    return null;
  }
}

function incoming(event: MessageEvent) {
  if (typeof event.data !== "string") return;
  if (event.data.includes(`"${OWN}`)) {
    const message = parse(event.data);
    const id = message?.id;
    const waiter = typeof id === "string" ? replies.get(id) : undefined;
    if (message && waiter && typeof id === "string") {
      event.stopImmediatePropagation(); // Goose's client never asked this, so it never sees the answer
      replies.delete(id);
      if (message.error) waiter.reject(new Error(message.error.message ?? "request failed"));
      else waiter.resolve(message.result);
      return;
    }
  }
  if (ready) return;
  ready = true; // the first reply is Goose's own handshake completing
  for (const run of readyHandlers) run();
  rpc("_goose/unstable/config/read", { key: "GOOSE_MODE", isSecret: false }).then(
    (result) => {
      const value = (result as { value?: unknown } | undefined)?.value;
      if (isMode(value)) setLocal(value);
    },
    () => {},
  );
  // the app keeps effort as a preference; the config value is the fallback
  rpc("_goose/unstable/preferences/read", { keys: ["gooseThinkingEffort"] })
    .then((result) => {
      const values = (result as { values?: { key?: unknown; value?: unknown }[] } | undefined)?.values ?? [];
      const value = values.find((v) => v.key === "gooseThinkingEffort")?.value;
      if (isEffort(value)) return setLocalEffort(value);
      return rpc("_goose/unstable/config/read", { key: "GOOSE_THINKING_EFFORT", isSecret: false }).then((r) => {
        const fallback = (r as { value?: unknown } | undefined)?.value;
        setLocalEffort(isEffort(fallback) ? fallback : "medium");
      });
    })
    .catch(() => setLocalEffort("medium"));
  rpc("_goose/unstable/config/read", { key: "GOOSE_MODEL", isSecret: false }).then(
    (result) => {
      const value = (result as { value?: unknown } | undefined)?.value;
      if (isModel(value)) setLocalModel(value);
    },
    () => {},
  );
}

// returns true when the message is held back and will be sent later
function outgoing(ws: WebSocket, data: string): boolean {
  if (data.includes('"session/prompt"')) {
    const message = parse(data);
    const chat = message?.params?.sessionId;
    if (message?.method !== "session/prompt" || typeof chat !== "string") return false;
    const want = mode;
    const wantEffort = effort;
    const wantModel = model;
    const pending: Promise<unknown>[] = [];
    // the model goes first: a provider or model switch can reset the chat's effort
    if (wantModel && appliedModel.get(chat) !== wantModel) {
      appliedEffort.delete(chat);
      pending.push(setChatModel(chat, wantModel));
    }
    if (want && applied.get(chat) !== want)
      pending.push(rpc("session/set_mode", { sessionId: chat, modeId: want }).then(() => applied.set(chat, want)));
    if (wantEffort && appliedEffort.get(chat) !== wantEffort)
      pending.push(Promise.allSettled(pending).then(() => setChatEffort(chat, wantEffort)));
    if (pending.length === 0) return false;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      sendRaw(ws, data);
    };
    Promise.allSettled(pending).then(release);
    setTimeout(release, HOLD_MS);
    return true;
  }
  // a model picked in Goose's own dialogs keeps the button honest
  if (data.includes('"session/set_config_option"') && data.includes('"model"')) {
    const params = parse(data)?.params as { configId?: unknown; value?: unknown } | undefined;
    if (params?.configId === "model" && isModel(params.value)) setLocalModel(params.value);
  }
  // a change made in Goose's own Settings page keeps the picker honest
  if (data.includes('"GOOSE_MODE"') && data.includes("config/upsert")) {
    const params = parse(data)?.params;
    if (params?.key === "GOOSE_MODE" && isMode(params.value)) setLocal(params.value);
  }
  return false;
}

// Must run before Goose's bundle opens its socket, which is why this script loads first.
export function tapBackend() {
  window.WebSocket = class extends NativeSocket {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      if (!String(url).includes("/acp")) return;
      socket = this;
      ready = false;
      applied.clear();
      appliedEffort.clear();
      appliedModel.clear();
      this.addEventListener("message", incoming); // registered first, so it can swallow our replies
    }

    override send(data: Parameters<WebSocket["send"]>[0]) {
      if (this === socket && typeof data === "string" && outgoing(this, data)) return;
      super.send(data);
    }
  };
}

function choose(next: Mode) {
  setLocal(next);
  // the default for new chats and the next launch
  rpc("_goose/unstable/config/upsert", { key: "GOOSE_MODE", value: next, isSecret: false }).catch(() => {});
  // chats already talked to switch now, so a turn that is still running feels it;
  // any other chat gets the mode just before its next prompt
  for (const [chat, was] of applied) {
    if (was === next) continue;
    rpc("session/set_mode", { sessionId: chat, modeId: next }).then(
      () => applied.set(chat, next),
      () => {},
    );
  }
}

function chooseEffort(next: Effort) {
  setLocalEffort(next);
  rpc("_goose/unstable/preferences/save", { values: [{ key: "gooseThinkingEffort", value: next }] }).catch(() => {});
  rpc("_goose/unstable/config/upsert", { key: "GOOSE_THINKING_EFFORT", value: next, isSecret: false }).catch(() => {});
  for (const [chat, was] of appliedEffort) if (was !== next) setChatEffort(chat, next).catch(() => {});
}

function chooseModel(next: string) {
  setLocalModel(next);
  rpc("_goose/unstable/config/upsert", { key: "GOOSE_PROVIDER", value: PROVIDER, isSecret: false }).catch(() => {});
  rpc("_goose/unstable/config/upsert", { key: "GOOSE_MODEL", value: next, isSecret: false }).catch(() => {});
  for (const [chat, was] of appliedModel) {
    if (was === next) continue;
    const want = effort;
    setChatModel(chat, next)
      .then(() => (want ? setChatEffort(chat, want) : undefined))
      .catch(() => {});
  }
}

// for checking the backend by hand: bun tools/page.ts eval "__glacier.rpc(...)"
(window as unknown as { __glacier?: object }).__glacier = { rpc };

// --- the pickers ---------------------------------------------------------------------------

// The chips live inside Goose's own bottom bar: the mode beside the folder, the model button by send.
// React there doesn't know about them; if a re-render drops them, the next frame puts them back.
const chipHost = document.createElement("span");
chipHost.className = "gm-chip-host gm-mode-host";
const modelHost = document.createElement("span");
modelHost.className = "gm-model-host";
export const instrHost = document.createElement("span");
instrHost.className = "gm-chip-host gm-instr-host";

// where each one sits is up to the stylesheet
export function placeChip(card: HTMLElement | null) {
  const bar = card?.querySelector(".flex.flex-row.items-center.gap-2");
  if (!bar) return;
  for (const host of [instrHost, modelHost, chipHost]) if (host.parentElement !== bar) bar.append(host);
}

const subscribe = (notify: () => void) => {
  subscribers.add(notify);
  return () => subscribers.delete(notify);
};

// one place for "click outside or press Escape closes it"
export function useDismiss(open: boolean, close: () => void, parts: React.RefObject<HTMLElement | null>[]) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!parts.some((p) => p.current?.contains(target))) close();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointer, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointer, true);
    };
  });
}

// --- icons: one 24px grid, 1.75 stroke, round joins, like SF Symbols at small size ----------

export function Glyph({ children }: { children: React.ReactNode }) {
  return (
    <svg
      className="gm-glyph"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const SHIELD =
  "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z";

function ModeIcon({ id }: { id: Mode }) {
  if (id === "auto")
    return (
      <Glyph>
        <path d="M13 2 4.5 13.5H12L11 22l8.5-11.5H12z" />
      </Glyph>
    );
  if (id === "smart_approve")
    return (
      <Glyph>
        <path d={SHIELD} />
        <path d="m9 12 2 2 4-4" />
      </Glyph>
    );
  if (id === "approve")
    return (
      <Glyph>
        <path d="M18 11V6a2 2 0 0 0-4 0" />
        <path d="M14 10V4a2 2 0 0 0-4 0v2" />
        <path d="M10 10.5V6a2 2 0 0 0-4 0v8" />
        <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-6-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
      </Glyph>
    );
  return (
    <Glyph>
      <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z" />
    </Glyph>
  );
}

export function Check() {
  return (
    <svg className="gm-check" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="m5 12.5 4.5 4.5L19 7.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Chevron() {
  return (
    <svg className="gm-chev" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="m9 6 6 6-6 6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// --- the mode chip: one icon, a small menu --------------------------------------------------

export function ModePicker() {
  const current = useSyncExternalStore(subscribe, () => mode);
  const [open, setOpen] = useState(false);
  const chip = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), [chip, menu]);

  // Shift+Tab in the chat box steps through the modes, as in Claude Code
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const inChat = (event.target as HTMLElement | null)?.matches?.('textarea[data-testid="chat-input"]');
      if (event.key !== "Tab" || !event.shiftKey || !inChat || !mode) return;
      event.preventDefault();
      const at = MODES.findIndex((m) => m.id === mode);
      const next = MODES[(at + 1) % MODES.length];
      if (next) choose(next.id);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);

  if (!current) return null;
  const selected = MODES.find((m) => m.id === current);
  const anchor = open ? chip.current?.getBoundingClientRect() : undefined;
  const width = 208;

  return (
    <>
      {createPortal(
        <button
          ref={chip}
          type="button"
          className="gm-chip"
          data-mode={current}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={`Permissions: ${selected?.label ?? ""}`}
          title={`${selected?.label ?? ""}: ${selected?.detail ?? ""} (Shift+Tab)`}
          onClick={() => setOpen((was) => !was)}
        >
          <ModeIcon id={current} />
          <span>{selected?.label}</span>
        </button>,
        chipHost,
      )}
      {anchor && (
        <div
          ref={menu}
          role="menu"
          aria-label="Permissions"
          className="gm-menu"
          style={{
            width,
            left: Math.max(8, Math.min(anchor.left + anchor.width / 2 - width / 2, window.innerWidth - width - 8)),
            bottom: window.innerHeight - anchor.top + 10,
          }}
        >
          <div className="gm-title">
            <span>Permissions</span>
            <kbd>⇧⇥</kbd>
          </div>
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="menuitemradio"
              aria-checked={m.id === current}
              title={m.detail}
              className="gm-item"
              onClick={() => {
                choose(m.id);
                setOpen(false);
              }}
            >
              <ModeIcon id={m.id} />
              <span className="gm-label">{m.label}</span>
              {m.id === current && <Check />}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

// --- the model button: "Opus 5.5  Low", one menu for model, effort and the rest --------------

type Sub = "effort" | "more" | null;

export function ModelPicker() {
  const current = useSyncExternalStore(subscribe, () => model);
  const level = useSyncExternalStore(subscribe, () => effort);
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState<Sub>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = () => {
    setOpen(false);
    setSub(null);
  };
  useDismiss(open, close, [button, menu]);

  if (!current) return null;
  const effortLabel = EFFORTS.find((e) => e.id === level)?.label;
  const anchor = open ? button.current?.getBoundingClientRect() : undefined;
  const width = 288;
  const left = anchor ? Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8)) : 0;
  const subLeft = left + width + 250 > window.innerWidth; // the side menu opens toward the free space

  const row = (props: { id: Sub; label: string; value?: string }) => (
    <button
      type="button"
      role="menuitem"
      aria-haspopup="menu"
      aria-expanded={sub === props.id}
      className={`gm-row gm-row-nav${sub === props.id ? " is-open" : ""}`}
      onPointerEnter={() => setSub(props.id)}
      onClick={() => setSub((was) => (was === props.id ? null : props.id))}
    >
      <span className="gm-row-title">{props.label}</span>
      {props.value && <span className="gm-row-value">{props.value}</span>}
      <Chevron />
    </button>
  );

  return (
    <>
      {createPortal(
        <button
          ref={button}
          type="button"
          className="gm-model"
          aria-haspopup="menu"
          aria-expanded={open}
          title={`${current} · thinking ${effortLabel?.toLowerCase() ?? ""}`}
          onClick={() => (open ? close() : setOpen(true))}
        >
          <span className="gm-model-name">{modelName(current)}</span>
          {effortLabel && <span className="gm-model-effort">{effortLabel}</span>}
        </button>,
        modelHost,
      )}
      {anchor && (
        <div
          ref={menu}
          role="menu"
          aria-label="Model"
          className="gm-menu gm-menu-model"
          style={{ width, left, bottom: window.innerHeight - anchor.top + 10 }}
        >
          {FEATURED.map((f) => (
            <button
              key={f.id}
              type="button"
              role="menuitemradio"
              aria-checked={f.id === current}
              className="gm-row"
              onPointerEnter={() => setSub(null)}
              onClick={() => {
                chooseModel(f.id);
                close();
              }}
            >
              <span className="gm-row-text">
                <span className="gm-row-title">{modelName(f.id)}</span>
                <span className="gm-row-detail">{f.detail}</span>
              </span>
              {f.id === current && <Check />}
            </button>
          ))}
          <div className="gm-sep" />
          {row({ id: "effort", label: "Effort", value: effortLabel })}
          {MORE.length > 0 &&
            row({ id: "more", label: "More models", value: MORE.includes(current) ? modelName(current) : undefined })}
          {sub && (
            <div
              role="menu"
              aria-label={sub === "effort" ? "Effort" : "More models"}
              className={`gm-sub ${subLeft ? "to-left" : "to-right"}`}
              style={{ bottom: sub === "effort" && MORE.length > 0 ? 44 : 4 }}
            >
              {sub === "effort"
                ? EFFORTS.map((e) => (
                    <button
                      key={e.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={e.id === level}
                      title={e.detail}
                      className="gm-row gm-row-compact"
                      onClick={() => {
                        chooseEffort(e.id);
                        close();
                      }}
                    >
                      <span className="gm-row-text">
                        <span className="gm-row-title">{e.label}</span>
                        <span className="gm-row-detail">{e.detail}</span>
                      </span>
                      {e.id === level && <Check />}
                    </button>
                  ))
                : MORE.map((id) => (
                    <button
                      key={id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={id === current}
                      title={id}
                      className="gm-row gm-row-compact"
                      onClick={() => {
                        chooseModel(id);
                        close();
                      }}
                    >
                      <span className="gm-row-title gm-grow">{modelName(id)}</span>
                      {id === current && <Check />}
                    </button>
                  ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}

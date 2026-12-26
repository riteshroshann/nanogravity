import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { ContextFill, Effort, ModelChoice, ModelOption } from "../shared/types";
import { MAIN } from "../shared/types";
import { baseName, tokens } from "./format";
import { Icon, IconButton } from "./icons";
import { Menu, Popover } from "./menu";
import { projectMood } from "./mood";
import { Swap } from "./motion";
import type { Mood } from "./pet/brain";
import { Pet } from "./pet/pet";
import { post, sendMessage, state, toast, update, useStore } from "./store";

const EFFORTS: Record<Effort, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra",
  max: "Max",
};

const family = (model: ModelOption): string => model.label.split(" ")[0] ?? model.label;

/** the newest of each family leads; the list arrives newest first */
function ModelList({
  choice,
  onPick,
}: {
  choice: ModelChoice;
  onPick: (model: ModelOption) => void;
}) {
  const { models } = useStore();
  const newest = models.filter((m, i) => models.findIndex((o) => family(o) === family(m)) === i);
  const older = models.filter((m) => !newest.includes(m));
  const [old, setOld] = useState(older.some((m) => m.value === choice.model));
  return (
    <>
      {old && (
        <button type="button" class="menu-item turn" onClick={() => setOld(false)}>
          <Icon name="back" size={14} />
          Newest models
        </button>
      )}
      {(old ? older : newest).map((m) => (
        <button
          type="button"
          key={m.value}
          class="menu-item"
          aria-pressed={m.value === choice.model}
          onClick={() => onPick(m)}
        >
          {m.label}
        </button>
      ))}
      {!old && older.length > 0 && (
        <button type="button" class="menu-item turn" onClick={() => setOld(true)}>
          Older models
          <Icon name="forward" size={14} />
        </button>
      )}
    </>
  );
}

export function ModelPicker({
  choice,
  onChange,
  align = "end",
}: {
  choice: ModelChoice;
  onChange: (choice: ModelChoice) => void;
  align?: "start" | "end";
}) {
  const { models } = useStore();
  const current = models.find((m) => m.value === choice.model);
  return (
    <Popover
      label="Model and effort"
      class="model-button"
      align={align}
      trigger={
        <>
          <span>{current?.label ?? choice.model}</span>
          {current?.efforts.length !== 0 && <span class="muted">{EFFORTS[choice.effort]}</span>}
        </>
      }
    >
      {(close) => (
        <div class="model-menu">
          <ModelList
            choice={choice}
            onPick={(m) => {
              const effort = m.efforts.includes(choice.effort) ? choice.effort : "medium";
              onChange({ model: m.value, effort });
              close();
            }}
          />
          {current && current.efforts.length > 0 && (
            <div class="efforts" role="group" aria-label="Effort">
              {current.efforts.map((effort) => (
                <button
                  type="button"
                  key={effort}
                  aria-pressed={effort === choice.effort}
                  onClick={() => onChange({ ...choice, effort })}
                >
                  {EFFORTS[effort]}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </Popover>
  );
}

function ContextRing({ fill }: { fill: ContextFill | null }) {
  const share = fill?.window ? Math.min(1, fill.used / fill.window) : 0;
  const label = fill?.window
    ? `Context ${Math.round(share * 100)}% full, ${tokens(fill.used)} of ${tokens(fill.window)} tokens`
    : "Context is empty";
  const length = 2 * Math.PI * 6;
  return (
    <span class="ring" role="img" aria-label={label} title={label}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="6" class="ring-track" />
        <circle
          cx="8"
          cy="8"
          r="6"
          class="ring-fill"
          stroke-dasharray={`${share * length} ${length}`}
          transform="rotate(-90 8 8)"
        />
      </svg>
    </span>
  );
}

interface ComposerProps {
  channel: string;
  placeholder: string;
  busy: boolean;
  choice: ModelChoice;
  onChoice: (choice: ModelChoice) => void;
  context: ContextFill | null;
  mood: Mood;
}

const drafts = new Map<string, string>();

export function Composer(props: ComposerProps) {
  const { channel, placeholder, busy, choice, onChoice, context, mood } = props;
  const { project, attachments, quotes, pet, channels } = useStore();
  const proud = channels[channel]?.items.at(-1)?.type !== "notice";
  const key = `${project?.meta.id}/${channel}`;
  const [text, setText] = useState(drafts.get(key) ?? "");
  const input = useRef<HTMLTextAreaElement>(null);
  const files = attachments[channel] ?? [];
  const quote = quotes[channel];

  useEffect(() => {
    setText(drafts.get(key) ?? "");
    input.current?.focus();
  }, [key]);

  useEffect(() => {
    if (quote) input.current?.focus();
  }, [quote]);

  useLayoutEffect(() => {
    const box = input.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight, 260)}px`;
  }, [text]);

  const write = (value: string) => {
    drafts.set(key, value);
    setText(value);
  };

  const ready = text.trim().length > 0 || files.length > 0;
  const stops = busy && !ready;
  const send = () => {
    if (!ready) return;
    sendMessage(channel, text.trim() || "Take a look at the attached files.");
    write("");
  };

  const paste = (event: ClipboardEvent) => {
    for (const file of event.clipboardData?.files ?? []) {
      if (!file.type.startsWith("image/")) continue;
      event.preventDefault();
      if (file.size > 10_000_000) {
        toast("That image is over 10 MB. Attach it as a file instead.");
        continue;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const data = String(reader.result).split(",")[1] ?? "";
        post({ type: "pasteImage", channel, name: file.name || "image.png", data });
      };
      reader.readAsDataURL(file);
    }
  };

  if (project?.meta.paused)
    return (
      <div class="composer-area">
        <div class="paused">
          <span>This project is paused. Nothing runs until you resume it.</span>
          <button
            type="button"
            class="button primary"
            onClick={() => post({ type: "pause", paused: false })}
          >
            Resume
          </button>
        </div>
      </div>
    );

  return (
    <div class="composer-area">
      {pet.animal !== "none" && (
        <Pet species={pet.animal} mood={pet.habit === "auto" ? mood : pet.habit} proud={proud} />
      )}
      <div class="composer">
        {quote && (
          <div class="composer-quote">
            <Icon name="reply" />
            <span class="clip">{quote}</span>
            <IconButton
              icon="close"
              label="Remove quote"
              size={12}
              onClick={() => update({ quotes: { ...state.quotes, [channel]: undefined } })}
            />
          </div>
        )}
        {files.length > 0 && (
          <div class="attachments">
            {files.map((file) => (
              <span class="attachment" key={file} title={file}>
                <Icon name="file" size={14} />
                <span class="clip">{baseName(file)}</span>
                <IconButton
                  icon="close"
                  label={`Remove ${baseName(file)}`}
                  size={12}
                  onClick={() =>
                    update({
                      attachments: {
                        ...state.attachments,
                        [channel]: files.filter((f) => f !== file),
                      },
                    })
                  }
                />
              </span>
            ))}
          </div>
        )}
        <div class="composer-row">
          <Menu
            label="Add"
            trigger={<Icon name="plus" size={18} />}
            entries={[
              { label: "Attach files", run: () => post({ type: "attach", channel }) },
              {
                label: "Add a file to Context",
                run: () => post({ type: "addContext", kind: "file" }),
              },
              {
                label: "Add a folder to Context",
                run: () => post({ type: "addContext", kind: "folder" }),
              },
            ]}
          />
          <textarea
            ref={input}
            rows={1}
            value={text}
            placeholder={placeholder}
            aria-label={placeholder}
            onInput={(event) => write(event.currentTarget.value)}
            onPaste={paste}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
              event.preventDefault();
              send();
            }}
          />
          <button
            type="button"
            class={`round-button ${stops ? "stop" : ""}`}
            aria-label={stops ? "Stop" : "Send"}
            title={stops ? "Stop" : "Send"}
            disabled={!stops && !ready}
            onClick={stops ? () => post({ type: "stop", channel }) : send}
          >
            <Swap id={stops ? "stop" : "send"} from="scale(0.6)">
              {stops ? <span class="stop-square" /> : <Icon name="send" />}
            </Swap>
          </button>
        </div>
      </div>
      <div class="composer-foot">
        <ModelPicker choice={choice} onChange={onChoice} />
        <ContextRing fill={context} />
      </div>
    </div>
  );
}

export function MainComposer() {
  const { project, channels } = useStore();
  if (!project) return null;
  const { meta, busy } = project;
  return (
    <Composer
      channel={MAIN}
      placeholder="Ask a question or start a task…"
      busy={busy}
      choice={meta.coordinator}
      onChoice={(coordinator) => post({ type: "settings", patch: { coordinator } })}
      context={meta.context}
      mood={projectMood(project, channels[MAIN]?.items ?? [])}
    />
  );
}

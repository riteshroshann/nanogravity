import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { DEFAULT_MARK } from "../shared/marks";
import {
  COMPANION_NAMES,
  COMPANIONS,
  HABITS,
  MAIN,
  type PermissionMode,
  type SettingsPatch,
  type Usage,
} from "../shared/types";
import { ModelPicker } from "./composer";
import { tokens } from "./format";
import { ColorPicker, MarkPicker } from "./marks";
import { Portrait } from "./pet/pet";
import { copy, openThread, post, useStore } from "./store";

const save = (patch: SettingsPatch) => post({ type: "settings", patch });

const MODES: { value: PermissionMode; label: string; hint: string }[] = [
  {
    value: "auto",
    label: "Auto",
    hint: "Claude checks each action for risk and asks you only when it isn’t sure.",
  },
  {
    value: "acceptEdits",
    label: "Edit freely",
    hint: "Files change without asking. Commands still ask.",
  },
  { value: "default", label: "Ask first", hint: "Every edit and command waits for you." },
  { value: "plan", label: "Plan only", hint: "Threads read and plan, and change nothing." },
];

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ComponentChildren;
}) {
  return (
    <div class="field">
      <div>
        <h3>{label}</h3>
        {hint && <p class="muted">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

/** saves when you leave it, so a half-written sentence never reaches a thread */
function TextField({
  label,
  hint,
  value,
  rows,
  placeholder,
  max,
  onSave,
}: {
  label: string;
  hint?: string;
  value: string;
  rows?: number;
  placeholder?: string;
  max: number;
  onSave: (value: string) => void;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const props = {
    value: text,
    placeholder,
    maxLength: max,
    "aria-label": label,
    onInput: (event: { currentTarget: { value: string } }) => setText(event.currentTarget.value),
    onBlur: () => {
      if (text !== value) onSave(text);
    },
  };
  return (
    <div class="field stacked">
      <h3>{label}</h3>
      {hint && <p class="muted">{hint}</p>}
      {rows ? <textarea rows={rows} {...props} /> : <input type="text" {...props} />}
    </div>
  );
}

function Switch({
  label,
  hint,
  on,
  onChange,
}: {
  label: string;
  hint: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <Field label={label} hint={hint}>
      <button
        type="button"
        class="switch"
        role="switch"
        aria-checked={on}
        aria-label={label}
        onClick={() => onChange(!on)}
      >
        <span />
      </button>
    </Field>
  );
}

function UsageTable() {
  const { project } = useStore();
  if (!project) return null;
  const { meta, threads } = project;
  const rows: { id: string; title: string; usage: Usage }[] = [
    { id: MAIN, title: "Coordinator", usage: meta.usage },
    ...threads.map((t) => ({ id: t.id, title: t.title, usage: t.usage })),
  ].sort((a, b) => b.usage.cost - a.usage.cost);
  const total = rows.reduce((sum, r) => sum + r.usage.cost, 0);
  return (
    <>
      <table>
        <thead>
          <tr>
            <th>Where</th>
            <th>In</th>
            <th>Cached</th>
            <th>Out</th>
            <th>Share</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>
                {row.id === MAIN ? (
                  row.title
                ) : (
                  <button type="button" class="text-button" onClick={() => openThread(row.id)}>
                    {row.title}
                  </button>
                )}
              </td>
              <td>{tokens(row.usage.input)}</td>
              <td>{tokens(row.usage.cached)}</td>
              <td>{tokens(row.usage.output)}</td>
              <td>{total ? `${Math.round((row.usage.cost / total) * 100)}%` : "0%"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="muted">
        About ${total.toFixed(2)} at API list prices. On a Claude plan this draws on your usage
        limits instead of a bill.
      </p>
    </>
  );
}

export function Settings() {
  const { project, pet } = useStore();
  if (!project) return null;
  const { meta, memory } = project;
  const mode = MODES.find((m) => m.value === meta.permissionMode);
  return (
    <div class="pane-body">
      <div class="scroller padded settings">
        <section>
          <h2>General</h2>
          <TextField
            label="Name"
            value={meta.name}
            max={60}
            onSave={(name) => name.trim() && save({ name: name.trim() })}
          />
          <div class="field stacked">
            <h3>Icon</h3>
            <MarkPicker value={meta.icon ?? DEFAULT_MARK} onPick={(icon) => save({ icon })} />
            <ColorPicker value={meta.color} onPick={(color) => save({ color })} />
          </div>
          <TextField
            label="Goal"
            value={meta.goal}
            max={8000}
            placeholder="What should be true when this is done?"
            onSave={(goal) => save({ goal })}
          />
          <TextField
            label="Instructions"
            hint="Every new thread starts with these. Say how to check the work and what needs your go-ahead."
            value={meta.instructions}
            rows={6}
            max={16000}
            onSave={(instructions) => save({ instructions })}
          />
        </section>
        <section>
          <h2>How it works</h2>
          <Field label="Coordinator model">
            <ModelPicker
              choice={meta.coordinator}
              onChange={(coordinator) => save({ coordinator })}
            />
          </Field>
          <Field label="Thread model" hint="For new threads. Each thread can switch on its own.">
            <ModelPicker choice={meta.threads} onChange={(threads) => save({ threads })} />
          </Field>
          <Field
            label="Threads at once"
            hint="More threads finish sooner and use your limits faster."
          >
            <div class="stepper">
              <button
                type="button"
                aria-label="Fewer"
                disabled={meta.maxParallel <= 1}
                onClick={() => save({ maxParallel: meta.maxParallel - 1 })}
              >
                −
              </button>
              <output>{meta.maxParallel}</output>
              <button
                type="button"
                aria-label="More"
                disabled={meta.maxParallel >= 8}
                onClick={() => save({ maxParallel: meta.maxParallel + 1 })}
              >
                +
              </button>
            </div>
          </Field>
          <Field label="Permissions" hint={mode?.hint}>
            <select
              aria-label="Permissions"
              value={meta.permissionMode}
              onChange={(event) =>
                save({ permissionMode: event.currentTarget.value as PermissionMode })
              }
            >
              {MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Companion"
            hint="Lives on top of the message box and acts out what’s going on. Click it to say hello."
          >
            <div class="companions">
              {COMPANIONS.map((name) => (
                <button
                  type="button"
                  key={name}
                  class="companion"
                  aria-label={COMPANION_NAMES[name]}
                  title={COMPANION_NAMES[name]}
                  aria-pressed={pet.animal === name}
                  onClick={() => post({ type: "pet", pet: { animal: name } })}
                >
                  {name === "none" ? "None" : <Portrait species={name} />}
                </button>
              ))}
              {pet.animal !== "none" && (
                <div class="efforts">
                  {HABITS.map(({ value, label }) => (
                    <button
                      type="button"
                      key={value}
                      aria-pressed={pet.habit === value}
                      onClick={() => post({ type: "pet", pet: { habit: value } })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </Field>
          <Switch
            label="Notify when a thread finishes"
            hint="You’re always told when something needs you."
            on={meta.notifyFinished}
            onChange={(notifyFinished) => save({ notifyFinished })}
          />
          <Switch
            label="Continue after a usage limit resets"
            hint="Threads that hit the limit pick up again by themselves while this window is open."
            on={meta.resumeAfterLimit}
            onChange={(resumeAfterLimit) => save({ resumeAfterLimit })}
          />
        </section>
        <section>
          <h2>Memory</h2>
          <TextField
            label="Project memory"
            hint="Decisions and pitfalls Claude saves as it works. Every thread reads it. Edit it freely."
            value={memory}
            rows={8}
            max={40000}
            placeholder="Nothing saved yet."
            onSave={(text) => post({ type: "memory", text })}
          />
        </section>
        <section>
          <h2>Usage</h2>
          <UsageTable />
        </section>
        <section>
          <h2>Project</h2>
          <Field label="Folder" hint={meta.folder}>
            <button type="button" class="button" onClick={() => copy(meta.folder)}>
              Copy path
            </button>
          </Field>
          <Field
            label={meta.paused ? "Resume project" : "Pause project"}
            hint={
              meta.paused
                ? "Queued threads start again."
                : "Stops every running thread and holds the rest."
            }
          >
            <button
              type="button"
              class="button"
              onClick={() => post({ type: "pause", paused: !meta.paused })}
            >
              {meta.paused ? "Resume" : "Pause"}
            </button>
          </Field>
          <Field
            label="Restart the coordinator"
            hint="For when it stops responding. Threads, files and memory stay."
          >
            <button
              type="button"
              class="button"
              onClick={() => post({ type: "restartCoordinator" })}
            >
              Restart
            </button>
          </Field>
          <Field
            label="Delete project"
            hint="Removes its conversation and threads. Your folder isn’t touched."
          >
            <button
              type="button"
              class="button danger"
              onClick={() => post({ type: "deleteProject", id: meta.id })}
            >
              Delete
            </button>
          </Field>
        </section>
      </div>
    </div>
  );
}

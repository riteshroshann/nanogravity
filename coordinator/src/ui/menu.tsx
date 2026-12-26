import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { More } from "./icons";

interface PopoverProps {
  label: string;
  trigger: ComponentChildren;
  class?: string;
  align?: "start" | "end";
  children: (close: () => void) => ComponentChildren;
}

/** puts a floating layer under what opened it, or over it where there is no room */
export function place(layer: HTMLElement, anchor: DOMRect, align: "start" | "end" = "start"): void {
  // its size as laid out, as it is still growing into place
  const box = { width: layer.offsetWidth, height: layer.offsetHeight };
  const left = align === "end" ? anchor.right - box.width : anchor.left;
  const below = anchor.bottom + 6;
  const fits = below + box.height <= window.innerHeight - 8 || anchor.top < window.innerHeight / 3;
  layer.style.left = `${Math.max(12, Math.min(left, window.innerWidth - box.width - 12))}px`;
  // held by the edge nearest the button, so it can change height without coming loose
  layer.style.top = fits ? `${below}px` : "auto";
  layer.style.bottom = fits ? "auto" : `${window.innerHeight - anchor.top + 6}px`;
  layer.style.maxHeight = `${(fits ? window.innerHeight - below : anchor.top - 6) - 8}px`;
  layer.style.transformOrigin = `${align === "end" ? "right" : "left"} ${fits ? "top" : "bottom"}`;
}

/** a press beside a dialog closes it, and doesn't take the focus it gives back */
export function onVeil(event: MouseEvent, close: () => void): void {
  if (event.target !== event.currentTarget) return;
  event.preventDefault();
  close();
}

/** Tab stays inside a dialog for as long as it is open */
export function keepFocus(event: KeyboardEvent): void {
  if (event.key !== "Tab") return;
  const box = event.currentTarget as HTMLElement;
  const stops = [
    ...box.querySelectorAll<HTMLElement>("button:not(:disabled), input, textarea, [tabindex='0']"),
  ];
  const at = stops.indexOf(document.activeElement as HTMLElement);
  // from the middle the browser finds the way; from an end, or from what is no stop, it is told
  if (at >= 0 && at !== (event.shiftKey ? 0 : stops.length - 1)) return;
  event.preventDefault();
  (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
}

/** a button with a floating layer that stays on screen and gives focus back */
export function Popover({ label, trigger, class: extra, align = "start", children }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };

  useLayoutEffect(() => {
    if (!open || !button.current || !layer.current) return;
    place(layer.current, button.current.getBoundingClientRect(), align);
    layer.current.querySelector<HTMLElement>("button, input")?.focus();
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const target = event.target as Node;
      if (!layer.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    for (const name of ["pointerdown", "focusin", "blur"]) window.addEventListener(name, outside);
    return () => {
      for (const name of ["pointerdown", "focusin", "blur"])
        window.removeEventListener(name, outside);
    };
  }, [open]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      close();
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const buttons = [...(layer.current?.querySelectorAll<HTMLElement>("button") ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    buttons[(at + step + buttons.length) % buttons.length]?.focus();
  };

  return (
    <>
      <button
        type="button"
        ref={button}
        class={extra ?? "icon-button"}
        aria-label={label}
        title={label}
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(!open);
        }}
      >
        {trigger}
      </button>
      {open && (
        <div ref={layer} class="popover" role="dialog" aria-label={label} onKeyDown={onKeyDown}>
          {children(close)}
        </div>
      )}
    </>
  );
}

export interface MenuEntry {
  label: string;
  run: () => void;
  danger?: boolean;
  checked?: boolean;
}

export function Menu({
  label,
  entries,
  trigger = <More />,
  class: extra,
  align,
}: {
  label: string;
  entries: (MenuEntry | null)[];
  trigger?: ComponentChildren;
  class?: string;
  align?: "start" | "end";
}) {
  return (
    <Popover label={label} trigger={trigger} class={extra} align={align}>
      {(close) =>
        entries.map(
          (entry) =>
            entry && (
              <button
                type="button"
                key={entry.label}
                class={`menu-item ${entry.danger ? "danger" : ""}`}
                aria-pressed={entry.checked}
                onClick={(event) => {
                  event.stopPropagation();
                  close();
                  entry.run();
                }}
              >
                {entry.label}
              </button>
            ),
        )
      }
    </Popover>
  );
}

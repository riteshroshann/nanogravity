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
    const anchor = button.current.getBoundingClientRect();
    const box = layer.current.getBoundingClientRect();
    const left = align === "end" ? anchor.right - box.width : anchor.left;
    const below = anchor.bottom + 6;
    const fits =
      below + box.height <= window.innerHeight - 8 || anchor.top < window.innerHeight / 3;
    layer.current.style.left = `${Math.max(8, Math.min(left, window.innerWidth - box.width - 8))}px`;
    // held by the edge nearest the button, so it can change height without coming loose
    layer.current.style.top = fits ? `${below}px` : "auto";
    layer.current.style.bottom = fits ? "auto" : `${window.innerHeight - anchor.top + 6}px`;
    layer.current.style.maxHeight = `${(fits ? window.innerHeight - below : anchor.top - 6) - 8}px`;
    layer.current.style.transformOrigin = `${align === "end" ? "right" : "left"} ${fits ? "top" : "bottom"}`;
    layer.current.querySelector<HTMLElement>("button, input")?.focus();
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const target = event.target as Node;
      if (!layer.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    window.addEventListener("pointerdown", outside);
    window.addEventListener("blur", outside);
    return () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("blur", outside);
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

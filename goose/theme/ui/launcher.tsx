// The launcher in the title bar, and the pet picker inside it, as in nanogravity's titlebar.js.
import { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "./icons";
import { useDismiss } from "./mode";
import { type Companion, choosePet, petFace, usePet } from "./pet";
import { ANIMALS, HABITS, type Species } from "./pet/species";
import { electron, flipTheme, folder, go } from "./state";

const STROKE = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.1,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;
const PetIcon = () => (
  <svg className="n-icon" width="22" height="22" viewBox="0 0 16 16" aria-hidden="true" {...STROKE}>
    <path d="M8 7.600c-1.900 0-3.900 2.100-3.900 3.900 0 1.100.8 1.700 1.800 1.700.8 0 1.300-.4 2.100-.4s1.300.4 2.100.4c1 0 1.800-.6 1.800-1.700 0-1.800-2-3.900-3.900-3.900z" />
    <path d="M3.100 6.300v.7M6.100 3.200v1M9.900 3.200v1M12.900 6.300v.7" strokeWidth="2.300" />
  </svg>
);
const ThemeIcon = () => (
  <svg className="n-icon" width="22" height="22" viewBox="0 0 16 16" aria-hidden="true" {...STROKE}>
    <path d="M8 2.900a5.100 5.100 0 1 0 0 10.200a5.100 5.100 0 1 0 0-10.200z" />
    <path d="M8 2.900a5.100 5.100 0 0 1 0 10.200z" fill="currentColor" stroke="none" />
  </svg>
);

const COMPANIONS = [...Object.entries(ANIMALS), ["none", "None"]] as [Companion, string][];

export function Launcher() {
  const [open, setOpen] = useState<"tools" | "pets" | null>(null);
  const pet = usePet();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = () => setOpen(null);
  useDismiss(!!open, close, [button, panel]);

  // arrows walk by where things are
  useEffect(() => {
    if (!open) return;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!way || !panel.current) return;
      e.preventDefault();
      const all = [...panel.current.querySelectorAll("button")];
      const from = all.find((b) => b === document.activeElement);
      if (!from) return all[0]?.focus();
      const middle = (b: Element) => {
        const r = b.getBoundingClientRect();
        return [r.x + r.width / 2, r.y + r.height / 2] as const;
      };
      const [x, y] = middle(from);
      const [wx = 0, wy = 0] = way;
      let best = Number.POSITIVE_INFINITY;
      let to: HTMLButtonElement | undefined;
      for (const b of all) {
        const [dx, dy] = [middle(b)[0] - x, middle(b)[1] - y];
        const along = dx * wx + dy * wy;
        const score = along + 3 * (Math.abs(dx * wy) + Math.abs(dy * wx));
        if (along > 4 && score < best) [best, to] = [score, b];
      }
      to?.focus();
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, [open]);

  const tool = (label: string, hint: string, icon: IconName | React.ReactNode, run: () => void) => (
    <button
      type="button"
      className="n-tile"
      title={hint}
      onClick={() => {
        if (label !== "Pet") close();
        run();
      }}
    >
      {typeof icon === "string" ? <Icon name={icon as IconName} size={22} /> : icon}
      <span>{label}</span>
    </button>
  );
  const at = open ? button.current?.getBoundingClientRect() : undefined;

  return (
    <>
      <button
        ref={button}
        type="button"
        className="n-tool"
        title="Workspace"
        aria-label="Workspace"
        aria-expanded={!!open}
        onClick={() => setOpen(open ? null : "tools")}
      >
        <Icon name="launcher" />
      </button>
      {at && (
        <div
          ref={panel}
          key={open}
          className="n-panel"
          role="dialog"
          aria-label={open === "pets" ? "Pet" : "Workspace"}
          tabIndex={-1}
          style={{ top: at.bottom + 6, left: at.left, transformOrigin: `${at.width / 2}px top` }}
        >
          {open === "tools" ? (
            <div className="n-tiles">
              {tool("New chat", "Ctrl+T", "newChat", () => go("/"))}
              {tool("Window", "Another window on this folder", "newWindow", () =>
                electron.createChatWindow({ dir: folder() }),
              )}
              {tool("History", "Every chat you have had", "history", () => go("/sessions"))}
              {tool("Recipes", "Saved prompts", "recipes", () => go("/recipes"))}
              {tool("Pet", "Who keeps you company", <PetIcon />, () => setOpen("pets"))}
              {tool("Theme", "White or pure black", <ThemeIcon />, flipTheme)}
            </div>
          ) : (
            <div className={pet.animal === "none" ? "n-nobody" : ""}>
              <div className="n-animals">
                {COMPANIONS.map(([animal, label]) => (
                  <button
                    type="button"
                    key={animal}
                    className="n-animal"
                    title={label}
                    aria-label={label}
                    aria-pressed={pet.animal === animal}
                    onClick={() => {
                      choosePet({ animal });
                      setTimeout(close, 160);
                    }}
                  >
                    {animal === "none" ? (
                      <span className="n-none">None</span>
                    ) : (
                      <span className="n-face" style={{ backgroundImage: petFace(animal as Species) }} />
                    )}
                  </button>
                ))}
              </div>
              <div className="n-habits">
                {HABITS.map(({ value, label }) => (
                  <button
                    type="button"
                    key={value}
                    aria-pressed={pet.habit === value}
                    onClick={() => {
                      choosePet({ habit: value });
                      setTimeout(close, 160);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}

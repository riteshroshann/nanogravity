// nanogravity's look for Goose. This mounts beside Goose's own React tree: one stylesheet, a few hosts
// placed among its elements, and the attributes the stylesheet reads.
import { Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { dress } from "./chat";
import { InstructionsPicker } from "./instructions";
import { ModelPicker, ModePicker, placeChip, seedModel, tapBackend } from "./mode";
import { Pet, placePet } from "./pet";
import { placeShell, Shell } from "./shell";
import { follow, isDark, nano, visible } from "./state";
import css from "./style.css" with { type: "text" };

tapBackend();
// once, so a width saved before this look doesn't squeeze it; after that the person's own drag stays
if (!localStorage.getItem("nano-sized")) {
  localStorage.setItem("navigation_width", "300");
  localStorage.setItem("nano-sized", "1");
}

/** one part that breaks goes away by itself; the rest, and Goose, carry on */
class Part extends Component<{ children: ReactNode }> {
  override state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  override render() {
    return this.state.broken ? null : this.props.children;
  }
}

let dark: boolean | null = null;
function sync() {
  const card = visible('textarea[data-testid="chat-input"]')?.closest<HTMLElement>(".rounded-2xl") ?? null;
  placeShell();
  placeChip(card);
  placePet(card);
  seedModel(
    card?.querySelector('button[data-slot="dropdown-menu-trigger"] span.truncate.text-xs')?.textContent?.trim(),
  );
  dress(card);
  follow();
  if (dark !== isDark()) {
    dark = isDark();
    nano.chrome(dark);
  }
}

function mount() {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  if (/^#\/(launcher|standalone-app)/.test(location.hash)) return;
  const host = document.createElement("div");
  host.id = "nano";
  document.body.append(host);
  createRoot(host).render(
    <>
      {[Shell, Pet, ModePicker, ModelPicker, InstructionsPicker].map((Each) => (
        <Part key={Each.name}>
          <Each />
        </Part>
      ))}
    </>,
  );
  let asked = false;
  const soon = () => {
    if (asked) return;
    asked = true;
    requestAnimationFrame(() => {
      asked = false;
      sync();
    });
  };
  new MutationObserver(soon).observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
    attributeFilter: ["class"],
  });
  addEventListener("popstate", soon);
  setInterval(soon, 2000); // the working line changes its word
  soon();
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
else mount();

import { useRef } from "preact/hooks";

/** stays in the page so it can leave the way it came */
export function Toast({ text }: { text: string | null }) {
  const last = useRef("");
  if (text) last.current = text;
  return (
    <>
      <div class={`toast ${text ? "on" : ""}`} aria-hidden="true">
        {last.current}
      </div>
      <div class="unseen" role="status">
        {text}
      </div>
    </>
  );
}

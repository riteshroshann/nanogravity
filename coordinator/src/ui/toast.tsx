import { useCallback, useRef, useState } from "preact/hooks";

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

/** a line that goes again by itself. Said twice, it comes twice, to the eye and to a screen reader */
export function useToast(): [text: string | null, tell: (text: string) => void] {
  const [text, setText] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const tell = useCallback((next: string) => {
    clearTimeout(timer.current);
    setText(null);
    timer.current = setTimeout(() => {
      setText(next);
      timer.current = setTimeout(() => setText(null), 5000);
    }, 30);
  }, []);
  return [text, tell];
}

import { useEffect, useRef, useState } from "preact/hooks";
import type { Ask, News, PageApi } from "../../artifacts/types";
import { outside } from "../outside";

declare function acquireVsCodeApi(): {
  postMessage(message: Ask): void;
  getState(): unknown;
  setState(state: unknown): void;
};

const vscode = acquireVsCodeApi();
const waiting = new Map<number, { done(value: unknown): void; failed(error: Error): void }>();
const changes = new Set<() => void>();
let next = 1;
let tell: (text: string) => void = () => {};

/** the memory and the editor, one promise per question */
export const ask = new Proxy({} as PageApi, {
  get:
    (_, method: string) =>
    (...args: unknown[]) =>
      new Promise((done, failed) => {
        const id = next++;
        waiting.set(id, { done, failed });
        vscode.postMessage({ id, method, args });
      }),
});

/** runs something the owner asked for, and says so when it fails */
export async function attempt<T>(work: Promise<T>, done?: (value: T) => string | null) {
  try {
    const value = await work;
    const text = done?.(value);
    if (text) tell(text);
    return value;
  } catch (error) {
    tell(error instanceof Error ? error.message : String(error));
    return undefined;
  }
}

export const say = (text: string): void => tell(text);

/** asks everything on screen again */
export function refresh(): void {
  for (const change of changes) change();
}
/** runs whenever something changed, until it is called off */
export function onChange(run: () => void): () => void {
  changes.add(run);
  return () => changes.delete(run);
}

export function copy(text: string): void {
  void attempt(ask.copy(text), () => "Copied");
}

/** the answer to a question, asked again when the question or the memory changes */
export function useAnswer<T>(question: () => Promise<T>, key: string, live = true): T | null {
  const [answer, setAnswer] = useState<{ key: string; value: T } | null>(null);
  const latest = useRef(question);
  latest.current = question;
  useEffect(() => {
    let current = true;
    let busy = false;
    let again = false;
    const run = async () => {
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      const value = await attempt(latest.current());
      busy = false;
      if (!current) return;
      if (value !== undefined) setAnswer({ key, value });
      if (again) {
        again = false;
        void run();
      }
    };
    void run();
    if (live) changes.add(run);
    return () => {
      current = false;
      changes.delete(run);
    };
  }, [key, live]);
  return answer?.key === key ? answer.value : null;
}

export const remember = (state: unknown): void => vscode.setState(state);
export const remembered = <T>(): T | undefined => vscode.getState() as T | undefined;

export function connect(toast: (text: string) => void, open?: (id: string) => void): void {
  tell = toast;
  outside.copy = copy;
  outside.openUrl = (url) => void attempt(ask.openUrl(url));
  outside.openFile = (file) => void attempt(ask.openFile(file));
  window.addEventListener("message", ({ data }: MessageEvent<News>) => {
    if ("changed" in data) return refresh();
    if ("open" in data) return open?.(data.open);
    const question = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error !== undefined) question?.failed(new Error(data.error));
    else question?.done(data.result);
  });
}

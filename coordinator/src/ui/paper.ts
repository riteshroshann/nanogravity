/** what every document's page says to the editor and hears from it */

interface Page {
  open(bytes: Uint8Array, readonly: boolean): Promise<void>;
  /** quietly, it must not disturb what is being typed */
  save(quiet: boolean): Promise<Uint8Array>;
  saved?(): void;
}
type Heard =
  | { type: "open"; bytes: Uint8Array; readonly: boolean }
  | { type: "save"; id: number; quiet: boolean }
  | { type: "saved" }
  | { type: "broken"; why: string }
  | { type: "secret"; secret: string | null };

declare function acquireVsCodeApi(): {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
};
export const editor = acquireVsCodeApi();

const note = document.createElement("div");
note.id = "note";
document.body.append(note);

/** says what went wrong in place of the document, with a way on */
export function broken(why: string): void {
  const words = document.createElement("p");
  words.textContent = why;
  const way = document.createElement("button");
  way.textContent = "Open as text";
  way.onclick = () => editor.postMessage({ type: "text" });
  note.replaceChildren(words, way);
  document.body.dataset.state = "broken";
}

export const changed = (): void => editor.postMessage({ type: "changed" });

let told: ((secret: string | null) => void) | undefined;
export function secret(again: boolean): Promise<string | null> {
  editor.postMessage({ type: "secret", again });
  return new Promise((done) => {
    told = done;
  });
}

export function connect(page: Page): void {
  addEventListener("message", async ({ data }: MessageEvent<Heard>) => {
    switch (data?.type) {
      case "open":
        try {
          await page.open(new Uint8Array(data.bytes), data.readonly);
          document.body.dataset.state = "ready";
        } catch (error) {
          broken(error instanceof Error ? error.message : String(error));
        }
        break;
      case "save":
        try {
          editor.postMessage({ type: "bytes", id: data.id, bytes: await page.save(data.quiet) });
        } catch (error) {
          const why = error instanceof Error ? error.message : String(error);
          editor.postMessage({ type: "failed", id: data.id, why });
        }
        break;
      case "saved":
        page.saved?.();
        break;
      case "broken":
        broken(data.why);
        break;
      case "secret":
        told?.(data.secret);
    }
  });
  editor.postMessage({ type: "ready" });
}

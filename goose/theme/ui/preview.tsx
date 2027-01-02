// The second pane: a file from the explorer, read only, beside the chat.
import { useEffect, useState } from "react";
import { Icon } from "./icons";
import { baseName } from "./logic";
import { nano, type Opened, set, useNano } from "./state";

const WIDTH = "nano-pane-width";

export function Preview() {
  const { open } = useNano();
  const [file, setFile] = useState<Opened | "missing" | null>(null);
  const [width, setWidth] = useState(() => Number(localStorage.getItem(WIDTH)) || 44);

  useEffect(() => {
    setFile(null);
    if (!open) return;
    let current = true;
    nano.read(open).then(
      (read) => current && setFile(read),
      () => current && setFile("missing"),
    );
    return () => {
      current = false;
    };
  }, [open]);

  if (!open) return null;
  const drag = (down: React.PointerEvent<HTMLDivElement>) => {
    const space = down.currentTarget.closest("#nano-pane")?.parentElement?.getBoundingClientRect();
    const grip = down.currentTarget;
    if (!space) return;
    grip.setPointerCapture(down.pointerId);
    grip.onpointermove = (e) => {
      const next = Math.min(65, Math.max(22, ((space.right - e.clientX) / space.width) * 100));
      setWidth(next);
      localStorage.setItem(WIDTH, String(next));
    };
    grip.onpointerup = () => {
      grip.onpointermove = null;
    };
  };

  const sorry = (text: string) => (
    <div className="n-sorry">
      <p>{text}</p>
      <button type="button" onClick={() => nano.reveal(open)}>
        Show in folder
      </button>
    </div>
  );
  let body = null;
  if (file === "missing") body = sorry("This file is gone.");
  else if (file?.kind === "binary") body = sorry("This file isn't text.");
  else if (file?.kind === "large") body = sorry("This file is too big to show here.");
  else if (file?.kind === "image") body = <img src={file.data} alt={baseName(open)} />;
  else if (file?.kind === "text") {
    const lines = file.data.replace(/\n$/, "").split(/\r?\n/);
    body = (
      <div className="n-code">
        <pre aria-hidden="true">{lines.map((_, i) => i + 1).join("\n")}</pre>
        <pre>{lines.join("\n")}</pre>
      </div>
    );
  }

  return (
    <section className="n-pane" style={{ width: `${width}vw` }} aria-label={baseName(open)}>
      <div className="n-grip" onPointerDown={drag} />
      <div className="n-tabs">
        <div className="n-tab is-on">
          <span className="n-tab-name" title={open}>
            <em>{baseName(open)}</em>
          </span>
          <button type="button" className="n-tab-close" aria-label="Close file" onClick={() => set({ open: null })}>
            <Icon name="close" size={13} />
          </button>
        </div>
      </div>
      <div className="n-file">{body}</div>
    </section>
  );
}

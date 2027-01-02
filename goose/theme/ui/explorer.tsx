// The project's files, as the editor's explorer draws them, with git's colours.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "./icons";
import { baseName, type Listing, type Mark, markOf, marks, type Row, rows } from "./logic";
import { folder, nano, set, useNano } from "./state";

const IMAGE = /\.(png|jpe?g|gif|webp|bmp|ico|svg|avif)$/i;
export const isImage = (name: string) => IMAGE.test(name);

export function Explorer() {
  const state = useNano();
  const root = folder(state);
  const [listing, setListing] = useState<Listing>({});
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [shut, setShut] = useState(false);
  const [failed, setFailed] = useState(false);
  const [found, setFound] = useState<Map<string, Mark>>(new Map());

  const load = useCallback(async () => {
    if (!root) return;
    const folders = ["", ...open];
    const read = await Promise.all(
      folders.map((at) =>
        nano.dir(at ? `${root}/${at}` : root).then(
          (e) => [at, e] as const,
          () => null,
        ),
      ),
    );
    setFailed(!read[0]);
    const next = Object.fromEntries(read.filter((r) => r !== null));
    setListing((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    const git = await nano.git(root).catch(() => null);
    const inside = git ? root.replaceAll("\\", "/").slice(git.root.length + 1) : "";
    setFound(git ? marks(git.status, inside ? `${inside.replace(/\/$/, "")}/` : "") : new Map());
  }, [root, open]);

  useEffect(() => {
    setOpen(new Set());
    setListing({});
  }, [root]);
  useEffect(() => {
    load();
    const timer = setInterval(() => document.hasFocus() && load(), 5000);
    addEventListener("focus", load);
    return () => {
      clearInterval(timer);
      removeEventListener("focus", load);
    };
  }, [load]);

  const shown = useMemo(() => rows(listing, open), [listing, open]);
  const press = (row: Row) => {
    if (!row.dir) return set({ open: `${root}/${row.path}` });
    const next = new Set(open);
    if (!next.delete(row.path)) next.add(row.path);
    setOpen(next);
  };

  return (
    <div className="n-explorer">
      <div className="n-side-title">
        <h2>Explorer</h2>
        <button type="button" className="n-tool" title="Refresh" aria-label="Refresh" onClick={load}>
          <Icon name="refresh" size={14} />
        </button>
      </div>
      <button type="button" className="n-row n-root" aria-expanded={!shut} onClick={() => setShut(!shut)} title={root}>
        <Icon name="chevron" />
        <span>{baseName(root) || "No folder"}</span>
      </button>
      {!shut && (
        <div className="n-tree" role="tree" aria-label="Files">
          {shown.map((row) => (
            <button
              type="button"
              role="treeitem"
              key={row.path}
              className="n-row"
              data-mark={markOf(found, row.path)}
              aria-expanded={row.dir ? open.has(row.path) : undefined}
              aria-selected={state.open === `${root}/${row.path}`}
              style={{ paddingLeft: 12 + row.depth * 12 }}
              title={row.path}
              onClick={() => press(row)}
            >
              {row.dir ? <Icon name="chevron" /> : <i />}
              <Icon name={row.dir ? "folder" : isImage(row.name) ? "image" : "file"} />
              <span>{row.name}</span>
              {row.dir && ["changed", "new"].includes(found.get(row.path) ?? "") && <b />}
            </button>
          ))}
          {failed && <p className="n-empty">This folder can't be read.</p>}
          {!failed && listing[""]?.length === 0 && <p className="n-empty">This folder is empty.</p>}
        </div>
      )}
    </div>
  );
}

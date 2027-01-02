// the editor's browser is a few versions behind, which this build is for
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  EventBus,
  LinkTarget,
  PDFFindController,
  PDFLinkService,
  PDFViewer,
} from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import type { AnnotationEditorUIManager } from "pdfjs-dist/types/src/display/editor/tools";
import { changed, connect, editor, secret } from "../paper";

const { AnnotationEditorType: Tool } = pdfjs;
const base = document.body.dataset.base ?? "";
const icon = (path: string) =>
  `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${path}"/></svg>`;
const tool = (id: string, label: string, key: string, path: string) =>
  `<button id="${id}" class="tool" aria-pressed="false" title="${label} (${key})" aria-label="${label}">${icon(path)}</button>`;

(document.getElementById("root") as HTMLElement).innerHTML = `
<div id="pages" tabindex="0"><div class="pdfViewer"></div></div>
<form id="find" role="search" hidden>
  <input id="words" placeholder="Find" aria-label="Find in the document" spellcheck="false">
  <span id="found" aria-live="polite"></span>
  <button id="before" type="button" title="Previous (Shift+Enter)" aria-label="Previous">${icon("m4 10 4-4 4 4")}</button>
  <button id="after" type="submit" title="Next (Enter)" aria-label="Next">${icon("m4 6 4 4 4-4")}</button>
  <button id="close" type="button" title="Close (Esc)" aria-label="Close">${icon("m4 4 8 8m0-8-8 8")}</button>
</form>
<div id="bar" role="toolbar" aria-label="Document">
  <label id="place" title="Go to a page"><input id="page" inputmode="numeric" aria-label="Page"><span id="count"></span></label>
  <i></i>
  <button id="less" title="Zoom out (Ctrl -)" aria-label="Zoom out">${icon("M3.500 8h9")}</button>
  <button id="level" title="Fit the width (Ctrl 0)"></button>
  <button id="more" title="Zoom in (Ctrl +)" aria-label="Zoom in">${icon("M8 3.500v9M3.500 8h9")}</button>
  <i class="edits"></i>
  ${tool("highlight", "Highlight", "H", "m9.500 2.500 4 4-5.500 5.500H5L3.500 10.500v-2ZM2.500 14h11")}
  ${tool("type", "Add text", "T", "M3.500 4.500v-1h9v1M8 3.500v9M6.500 12.500h3")}
  ${tool("draw", "Draw or sign", "D", "M2.500 11.500c2-6 4.500-9 5.500-8s-3.500 7.500-2 8 2.500-3.500 3.500-3 0 2.500 1 2.500 1.500-1 3-1")}
  ${tool("image", "Add a picture", "P", "M2.500 3.500h11v9h-11ZM2.500 11l3-3 2.500 2.500 2-2 3.500 3M10.500 6h.01")}
  <i></i>
  <button id="download" title="Download" aria-label="Download">${icon("M8 2.5v7.5M4.8 7 8 10.2 11.2 7M3 13.2h10")}</button>
</div>`;
const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const pages = find<HTMLDivElement>("pages");
const bar = find("bar");
const field = find<HTMLInputElement>("page");
const words = find<HTMLInputElement>("words");

// a worker may only start from this page's own address, so it is fetched and handed over
const code = await (await fetch(`${base}pdf.worker.min.mjs`)).blob();
pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(
  new Blob([code], { type: "text/javascript" }),
);

const eventBus = new EventBus();
const linkService = new PDFLinkService({ eventBus, externalLinkTarget: LinkTarget.BLANK });
const findController = new PDFFindController({ eventBus, linkService });
/** pdf.js takes this, but its types don't say so */
const unsaid = { enableHighlightFloatingButton: true };
const viewer = new PDFViewer({
  ...unsaid,
  container: pages,
  eventBus,
  linkService,
  findController,
  imageResourcesPath: `${base}images/`,
  annotationEditorHighlightColors:
    "yellow=#FFE066,green=#8CE99A,blue=#8CC8FF,pink=#FFB3D1,red=#FF8A80",
});
linkService.setViewer(viewer);

let pdf: pdfjs.PDFDocumentProxy | null = null;
let manager: AnnotationEditorUIManager | null = null;
let fixed = false;

async function open(bytes: Uint8Array, readonly: boolean): Promise<void> {
  const was = pdf && {
    page: viewer.currentPageNumber,
    scale: viewer.currentScaleValue,
    top: pages.scrollTop,
    left: pages.scrollLeft,
  };
  const kept = was ?? (editor.getState() as typeof was | undefined);
  const loading = pdfjs.getDocument({
    data: bytes,
    cMapUrl: `${base}cmaps/`,
    standardFontDataUrl: `${base}standard_fonts/`,
    wasmUrl: `${base}wasm/`,
    iccUrl: `${base}iccs/`,
    useWorkerFetch: false,
  });
  loading.onPassword = async (answer: (secret: string) => void, why: number) => {
    const given = await secret(why === pdfjs.PasswordResponses.INCORRECT_PASSWORD);
    if (given === null) void loading.destroy();
    else answer(given);
  };
  const next = await loading.promise.catch((error: Error) => {
    if (error.name === "InvalidPDFException") throw new Error("This PDF is damaged.");
    if (/destroyed/i.test(error.message)) throw new Error("This PDF needs its password.");
    throw error;
  });
  const old = pdf;
  pdf = next;
  fixed = readonly;
  document.body.classList.toggle("readonly", readonly);
  choose(Tool.NONE);
  Object.assign(next.annotationStorage, { onSetModified: changed });
  const begun = new Promise<void>((done) => {
    eventBus.on("pagesinit", () => done(), { once: true });
  });
  viewer.setDocument(next);
  linkService.setDocument(next, null);
  await begun;
  viewer.currentScaleValue = kept?.scale ?? "page-width";
  if (kept) {
    viewer.currentPageNumber = Math.min(kept.page, next.numPages);
    pages.scrollTo(kept.left, kept.top);
  }
  if (!kept && viewer.currentScale > 1.5) viewer.currentScale = 1.5;
  find("count").textContent = `of ${next.numPages}`;
  paint();
  await old?.loadingTask.destroy();
}

async function save(quiet: boolean): Promise<Uint8Array> {
  if (!pdf) throw new Error("The PDF isn't open yet.");
  // text still being typed and a drawing still in hand count, but a backup doesn't interrupt them
  if (!quiet) manager?.unselectAll();
  return pdf.annotationStorage.size ? pdf.saveDocument() : pdf.getData();
}

function paint(): void {
  if (document.activeElement !== field) field.value = String(viewer.currentPageNumber);
  field.style.width = `${Math.max(2, String(viewer.pagesCount).length) + 1}ch`;
  find("level").textContent = `${Math.round(viewer.currentScale * 100)}%`;
}
let soon: ReturnType<typeof setTimeout> | undefined;
eventBus.on("pagechanging", paint);
eventBus.on("scalechanging", paint);
eventBus.on("updateviewarea", () => {
  clearTimeout(soon);
  soon = setTimeout(
    () =>
      editor.setState({
        page: viewer.currentPageNumber,
        scale: viewer.currentScaleValue,
        top: pages.scrollTop,
        left: pages.scrollLeft,
      }),
    200,
  );
});

// tools

const TOOLS: Record<string, { id: string; mode: number }> = {
  h: { id: "highlight", mode: Tool.HIGHLIGHT },
  t: { id: "type", mode: Tool.FREETEXT },
  d: { id: "draw", mode: Tool.INK },
  p: { id: "image", mode: Tool.STAMP },
};
/** it is set as an object and read as a number */
const chosen = () => viewer.annotationEditorMode as unknown as number;
function choose(mode: number): void {
  if (viewer.pdfDocument && chosen() !== mode) viewer.annotationEditorMode = { mode };
}
const toggle = (mode: number) => choose(chosen() === mode ? Tool.NONE : mode);
eventBus.on("annotationeditoruimanager", ({ uiManager }: { uiManager: typeof manager }) => {
  manager = uiManager;
});
eventBus.on("annotationeditormodechanged", ({ mode }: { mode: number }) => {
  for (const { id, mode: own } of Object.values(TOOLS))
    find(id).setAttribute("aria-pressed", String(own === mode));
  bar.classList.toggle("busy", mode > Tool.NONE);
});
// the first change is told by the storage; every one after it moves the undo history
eventBus.on("annotationeditorstateschanged", ({ details }: { details: object }) => {
  if ("hasSomethingToUndo" in details && pdf?.annotationStorage.size) changed();
});
pages.addEventListener("input", changed);
// a drawing can grow for a while before pdf.js calls it one
pages.addEventListener("pointerup", () => chosen() === Tool.INK && changed());
for (const { id, mode } of Object.values(TOOLS)) find(id).onclick = () => toggle(mode);

// zoom and pages

const around = { x: 0, y: 0 };
function zoom(by: number, origin?: [number, number]): void {
  if (pdf) viewer.updateScale({ scaleFactor: by, drawingDelay: 250, origin });
}
pages.addEventListener(
  "wheel",
  (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    [around.x, around.y] = [e.clientX, e.clientY];
    zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.0075), [around.x, around.y]);
  },
  { passive: false },
);
const fit = () => {
  viewer.currentScaleValue = "page-width";
};
find("less").onclick = () => zoom(1 / 1.2);
find("more").onclick = () => zoom(1.2);
find("level").onclick = fit;
field.onfocus = () => field.select();
field.onblur = paint;
field.onkeydown = (e) => {
  e.stopPropagation();
  if (e.key === "Escape") pages.focus();
  if (e.key !== "Enter") return;
  const to = Number.parseInt(field.value, 10);
  if (to >= 1 && to <= viewer.pagesCount) viewer.currentPageNumber = to;
  pages.focus();
};

// finding

function look(type: "" | "again", back = false): void {
  eventBus.dispatch("find", {
    source: window,
    type,
    query: words.value,
    caseSensitive: false,
    entireWord: false,
    highlightAll: true,
    findPrevious: back,
    matchDiacritics: false,
  });
}
const tell = ({ matchesCount }: { matchesCount: { current: number; total: number } }) => {
  const { current, total } = matchesCount;
  find("found").textContent = !words.value ? "" : total ? `${current} of ${total}` : "None";
};
eventBus.on("updatefindmatchescount", tell);
eventBus.on("updatefindcontrolstate", tell);
function search(open: boolean): void {
  find("find").hidden = !open;
  if (open) {
    words.focus();
    words.select();
    if (words.value) look("");
  } else {
    eventBus.dispatch("findbarclose", { source: window });
    pages.focus();
  }
}
words.oninput = () => look("");
words.onkeydown = (e) => {
  if (e.key !== "Enter" || !e.shiftKey) return;
  e.preventDefault();
  look("again", true);
};
find<HTMLFormElement>("find").onsubmit = (e) => {
  e.preventDefault();
  look("again");
};
find("before").onclick = () => look("again", true);
find("close").onclick = () => search(false);

// on the document, and stopped there, so the editor doesn't answer the same keys
document.addEventListener("keydown", (e) => {
  const ctrl = e.ctrlKey || e.metaKey;
  const typing = (e.target as HTMLElement).closest(
    "input, textarea, select, [contenteditable=true]",
  );
  const own = TOOLS[e.key.toLowerCase()];
  if (ctrl && e.key === "f") search(true);
  else if (ctrl && (e.key === "+" || e.key === "=")) zoom(1.2);
  else if (ctrl && e.key === "-") zoom(1 / 1.2);
  else if (ctrl && e.key === "0") fit();
  else if (e.key === "Escape" && !find("find").hidden) search(false);
  else if (own && !ctrl && !e.altKey && !typing && !fixed) toggle(own.mode);
  else return;
  e.preventDefault();
  e.stopPropagation();
  wake();
});

find("download").onclick = () => editor.postMessage({ type: "download" });

let sleep: ReturnType<typeof setTimeout> | undefined;
function wake(): void {
  bar.classList.add("awake");
  clearTimeout(sleep);
  sleep = setTimeout(() => bar.classList.remove("awake"), 1800);
}
addEventListener("pointermove", wake);
addEventListener("pointerdown", wake);

connect({ open, save, saved: () => pdf?.annotationStorage.resetModified() });

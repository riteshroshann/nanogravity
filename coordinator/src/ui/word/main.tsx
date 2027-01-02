/** @jsxImportSource react */
import { setHarfBuzzWasmUrl } from "@docx-editor.dev/core/layout";
import { packagedFonts } from "@docx-editor.dev/fonts";
import { DocxEditor, type DocxEditorRef } from "@docx-editor.dev/react";
import { createRoot } from "react-dom/client";
import { broken, changed, connect } from "../paper";

const base = document.body.dataset.base ?? "";
setHarfBuzzWasmUrl(`${base}harfbuzz.wasm`);

// a font it asks for by its place in the package is in this page's own folder
const fonts = packagedFonts({
  fetcher: ((from: RequestInfo | URL, how?: RequestInit) =>
    fetch(`${base}fonts/${String(from).split("/").at(-1)}`, how)) as typeof fetch,
});
const root = createRoot(document.getElementById("root") as HTMLElement, {
  onUncaughtError: (error) => broken(error instanceof Error ? error.message : String(error)),
});
const theme = document.body.classList.contains("vscode-light") ? "light" : "dark";

let editor: ReturnType<DocxEditorRef["getEditor"]> = null;
/** the file as it was opened, which is what an untouched document saves as */
let opened: Uint8Array = new Uint8Array();
let touched = false;
let turn = 0;

function open(bytes: Uint8Array, readonly: boolean): Promise<void> {
  opened = bytes;
  touched = false;
  return new Promise((done, fail) => {
    root.render(
      <DocxEditor.Root
        key={++turn}
        document={bytes.slice()}
        fonts={fonts}
        mode={readonly ? "view" : "edit"}
        colorMode={theme}
        onReady={(ready) => {
          editor = ready;
          const { openFailure } = ready.snapshot();
          if (openFailure) fail(new Error("This Word document is damaged or isn't one."));
          else done();
        }}
        onChange={({ source }) => {
          if (source) return;
          touched = true;
          changed();
        }}
      >
        <div className={`docx-editor ${theme}`} id="desk">
          {!readonly && (
            <DocxEditor.Toolbar>
              {/* comments and suggestions aren't part of the open editor */}
              <DocxEditor.Toolbar.Group id="review" hidden />
            </DocxEditor.Toolbar>
          )}
          <DocxEditor.Viewport>
            <DocxEditor.Navigation />
            <DocxEditor.Content />
            <DocxEditor.ContextMenu />
            <DocxEditor.HyperLink />
            <DocxEditor.HeaderFooterChrome />
            <DocxEditor.NotesChrome />
          </DocxEditor.Viewport>
          <DocxEditor.WriteLockNotice />
          <DocxEditor.RefusalNotice />
        </div>
      </DocxEditor.Root>,
    );
  });
}

async function save(): Promise<Uint8Array> {
  if (!touched || !editor) return opened;
  return new Uint8Array(await editor.save());
}

connect({ open, save });

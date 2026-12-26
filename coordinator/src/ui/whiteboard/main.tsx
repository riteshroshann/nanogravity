/** @jsxImportSource react */
import "./fonts";
import {
  convertToExcalidrawElements,
  Excalidraw,
  exportToBlob,
  exportToSvg,
  getCommonBounds,
  hashElementsVersion,
  MainMenu,
  reconcileElements,
  restoreElements,
  serializeAsJSON,
  WelcomeScreen,
} from "@excalidraw/excalidraw";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
  LibraryItems,
} from "@excalidraw/excalidraw/types";
import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ask, connect, onChange } from "../artifacts/api";

type Elements = ReturnType<ExcalidrawImperativeAPI["getSceneElementsIncludingDeleted"]>;
/** Excalidraw's own file, with the library the owner built for this project */
type Kept = ExcalidrawInitialDataState & { libraryItems?: LibraryItems };

const DAY = 86_400_000;

const read = (content: string): Kept => {
  try {
    const kept = content ? (JSON.parse(content) as Kept) : {};
    // a file from elsewhere can hold what is no shape at all, or a page or picture to fetch.
    // nothing here makes those, so what they were is kept as a box
    const elements = kept.elements
      ?.filter((e) => typeof e === "object" && e)
      .map((e) =>
        /^(iframe|embeddable)$/.test(e.type) ? { ...e, type: "rectangle" as const } : e,
      );
    const files = Object.entries(kept.files ?? {}).filter(([, file]) =>
      /^data:image\//i.test(file?.dataURL ?? ""),
    );
    return { ...kept, elements, files: Object.fromEntries(files) } as Kept;
  } catch {
    return {};
  }
};

/** keeps the board on disk, and joins what another window or an agent put there */
class Keeper {
  private version = "";
  private drawn = "";
  private timer: ReturnType<typeof setTimeout> | undefined;
  private busy: Promise<void> = Promise.resolve();
  private library: LibraryItems = [];
  /** the library as it is on disk, to tell what was added here from what was removed there */
  private shelved: LibraryItems = [];
  /** something to say once the board is there to say it */
  problem = "";
  api: ExcalidrawImperativeAPI | null = null;

  constructor(private project: string) {}

  async open(): Promise<Kept> {
    const { version, content, damaged } = await ask.scene(this.project);
    this.version = version;
    if (damaged)
      this.problem = `The whiteboard's file was damaged. It is kept as ${damaged}, and this is a new one.`;
    const kept = read(content);
    this.library = this.shelved = kept.libraryItems ?? [];
    this.drawn = this.stamp(kept.elements ?? [], kept.appState ?? {}, kept.files ?? {});
    return kept;
  }

  /** the same for the same drawing, so looking around saves nothing */
  private stamp(
    elements: Parameters<typeof hashElementsVersion>[0],
    state: Partial<AppState>,
    files: BinaryFiles,
  ): string {
    return [
      hashElementsVersion(elements),
      state.viewBackgroundColor,
      Object.keys(files).length,
      this.library.map((i) => i.id).join(),
    ].join();
  }

  soon(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save(), 500);
  }

  setLibrary(items: LibraryItems): void {
    this.library = items;
    this.soon();
  }

  /** one thing at a time: a save must not pass the one before it */
  save(): void {
    clearTimeout(this.timer);
    this.busy = this.busy.then(() => this.write()).catch((error) => this.tell(error));
  }

  private async write(tries = 3): Promise<void> {
    const { api } = this;
    if (!api) return;
    // what was deleted goes along for a day, or another window would bring it back
    const elements = api
      .getSceneElementsIncludingDeleted()
      .filter((e) => !e.isDeleted || e.updated > Date.now() - DAY);
    const [state, files, library] = [api.getAppState(), api.getFiles(), this.library];
    const stamp = this.stamp(elements, state, files);
    if (stamp === this.drawn) return;
    const scene = JSON.parse(serializeAsJSON(elements, state, files, "local"));
    const content = JSON.stringify({ ...scene, elements, libraryItems: library });
    const now = await ask.saveScene(this.project, this.version, content);
    this.version = now.version;
    if (now.saved) {
      this.drawn = stamp;
      this.shelved = library;
      return;
    }
    // someone else saved first, so theirs is joined to this and saved again
    this.join(now.content);
    if (tries) await this.write(tries - 1);
  }

  /** what changed on disk while this was open */
  catchUp(): void {
    this.busy = this.busy
      .then(async () => {
        const { version, content } = await ask.scene(this.project);
        if (version === this.version) return;
        this.version = version;
        this.join(content);
      })
      .then(() => this.draw())
      .catch((error) => this.tell(error));
  }

  private join(content: string): void {
    const { api } = this;
    if (!api) return;
    const theirs = read(content);
    const mine = api.getSceneElementsIncludingDeleted();
    const own = new Map(mine.map((e) => [e.id, e]));
    // two windows count versions apart and can reach the same one, but they share a clock. So the
    // later change wins, unless it is about a shape being drawn here right now
    const restored = restoreElements(theirs.elements ?? [], null).flatMap((e) => {
      const here = own.get(e.id);
      if (!here || here.versionNonce === e.versionNonce) return [e];
      return here.updated >= e.updated
        ? []
        : [{ ...e, version: Math.max(e.version, here.version + 1) }];
    });
    api.addFiles(Object.values(theirs.files ?? {}));
    this.shelve(theirs.libraryItems ?? []);
    api.updateScene({
      elements: reconcileElements(
        mine,
        restored as unknown as Parameters<typeof reconcileElements>[1],
        api.getAppState(),
      ),
    });
  }

  /** what was added on either side stays, and what was removed on either side goes */
  private shelve(theirs: LibraryItems): void {
    const has = (list: LibraryItems, id: string) => list.some((i) => i.id === id);
    this.library = [
      ...this.library.filter((i) => has(theirs, i.id) || !has(this.shelved, i.id)),
      ...theirs.filter((i) => !has(this.library, i.id) && !has(this.shelved, i.id)),
    ];
    this.shelved = theirs;
    void this.api?.updateLibrary({ libraryItems: this.library });
  }

  /** turns the diagrams agents left into shapes, to the right of what is there */
  private async draw(): Promise<void> {
    const { api } = this;
    if (!api || document.hidden) return;
    const drawings = await ask.takeDrawings(this.project);
    if (!drawings.length) return;
    const drawn: Elements[number][] = [];
    const { parseMermaidToExcalidraw } = await import("@excalidraw/mermaid-to-excalidraw");
    for (const text of drawings)
      try {
        const { elements, files } = await parseMermaidToExcalidraw(text, {
          themeVariables: { fontSize: `${LAID_OUT}px` },
        });
        await document.fonts.load(`${WRITTEN}px Excalifont`);
        drawn.push(...this.place(convertToExcalidrawElements(elements.map(smaller)), files ?? {}));
      } catch {
        drawn.push(
          ...this.place(convertToExcalidrawElements([{ type: "text", x: 0, y: 0, text }]), {}),
        );
        this.tell("A diagram couldn't be drawn, so what it says is on the board as text.");
      }
    api.scrollToContent(drawn, { fitToContent: true, animate: true });
  }

  private place(shapes: Elements, files: BinaryFiles): Elements {
    const { api } = this;
    if (!api) return [];
    const there = api.getSceneElements();
    const [left, top] = getCommonBounds(shapes);
    const [, up, right] = there.length ? getCommonBounds(there) : [0, 0, 0];
    const [x, y] = there.length ? [right + 120 - left, up - top] : [-left, -top];
    const moved = shapes.map((s) => ({ ...s, x: s.x + x, y: s.y + y }));
    api.addFiles(Object.values(files));
    api.updateScene({ elements: [...api.getSceneElementsIncludingDeleted(), ...moved] });
    return moved;
  }

  tell(error: unknown): void {
    this.api?.setToast({
      message: error instanceof Error ? error.message : String(error),
      closable: true,
      duration: 8000,
    });
  }

  async picture(kind: "png" | "svg"): Promise<void> {
    const { api } = this;
    if (!api) return;
    const elements = api.getSceneElements();
    if (!elements.length) return this.tell("There is nothing on the board yet.");
    const scene = {
      elements,
      files: api.getFiles(),
      appState: { ...api.getAppState(), exportWithDarkMode: isDark(), exportBackground: true },
      exportPadding: 24,
    };
    try {
      const blob =
        kind === "svg"
          ? new Blob([(await exportToSvg(scene)).outerHTML])
          : await exportToBlob({ ...scene, mimeType: "image/png", getDimensions: twice });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let text = "";
      for (let i = 0; i < bytes.length; i += 8192)
        text += String.fromCharCode(...bytes.subarray(i, i + 8192));
      await ask.saveImage(kind, btoa(text));
    } catch (error) {
      this.tell(error);
    }
  }
}

/** boxes are measured for larger letters than they get, or a diamond breaks its word in two */
const LAID_OUT = 30;
const WRITTEN = 20;
type Skeleton = NonNullable<Parameters<typeof convertToExcalidrawElements>[0]>[number];
const smaller = (shape: Skeleton): Skeleton =>
  ("label" in shape && shape.label
    ? { ...shape, label: { ...shape.label, fontSize: WRITTEN } }
    : shape) as Skeleton;

const twice = (width: number, height: number) => ({
  width: width * 2,
  height: height * 2,
  scale: 2,
});

const isDark = (): boolean => document.body.classList.contains("vscode-dark");

/** follows the editor when it goes from light to dark */
function useDark(): boolean {
  const [dark, setDark] = useState(isDark);
  useEffect(() => {
    const watcher = new MutationObserver(() => setDark(isDark()));
    watcher.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    return () => watcher.disconnect();
  }, []);
  return dark;
}

const PICTURE = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 4v11m-4.500-4.500L12 15l4.500-4.500M4.500 16v2A2 2 0 0 0 6.500 20h11a2 2 0 0 0 2-2v-2"
    />
  </svg>
);

function Board({ project }: { project: string }) {
  const keeper = useMemo(() => new Keeper(project), [project]);
  const dark = useDark();
  const opened = useRef<Promise<Kept> | null>(null);
  opened.current ??= keeper.open();
  useEffect(() => {
    const off = onChange(() => keeper.catchUp());
    const leave = () => document.hidden && keeper.save();
    const away = () => keeper.save();
    document.addEventListener("visibilitychange", leave);
    window.addEventListener("blur", away);
    window.addEventListener("pagehide", away);
    return () => {
      off();
      document.removeEventListener("visibilitychange", leave);
      window.removeEventListener("blur", away);
      window.removeEventListener("pagehide", away);
      keeper.save();
    };
  }, [keeper]);
  return (
    <Excalidraw
      excalidrawAPI={(api) => {
        keeper.api = api;
        // its first scene arrives a moment later, and drawings go beside that
        void opened.current?.then(() =>
          setTimeout(() => {
            if (keeper.problem) keeper.tell(keeper.problem);
            keeper.catchUp();
          }, 300),
        );
      }}
      initialData={async () => {
        const kept = await (opened.current as Promise<Kept>);
        return { ...kept, scrollToContent: true };
      }}
      onChange={() => keeper.soon()}
      onLibraryChange={(items) => keeper.setLibrary(items)}
      onLinkOpen={(element, event) => {
        event.preventDefault();
        if (element.link) void ask.openUrl(element.link);
      }}
      theme={dark ? "dark" : "light"}
      autoFocus
      aiEnabled={false}
      validateEmbeddable={false}
      UIOptions={{
        canvasActions: {
          export: false,
          loadScene: false,
          saveAsImage: false,
          saveToActiveFile: false,
          toggleTheme: false,
        },
      }}
    >
      <MainMenu>
        <MainMenu.Item icon={PICTURE} onSelect={() => void keeper.picture("png")}>
          Save as PNG
        </MainMenu.Item>
        <MainMenu.Item icon={PICTURE} onSelect={() => void keeper.picture("svg")}>
          Save as SVG
        </MainMenu.Item>
        <MainMenu.DefaultItems.SearchMenu />
        <MainMenu.DefaultItems.Help />
        <MainMenu.DefaultItems.ClearCanvas />
        <MainMenu.Separator />
        <MainMenu.DefaultItems.ChangeCanvasBackground />
      </MainMenu>
      <WelcomeScreen>
        <WelcomeScreen.Center>
          <WelcomeScreen.Center.Heading>
            One board for this project. It saves itself, and Claude can draw on it.
          </WelcomeScreen.Center.Heading>
        </WelcomeScreen.Center>
        <WelcomeScreen.Hints.ToolbarHint />
      </WelcomeScreen>
    </Excalidraw>
  );
}

function App() {
  const [project, setProject] = useState<string | null | undefined>(undefined);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    connect((text) => setProblem(text));
    const look = () =>
      ask.overview().then(
        ({ here }) => setProject(here),
        (error: Error) => setProblem(error.message),
      );
    void look();
    return onChange(() => void look());
  }, []);
  if (project) return <Board key={project} project={project} />;
  if (project === undefined && !problem) return null;
  return (
    <div className="no-board">
      <h2>{problem ? "The whiteboard didn't open" : "No project open"}</h2>
      <p>
        {problem ||
          "Open a project folder, and its whiteboard is here. Temporary folders are not kept."}
      </p>
    </div>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);

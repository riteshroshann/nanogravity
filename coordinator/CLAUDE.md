# Coordinator

An Antigravity and VS Code extension: one coordinator conversation that starts, tracks and reports on many Claude Code threads; Snow, a local memory of all agent work on this machine; and a tracker and a whiteboard for each project. For Ritesh's own daily use. Good means it never loses work, never hides a failure, and looks native in the editor's theme.

## Commands

- `just check`: build, format check, lint, types and tests (must pass before any commit)
- `just shots`: draw every screen into `.shots`; look at them after any UI change
- `just memory <folder>`: draw the Snow screens over a real memory folder
- `just tracker`, `just whiteboard`, `just picture`, `just papers`: use each the way a person would, then draw it into `.shots`; run after touching either
- `just attack`: fill every panel with hostile content and count what gets out; run after touching what a panel shows
- `just chat-pet`: redraw the frames of the pet for Claude Code chats, then validate and test it
- `just motion`: play a whole turn and measure it; run after touching anything that moves
- `just install`: build, package and install into Antigravity
- `just fmt`: fix formatting and autofixable lint
- `just hooks`: once per clone, so check and audit run before every push
- `just audit`: known holes in dependencies, secrets in the history, and the SBOM and licences in `dist`

## Layout

- `src/shared/types.ts`: state and the messages between the extension and the page
- `src/engine/`: projects, threads and Claude sessions; no `vscode` imports, so tests run it directly
- `src/artifacts/`: the memory. `vault.ts` is the files on disk and is the truth, `memory.ts` the SQLite index built from them, `capture.ts` what gets read, `views.ts` every answer, `worker.ts` the thread it all runs on, `mcp.ts` the server for agents
- `src/tracker/`: `log.ts` the append-only file, `tracker.ts` replays it and holds every rule, `query.ts` the search, `stats.ts` the numbers, `whiteboard.ts` the board's file, `tools.ts` what agents can call
- `src/engine/obsidian.ts`: turns a project into its own Obsidian vault; `src/extension/obsidian.ts` is the button. `media/vanta/` is the theme it plants
- `src/engine/chores.ts` finds what a project can run, and `src/extension/menu.ts` is the menu, the layouts, the swarm and the branches. A name from a repository reaches a shell only if it is plain letters, and putting a branch away never forces
- `src/extension/`: activation, the panels, the project lists
- `src/ui/`: the pages, in Preact; `src/ui/artifacts/` is the memory's, `src/ui/tracker/` the tracker's. `src/ui/whiteboard/` is React, because Excalidraw is
- `src/ui/picture/`: the picture viewer, plain TypeScript so it opens at once; `physics.ts` is how it moves, `src/extension/picture.ts` the editor's side
- `src/ui/pdf/`: PDFs, read and marked up with pdf.js. `src/ui/paper.ts` is what every document's page says to the editor, `src/extension/papers.ts` the other side: unsaved marks, saving, backups, newer versions on disk. Bytes reach the page only as a message. Test in the real editor too: its browser is older than Playwright's
- `src/ui/word/`: Word documents, in React because docx-editor is. Only its Apache packages: `pro`, `editor-api`, `docx-to-pdf` and `telemetry` are not. Opening one is not a change, and an untouched one saves as the bytes it came with
- `src/ui/excel/`: workbooks. `file.ts` reads one and writes it back by changing only the cells that changed, so nothing it doesn't understand is lost: never let a library rewrite the file. `book.ts` works formulas out with IronCalc and keeps Excel's answer where it has none, `draw.ts` draws. A change the file can't hold must be refused out loud
- `src/ui/text/`: Markdown and plain text as a page, on CodeMirror. The file's own text is what is edited and the marks are only out of sight, so never turn it into something else and back. `look.ts` works out blocks for the whole document and the rest only for what is on screen: keep it so, or typing slows. It is the default only for files on disk, which is what keeps diffs as text
- `src/extension/download.ts`: what each viewer can be downloaded as. PDFs of text and pictures are printed by Edge or Chrome, of Word and Excel by LibreOffice, and only when it is there
- `src/ui/math.ts`: finds maths typed in plain text and turns it into TeX for KaTeX. It must stay sure of itself: prose set as maths is worse than maths left plain, so a new rule comes with a sentence it must not touch
- `chat-pet/`: the same pet as a Claude Code mod; `hooks/frames.ts` is generated
- `test/fake.ts`: a scripted Claude, so tests never spend plan usage

## Conventions

- Only the engine changes state; the page sends actions and draws what comes back.
- Colours come from `--vscode-*` variables plus one project accent.
- A thread reads the owner's whole message, so its prompt must say which part is its own. Without that, threads did each other's jobs.
- Motion lives in `src/ui/motion.tsx` and marks real events only. What was there when you arrived never animates.
- Everything is bundled, so every dependency is a dev dependency.
- The memory is append-only: an event is never changed once written, and the same happening always gets the same id. Change the schema by raising `SCHEMA`, which rebuilds the index from the vault.
- The tracker's state is only ever a replay of its log. A rule about who may do what belongs in the replay, not just before the write, and a line that can't be true is skipped, never thrown on: a throw there locks the owner out.
- `Tracker.change` is the owner and only the page calls it. Everything else goes through `Tracker.agent`.
- Snow, the tracker and the whiteboard show and search only the project of the open folder. Never add a view across projects.
- One project, one Obsidian vault. Never open a folder that holds several projects, never write over a `.obsidian` that is there, and never force Obsidian to close: it writes its vault list from memory, so `register` runs only once it is gone.
- Secrets are redacted before anything touches the disk, mirrored notes included.
- A repository, an import, agent text and page messages are hostile until checked. Programs start through `program()`, git reads through `readGit()`, project paths go through `Vault.place`, quoted text through `contain`. Every attack that ever worked is a test in `test/security.test.ts` and a row in the repo's `SECURITY.md`.
- The pet is `src/ui/pet/`: `animals.ts` holds the drawings, `art.ts` poses them, `sheets.ts` bakes the frames at build time, `brain.ts` picks the pose. The choice lives in `~/.coordinator/pet.json`, not in settings, so a page, a chat and the title bar all follow it. A new animal goes in `ANIMALS` (`src/shared/types.ts`), `animals.ts`, the keybindings and the list in `titlebar.js`, in the same order.

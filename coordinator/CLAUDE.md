# Coordinator

An Antigravity and VS Code extension in two halves: one coordinator conversation that starts, tracks and reports on many Claude Code threads, and Artifacts, a local memory of all agent work on this machine. For Ritesh's own daily use. Good means it never loses work, never hides a failure, and looks native in the editor's theme.

## Commands

- `just check`: format check, lint, types and tests (must pass before any commit)
- `just shots`: draw every screen into `.shots`; look at them after any UI change
- `just memory <folder>`: draw the Artifacts screens over a real memory folder
- `just chat-pet`: redraw the frames of the pet for Claude Code chats, then validate and test it
- `just motion`: play a whole turn and measure it; run after touching anything that moves
- `just install`: build, package and install into Antigravity
- `just fmt`: fix formatting and autofixable lint

## Layout

- `src/shared/types.ts`: state and the messages between the extension and the page
- `src/engine/`: projects, threads and Claude sessions; no `vscode` imports, so tests run it directly
- `src/artifacts/`: the memory. `vault.ts` is the files on disk and is the truth, `memory.ts` the SQLite index built from them, `capture.ts` what gets read, `views.ts` every answer, `worker.ts` the thread it all runs on, `mcp.ts` the server for agents
- `src/extension/`: activation, the panels, the project lists
- `src/ui/`: the pages, in Preact; `src/ui/artifacts/` is the memory's
- `chat-pet/`: the same pet as a Claude Code mod; `hooks/frames.ts` is generated
- `test/fake.ts`: a scripted Claude, so tests never spend plan usage

## Conventions

- Only the engine changes state; the page sends actions and draws what comes back.
- Colours come from `--vscode-*` variables plus one project accent.
- A thread reads the owner's whole message, so its prompt must say which part is its own. Without that, threads did each other's jobs.
- Motion lives in `src/ui/motion.tsx` and marks real events only. What was there when you arrived never animates.
- Everything is bundled, so every dependency is a dev dependency.
- The memory is append-only: an event is never changed once written, and the same happening always gets the same id. Change the schema by raising `SCHEMA`, which rebuilds the index from the vault.
- Artifacts shows and searches only the project of the open folder. Never add a view across projects.
- Secrets are redacted before anything touches the disk, mirrored notes included.
- The pet is `src/ui/pet/`: `animals.ts` holds the drawings, `art.ts` poses them, `sheets.ts` bakes the frames at build time, `brain.ts` picks the pose. The choice lives in `~/.coordinator/pet.json`, not in settings, so a page, a chat and the title bar all follow it. A new animal goes in `ANIMALS` (`src/shared/types.ts`), `animals.ts`, the keybindings and the list in `titlebar.js`, in the same order.

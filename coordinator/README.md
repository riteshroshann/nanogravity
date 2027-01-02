# Coordinator

Talk to one conversation and let it run the rest. Coordinator lives in an editor tab: you say what you want, it splits the work into threads, each thread is a real Claude Code session, and the results come back to you in one place. Close the window, come back tomorrow, and everything is where you left it.

It is modelled on [Projects in Claude](https://code.claude.com/docs/en/claude-projects), rebuilt for Antigravity and VS Code, where the official one doesn't run.

## Start

`install.ps1` in the folder above does this and all the rest. To build only this, you need the Claude Code extension signed in, and [bun](https://bun.sh) and [just](https://just.systems) (`winget install Oven-sh.Bun Casey.Just`).

```
bun install --frozen-lockfile
just install
```

Reload the window and press `Ctrl+Alt+C`, or use the Coordinator icon in the activity bar or the editor's title. If you keep the status bar, which this workspace hides, it tells you what is running and what is waiting on you.

## How it works

**The coordinator** keeps the whole picture. It answers small things itself and hands real work to threads. It only interrupts you for a decision or a result.

**Threads** work side by side, three at a time unless you change it. The rest wait under "Up next". The pane sorts them by what they need from you: waiting on you, ready for review, working, landing, idle, resolved. Open any thread to read it, steer it, or stop it.

**Isolated threads** get their own git worktree and branch, so two of them can edit the same repository without colliding. A thread that opens a pull request keeps an eye on it and resolves when it merges.

**Context** holds the goal, your instructions, the files threads have shared and what the project has learned. Every new thread starts with it.

**The companion** lives above the message box and shows you what's going on without a word: it wanders when nothing is running, sits and thinks when Claude does, runs while work is being done, howls when something needs you, and hops when it lands. Pick one of two dozen, from a polar bear to a whale to Volt the spark gecko, or nobody, and whether it follows the work, stays calm, plays or sleeps. `chat-pet/` is the same animal above the message box of Claude Code's own chats in Antigravity, and it follows the same choice. It stays out of every other Claude app. The idea of giving each state a name and an animation comes from [vscode-pets](https://github.com/tonybaloney/vscode-pets); the animals are drawn for this project, pixel by pixel.

**Permissions** are yours to set per project. Auto mode checks each action and asks about the risky ones; you can also ask first, allow edits only, or plan only.

If the window closes in the middle of something, the thread says so and offers to continue. If you hit a usage limit, threads park and carry on when it resets.

## Snow

The other half. Snow remembers everything you do with agents on this machine, by itself, in the background: conversations, reasoning, decisions, every version of every file that changed, commits, plans and notes. Each project keeps to itself: you see the one whose folder is open, its documents on a shelf and its conversations under them, and nothing from anywhere else. Press `Ctrl+Alt+A`.

- **Timeline** shows half a year at a glance, then day by day. Open a conversation and press Continue: a new Claude chat starts already knowing all of it. You can carry on from any moment in the middle, too.
- **Search** goes by words and by meaning, over everything, in a fraction of a second, without a network.
- **Notes and files** keep every version, with changes, branches and a way back. Download any of them as a PDF or for Word.
- **Maths** is typeset, whether you write LaTeX (`$\sqrt{S_{AA} S_{BB}}$`) or just type `sqrt(S_AA S_BB)`. Only what you see changes, never the file.
- **Brief** is one page any agent can read before it starts. New threads get what matters from earlier work by themselves, and "Let agents use this" connects them through a small local server: Claude Code reads the project it works in, and no other.

A project keeps its identity when you move, rename or clone it. Everything sits in `~/.artifacts` as plain JSONL, Markdown and gzipped files named by their hash; the SQLite index can be deleted and rebuilds itself. Export a project as a folder and import it on another machine, where it joins the project that is open.

Known secrets are removed before anything is written, and files that exist to hold them are never read. That is pattern matching, so treat the folder as private. You can stop keeping a project, or forget it, from its menu. Antigravity's own agent stores its conversations in a closed format, so only its plans are kept.

## Tracker

`Ctrl+Alt+T`. What there is to do in the project you have open, in a window of its own. Drag it, or never touch the mouse: `?` lists the keys.

- **Board, list, cycles, roadmap, ideas and insights** are six ways to look at the same items. Epics have parts, items wait for each other, and cycles have a goal and a burndown.
- **Search** takes words and filters together: `state:todo,doing label:ui -is:blocked due:<2026-12-31`. Save the ones you use.
- **Claude works in it too.** Give it an item, or ask it to split one up. It comments, moves things along and links what it made. An item marked "needs approval" stops at review until you say so.
- **Rules** you can turn off: a part that starts starts its epic, the last one done finishes it, `fixes NANO-4` in a commit finishes NANO-4, and what a cycle leaves over moves to the next.

It is one file, `~/.artifacts/projects/<id>/tracker.jsonl`, with a line for each change. The state and the history come from reading it, it moves with the project, and it goes along in an export. An import only adds to what is there.

## Whiteboard

`Ctrl+Alt+W`. [Excalidraw](https://github.com/excalidraw/excalidraw), one board per project, saved as you draw to a `.excalidraw` file next to the tracker. Two windows join instead of overwriting each other. Agents read what is written on it and what points where, and draw with Mermaid, which turns into shapes you can move. Nothing on it loads from the network.

## Pictures

Any picture you open gets a viewer of its own. Drag it, throw it, pinch or `Ctrl`+wheel to zoom where you point, double-click for life size and back. `+` `-` `0` `1` and the arrows do the same, `Ctrl+C` copies it. When a script draws the file again, the new one appears in place.

## Everything from the keyboard

`Ctrl+Alt+M` is a menu of all of it, and `Ctrl+Alt+K` lists every key. The idea is [Omarchy's](https://github.com/omacom/omarchy), brought inside the editor. Each of these is also a tile behind the launcher in the title bar, next to Pictures, PDF, Word and Excel, which list what the project has, newest first.

- **`Ctrl+Alt+R` runs something.** It finds what the project can already do, in a justfile, package.json, Makefile, Cargo.toml, go.mod or pytest, here and one folder down. `Ctrl+Alt+Enter` does the same one again, and the status bar says how it went and how long it took.
- **`Ctrl+Alt+L` arranges the window.** Code is the editor, Claude and a terminal. Square is the editor, what has changed, a terminal and Claude.
- **`Ctrl+Alt+S` starts two, three or four Claudes** side by side, asked the same thing or nothing yet. On branches of their own they can't undo each other's work.
- **`Ctrl+Alt+N` makes a branch that is a folder,** in a window of its own. "Branches that are open" in the menu goes to one or puts it away. Work that isn't committed stays, and so does a branch that isn't merged.

## Text and Markdown

A `.md` or `.txt` opens as a page: headings, tables, maths, checklists and the pictures beside it, as they will be read. Click anywhere and write. The marks come back on the line you are on, and only what you type changes in the file. `Ctrl+B`, `Ctrl+I` and `Ctrl+K` are bold, italic and a link, `Ctrl+click` follows one, and `<>` opens the plain text. Changes in git still show as text. Pictures from the web aren't fetched; their words stand in.

**Download** is at the top of every picture and document, as a PDF or as the file itself, and for text as Word too. PDFs of Word and Excel files are made by LibreOffice, so they need it installed.

## PDFs

Open a PDF and read it in the pane, or work on it: `H` highlights, `T` types anywhere on the page, `D` draws or signs, `P` adds a picture, and forms fill in. `Ctrl+F` finds, `Ctrl+S` saves into the same file, and any other reader shows what you added. Nothing leaves the machine, and scripts inside a PDF never run. Built on Mozilla's [pdf.js](https://mozilla.github.io/pdf.js/).

## Word

Open a `.docx` and write in it. Text, styles, lists, tables, links, pictures and page breaks are in the bar at the top, and what doesn't fit is behind its three dots. `Ctrl+F` finds and replaces, `Ctrl+S` saves into the same file. Lines break where Word breaks them, because the fonts are as wide as Word's own. Comments and suggested changes can't be added here.

## Excel

Open an `.xlsx` or `.xlsm` and work in it: type, write formulas by pointing at cells, copy to and from anywhere, undo, find, and `Ctrl+S` into the same file. Keys are Excel's own: `F2`, `Ctrl+Arrow`, `Ctrl+D`, `Ctrl+B`.

Saving changes the cells you changed and leaves the rest of the file exactly as it was, so charts, pivot tables and macros survive. They aren't drawn here, and the foot of the sheet says how many there are. A formula only Excel can work out shows what Excel last made of it, in grey. Adding rows, columns and sheets, and changing widths and colours, still needs Excel.

## Obsidian

The launcher in the title bar opens the graph of the project you have open, in [Obsidian](https://obsidian.md) (Windows, free).

```
button -> Ctrl+Alt+F19 -> is this folder a vault?
  yes -> obsidian://open, with the graph in front
  no  -> ask once -> make .obsidian -> add it to Obsidian's list -> open
```

**One project, one vault.** Obsidian's graph, search and links all end at the edge of a vault, so projects stay apart by construction and there is no filter to get wrong. A folder that holds many projects, such as your desktop, is never made into a vault; you pick one of the projects in it.

**What it makes** is a `.obsidian` folder with the Vanta theme, a graph coloured by folder, and `node_modules` and the like left out. It opens in white or black, whichever your editor is in when you press the button. A project without any Markdown gets a first note. If `.obsidian` is already there, it stays as it is. Git is told to ignore the folder through `.git/info/exclude`, so it never shows up in a commit or a diff.

**Obsidian restarts once per new project**, politely, and brings back what you had open. It keeps its list of vaults in memory and has no way to add one from outside. After that the button opens the project straight away. If its window is already open, it comes forward as you left it; `Ctrl+G` brings the graph back.

To undo it, delete the `.obsidian` folder and remove the vault from Obsidian's list. Your notes are ordinary files and stay.

## Good to know

Threads use your own Claude plan, and several at once use it faster. The coordinator starts on Opus at low effort and threads on Sonnet at medium; both are in Settings.

Nothing leaves your machine except what Claude Code itself sends. Projects live in `~/.coordinator` as plain JSON. Search by meaning uses [potion-base-8M](https://huggingface.co/minishlab/potion-base-8M) by Minish Lab (MIT), which ships inside.

It signs in with your own Claude Code login, which is fine for personal use. Anthropic doesn't allow other people's products to offer that login without approval, so publishing this for others would mean switching it to API keys.

## Work on it

`just check` builds, then runs formatting, lint, types and tests. `just audit` looks for known holes in dependencies and lists everything shipped with its licence. `just shots` draws every screen in light, dark and narrow, and fails on errors or sideways scroll. `just memory <folder>` does the same for Artifacts over a real memory folder. `just tracker` and `just whiteboard` use both the way a person would, then draw them. `just attack` fills every panel with hostile text and counts what gets out. `just hooks` makes git run check and audit before each push; it needs gitleaks too (`winget install Gitleaks.Gitleaks`). `just motion` plays a whole turn and fails if frames drop or text jumps.

Engineered by [Ritesh Roshan](https://github.com/riteshroshann). MIT licensed.

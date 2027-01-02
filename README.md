# nanogravity

^ ^ hi everyone, this workspace is made out of love and my obsession with a minimal, lovely space to work in, in peace, with some strawberry wine by noah playing or so..

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/board-dark.png">
  <img alt="The tracker: a board with five columns, from backlog to done" src="docs/board-light.png">
</picture>

A whole place to build things in, on top of a stock Antigravity. No fork, no server, no account of its own. The look is one `settings.json` and a 350-line script, the rest is one extension, and everything you make in it is a plain file on your disk.

## install

Windows. One script, from a bare machine to all of it:

```
winget install Git.Git    # if you don't have it, then open a new terminal
git clone https://github.com/riteshroshann/nanogravity
cd nanogravity
powershell -ExecutionPolicy Bypass -File install.ps1
```

It installs what's missing (Antigravity, bun, Obsidian, the font, the extensions), builds the extension on the spot, and keeps your old settings as `.bak`. Then run `Custom UI Style: Reload` from the command palette, and sign in to Claude Code if you haven't.

## what's inside

One button in the title bar opens all of it, a tile for each thing. Everything is about the project you have open, and no other.

| | | |
|---|---|---|
| **Menu** | `Ctrl+Alt+M` | everything from the keyboard: run the build, arrange the window, several Claudes at once, a branch in its own folder. `Ctrl+Alt+K` lists every key |
| **Pages** | just open one | `.md` and `.txt` open as a page you write on, pictures, PDFs, Word and Excel files in their own pane. every one downloads, as PDF, Word or the file itself |
| **Tracker** | `Ctrl+Alt+T` | board, list, cycles, roadmap, ideas, insights. keyboard first, in its own window |
| **Whiteboard** | `Ctrl+Alt+W` | Excalidraw, one board per project, saves itself |
| **Snow** | `Ctrl+Alt+A` | every conversation, decision and file version, searchable by meaning. any document downloads as PDF or Word |
| **Coordinator** | `Ctrl+Alt+C` | one conversation that runs many Claude Code threads |
| **Pictures** | open one | drag, throw and zoom any image, smoothly |
| **PDFs** | open one | read, highlight, type, sign and fill in forms, then `Ctrl+S` |
| **Word** | open one | write in a `.docx` and save it, page breaks where Word puts them |
| **Excel** | open one | cells, formulas and sums. saving touches only what you changed, so charts and macros survive |
| **Obsidian** | | the project's graph, one vault per project |
| **Pet** | | a pixel wolf that acts out what Claude is doing. or 23 others |
| **Theme** | | white, or pure black |

## how it works

- **the log is the truth.** A tracker is one append-only JSONL file. State, history and burndown are all a replay of it, and an item's number is its place in the log, so two programs adding at once can't collide. The memory works the same way, with file contents named by their SHA-256. SQLite is only a cache: delete it and it rebuilds.
- **agents are first-class, not trusted.** Over a tiny local MCP server Claude can plan, split up work, move items, and draw on the whiteboard in Mermaid. It signs its own name, sees only the project it runs in, and can't finish anything you marked as needing your approval. That rule is in the replay, not in the prompt.
- **git closes the loop.** `fixes NANO-4` in a commit finishes NANO-4. Conversations and commits that mention an item show up on it. Nobody has to link anything.
- **search by meaning, no neural net.** A static table of word vectors ([potion-base-8M](https://huggingface.co/minishlab/potion-base-8M), int8, 7.9 MB). Look up the words, average, done: 0.04 ms a sentence.
- **two levels of agents.** One coordinator that reads and delegates but can't write, many workers that can, each in its own git worktree.

More in [coordinator/](coordinator/README.md).

## security

I attacked my own thing and quite a lot broke. All 64 holes are in [SECURITY.md](SECURITY.md) with the cause, the fix and what is still open, and nearly all the attacks became tests. It is not "secure". It's a list you can check.

## notes

- The look lives in `custom-ui-style.stylesheet` in `settings.json`: keys are CSS selectors, values are styles. A big Antigravity update can break one. Fix the selector, don't add CSS on top.
- Extensions can't add title bar buttons, so `antigravity-ui/titlebar.js` does, and each presses a shortcut. A little hacky, works great.
- VS Code mostly works too: [vscode/](vscode/).
- MIT. The whiteboard is [Excalidraw](https://github.com/excalidraw/excalidraw) (MIT), the tracker's colours and drag and drop are [Atlassian's](https://atlassian.design) (Apache-2.0), and its ideas owe a lot to [Plane](https://plane.so). The menu's ideas are [Omarchy's](https://github.com/omacom/omarchy). Everyone else is in [NOTICE](coordinator/NOTICE).

---

Engineered by Ritesh Roshan

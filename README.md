# nanogravity

^ ^ hi everyone, this workspace is made out of love and my obsession with a minimal, lovely space to work in, in peace, with some strawberry wine by noah playing or so..

The simplest, smallest way to make Antigravity look good. It's not really a fork: the editor stays completely stock, and the entire look is one `settings.json` (~938 lines, most of it CSS), a list of extensions, a theme and a tiny title bar script. On top of that sits one extension of its own, [coordinator/](coordinator/). Antigravity ships closed and prebuilt so there's no source to hack on anyway, but it turns out you don't need it. `custom-ui-style` injects CSS straight into the running workbench, which reaches everything a real fork would, and it survives updates.

## what's inside

- **the look**: white panes on a soft canvas, or Glacier OLED in pure black, one click apart.
- **Coordinator** (`Ctrl+Alt+C`): talk to one conversation, and it runs the work as many Claude Code threads side by side.
- **Artifacts** (`Ctrl+Alt+A`, or the layers button up top): remembers every conversation, decision and file version of the project you have open, and shows only that project. Its documents sit on a shelf, its conversations under them. Search by meaning, or pick up an old conversation in a new chat that already knows everything. All local.
- **Obsidian, one vault per project** (the crystal up top): press it and the graph of the project you have open comes up in Obsidian. First time, it asks, then makes the vault and colours it, in pure black with a matching white. Projects never see each other, and nothing of it reaches git.
- **the companion**: a tiny white pixel wolf that lives on the message box and acts out what Claude is doing. The paw up top swaps it for one of 23 others (bears, big cats, a penguin, a whale, a spark gecko called Volt) or nobody, and sets its mood. The installer adds it to every Claude chat; by hand it is `/plugin install companion --marketplace riteshroshann/nanogravity`.

Coordinator and Artifacts have [their own readme](coordinator/README.md).

## how it works

The parts I find most interesting, all of it small enough to read:

- **agents all the way down, but only two levels.** One coordinator that can read and delegate but can't write, and many workers that can. Threads never talk to each other, only to the coordinator, and a thread sees your exact words plus a brief, not a summary of a summary. Give each its own git worktree and they can all edit the same repo at once.
- **memory is a log.** Everything that happens is one appended line of JSONL, and file contents are blobs named by their SHA-256, basically git. SQLite is just a cache on top: delete it and it rebuilds itself from the log. No server, no account, no cloud.
- **search by meaning without a neural net running.** The model is a static table of word vectors ([potion-base-8M](https://huggingface.co/minishlab/potion-base-8M), int8, 7.9 MB, ships inside). To embed a sentence you look up its words and average them. That's it, about 0.04 ms a sentence on a laptop CPU. It runs next to plain full text search and works on a plane.
- **any agent can remember.** A tiny MCP server gives agents `context`, `search`, `read` and `write_note`. It answers only about the folder the agent runs in (Antigravity's own agent has no folder, so it has to name one), because an agent that just read a stranger's README should not get to browse your other projects.
- **everything an agent reads is untrusted.** Repos, imports, web pages, even its own old notes. Git runs with a repo's own programs turned off, quoted text can't pose as you, and any secret it recognizes is cut out before anything touches the disk.
- **the wolf is a state machine.** No video, no GIFs. Poses are drawn in code, baked to sprite sheets at build time, and real events pick the next one.

## security

I attacked my own thing to see what would break, and quite a lot did: opening the wrong folder could run a program, and one line with forty brackets in it could hang the memory forever. All 25 holes are written up in [SECURITY.md](SECURITY.md) with the cause, the fix, how sure I am, and what's still open. Attacks that worked became tests wherever one could be written. Every push runs them, plus CodeQL, gitleaks, a dependency audit and an SBOM, and goes red if a finding is left open. It is not "secure". It's a list you can check.

## the prompt

Paste this into Claude Code inside Antigravity and let it do the rest:

```
Make my Antigravity look exactly like the repo riteshroshann/nanogravity.

1. Clone it with `gh repo clone riteshroshann/nanogravity` into ~/dev, or `git pull` if it's already there. If `gh` is missing, install it with `winget install GitHub.cli`; if it isn't signed in, have me run `gh auth login`. This is Windows only.
2. Read settings.json, keybindings.json, extensions.txt, install.ps1, antigravity-ui/titlebar.js, coordinator/package.json, coordinator/scripts/build.ts and glacier-oled/build.ps1 before running anything.
3. Run `powershell -ExecutionPolicy Bypass -File install.ps1` from the repo. It installs every extension, the Glacier OLED theme, the Coordinator extension (built on the spot with bun) and the JetBrains Mono font, puts titlebar.js in ~/.antigravity-ui, copies keybindings.json, then copies settings.json last with the titlebar.js path pointed at my home folder. My old files are kept as <name>.bak-<date>.
4. Copying settings reloads the window and ends this chat. Tell me before you run it, and tell me to run "Custom UI Style: Reload" from the command palette afterwards.
5. When I say continue, run shot.ps1 and check the screenshot: Windows buttons flush top right, sidebar toggle, search, artifacts, a crystal, a paw, open folder, terminal, settings and a half-filled disc at top left, one row of tabs with close buttons, rounded white panes on a soft grey canvas, no lines or square focus boxes, and grey, never orange, in Claude Code. Then click the disc: it should flip to Glacier OLED, pure black, with a sun in its place.

Only change Antigravity. Never touch VS Code or any other editor, and don't use the vscode/ folder. Don't edit the repo's files to make something fit. If anything differs, tell me what and why.
```

## notes

- To change the look, edit `custom-ui-style.stylesheet` in `settings.json`. Keys are CSS selectors (find them with Developer: Toggle Developer Tools), values are styles. Saving reloads the window, then run `shot.ps1` and actually look at it.
- Want pure black? Hit the disc in the title bar. It flips between the white look and Glacier OLED and remembers the choice.
- Extensions can't add title bar buttons, so `antigravity-ui/titlebar.js` does it: custom-ui-style loads it into the workbench, and each button presses a shortcut that runs the real command. A little hacky, works great.
- On VS Code instead? It mostly works there too, see [vscode/](vscode/). Antigravity comes first though.
- The selectors poke at Antigravity's internal class names, so a big update can break a rule or two. When that happens, fix the selector, don't add more CSS on top.

---

Engineered by Ritesh Roshan

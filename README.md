# nanogravity

The simplest, smallest way to make Antigravity look good. It's not really a fork: the editor stays completely stock, and the entire look is one `settings.json` (~938 lines, most of it CSS), a list of extensions, a theme and a tiny title bar script. On top of that sits one extension of its own, [coordinator/](coordinator/). Antigravity ships closed and prebuilt so there's no source to hack on anyway, but it turns out you don't need it. `custom-ui-style` injects CSS straight into the running workbench, which reaches everything a real fork would, and it survives updates.

## what's inside

- **the look**: white panes on a soft canvas, or Glacier OLED in pure black, one click apart.
- **Coordinator** (`Ctrl+Alt+C`): talk to one conversation, and it runs the work as many Claude Code threads side by side.
- **Artifacts** (`Ctrl+Alt+A`, or the layers button up top): remembers every conversation, decision and file version of the project you have open, and shows only that project. Its documents sit on a shelf, its conversations under them. Search by meaning, or pick up an old conversation in a new chat that already knows everything. All local.
- **the companion**: a tiny white pixel wolf that lives on the message box and acts out what Claude is doing. The paw up top swaps it for one of 23 others (bears, big cats, a penguin, a whale, a spark gecko called Volt) or nobody, and sets its mood. The installer adds it to every Claude chat; by hand it is `/plugin install companion --marketplace riteshroshann/nanogravity`.

Coordinator and Artifacts have [their own readme](coordinator/README.md).

## the prompt

Paste this into Claude Code inside Antigravity and let it do the rest:

```
Make my Antigravity look exactly like the repo riteshroshann/nanogravity.

1. Clone it with `gh repo clone riteshroshann/nanogravity` into ~/dev, or `git pull` if it's already there. If `gh` is missing, install it with `winget install GitHub.cli`; if it isn't signed in, have me run `gh auth login`. This is Windows only.
2. Read settings.json, keybindings.json, extensions.txt, install.ps1, antigravity-ui/titlebar.js, coordinator/package.json, coordinator/scripts/build.ts and glacier-oled/build.ps1 before running anything.
3. Run `powershell -ExecutionPolicy Bypass -File install.ps1` from the repo. It installs every extension, the Glacier OLED theme, the Coordinator extension (built on the spot with bun) and the JetBrains Mono font, puts titlebar.js in ~/.antigravity-ui, copies keybindings.json, then copies settings.json last with the titlebar.js path pointed at my home folder. My old files are kept as <name>.bak-<date>.
4. Copying settings reloads the window and ends this chat. Tell me before you run it, and tell me to run "Custom UI Style: Reload" from the command palette afterwards.
5. When I say continue, run shot.ps1 and check the screenshot: Windows buttons flush top right, sidebar toggle, search, artifacts, a paw, open folder, terminal, settings and a moon button at top left, one row of tabs with close buttons, rounded white panes on a soft grey canvas, no lines or square focus boxes, and grey, never orange, in Claude Code. Then click the moon: it should flip to Glacier OLED, pure black, with a sun in its place.

Only change Antigravity. Never touch VS Code or any other editor, and don't use the vscode/ folder. Don't edit the repo's files to make something fit. If anything differs, tell me what and why.
```

## notes

- To change the look, edit `custom-ui-style.stylesheet` in `settings.json`. Keys are CSS selectors (find them with Developer: Toggle Developer Tools), values are styles. Saving reloads the window, then run `shot.ps1` and actually look at it.
- Want pure black? Hit the moon in the title bar. It flips between the white look and Glacier OLED and remembers the choice.
- Extensions can't add title bar buttons, so `antigravity-ui/titlebar.js` does it: custom-ui-style loads it into the workbench, and each button presses a shortcut that runs the real command. A little hacky, works great.
- On VS Code instead? It mostly works there too, see [vscode/](vscode/). Antigravity comes first though.
- The selectors poke at Antigravity's internal class names, so a big update can break a rule or two. When that happens, fix the selector, don't add more CSS on top.


## security

What was attacked, what broke, how it was fixed and what is still open is in [SECURITY.md](SECURITY.md). Every push is tested and scanned.

---

Engineered by Ritesh Roshan

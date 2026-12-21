# nanogravity

The simplest, smallest way to make Antigravity look good. It's not really a fork: the editor stays completely stock, and the entire look is one `settings.json` (~476 lines, most of it CSS), a list of extensions and a theme. Antigravity ships closed and prebuilt so there's no source to hack on anyway, but it turns out you don't need it. `custom-ui-style` injects CSS straight into the running workbench, which reaches everything a real fork would, and it survives updates.

## the prompt

Paste this into Claude Code inside Antigravity and let it do the rest:

```
Make my Antigravity look exactly like the repo riteshroshann/nanogravity.

1. Clone it with `gh repo clone riteshroshann/nanogravity` into ~/dev, or `git pull` if it's already there. If `gh` is missing, install it with `winget install GitHub.cli`; if it isn't signed in, have me run `gh auth login`. This is Windows only.
2. Read settings.json, extensions.txt, install.ps1 and glacier-oled/build.ps1 before running anything.
3. Run `powershell -ExecutionPolicy Bypass -File install.ps1` from the repo. It installs every extension, the Glacier OLED theme and the JetBrains Mono font, then copies settings.json last. My old settings are kept as settings.json.bak-<date>.
4. Copying settings reloads the window and ends this chat. Tell me before you run it, and tell me to run "Custom UI Style: Reload" from the command palette afterwards.
5. When I say continue, run shot.ps1 and check the screenshot: Windows buttons flush top right, sidebar toggle, search, terminal and settings at top left, one row of tabs with close buttons, rounded white panes on a soft grey canvas, no lines or square focus boxes, and grey, never orange, in Claude Code.

Only change Antigravity. Never touch VS Code or any other editor, and don't use the vscode/ folder. Don't edit the repo's files to make something fit. If anything differs, tell me what and why.
```

## notes

- The repo is private, so you need access to clone it.
- To change the look, edit `custom-ui-style.stylesheet` in `settings.json`. Keys are CSS selectors (find them with Developer: Toggle Developer Tools), values are styles. Saving reloads the window, then run `shot.ps1` and actually look at it.
- Want pure black instead? Set `"workbench.colorTheme": "Glacier OLED"`.
- On VS Code instead? It mostly works there too, see [vscode/](vscode/). Antigravity comes first though.
- The selectors poke at Antigravity's internal class names, so a big update can break a rule or two. When that happens, fix the selector, don't add more CSS on top.

---

Engineered by Ritesh Roshan
